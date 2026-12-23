// Browser end-to-end checks for the Parkwise driver UI.
// Requires a running frontend (E2E_BASE_URL) and backend (E2E_API_URL) pointed at a
// disposable database, plus a driver account: E2E_EMAIL / E2E_PASSWORD, or the accounts file
// written by `cd backend && node scripts/prepare-e2e-db.js`.
// Writes observations to docs/evidence/browser/browser-e2e-results.json and screenshots.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../docs/evidence/browser');
const REDESIGN_OUT = path.resolve(here, '../docs/evidence/browser/ui-redesign');
const BASE = process.env.E2E_BASE_URL || 'http://localhost:5173';
const API = process.env.E2E_API_URL || 'http://localhost:4000/api';
const accountsFile = path.join(here, '.e2e-accounts.json');
const accounts = fs.existsSync(accountsFile) ? JSON.parse(fs.readFileSync(accountsFile, 'utf8')) : null;
const EMAIL = process.env.E2E_EMAIL || accounts?.driver?.email;
const PASSWORD = process.env.E2E_PASSWORD || accounts?.driver?.password;
if (!EMAIL || !PASSWORD) {
  console.error('Set E2E_EMAIL and E2E_PASSWORD for a driver account in the disposable database.');
  process.exit(2);
}

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 820, height: 1180 },
  mobile: { width: 390, height: 844, mobile: true },
  'small-phone': { width: 320, height: 640, mobile: true }
};
const results = [];
const shots = [];

function record(viewport, area, check, pass, detail = '') {
  results.push({ viewport, area, check, result: pass === true ? 'PASS' : pass === false ? 'FAIL' : 'OBSERVED', detail });
  const tag = pass === true ? 'PASS' : pass === false ? 'FAIL' : 'INFO';
  console.log(`${tag} [${viewport}] ${area}: ${check}${detail ? ` — ${detail}` : ''}`);
}

async function guarded(viewport, area, check, fn) {
  try {
    await fn();
  } catch (error) {
    record(viewport, area, check, false, `error: ${String(error.message || error).split('\n')[0]}`);
  }
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file });
  shots.push(path.relative(path.resolve(here, '..'), file));
}

async function redesignShot(page, name) {
  const file = path.join(REDESIGN_OUT, `${name}.png`);
  await page.screenshot({ path: file });
  shots.push(path.relative(path.resolve(here, '..'), file));
}

async function login() {
  const response = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD })
  });
  const data = await response.json();
  if (!response.ok || !data.token) throw new Error(`Login failed (${response.status})`);
  return { token: data.token, user: data.user };
}

async function apiCompare(ids, minutes) {
  const response = await fetch(`${API}/malls/compare?mallIds=${ids.join(',')}&durationMinutes=${minutes}`);
  const data = await response.json();
  return new Map((data.items || []).map((item) => [item.name, item.estimatedCost?.available ? item.estimatedCost.formatted : 'Not available']));
}

async function newPage(browser, name, session, extra = {}) {
  const vp = VIEWPORTS[name];
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    isMobile: Boolean(vp.mobile),
    hasTouch: Boolean(vp.mobile),
    deviceScaleFactor: vp.mobile ? 2 : 1,
    ...extra
  });
  if (session) {
    await context.addInitScript((value) => {
      localStorage.setItem('parkwise-session', value);
      localStorage.setItem('parkwise-saved', '[]');
    }, JSON.stringify(session));
  }
  const page = await context.newPage();
  return { context, page };
}

async function authed(session, method, url, body) {
  const response = await fetch(`${API}${url}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${session.token}` },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

async function cancelActiveTrip(session) {
  const active = await authed(session, 'GET', '/trips/active');
  const trip = active.body?.trip || null;
  if (trip?.id) await authed(session, 'POST', `/trips/${trip.id}/cancel`);
}

async function mallIdsByName() {
  const response = await fetch(`${API}/malls`);
  const data = await response.json();
  return new Map((Array.isArray(data) ? data : data.malls || []).map((m) => [m.name, Number(m.id)]));
}

async function ready(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.mall-grid h3', { timeout: 20000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Updating crowding-risk estimates'), null, { timeout: 20000 }).catch(() => {});
}

function focusInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { label: '(body)', inDialog: false, indicator: false };
    const style = getComputedStyle(el);
    const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    const shadow = style.boxShadow && style.boxShadow !== 'none';
    // Inputs inside .search-box show focus on the wrapper via :focus-within (border colour change).
    const wrapper = el.closest('.search-box');
    const wrapperIndicator = Boolean(wrapper && wrapper.matches(':focus-within') && getComputedStyle(wrapper).borderColor !== 'rgba(0, 0, 0, 0)');
    return {
      label: (el.getAttribute('aria-label') || el.id || el.textContent || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 60),
      inDialog: Boolean(el.closest('[role="dialog"]')),
      indicator: Boolean(outline || shadow || wrapperIndicator),
      via: outline ? 'outline' : shadow ? 'box-shadow' : wrapperIndicator ? 'wrapper :focus-within border' : 'none',
      outline: `${style.outlineStyle} ${style.outlineWidth}`,
      boxShadow: style.boxShadow
    };
  });
}

async function tabStaysInDialog(page, presses = 25) {
  const escaped = [];
  for (let i = 0; i < presses; i += 1) {
    await page.keyboard.press('Tab');
    const info = await focusInfo(page);
    if (!info.inDialog) escaped.push(`${i + 1}:${info.label}`);
  }
  return escaped;
}

async function compareCosts(page) {
  return page.$$eval('.compare-column', (columns) => columns.map((col) => {
    const name = col.querySelector('h3')?.textContent?.trim();
    const line = [...col.querySelectorAll('p')].find((p) => p.textContent.includes('Estimated cost'))?.textContent || '';
    const match = line.match(/:\s*(RM[\d.]+|Not available)/);
    return { name, cost: match ? match[1] : line, label: line.match(/Estimated cost \((\d+)h\)/)?.[1] };
  }));
}

async function waitCompareLoaded(page) {
  await page.waitForSelector('[aria-labelledby="compare-title"]', { timeout: 10000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Loading comparison'), null, { timeout: 15000 });
  await page.waitForTimeout(450); // modal fade-in / pop-in animations
}

async function layoutPass(browser, name, session) {
  const { context, page } = await newPage(browser, name, session);
  await guarded(name, 'layout', 'home renders without horizontal overflow', async () => {
    await ready(page);
    await shot(page, `${name}-01-home`);
    if (name === 'desktop') await redesignShot(page, 'desktop-dashboard');
    if (name === 'mobile') await redesignShot(page, 'mobile-dashboard');
    const overflow = await page.evaluate(() => {
      const width = window.innerWidth;
      const offenders = [...document.querySelectorAll('body *')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.right > width + 1 && getComputedStyle(el).position !== 'fixed';
        })
        .slice(0, 5)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`);
      return { scrollWidth: document.documentElement.scrollWidth, width, offenders };
    });
    const fits = overflow.scrollWidth <= overflow.width + 1;
    record(name, 'layout', 'no horizontal overflow', fits,
      `scrollWidth ${overflow.scrollWidth} vs viewport ${overflow.width}${!fits && overflow.offenders.length ? `; wide: ${overflow.offenders.join(', ')}` : ''}`);
  });
  await guarded(name, 'layout', 'directory and map sections captured', async () => {
    await page.locator('.mall-grid').scrollIntoViewIfNeeded();
    await shot(page, `${name}-02-directory`);
    await page.locator('#parking-map').scrollIntoViewIfNeeded();
    await page.waitForSelector('.google-traffic-map .gm-style, .google-traffic-map .empty-state', { timeout: 15000 }).catch(() => {});
    await shot(page, `${name}-03-map`);
    record(name, 'layout', 'directory and map sections captured', null, 'see screenshots');
  });
  await guarded(name, 'layout', 'comparison modal fits the viewport', async () => {
    const add = page.locator('button[aria-label^="Add "][aria-label$=" to comparison"]');
    await add.first().evaluate(button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await add.first().click();
    await add.first().evaluate(button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await add.first().click();
    await waitCompareLoaded(page);
    const fit = await page.evaluate(() => {
      const panel = document.querySelector('.compare-panel').getBoundingClientRect();
      const lefts = [...document.querySelectorAll('.compare-column')].map((c) => Math.round(c.getBoundingClientRect().left));
      return { right: Math.round(panel.right), left: Math.round(panel.left), width: window.innerWidth, columnsSideBySide: new Set(lefts).size > 1 };
    });
    await shot(page, `${name}-04-compare`);
    if (name === 'desktop') await redesignShot(page, 'desktop-comparison');
    if (name === 'mobile') await redesignShot(page, 'mobile-comparison');
    record(name, 'layout', 'comparison modal fits the viewport', fit.left >= 0 && fit.right <= fit.width,
      `panel ${fit.left}–${fit.right}px of ${fit.width}px; columns ${fit.columnsSideBySide ? 'side by side' : 'stacked'}`);
    await page.keyboard.press('Escape');
  });
  await guarded(name, 'layout', 'User Guide reachable and fits the viewport', async () => {
    const trigger = page.locator('button[aria-label="User Guide"]');
    const visible = await trigger.isVisible();
    if (!visible) {
      record(name, 'layout', 'User Guide trigger visible in header', false, 'trigger not visible at this width');
      return;
    }
    await trigger.click();
    await page.waitForSelector('.user-guide-panel', { timeout: 5000 });
    await page.waitForTimeout(450);
    const fit = await page.evaluate(() => {
      const r = document.querySelector('.user-guide-panel').getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), width: window.innerWidth };
    });
    await shot(page, `${name}-05-user-guide`);
    record(name, 'layout', 'User Guide reachable and fits the viewport', fit.left >= 0 && fit.right <= fit.width, `panel ${fit.left}–${fit.right}px of ${fit.width}px`);
    await page.keyboard.press('Escape');
  });
  await context.close();
}

async function functionalPass(browser, session) {
  const vp = 'desktop';
  let { context, page } = await newPage(browser, vp, session);
  await ready(page);

  // ---------- Map, nearby list, See more, popup ----------
  await guarded(vp, 'map', 'Google map loads', async () => {
    await page.locator('#parking-map').scrollIntoViewIfNeeded();
    await page.waitForSelector('.google-traffic-map .gm-style, .google-traffic-map .empty-state', { timeout: 20000 });
    const error = await page.locator('.google-traffic-map .empty-state').textContent().catch(() => null);
    record(vp, 'map', 'Google map loads', error && process.env.E2E_OFFLINE === 'true' ? null : !error, error ? `map error shown: ${error}` : 'Google Maps JS rendered (.gm-style present)');
  });
  await guarded(vp, 'map', 'nearby parking for "Suria KLCC"', async () => {
    const response = page.waitForResponse(r => r.url().endsWith('/places/nearby') && r.request().method() === 'POST');
    await page.locator('.quick-links button', { hasText: 'Suria KLCC' }).click();
    const nearby = await response;
    if (process.env.E2E_OFFLINE === 'true') record(vp, 'map', 'catalogue fallback', (await nearby.json()).source === 'catalogue');
    await page.waitForFunction(() => {
      const list = document.querySelector('.parking-map-list');
      return list && !list.innerText.includes('Finding nearby parking') && !list.innerText.startsWith('Search a place such as');
    }, null, { timeout: 25000 });
    const count = await page.locator('.map-choice').count();
    const message = (await page.locator('.parking-map-list > .empty-state').allTextContents()).join(' | ');
    record(vp, 'map', 'nearby parking list populated', count > 0, `${count} entries shown${message ? `; message: ${message}` : ''}`);
    const marker = await page.evaluate(() => document.querySelectorAll('.google-traffic-map [title^="Live traffic near"], .google-traffic-map [aria-label^="Live traffic near"]').length);
    const markerImgs = await page.evaluate(() => document.querySelectorAll('.google-traffic-map .gm-style img[src*="spotlight"], .google-traffic-map .gm-style img[src*="marker"]').length);
    record(vp, 'map', 'pin marker rendered for searched place', marker > 0 || markerImgs > 0, `title-matched marker elements: ${marker}; marker images: ${markerImgs}`);
    await shot(page, 'desktop-06-map-nearby');
  });
  await guarded(vp, 'see-more', 'nearby list See more / Show less', async () => {
    const button = page.locator('.parking-map-list .see-more-button');
    if (!(await button.count())) {
      record(vp, 'see-more', 'nearby list See more / Show less', null, 'not shown — 3 or fewer nearby results');
      return;
    }
    const before = await page.locator('.map-choice').count();
    const label = (await button.textContent()).trim();
    await button.click();
    const after = await page.locator('.map-choice').count();
    const expandedLabel = (await button.textContent()).trim();
    const expanded = await button.getAttribute('aria-expanded');
    await button.click();
    const collapsed = await page.locator('.map-choice').count();
    record(vp, 'see-more', 'nearby list See more / Show less', after > before && collapsed === before && expanded === 'true' && /Show [Ll]ess/.test(expandedLabel),
      `"${label}" ${before}→${after} (aria-expanded=${expanded}), "${expandedLabel}" →${collapsed}`);
  });
  await guarded(vp, 'map', 'nearby detail popup', async () => {
    const first = page.locator('.map-choice-actions .secondary-action').first();
    if (!(await first.count())) {
      record(vp, 'map', 'nearby detail popup', false, 'no nearby entries to open');
      return;
    }
    await first.click();
    const popup = page.locator('[role="dialog"][aria-label="Nearby parking details"]');
    await popup.waitFor({ timeout: 5000 });
    await page.waitForTimeout(3000);
    const text = (await popup.innerText()).replace(/\s+/g, ' ');
    const hasFields = ['Rate:', 'Distance:', 'ETA:', 'Nearby Alternatives'].every((field) => text.includes(field)) && /Estimated Crowding Risk/i.test(text);
    const hasSecondMap = (await popup.locator('.google-traffic-map').count()) > 0;
    const inView = await popup.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth;
    });
    record(vp, 'map', 'View Details opens the nearby popup inside the viewport', inView);
    await shot(page, 'desktop-07-nearby-popup');
    await redesignShot(page, 'desktop-map-nearby');
    record(vp, 'map', 'nearby detail popup shows rate, PDI, distance, ETA, actions and no second map', hasFields && !hasSecondMap, text.slice(0, 300));
    await popup.locator('button[aria-label="Close nearby details"]').click();
    record(vp, 'map', 'nearby popup closes', (await popup.count()) === 0);
  });

  // ---------- Preferences section & modal underneath the map ----------
  await guarded(vp, 'preferences', 'Your Parking Preferences section & Manage Preferences modal', async () => {
    const prefSection = page.locator('#parking-preferences');
    await prefSection.scrollIntoViewIfNeeded();
    const visible = await prefSection.isVisible();
    await prefSection.locator('button', { hasText: 'Manage Preferences' }).click();
    const modal = page.locator('[aria-labelledby="preferences-modal-title"]');
    await modal.waitFor({ timeout: 5000 });
    await modal.locator('#pref-max-cost').fill('15');
    await modal.locator('button[type="submit"]').click();
    await modal.waitFor({ state: 'detached', timeout: 8000 });
    const summaryText = (await prefSection.innerText()).replace(/\s+/g, ' ');
    record(vp, 'preferences', 'preferences modal saves via PATCH /auth/profile and updates summary', visible && summaryText.includes('RM 15'), summaryText.slice(0, 180));
  });

  // ---------- Recommendations & Your Favourites sections ----------
  await guarded(vp, 'recommendations', 'Recommended for You and Your Favourites sections', async () => {
    const rec = page.locator('#recommendations');
    if (await rec.count()) {
      await rec.scrollIntoViewIfNeeded();
      await redesignShot(page, 'desktop-recommendations');
    }
    const fav = page.locator('#your-favourites');
    const favVisible = await fav.isVisible();
    record(vp, 'recommendations', 'Your Favourites section visible on dashboard', favVisible, (await fav.innerText()).replace(/\s+/g, ' ').slice(0, 140));
  });

  // ---------- Directory See more / View more ----------
  await guarded(vp, 'see-more', 'directory Show all / Show fewer', async () => {
    await page.reload();
    await ready(page);
    const toggle = page.locator('button', { hasText: /^Show all \d+ car parks$|^Show fewer car parks$/ });
    if (!(await toggle.count())) {
      record(vp, 'see-more', 'directory Show all / Show fewer', null, 'toggle not shown');
      return;
    }
    const before = await page.locator('.mall-grid article').count();
    const label = (await toggle.textContent()).trim();
    await toggle.click();
    const after = await page.locator('.mall-grid article').count();
    const label2 = (await toggle.textContent()).trim();
    await toggle.click();
    const back = await page.locator('.mall-grid article').count();
    record(vp, 'see-more', 'directory Show all / Show fewer', after > before && back === before, `"${label}" ${before}→${after}; "${label2}" →${back}`);
  });
  await guarded(vp, 'see-more', 'card View more / View less', async () => {
    const more = page.locator('.card-more').first();
    await more.click();
    const expanded = await more.getAttribute('aria-expanded');
    const label = (await more.textContent()).trim();
    const extra = await page.locator('.mall-grid article').first().locator('.card-extra').count();
    await more.click();
    const collapsed = await more.getAttribute('aria-expanded');
    record(vp, 'see-more', 'card View more / View less', expanded === 'true' && label === 'View less' && extra === 1 && collapsed === 'false',
      `aria-expanded ${expanded}→${collapsed}, label "${label}", extra panel ${extra ? 'shown' : 'missing'}`);
  });

  // ---------- Empty state ----------
  await guarded(vp, 'states', 'empty search result', async () => {
    const box = page.getByRole('textbox', { name: 'Search destination or location' });
    await box.fill('zzqx no such mall');
    await box.press('Enter');
    const empty = page.locator('.empty-state', { hasText: 'No car parks match' });
    await empty.waitFor({ timeout: 10000 });
    await empty.scrollIntoViewIfNeeded();
    await shot(page, 'desktop-08-empty-search');
    record(vp, 'states', 'empty search result', true, (await empty.textContent()).trim());
  });

  // ---------- Comparison 1 / 2 / 3 / 4 ----------
  await page.reload();
  await ready(page);
  const add = page.locator('button[aria-label^="Add "][aria-label$=" to comparison"]');
  const trayButton = page.locator('.compare-tray-actions button.secondary-action');
  const names = [];
  await guarded(vp, 'compare', 'one car park selected', async () => {
    names.push((await add.nth(0).getAttribute('aria-label')).replace(/^Add | to comparison$/g, ''));
    await add.first().evaluate(button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await add.first().click();
    const tray = (await page.locator('.compare-tray strong').textContent()).trim();
    record(vp, 'compare', 'one car park: Compare is disabled', tray === 'Compare (1/3)' && (await trayButton.isDisabled()), `${tray}; button disabled=${await trayButton.isDisabled()}`);
  });
  await guarded(vp, 'compare', 'two car parks', async () => {
    names.push((await add.nth(0).getAttribute('aria-label')).replace(/^Add | to comparison$/g, ''));
    await add.first().evaluate(button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await add.first().click();
    await waitCompareLoaded(page);
    const costs = await compareCosts(page);
    record(vp, 'compare', 'two car parks: two columns', costs.length === 2, costs.map((c) => `${c.name}: ${c.cost}`).join('; '));
    const focus = await focusInfo(page);
    record(vp, 'focus', 'compare modal moves focus into the dialog on open', focus.inDialog, `focused: ${focus.label}`);
    const escaped = await tabStaysInDialog(page);
    record(vp, 'focus', 'Tab stays inside the compare modal', escaped.length === 0, escaped.length ? `focus left dialog at presses ${escaped.slice(0, 4).join(', ')}` : '25 Tab presses stayed inside');
    await page.keyboard.press('Escape');
    await page.waitForSelector(".compare-tray-actions button.secondary-action:focus", { timeout: 3000 });
    const closed = (await page.locator('[aria-labelledby="compare-title"]').count()) === 0;
    const after = await focusInfo(page);
    record(vp, 'focus', 'Escape closes the compare modal', closed);
    record(vp, 'focus', 'focus returns to the Compare trigger after closing', after.label === 'Compare', `focused after close: ${after.label}`);
  });
  await guarded(vp, 'compare', 'three car parks and costs match the API', async () => {
    names.push((await add.nth(0).getAttribute('aria-label')).replace(/^Add | to comparison$/g, ''));
    await add.first().evaluate(button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await add.first().click();
    await waitCompareLoaded(page);
    const costs = await compareCosts(page);
    await shot(page, 'desktop-09-compare-three');
    const ids = await page.evaluate(async ({ wanted, api }) => {
      const response = await fetch(`${api}/malls`);
      const all = await response.json();
      return wanted.map((name) => (Array.isArray(all) ? all : all.malls || []).find((m) => m.name === name)?.id);
    }, { wanted: names, api: API });
    const expected = await apiCompare(ids, 120);
    const mismatches = costs.filter((c) => expected.get(c.name) !== c.cost);
    record(vp, 'compare', 'three car parks: three columns', costs.length === 3, costs.map((c) => `${c.name}: ${c.cost}`).join('; '));
    record(vp, 'compare', 'UI costs equal API costs for 2 h', mismatches.length === 0, mismatches.length ? mismatches.map((m) => `${m.name}: UI ${m.cost} vs API ${expected.get(m.name)}`).join('; ') : 'all match');

    await page.selectOption('#compare-duration-select', '360');
    await waitCompareLoaded(page);
    const six = await compareCosts(page);
    const expectedSix = await apiCompare(ids, 360);
    const sixMismatch = six.filter((c) => expectedSix.get(c.name) !== c.cost || c.label !== '6');
    record(vp, 'compare', 'changing stay to 6 hrs re-prices every column', sixMismatch.length === 0,
      six.map((c) => `${c.name}: ${c.cost} (label ${c.label}h, API ${expectedSix.get(c.name)})`).join('; '));

    await page.locator('button[aria-label="Close comparison"]').click();
    await trayButton.click();
    await waitCompareLoaded(page);
    const reopened = await compareCosts(page);
    const selected = await page.locator('#compare-duration-select').inputValue();
    const reopenMismatch = reopened.filter((c) => expectedSix.get(c.name) !== c.cost);
    record(vp, 'compare', 'reopening keeps the selected stay and its costs consistent', selected === '360' && reopenMismatch.length === 0,
      `select=${selected}; ${reopened.map((c) => `${c.name}: ${c.cost} (label ${c.label}h, API@6h ${expectedSix.get(c.name)})`).join('; ')}`);
    await page.keyboard.press('Escape');
  });
  await guarded(vp, 'compare', 'a fourth car park is refused', async () => {
    const showAll = page.locator('button', { hasText: /^Show all \d+ car parks$/ });
    if (await showAll.count()) await showAll.click();
    await page.locator('button[aria-label^="Add "][aria-label$=" to comparison"]').first().click();
    const notice = (await page.locator('.notice[role="status"]').textContent().catch(() => '')).trim();
    const tray = (await page.locator('.compare-tray strong').textContent()).trim();
    record(vp, 'compare', 'a fourth car park is refused', tray === 'Compare (3/3)' && notice.includes('up to 3'), `${tray}; notice: ${notice}`);
  });
  await guarded(vp, 'compare', 'remove from compare inside the modal', async () => {
    await trayButton.click();
    await waitCompareLoaded(page);
    const trayHiddenWhileOpen = !(await page.locator('.compare-tray').isVisible());
    await page.locator('.compare-column button', { hasText: 'Remove from compare' }).first().click();
    const columns = await page.locator('.compare-column').count();
    await page.locator('.compare-column button', { hasText: 'Remove from compare' }).first().click();
    const one = await page.locator('.compare-column').count();
    await page.keyboard.press('Escape');
    const trayAfter = (await page.locator('.compare-tray strong').textContent()).trim();
    const disabled = await trayButton.isDisabled();
    record(vp, 'compare', 'remove from compare inside the modal (tray hidden while open)', trayHiddenWhileOpen && columns === 2 && trayAfter === 'Compare (1/3)' && disabled, `trayHidden=${trayHiddenWhileOpen}; 3→${columns}→${one}; after close: ${trayAfter} disabled=${disabled}`);
  });
  await guarded(vp, 'states', 'comparison error state', async () => {
    await page.route('**/api/malls/compare**', route => route.abort());
    await add.first().evaluate(button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await add.first().click();
    const alert = page.locator('[aria-labelledby="compare-title"] [role="alert"]');
    await alert.waitFor({ timeout: 10000 });
    await shot(page, 'desktop-10-compare-error');
    record(vp, 'states', 'comparison error state', true, (await alert.textContent()).trim());
    await page.unroute('**/api/malls/compare**');
    await page.keyboard.press('Escape');
    await page.locator('.compare-tray .text-link', { hasText: 'Clear' }).click();
  });

  // ---------- User Guide focus ----------
  await guarded(vp, 'focus', 'User Guide modal focus behaviour', async () => {
    const trigger = page.locator('button[aria-label="User Guide"]');
    await trigger.focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('.user-guide-panel', { timeout: 5000 });
    const open = await focusInfo(page);
    record(vp, 'focus', 'User Guide opens from the keyboard and focuses its close button', open.label === 'Close user guide', `focused: ${open.label}`);
    const escaped = await tabStaysInDialog(page);
    record(vp, 'focus', 'Tab stays inside the User Guide modal', escaped.length === 0, escaped.length ? `focus left dialog at presses ${escaped.slice(0, 4).join(', ')}` : '25 Tab presses stayed inside');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    const closed = (await page.locator('.user-guide-panel').count()) === 0;
    const after = await focusInfo(page);
    record(vp, 'focus', 'Escape closes the User Guide', closed);
    record(vp, 'focus', 'focus returns to the User Guide trigger', after.label === 'User Guide', `focused after close: ${after.label}`);
  });

  // ---------- Keyboard navigation ----------
  await guarded(vp, 'keyboard', 'Tab order and visible focus', async () => {
    await page.reload();
    await ready(page);
    const seen = [];
    for (let i = 0; i < 14; i += 1) {
      await page.keyboard.press('Tab');
      seen.push(await focusInfo(page));
    }
    const missing = seen.filter((s) => !s.indicator);
    record(vp, 'keyboard', 'first 14 Tab stops reach interactive controls', seen.every((s) => s.label !== '(body)'), seen.map((s) => s.label).join(' → '));
    record(vp, 'keyboard', 'every Tab stop shows a visible focus indicator', missing.length === 0,
      missing.length
        ? `no indicator on: ${missing.map((m) => m.label).join(', ')}`
        : Object.entries(seen.reduce((acc, s) => ({ ...acc, [s.via]: (acc[s.via] || 0) + 1 }), {})).map(([via, n]) => `${via}: ${n}`).join(', '));
  });
  await guarded(vp, 'keyboard', 'card expand and mall detail from the keyboard', async () => {
    const more = page.locator('.card-more').first();
    await more.focus();
    await page.keyboard.press('Enter');
    const expanded = await more.getAttribute('aria-expanded');
    const view = page.locator('.mall-grid article').first().locator('.view-button');
    await view.focus();
    await page.keyboard.press('Enter');
    const dialog = page.locator('[aria-labelledby="mall-dialog-title"]');
    await dialog.waitFor({ timeout: 8000 });
    const focus = await focusInfo(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const closed = (await dialog.count()) === 0;
    const after = await focusInfo(page);
    record(vp, 'keyboard', 'Enter expands a card', expanded === 'true');
    record(vp, 'keyboard', 'Enter opens the mall detail dialog with focus inside it', focus.inDialog, `focused on open: ${focus.label}`);
    record(vp, 'keyboard', 'Escape closes the mall detail dialog', closed);
    record(vp, 'keyboard', 'focus returns to "View Details" after closing', after.label.startsWith('View Details'), `focused after close: ${after.label}`);
  });

  // ---------- Stacked dialogs: trip conflict over mall details ----------
  await guarded(vp, 'focus', 'stacked trip-conflict dialog', async () => {
    await cancelActiveTrip(session);
    await page.reload();
    await ready(page);
    const cards = page.locator('.mall-grid article');
    const firstName = (await cards.nth(0).locator('h3').textContent()).trim();
    const secondName = (await cards.nth(1).locator('h3').textContent()).trim();
    const ids = await mallIdsByName();
    const planned = await authed(session, 'POST', '/trips', { mallId: ids.get(firstName) });
    if (planned.status !== 201 && planned.status !== 200) throw new Error(`could not plan first trip (${planned.status})`);
    await page.reload();
    await ready(page);
    const target = page.locator('.mall-grid article', { has: page.locator('h3', { hasText: secondName }) }).first();
    await target.locator('.card-more').click();
    await target.locator('.view-button').click();
    const detail = page.locator('[aria-labelledby="mall-dialog-title"]');
    await detail.waitFor({ timeout: 8000 });
    await page.waitForTimeout(300);
    await detail.locator('button', { hasText: 'Plan this trip' }).click();
    const conflict = page.locator('[aria-labelledby="trip-conflict-title"]');
    await conflict.waitFor({ timeout: 8000 });
    const inConflict = () => page.evaluate(() => Boolean(document.activeElement?.closest('[aria-labelledby="trip-conflict-title"]')));
    const openedWithFocus = await inConflict();
    const opened = await focusInfo(page);
    const escaped = [];
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab');
      if (!(await inConflict())) escaped.push(i + 1);
    }
    await shot(page, 'desktop-13-trip-conflict');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const conflictClosed = (await conflict.count()) === 0;
    const detailOpen = (await detail.count()) === 1;
    const after = await focusInfo(page);
    record(vp, 'focus', 'trip-conflict dialog takes focus when it opens over mall details', openedWithFocus, `focused: ${opened.label}`);
    record(vp, 'focus', 'Tab stays inside the topmost (trip-conflict) dialog', escaped.length === 0, escaped.length ? `left at presses ${escaped.join(', ')}` : '12 Tab presses stayed inside');
    record(vp, 'focus', 'Escape closes only the topmost dialog', conflictClosed && detailOpen, `conflict closed=${conflictClosed}; mall details still open=${detailOpen}`);
    record(vp, 'focus', 'focus returns to "Plan this trip" in mall details', after.label.startsWith('Plan this trip'), `focused after close: ${after.label}`);
    await page.keyboard.press('Escape');
    await cancelActiveTrip(session);
  });

  // ---------- Popular Parking section ----------
  await guarded(vp, 'popular', 'Popular Parking section', async () => {
    const section = page.locator('#popular-parking');
    const present = (await section.count()) > 0;
    record(vp, 'popular', 'Popular Parking section', null, present ? (await section.innerText()).replace(/\s+/g, ' ').slice(0, 200) : 'section hidden (no eligible real-activity malls)');
  });
  await context.close();

  // ---------- Loading state ----------
  ({ context, page } = await newPage(browser, vp, session));
  await guarded(vp, 'states', 'loading state while the API is slow', async () => {
    await page.route(API + '/malls**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.continue().catch(() => {});
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    const text = await page.evaluate(() => document.body.innerText);
    const loading = ['Updating crowding-risk estimates', 'Loading', 'Finding'].filter((t) => text.includes(t));
    const cards = await page.locator('.mall-grid article').count();
    await shot(page, 'desktop-11-loading');
    record(vp, 'states', 'loading state while the API is slow', loading.length > 0, loading.length ? `visible: ${loading.join(', ')}` : 'no loading text visible after 1.2 s');
    record(vp, 'states', 'no placeholder crowding scores while loading', cards === 0, `${cards} mall cards rendered before the API answered`);
  });
  await context.close();

  // ---------- Use my location: granted and denied ----------
  ({ context, page } = await newPage(browser, vp, session, {
    permissions: ['geolocation'],
    geolocation: { latitude: 3.0733, longitude: 101.6078 }
  }));
  await guarded(vp, 'location', 'Use my location (permission granted)', async () => {
    await ready(page);
    await page.locator('button', { hasText: 'Use my location' }).click();
    const note = page.locator('.location-note');
    await page.waitForFunction(() => {
      const text = document.querySelector('.location-note')?.textContent || '';
      const list = document.querySelector('.parking-map-list')?.innerText || '';
      return text && !text.includes('Getting your location') && !list.includes('Finding nearby parking');
    }, null, { timeout: 25000 });
    const message = (await note.textContent()).trim();
    const entries = await page.locator('.map-choice').count();
    await page.locator('#parking-map').scrollIntoViewIfNeeded();
    await shot(page, 'desktop-14-geolocation-granted');
    record(vp, 'location', 'Use my location (permission granted)', message === 'Using your current location.' && entries > 0, `${message}; ${entries} nearby entries (Sunway Pyramid coordinates)`);
  });
  await context.close();
  ({ context, page } = await newPage(browser, vp, session));
  await guarded(vp, 'location', 'Use my location (permission denied)', async () => {
    await ready(page);
    await page.locator('button', { hasText: 'Use my location' }).click();
    await page.waitForFunction(() => {
      const text = document.querySelector('.location-note')?.textContent || '';
      return text && !text.includes('Getting your location');
    }, null, { timeout: 15000 });
    const message = (await page.locator('.location-note').textContent()).trim();
    const fabricated = await page.locator('.map-choice').count();
    record(vp, 'location', 'Use my location (permission denied)', /denied/i.test(message) && fabricated === 0, `${message}; nearby entries ${fabricated}`);
  });
  await context.close();

  // ---------- Signed-out sign-in dialog ----------
  ({ context, page } = await newPage(browser, vp, null));
  await guarded(vp, 'focus', 'sign-in dialog focus behaviour', async () => {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    const signIn = page.locator('.hero-actions .primary-action');
    await signIn.waitFor({ timeout: 10000 });
    await signIn.focus();
    await page.keyboard.press('Enter');
    const dialog = page.locator('[aria-labelledby="auth-dialog-title"]');
    await dialog.waitFor({ timeout: 5000 });
    const opened = await focusInfo(page);
    const escaped = await tabStaysInDialog(page, 15);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    const closed = (await dialog.count()) === 0;
    const after = await focusInfo(page);
    record(vp, 'focus', 'sign-in dialog moves focus inside on open', opened.inDialog, `focused: ${opened.label}`);
    record(vp, 'focus', 'Tab stays inside the sign-in dialog', escaped.length === 0, escaped.length ? `left at presses ${escaped.slice(0, 4).join(', ')}` : '15 Tab presses stayed inside');
    record(vp, 'focus', 'Escape closes the sign-in dialog and focus returns to "Sign in"', closed && after.label.startsWith('Sign in'), `closed=${closed}; focused after close: ${after.label}`);
  });
  await context.close();

  // ---------- Backend unreachable ----------
  ({ context, page } = await newPage(browser, vp, session));
  await guarded(vp, 'states', 'error state when the backend is unreachable', async () => {
    await page.route(API + '/**', (route) => route.abort());
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);
    const messages = await page.$$eval('[role="alert"], .empty-state, .form-error, .notice', (els) => els.map((e) => e.textContent.trim()).filter(Boolean));
    const cards = await page.locator('.mall-grid article').count();
    const headline = (await page.locator('.recommendation-strip h2').textContent().catch(() => '')).trim();
    await page.locator('#explore').scrollIntoViewIfNeeded();
    await shot(page, 'desktop-12-backend-unreachable');
    record(vp, 'states', 'error state when the backend is unreachable', messages.some((m) => m.includes('Cannot reach the server')), messages.slice(0, 4).join(' | ') || 'no error message rendered');
    record(vp, 'states', 'no fabricated crowding scores or recommendation when offline', cards === 0 && !headline.includes('is the better choice'),
      `${cards} mall cards; recommendation headline: "${headline}"`);
  });
  await context.close();
}

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(REDESIGN_OUT, { recursive: true });
const session = await login();
const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' }), headless: true });
const startedAt = new Date().toISOString();
try {
  await functionalPass(browser, session);
  for (const name of Object.keys(VIEWPORTS)) await layoutPass(browser, name, session);
} finally {
  const version = browser.version();
  await browser.close();
  const summary = {
    startedAt,
    finishedAt: new Date().toISOString(),
    browser: `Google Chrome ${version} (headless, playwright-core)`,
    baseUrl: BASE,
    apiUrl: API,
    database: process.env.E2E_DB_NOTE || 'not recorded',
    viewports: VIEWPORTS,
    totals: {
      pass: results.filter((r) => r.result === 'PASS').length,
      fail: results.filter((r) => r.result === 'FAIL').length,
      observed: results.filter((r) => r.result === 'OBSERVED').length
    },
    results,
    screenshots: shots
  };
  fs.writeFileSync(path.join(OUT, 'browser-e2e-results.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`\n${summary.totals.pass} pass, ${summary.totals.fail} fail, ${summary.totals.observed} observed`);
  if (summary.totals.fail) process.exitCode = 1;
}
