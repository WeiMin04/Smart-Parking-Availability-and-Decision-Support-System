/**
 * Calls the API against a disposable database (parkwise_itest_openapi) and validates every
 * response body against the schema documented in backend/openapi/spec.js for that status.
 * Google-backed operations (/places/route, /places/nearby) are not called.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { spec } from '../openapi/spec.js';
import { validate, responseSchema } from '../openapi/validate.js';

const TEST_DB = 'parkwise_itest_openapi';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
dotenv.config({ path: path.resolve(here, '../.env') });
process.env.TEST_DB_NAME = TEST_DB;
for (const key of ['SMTP_HOST', 'SMTP_FROM', 'APP_BASE_URL', 'DEMO_MODE']) delete process.env[key];

const adminConfig = {
  host: process.env.DB_HOST === 'localhost' ? '127.0.0.1' : process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  serverPublicKey: process.env.DB_SERVER_PUBLIC_KEY,
  password: process.env.DB_PASSWORD,
  multipleStatements: true
};
const NOT_CALLED = new Set(['POST /places/route', 'POST /places/nearby']);

let server;
let baseUrl;
let db;
const tokens = {};
const ids = {};
const covered = new Set();

function sqlFile(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8')
    .split('\n').filter((line) => !/^\s*(USE\s|CREATE DATABASE|-- Active:)/i.test(line)).join('\n');
}

async function call(method, template, { params = {}, query = '', token, body, expect } = {}) {
  const url = template.replace(/\{(\w+)\}/g, (_, name) => params[name]);
  const response = await fetch(`${baseUrl}/api${url}${query}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  const json = text ? JSON.parse(text) : null;
  if (expect != null) assert.equal(response.status, expect, `${method} ${url} returned ${response.status}: ${text.slice(0, 200)}`);
  const schema = responseSchema(spec, method, template, response.status);
  if (schema) {
    const errors = validate(spec, schema, json);
    assert.deepEqual(errors, [], `${method} ${template} ${response.status} does not match the documented schema`);
  } else {
    assert.equal(text, '', `${method} ${template} ${response.status} documents no body but returned one`);
  }
  covered.add(`${method} ${template}`);
  return json;
}

before(async () => {
  const admin = await mysql.createConnection(adminConfig);
  await admin.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
  await admin.query(`CREATE DATABASE \`${TEST_DB}\``);
  await admin.changeUser({ database: TEST_DB });
  await admin.query(sqlFile('database/schema/001_initial.sql'));
  await admin.query(sqlFile('database/seed/001_malls.sql'));
  await admin.end();

  ({ db } = await import('../src/config/db.js'));
  await (await import('../src/config/ensureSchema.js')).runBootstrap();
  const { signSessionToken } = await import('../src/middleware/auth.js');
  const bcrypt = (await import('bcryptjs')).default;
  const hash = await bcrypt.hash('Password123!', 4);
  for (const [key, role] of [['driver', 'driver'], ['other', 'driver'], ['third', 'driver'], ['admin', 'admin']]) {
    const [result] = await db.execute('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)', [`OpenAPI ${key}`, `${key}@openapi.test`, hash, role]);
    ids[key] = result.insertId;
    tokens[key] = signSessionToken({ id: result.insertId, role, name: `OpenAPI ${key}`, sessionVersion: 0 });
  }
  const [malls] = await db.execute("SELECT id, name FROM malls WHERE status = 'active' ORDER BY id");
  ids.malls = malls.map((m) => Number(m.id));
  ids.suria = Number(malls.find((m) => /suria/i.test(m.name))?.id);
  for (const user of ['driver', 'other', 'third']) {
    await db.execute("INSERT INTO interaction_logs (user_id, mall_id, interaction_type) VALUES (?, ?, 'view'), (?, ?, 'navigation')", [ids[user], ids.malls[0], ids[user], ids.malls[0]]);
  }

  const express = (await import('express')).default;
  const app = express();
  app.use(express.json());
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  for (const [prefix, file] of [['auth', 'auth'], ['malls', 'malls'], ['admin', 'admin'], ['notifications', 'notifications'], ['saved', 'saved'], ['trips', 'trips'], ['places', 'places'], ['parking-rates', 'parkingRates']]) {
    app.use(`/api/${prefix}`, (await import(`../src/routes/${file}.js`)).default);
  }
  app.use((error, _req, res, _next) => res.status(500).json({ message: error.message }));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server?.close(resolve));
  await db?.end();
  if (!process.env.KEEP_TEST_DB) {
    const admin = await mysql.createConnection(adminConfig);
    await admin.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
    await admin.end();
  }
});

test('system, auth and error responses match the documented schemas', async () => {
  await call('GET', '/health', { expect: 200 });
  const session = await call('POST', '/auth/register', { body: { name: 'New Driver', email: 'new@openapi.test', password: 'Password123!' }, expect: 201 });
  await call('POST', '/auth/register', { body: { name: 'New Driver', email: 'new@openapi.test', password: 'Password123!' }, expect: 409 });
  await call('POST', '/auth/login', { body: { email: 'new@openapi.test', password: 'Password123!' }, expect: 200 });
  await call('POST', '/auth/login', { body: { email: 'new@openapi.test', password: 'wrong-password' }, expect: 401 });
  await call('GET', '/auth/me', { token: session.token, expect: 200 });
  await call('GET', '/auth/me', { expect: 401 });
  const profile = await call('PATCH', '/auth/profile', { token: session.token, body: { name: 'Renamed Driver', preferLowCrowding: true }, expect: 200 });
  const forgot = await call('POST', '/auth/forgot-password', { body: { email: 'new@openapi.test' }, expect: 200 });
  assert.equal(forgot.deliveryConfigured, false);
  await call('POST', '/auth/reset-password', { body: { token: 'f'.repeat(64), newPassword: 'Another123!' }, expect: 400 });
  const changed = await call('PATCH', '/auth/password', { token: profile.token, body: { currentPassword: 'Password123!', newPassword: 'Changed123!' }, expect: 200 });
  await call('POST', '/auth/logout-all', { token: changed.token, expect: 200 });
  await call('GET', '/auth/me', { token: changed.token, expect: 401 });
});

test('mall, compare and popularity responses document PDI, cost basis and distinct users', async () => {
  const [first, second] = ids.malls;
  const list = await call('GET', '/malls', { token: tokens.driver, expect: 200 });
  assert.ok(list.every((mall) => mall.demand.isOccupancy === false));
  await call('POST', '/malls/search', { body: { query: 'a' }, expect: 200 });
  await call('GET', '/malls/for-you', { token: tokens.driver, expect: 200 });
  const popular = await call('GET', '/malls/popular', { expect: 200 });
  assert.ok(popular.items.length >= 1, 'three real users make the first mall eligible');
  assert.ok(popular.items[0].popularity.distinctUsers >= 2);
  const compare = await call('GET', '/malls/compare', { query: `?mallIds=${first},${ids.suria || second}&durationMinutes=150&arrivalAt=2026-12-17T02:00:00Z`, expect: 200 });
  const priced = compare.items.find((item) => item.estimatedCost.available);
  if (priced) assert.equal(typeof priced.estimatedCost.basis, 'string');
  if (ids.suria) {
    const suria = compare.items.find((item) => item.id === ids.suria);
    assert.equal(suria.estimatedCost.available, true);
    assert.equal(suria.structuredRate.verificationStatus, 'official_verified');
  }
  await call('GET', '/malls/compare', { query: `?mallIds=${first}`, expect: 400 });
  await call('GET', '/malls/{id}', { params: { id: first }, token: tokens.driver, expect: 200 });
  await call('GET', '/malls/{id}', { params: { id: 999999 }, expect: 404 });
  await call('POST', '/malls/{id}/interactions', { params: { id: first }, token: tokens.driver, body: { type: 'view' }, expect: 201 });
  await call('POST', '/malls/{id}/reports', { params: { id: first }, token: tokens.driver, body: { kind: 'traffic' }, expect: 201 });
  await call('GET', '/malls/{id}/recommendation', { params: { id: first }, token: tokens.driver, expect: 200 });
});

test('parking-rate public and admin responses match, including provenance and coverage', async () => {
  const [first, second] = ids.malls;
  await call('GET', '/parking-rates', { query: `?mallId=${first}`, expect: 200 });
  await call('GET', '/parking-rates/compare', { query: `?mallIds=${first},${second}`, expect: 200 });
  await call('GET', '/parking-rates/admin', { token: tokens.driver, expect: 403 });
  const admin = await call('GET', '/parking-rates/admin', { token: tokens.admin, expect: 200 });
  const coverage = await call('GET', '/parking-rates/coverage', { token: tokens.admin, expect: 200 });
  assert.deepEqual(admin.coverage, coverage);
  await call('GET', '/parking-rates/sources', { token: tokens.admin, expect: 200 });
  const source = await call('POST', '/parking-rates/sources', { token: tokens.admin, body: { name: 'OpenAPI operator notice', sourceType: 'manual', notes: 'test' }, expect: 201 });
  await call('POST', '/parking-rates/sources', { token: tokens.admin, body: { name: 'OpenAPI operator notice', sourceType: 'manual' }, expect: 409 });
  const [[facility]] = await db.execute("SELECT id FROM parking_facilities WHERE status = 'active' ORDER BY id DESC LIMIT 1");
  const created = await call('POST', '/parking-rates', { token: tokens.admin, body: { parkingFacilityId: facility.id, sourceId: source.id, rateType: 'hourly', dayType: 'weekday', firstHourAmount: 3, subsequentHourAmount: 2 }, expect: 201 });
  const today = new Date().toISOString().slice(0, 10);
  await call('PATCH', '/parking-rates/{id}', { params: { id: created.id }, token: tokens.admin, body: { verificationStatus: 'operator_confirmed', sourceReference: 'Operator email 2026-12-01', lastVerifiedAt: today }, expect: 200 });
  await call('PATCH', '/parking-rates/{id}', { params: { id: created.id }, token: tokens.admin, body: { verificationStatus: 'user_reported' }, expect: 409 });
  await call('POST', '/parking-rates', { token: tokens.admin, body: { parkingFacilityId: facility.id, sourceId: source.id, rateType: 'hourly', dayType: 'weekday', verificationStatus: 'official_verified', firstHourAmount: 3 }, expect: 400 });
  await call('POST', '/parking-rates/{id}/deactivate', { params: { id: created.id }, token: tokens.admin, expect: 200 });
});

test('trip, saved and notification responses match', async () => {
  const [first, second] = ids.malls;
  const trip = (await call('POST', '/trips', { token: tokens.other, body: { mallId: first }, expect: 201 })).trip;
  await call('POST', '/trips', { token: tokens.other, body: { mallId: first }, expect: 200 });
  await call('POST', '/trips', { token: tokens.other, body: { mallId: second }, expect: 409 });
  await call('GET', '/trips/active', { token: tokens.other, expect: 200 });
  await call('GET', '/trips', { token: tokens.other, expect: 200 });
  await call('GET', '/trips/{id}', { params: { id: trip.id }, token: tokens.other, expect: 200 });
  await call('POST', '/trips/{id}/navigate', { params: { id: trip.id }, token: tokens.other, expect: 200 });
  await call('POST', '/trips/{id}/arrive', { params: { id: trip.id }, token: tokens.other, expect: 200 });
  const next = (await call('POST', '/trips', { token: tokens.other, body: { mallId: second }, expect: 201 })).trip;
  await call('POST', '/trips/{id}/cancel', { params: { id: next.id }, token: tokens.other, expect: 200 });

  await call('POST', '/saved/{mallId}', { params: { mallId: first }, token: tokens.other, expect: 201 });
  await call('GET', '/saved', { token: tokens.other, expect: 200 });
  await call('DELETE', '/saved/{mallId}', { params: { mallId: first }, token: tokens.other, expect: 204 });

  await db.execute('INSERT INTO notifications (user_id, mall_id, message) VALUES (?, ?, ?)', [ids.other, first, 'OpenAPI test notification']);
  const notifications = await call('GET', '/notifications', { token: tokens.other, expect: 200 });
  await call('PATCH', '/notifications/{id}/read', { params: { id: notifications[0].id }, token: tokens.other, expect: 204 });
  await call('PATCH', '/notifications/read-all', { token: tokens.other, expect: 204 });
  await call('GET', '/places/map-config', {});
});

test('admin responses match', async () => {
  const token = tokens.admin;
  const { reports } = await call('GET', '/admin/reports', { token, expect: 200 });
  const params = { id: reports[0].id };
  for (const hidden of [true, false]) {
    await call('PATCH', '/admin/reports/{id}', { token, params, body: { hidden }, expect: 204 });
    const updated = await call('GET', '/admin/reports', { token, expect: 200 });
    assert.equal(updated.reports[0].status, hidden ? 'Hidden' : 'Active');
  }
  for (const route of ['/admin/summary', '/admin/analytics', '/admin/interactions', '/admin/trips', '/admin/users', '/admin/malls', '/admin/parking', '/admin/events']) {
    await call('GET', route, { token, expect: 200 });
  }
  await call('GET', '/admin/summary', { token: tokens.driver, expect: 403 });
  await call('GET', '/admin/analytics/{id}', { params: { id: ids.malls[0] }, token, expect: 200 });
  await call('PATCH', '/admin/users/{id}', { params: { id: ids.third }, token, body: { role: 'driver' }, expect: 200 });
  const mall = (await call('POST', '/admin/malls', { token, body: { name: 'OpenAPI Mall', address: '1 Test Road', city: 'Kuala Lumpur' }, expect: 201 })).mall;
  await call('PATCH', '/admin/malls/{id}', { params: { id: mall.id }, token, body: { description: 'Updated' }, expect: 200 });
  const parking = (await call('POST', '/admin/parking', { token, body: { mallId: mall.id, name: 'OpenAPI Lot', totalBays: 10 }, expect: 201 })).parking;
  await call('PATCH', '/admin/parking/{id}', { params: { id: parking.id }, token, body: { totalBays: 12 }, expect: 200 });
  const event = (await call('POST', '/admin/events', { token, body: { mallId: mall.id, title: 'OpenAPI Sale', eventDate: '2030-01-15' }, expect: 201 })).event;
  await call('POST', '/admin/events', { token, body: { mallId: mall.id, title: 'OpenAPI Sale', eventDate: '2030-01-15' }, expect: 409 });
  await call('PATCH', '/admin/events/{id}', { params: { id: event.id }, token, body: { title: 'OpenAPI Sale (updated)' }, expect: 200 });
  await call('DELETE', '/admin/events/{id}', { params: { id: event.id }, token, expect: 204 });
});

test('every documented operation except the Google-backed ones was exercised', () => {
  const documented = Object.entries(spec.paths).flatMap(([route, item]) => Object.keys(item).map((method) => `${method.toUpperCase()} ${route}`));
  const missing = documented.filter((op) => !covered.has(op) && !NOT_CALLED.has(op));
  assert.deepEqual(missing, []);
});
