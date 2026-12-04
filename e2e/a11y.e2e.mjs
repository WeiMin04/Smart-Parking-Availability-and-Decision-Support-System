// Automated accessibility checks (axe-core, WCAG 2.x A/AA tags) for driver pages and dialogs at
// desktop and mobile widths. Automated checks find only part of WCAG; the manual screen-reader
// checklist is in docs/testing/VoiceOver_Manual_Checklist.md.
// Requires the disposable database from `cd backend && node scripts/prepare-e2e-db.js`.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { axeScan, describeViolations } from './axe.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../docs/evidence/browser');
const BASE = process.env.E2E_BASE_URL || 'http://localhost:5173';
const API = process.env.E2E_API_URL || 'http://localhost:4000/api';
const accounts = JSON.parse(fs.readFileSync(path.join(here, '.e2e-accounts.json'), 'utf8'));
if (!/^parkwise_e2e/.test(accounts.database || '')) {
  console.error(`Refusing to run against ${accounts.database}.`);
  process.exit(2);
}

const VIEWPORTS = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } };
const results = [];
const scans = [];

function record(viewport, target, check, pass, detail = '') {
  results.push({ viewport, target, check, result: pass === true ? 'PASS' : pass === false ? 'FAIL' : 'OBSERVED', detail });
  console.log(`${pass === true ? 'PASS' : pass === false ? 'FAIL' : 'INFO'} [${viewport}] ${target}: ${check}${detail ? ` — ${detail}` : ''}`);
}

async function scan(page, viewport, target, include = null) {
  try {
    await page.waitForTimeout(450);
    const out = await axeScan(page, { include });
    scans.push({ viewport, target, violations: out.violations, incomplete: out.incomplete });
    record(viewport, target, 'axe WCAG 2.x A/AA', out.violations.length === 0, out.violations.length ? describeViolations(out.violations) : `0 violations (${out.incomplete.length} need manual review)`);
  } catch (error) {
    record(viewport, target, 'axe WCAG 2.x A/AA', false, `error: ${String(error.message).split('\n')[0]}`);
  }
}

async function attempt(viewport, target, fn) {
  try { await fn(); } catch (error) { record(viewport, target, 'reachable for scanning', false, `error: ${String(error.message).split('\n')[0]}`); }
}

async function session() {
  const response = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(accounts.driver) });
  const data = await response.json();
  return { token: data.token, user: data.user };
}

async function context(browser, name, signedIn) {
  const ctx = await browser.newContext({ viewport: { width: VIEWPORTS[name].width, height: VIEWPORTS[name].height }, ...VIEWPORTS[name] });
  if (signedIn) await ctx.addInitScript((value) => localStorage.setItem('parkwise-session', value), JSON.stringify(signedIn));
  return ctx;
}

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const startedAt = new Date().toISOString();
try {
  const driver = await session();
  for (const name of Object.keys(VIEWPORTS)) {
    let ctx = await context(browser, name, null);
    let page = await ctx.newPage();
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await scan(page, name, 'signed-out landing page');
    for (const [mode, opener] of [['sign-in dialog', '.hero-actions .primary-action'], ['create-account dialog', '.hero-actions .ghost-action']]) {
      await attempt(name, mode, async () => {
        await page.locator(opener).click();
        await page.waitForSelector('[aria-labelledby="auth-dialog-title"]');
        await scan(page, name, mode, '[aria-labelledby="auth-dialog-title"]');
        await page.keyboard.press('Escape');
      });
    }
    await attempt(name, 'forgot-password dialog', async () => {
      await page.locator('.hero-actions .primary-action').click();
      await page.locator('.forgot-link').click();
      await scan(page, name, 'forgot-password dialog', '[aria-labelledby="auth-dialog-title"]');
      await page.keyboard.press('Escape');
    });
    await ctx.close();

    ctx = await context(browser, name, driver);
    page = await ctx.newPage();
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.mall-grid h3', { timeout: 20000 });
    await page.waitForTimeout(800);
    await scan(page, name, 'signed-in home (directory, map, recommendations)');

    await attempt(name, 'mall detail dialog', async () => {
      const card = page.locator('.mall-grid article').first();
      await card.locator('.card-more').click();
      await scan(page, name, 'mall directory with an expanded card', '.mall-grid');
      await card.locator('.view-button').click();
      await page.waitForSelector('[aria-labelledby="mall-dialog-title"]');
      await scan(page, name, 'mall detail dialog', '[aria-labelledby="mall-dialog-title"]');
      await page.keyboard.press('Escape');
    });
    await attempt(name, 'compare dialog', async () => {
      const add = page.locator('button[aria-label^="Add "][aria-label$=" to comparison"]');
      await add.nth(0).click();
      await add.nth(0).click();
      await page.locator('.compare-tray-actions button.secondary-action').click();
      await page.waitForSelector('[aria-labelledby="compare-title"]');
      await page.waitForFunction(() => !document.body.innerText.includes('Loading comparison'));
      await scan(page, name, 'compare dialog', '[aria-labelledby="compare-title"]');
      await page.keyboard.press('Escape');
      await page.locator('.compare-tray .text-link', { hasText: 'Clear' }).click();
    });
    await attempt(name, 'user guide dialog', async () => {
      const trigger = page.locator('button[aria-label="User Guide"]');
      if (!(await trigger.isVisible())) { record(name, 'user guide dialog', 'trigger visible', null, 'not visible at this width'); return; }
      await trigger.click();
      await page.waitForSelector('.user-guide-panel');
      await scan(page, name, 'user guide dialog', '.user-guide-panel');
      await page.keyboard.press('Escape');
    });
    await attempt(name, 'trip-conflict dialog', async () => {
      const malls = await (await fetch(`${API}/malls`)).json();
      const list = Array.isArray(malls) ? malls : malls.malls || [];
      const headers = { 'content-type': 'application/json', authorization: `Bearer ${driver.token}` };
      const active = await (await fetch(`${API}/trips/active`, { headers })).json();
      if (active?.trip?.id) await fetch(`${API}/trips/${active.trip.id}/cancel`, { method: 'POST', headers });
      const cards = page.locator('.mall-grid article');
      const firstName = (await cards.nth(0).locator('h3').textContent()).trim();
      const secondName = (await cards.nth(1).locator('h3').textContent()).trim();
      await fetch(`${API}/trips`, { method: 'POST', headers, body: JSON.stringify({ mallId: list.find((m) => m.name === firstName).id }) });
      await page.reload();
      await page.waitForSelector('.mall-grid h3');
      const target = page.locator('.mall-grid article', { has: page.locator('h3', { hasText: secondName }) }).first();
      await target.locator('.card-more').click();
      await target.locator('.view-button').click();
      await page.waitForSelector('[aria-labelledby="mall-dialog-title"]');
      await page.locator('[aria-labelledby="mall-dialog-title"] button', { hasText: 'Plan this trip' }).click();
      await page.waitForSelector('[aria-labelledby="trip-conflict-title"]');
      await scan(page, name, 'trip-conflict dialog', '[aria-labelledby="trip-conflict-title"]');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      const again = await (await fetch(`${API}/trips/active`, { headers })).json();
      if (again?.trip?.id) await fetch(`${API}/trips/${again.trip.id}/cancel`, { method: 'POST', headers });
    });
    await attempt(name, 'account menu', async () => {
      await page.locator('.profile-button').click();
      await scan(page, name, 'account menu (open)');
      await page.locator('.profile-button').click();
    });
    for (const label of ['Profile and settings', 'Saved malls', 'Trip history', 'Alerts']) {
      await attempt(name, `${label} page`, async () => {
        await page.locator('.profile-button').click();
        await page.locator('.account-dropdown button', { hasText: label }).click();
        await page.waitForTimeout(1600);
        await scan(page, name, `${label} page`);
      });
    }
    await ctx.close();
  }
} finally {
  const version = browser.version();
  await browser.close();
  const summary = {
    startedAt,
    finishedAt: new Date().toISOString(),
    browser: `Google Chrome ${version} (headless, playwright-core)`,
    database: accounts.database,
    standard: 'axe-core rules tagged wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa',
    limitation: 'Automated rules cover only part of WCAG. Screen-reader, cognitive and many keyboard criteria need the manual checklist.',
    totals: {
      pass: results.filter((r) => r.result === 'PASS').length,
      fail: results.filter((r) => r.result === 'FAIL').length,
      observed: results.filter((r) => r.result === 'OBSERVED').length
    },
    results,
    scans
  };
  fs.writeFileSync(path.join(OUT, 'a11y-results.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`\n${summary.totals.pass} pass, ${summary.totals.fail} fail, ${summary.totals.observed} observed`);
  if (summary.totals.fail) process.exitCode = 1;
}
