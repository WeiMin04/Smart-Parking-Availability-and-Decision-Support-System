// Browser checks for the administrator console, the rate-administration workflow, session
// revocation and the emailed reset link. Run only against the disposable database prepared by
// `cd backend && node scripts/prepare-e2e-db.js` (accounts are read from e2e/.e2e-accounts.json).
// Writes docs/evidence/browser/admin-e2e-results.json and screenshots.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { axeScan, describeViolations } from './axe.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../docs/evidence/browser');
const BASE = process.env.E2E_BASE_URL || 'http://localhost:5173';
const API = process.env.E2E_API_URL || 'http://localhost:4000/api';
const accountsFile = path.join(here, '.e2e-accounts.json');
if (!fs.existsSync(accountsFile)) {
  console.error('Run `cd backend && node scripts/prepare-e2e-db.js` first (creates the disposable database and test accounts).');
  process.exit(2);
}
const accounts = JSON.parse(fs.readFileSync(accountsFile, 'utf8'));
if (!/^parkwise_e2e/.test(accounts.database || '')) {
  console.error(`Refusing to run: accounts file targets ${accounts.database}, not a parkwise_e2e database.`);
  process.exit(2);
}

const results = [];
const shots = [];
function record(area, check, pass, detail = '') {
  results.push({ area, check, result: pass === true ? 'PASS' : pass === false ? 'FAIL' : 'OBSERVED', detail });
  console.log(`${pass === true ? 'PASS' : pass === false ? 'FAIL' : 'INFO'} ${area}: ${check}${detail ? ` — ${detail}` : ''}`);
}
async function guarded(area, check, fn) {
  try { await fn(); } catch (error) { record(area, check, false, `error: ${String(error.message || error).split('\n')[0]}`); }
}
async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  shots.push(path.relative(path.resolve(here, '..'), file));
}
async function api(method, url, token, body) {
  const response = await fetch(`${API}${url}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}
async function uiLogin(page, { email, password }) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.locator('.hero-actions .primary-action').click();
  await page.locator('#auth-email').fill(email);
  await page.locator('#auth-password').fill(password);
  await page.locator('.auth-form button[type="submit"]').click();
}

const ADMIN_PAGES = ['Dashboard', 'Demand', 'Interactions', 'Trips', 'Malls', 'Parking', 'Rates', 'Events', 'Users', 'Profile'];
const axeSummary = [];

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const startedAt = new Date().toISOString();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  await guarded('admin', 'administrator signs in through the UI and lands on the console', async () => {
    await uiLogin(page, accounts.admin);
    await page.waitForSelector('nav[aria-label="Administrator"]', { timeout: 15000 });
    record('admin', 'administrator signs in through the UI and lands on the console', true, (await page.locator('.admin-heading h2').first().textContent()).trim());
  });

  for (const label of ADMIN_PAGES) {
    await guarded('admin', `${label} page renders without errors`, async () => {
      await page.locator('nav[aria-label="Administrator"] button', { hasText: new RegExp(`^${label}$`) }).click();
      await page.waitForSelector('.admin-heading h2', { timeout: 10000 });
      await page.waitForFunction(() => !/Loading/.test(document.querySelector('.admin-main')?.innerText || ''), null, { timeout: 15000 }).catch(() => {});
      const alerts = (await page.locator('.admin-main [role="alert"]').allTextContents()).filter(Boolean);
      const heading = (await page.locator('.admin-heading h2').first().textContent()).trim();
      await shot(page, `admin-${label.toLowerCase()}`);
      record('admin', `${label} page renders without errors`, alerts.length === 0, alerts.length ? alerts.join(' | ') : heading);
      const scan = await axeScan(page);
      axeSummary.push({ page: `admin/${label}`, violations: scan.violations, incomplete: scan.incomplete.length });
      record('a11y', `axe (WCAG 2.x A/AA) on admin ${label}`, scan.violations.length === 0, scan.violations.length ? describeViolations(scan.violations) : `0 violations (axe ${scan.version})`);
    });
  }

  const adminToken = (await api('POST', '/auth/login', null, accounts.admin)).body.token;
  const driverToken = (await api('POST', '/auth/login', null, accounts.driver)).body.token;

  await guarded('rates', 'coverage cards match the coverage API', async () => {
    await page.locator('nav[aria-label="Administrator"] button', { hasText: /^Rates$/ }).click();
    await page.waitForSelector('[aria-label="Rate coverage"]', { timeout: 10000 });
    const coverage = (await api('GET', '/parking-rates/coverage', adminToken)).body;
    const ui = await page.$$eval('[aria-label="Rate coverage"] article', (cards) => Object.fromEntries(cards.map((c) => [c.querySelector('small').textContent, c.querySelector('b').textContent])));
    const pairs = [['Active car parks', coverage.totalActiveCarParks], ['With structured rates', coverage.carParksWithStructuredRates], ['Needs review', coverage.needsReview], ['Manually curated', coverage.manuallyCurated], ['Official source verified', coverage.officialSourceVerified]];
    const mismatched = pairs.filter(([label, value]) => ui[label] !== String(value));
    record('rates', 'coverage cards match the coverage API', mismatched.length === 0, pairs.map(([label, value]) => `${label}: UI ${ui[label]} / API ${value}`).join('; '));
  });

  await guarded('rates', 'Suria KLCC rate is shown as Needs review with the discrepancy note', async () => {
    const row = page.locator('tr', { hasText: 'Suria KLCC' });
    const text = (await row.innerText()).replace(/\s+/g, ' ');
    record('rates', 'Suria KLCC rate is shown as Needs review with the discrepancy note', text.includes('Needs review') && text.includes('RM9'), text.slice(0, 220));
  });

  let createdFacility = null;
  await guarded('rates', 'server-side step validation is shown in the form', async () => {
    const facilities = (await api('GET', '/admin/parking', adminToken)).body.parking || [];
    const rated = new Set(((await api('GET', '/parking-rates/admin', adminToken)).body.rates || []).map((r) => r.parkingFacilityId));
    createdFacility = facilities.find((f) => !rated.has(f.id));
    await page.locator('button', { hasText: 'Add rate' }).click();
    const form = page.locator('form[aria-labelledby="rate-form-title"]');
    await form.waitFor();
    await form.locator('label', { hasText: 'Facility' }).locator('select').selectOption(String(createdFacility.id));
    await form.locator('label', { hasText: 'Rate type' }).locator('select').selectOption('progressive');
    await form.locator('button', { hasText: 'Add step' }).click();
    await form.locator('button', { hasText: 'Add step' }).click();
    const rows = form.locator('.admin-step-row');
    await rows.nth(0).locator('label', { hasText: 'To hour' }).locator('input').fill('2');
    await rows.nth(0).locator('label', { hasText: 'Amount' }).locator('input').fill('3');
    await rows.nth(1).locator('label', { hasText: 'From hour' }).locator('input').fill('3');
    await rows.nth(1).locator('label', { hasText: 'Amount' }).locator('input').fill('1');
    await form.locator('button[type="submit"]').click();
    const error = form.locator('[role="alert"]');
    await error.waitFor({ timeout: 5000 });
    await shot(page, 'admin-rates-validation-error');
    record('rates', 'server-side step validation is shown in the form', /no gaps/.test(await error.textContent()), (await error.textContent()).trim());

    await rows.nth(1).locator('label', { hasText: 'From hour' }).locator('input').fill('2');
    await form.locator('button[type="submit"]').click();
    await page.locator('.notice[role="status"]', { hasText: 'Parking rate added' }).waitFor({ timeout: 5000 });
    const row = page.locator('tr', { hasText: createdFacility.name }).filter({ hasText: 'Manually curated' });
    await row.first().waitFor({ timeout: 5000 }).catch(() => {});
    record('rates', 'a valid progressive rate is saved and listed as Manually curated', (await row.count()) >= 1, (await row.first().innerText()).replace(/\s+/g, ' ').slice(0, 200));
  });

  await guarded('rates', 'confirming a rate requires evidence; downgrade needs explicit consent', async () => {
    const row = page.locator('tr', { hasText: createdFacility.name }).first();
    await row.locator('button', { hasText: 'Edit' }).click();
    const form = page.locator('form[aria-labelledby="rate-form-title"]');
    await form.locator('label', { hasText: 'Verification status' }).locator('select').selectOption('operator_confirmed');
    await form.locator('button[type="submit"]').click();
    const error = form.locator('[role="alert"]');
    await error.waitFor({ timeout: 5000 });
    const noEvidence = (await error.textContent()).trim();
    await form.locator('label', { hasText: 'Source reference' }).locator('input').fill('E2E operator letter ref 001');
    await form.locator('label', { hasText: 'Last verified' }).locator('input').fill('2026-12-01');
    await form.locator('button[type="submit"]').click();
    await page.locator('.notice[role="status"]', { hasText: 'Parking rate updated' }).waitFor({ timeout: 5000 });
    const confirmed = await page.locator('tr', { hasText: createdFacility.name }).filter({ hasText: 'Operator confirmed' }).first()
      .waitFor({ timeout: 5000 }).then(() => true, () => false);
    await page.locator('tr', { hasText: createdFacility.name }).first().locator('button', { hasText: 'Edit' }).click();
    await form.locator('label', { hasText: 'Verification status' }).locator('select').selectOption('user_reported');
    await form.locator('button[type="submit"]').click();
    await error.waitFor({ timeout: 5000 });
    const downgrade = (await error.textContent()).trim();
    await form.locator('button', { hasText: 'Cancel' }).click();
    record('rates', 'confirming a rate requires evidence; downgrade needs explicit consent',
      /reference/.test(noEvidence) && confirmed && /downgrade/.test(downgrade), `without evidence: "${noEvidence}"; confirmed=${confirmed}; downgrade: "${downgrade}"`);
  });

  await guarded('rates', 'deactivating a rate keeps it listed as inactive', async () => {
    const row = page.locator('tr', { hasText: createdFacility.name }).first();
    await row.locator('button', { hasText: 'Deactivate' }).click();
    await page.locator('.notice[role="status"]', { hasText: 'deactivated' }).waitFor({ timeout: 5000 });
    const target = page.locator('tr', { hasText: createdFacility.name }).first();
    await target.locator('button', { hasText: 'Deactivate' }).waitFor({ state: 'detached', timeout: 5000 });
    const text = (await target.innerText()).replace(/\s+/g, ' ');
    record('rates', 'deactivating a rate keeps it listed as inactive', / no( |$)/.test(text), text.slice(0, 160));
  });

  await guarded('authz', 'a driver token cannot use the rate administration API', async () => {
    const responses = await Promise.all([
      api('GET', '/parking-rates/admin', driverToken),
      api('POST', '/parking-rates', driverToken, { parkingFacilityId: 1, sourceId: 1 }),
      api('GET', '/admin/summary', driverToken)
    ]);
    record('authz', 'a driver token cannot use the rate administration API', responses.every((r) => r.status === 403), responses.map((r) => r.status).join(', '));
  });
  await context.close();

  await guarded('session', 'a session revoked elsewhere is signed out in the open tab', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const tab = await ctx.newPage();
    await uiLogin(tab, accounts.driver);
    await tab.waitForSelector('.notice[role="status"]', { timeout: 10000 });
    const other = (await api('POST', '/auth/login', null, accounts.driver)).body.token;
    const revoke = await api('POST', '/auth/logout-all', other);
    await tab.reload({ waitUntil: 'domcontentloaded' });
    const notice = tab.locator('.notice[role="status"]', { hasText: 'session has ended' });
    await notice.waitFor({ timeout: 15000 });
    const signedOut = await tab.evaluate(() => !JSON.parse(localStorage.getItem('parkwise-session') || '{}').token);
    await shot(tab, 'session-revoked-notice');
    record('session', 'a session revoked elsewhere is signed out in the open tab', revoke.status === 200 && signedOut, (await notice.textContent()).trim());
    await ctx.close();
  });

  await guarded('session', 'Profile → "Sign out of all devices" signs out this tab and invalidates other tokens', async () => {
    const other = (await api('POST', '/auth/login', null, accounts.driver)).body.token;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const tab = await ctx.newPage();
    await uiLogin(tab, accounts.driver);
    await tab.locator('.profile-button').click();
    await tab.locator('.account-dropdown button', { hasText: 'Profile and settings' }).click();
    await tab.locator('button', { hasText: 'Sign out of all devices' }).click();
    const notice = tab.locator('.notice[role="status"]', { hasText: 'signed out of Parkwise on all devices' });
    await notice.waitFor({ timeout: 10000 });
    const signedOut = await tab.evaluate(() => !JSON.parse(localStorage.getItem('parkwise-session') || '{}').token);
    const otherStatus = (await api('GET', '/auth/me', other)).status;
    record('session', 'Profile → "Sign out of all devices" signs out this tab and invalidates other tokens', signedOut && otherStatus === 401, `tab signed out=${signedOut}; other device token → ${otherStatus}`);
    await ctx.close();
  });

  await guarded('reset', 'an emailed #reset= link opens the reset form with the code filled in and removes it from the URL', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const tab = await ctx.newPage();
    const fake = 'a'.repeat(64);
    await tab.goto(`${BASE}/#reset=${fake}`, { waitUntil: 'domcontentloaded' });
    const dialog = tab.locator('[aria-labelledby="auth-dialog-title"]');
    await dialog.waitFor({ timeout: 10000 });
    const value = await tab.locator('#auth-reset-token').inputValue();
    const url = tab.url();
    await tab.locator('#auth-password').fill('Whatever123!');
    await tab.locator('#auth-confirm').fill('Whatever123!');
    await tab.locator('.auth-form button[type="submit"]').click();
    const error = (await tab.locator('.auth-form [role="alert"], .auth-error').first().textContent({ timeout: 5000 })).trim();
    await shot(tab, 'reset-link-dialog');
    const scan = await axeScan(tab, { include: '[aria-labelledby="auth-dialog-title"]' });
    axeSummary.push({ page: 'dialog/reset-password', violations: scan.violations, incomplete: scan.incomplete.length });
    record('a11y', 'axe on the reset-password dialog', scan.violations.length === 0, scan.violations.length ? describeViolations(scan.violations) : '0 violations');
    record('reset', 'an emailed #reset= link opens the reset form with the code filled in and removes it from the URL',
      value === fake && !url.includes('#reset') && /invalid or has expired/.test(error), `prefilled=${value === fake}; url=${url}; unknown token → "${error}"`);
    await ctx.close();
  });
} finally {
  const version = browser.version();
  await browser.close();
  const summary = {
    startedAt,
    finishedAt: new Date().toISOString(),
    browser: `Google Chrome ${version} (headless, playwright-core)`,
    baseUrl: BASE,
    apiUrl: API,
    database: accounts.database,
    totals: {
      pass: results.filter((r) => r.result === 'PASS').length,
      fail: results.filter((r) => r.result === 'FAIL').length,
      observed: results.filter((r) => r.result === 'OBSERVED').length
    },
    results,
    axe: axeSummary,
    screenshots: shots
  };
  fs.writeFileSync(path.join(OUT, 'admin-e2e-results.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`\n${summary.totals.pass} pass, ${summary.totals.fail} fail, ${summary.totals.observed} observed`);
  if (summary.totals.fail) process.exitCode = 1;
}
