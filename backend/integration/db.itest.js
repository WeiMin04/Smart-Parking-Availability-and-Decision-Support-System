/**
 * Database-backed HTTP integration tests. Runs against a disposable database
 * (parkwise_itest) created from 001_initial.sql + seed + the runtime bootstrap.
 * Never touches DB_NAME. Run with: npm run test:integration
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const TEST_DB = 'parkwise_itest';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
dotenv.config({ path: path.resolve(here, '../.env') });
process.env.TEST_DB_NAME = TEST_DB;
delete process.env.DEMO_MODE;

const adminConfig = {
  host: process.env.DB_HOST === 'localhost' ? '127.0.0.1' : process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  multipleStatements: true
};

let server;
let baseUrl;
let db;
let jwt;
let bcrypt;
let trips;
let demand;
let passwordReset;
const users = {};
let mallIds = [];

function sqlFile(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8')
    .split('\n').filter((line) => !/^\s*(USE\s|CREATE DATABASE|-- Active:)/i.test(line)).join('\n');
}

async function api(method, url, { token, body } = {}) {
  const response = await fetch(`${baseUrl}${url}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: response.status, body: json, raw: text };
}

async function createUser(key, role = 'driver') {
  const hash = await bcrypt.hash('Password123!', 4);
  const [result] = await db.execute(
    'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
    [`Test ${key}`, `${key}@itest.local`, hash, role]
  );
  const id = result.insertId;
  users[key] = { id, token: jwt.sign({ id, role, name: `Test ${key}` }, process.env.JWT_SECRET, { expiresIn: '1h' }) };
}

async function scalar(sql, params = []) {
  const [[row]] = await db.execute(sql, params);
  return Number(Object.values(row)[0]);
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
  const { runBootstrap } = await import('../src/config/ensureSchema.js');
  await runBootstrap();
  jwt = (await import('jsonwebtoken')).default;
  bcrypt = (await import('bcryptjs')).default;
  trips = await import('../src/services/trips.js');
  demand = await import('../src/services/demand.js');
  passwordReset = await import('../src/services/passwordReset.js');

  const express = (await import('express')).default;
  const app = express();
  app.use(express.json());
  app.use('/api/auth', (await import('../src/routes/auth.js')).default);
  app.use('/api/malls', (await import('../src/routes/malls.js')).default);
  app.use('/api/trips', (await import('../src/routes/trips.js')).default);
  app.use('/api/saved', (await import('../src/routes/saved.js')).default);
  app.use('/api/admin', (await import('../src/routes/admin.js')).default);
  app.use((error, _req, res, _next) => res.status(500).json({ message: 'An unexpected server error occurred.', debug: error.message }));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  for (const key of ['alice', 'bob', 'carol', 'dave', 'erin']) await createUser(key);
  await createUser('admin', 'admin');
  const [malls] = await db.execute("SELECT id FROM malls WHERE status = 'active' ORDER BY id LIMIT 5");
  mallIds = malls.map((m) => Number(m.id));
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

// ---------- Popular Parking data-source separation (runs before trip tests add real activity) ----------

test('Popular Parking (DB): real-only by default; synthetic seed rows and repeated single-user actions do not rank', async () => {
  const [m1, m2] = mallIds;
  const synthetic = await scalar("SELECT COUNT(*) FROM interaction_logs WHERE data_source = 'synthetic'");
  assert.ok(synthetic > 1000, 'bootstrap seeded labelled synthetic history');

  const before = await demand.loadPopularMalls({ source: 'real' });
  assert.equal(before.length, 0, 'no real activity yet, so production Popular Parking is empty');

  await db.execute(
    `INSERT INTO interaction_logs (user_id, mall_id, interaction_type) VALUES
     (?, ?, 'view'), (?, ?, 'view'), (?, ?, 'navigation')`,
    [users.alice.id, m1, users.bob.id, m1, users.bob.id, m1]
  );
  for (let i = 0; i < 15; i += 1) {
    await db.execute("INSERT INTO interaction_logs (user_id, mall_id, interaction_type) VALUES (?, ?, 'view')", [users.carol.id, m2]);
  }
  for (const type of ['search', 'navigation', 'planning', 'favourite']) {
    await db.execute('INSERT INTO interaction_logs (user_id, mall_id, interaction_type) VALUES (?, ?, ?)', [users.carol.id, m2, type]);
  }
  const real = await demand.loadPopularMalls({ source: 'real' });
  assert.deepEqual(real.map((m) => m.id), [m1], 'carol alone (15 views + every other action) cannot list m2');
  assert.equal(real[0].popularity.distinctViewers, 2);
  assert.equal(real[0].popularity.distinctNavigators, 1);
  assert.equal(real[0].popularity.distinctUsers, 2);

  const syntheticOnly = await demand.loadPopularMalls({ source: 'synthetic' });
  assert.ok(syntheticOnly.length > 1);
  assert.ok(syntheticOnly.every((m) => m.popularity.dataSource === 'synthetic'));
  const combined = await demand.loadPopularMalls({ source: 'all', limit: 50 });
  assert.ok(combined.some((m) => m.id === m1));
});

test('Popular Parking (HTTP): ?source=synthetic is ignored without DEMO_MODE and labelled when DEMO_MODE=true', async () => {
  const production = await api('GET', '/api/malls/popular?source=synthetic');
  assert.equal(production.status, 200);
  assert.equal(production.body.dataSource, 'real');
  assert.equal(production.body.isDemo, false);
  assert.equal(production.body.label, 'Popular Parking');

  process.env.DEMO_MODE = 'true';
  try {
    const demo = await api('GET', '/api/malls/popular?source=synthetic');
    assert.equal(demo.body.dataSource, 'synthetic');
    assert.equal(demo.body.isDemo, true);
    assert.match(demo.body.label, /demo/i);
  } finally {
    delete process.env.DEMO_MODE;
  }
});

// ---------- Trip concurrency ----------

test('Trips: 6 simultaneous creations by one user for the same mall create exactly one active trip', async () => {
  const results = await Promise.all(Array.from({ length: 6 }, () => (
    api('POST', '/api/trips', { token: users.alice.token, body: { mallId: mallIds[0] } })
  )));
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 201]);
  assert.equal(await scalar("SELECT COUNT(*) FROM trip_plans WHERE user_id = ? AND status IN ('PLANNING','NAVIGATING')", [users.alice.id]), 1);
  assert.equal(await scalar("SELECT COUNT(*) FROM interaction_logs WHERE user_id = ? AND interaction_type = 'planning'", [users.alice.id]), 1);
});

test('Trips: simultaneous creations by one user for different malls (no replace) -> one 201, others 409', async () => {
  const results = await Promise.all(mallIds.slice(0, 3).map((mallId) => (
    api('POST', '/api/trips', { token: users.dave.token, body: { mallId } })
  )));
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 409, 409]);
  assert.equal(await scalar("SELECT COUNT(*) FROM trip_plans WHERE user_id = ? AND status IN ('PLANNING','NAVIGATING')", [users.dave.id]), 1);
});

test('Trips: simultaneous creations by different users do not block or overwrite each other', async () => {
  const [b, c] = await Promise.all([
    api('POST', '/api/trips', { token: users.bob.token, body: { mallId: mallIds[1] } }),
    api('POST', '/api/trips', { token: users.carol.token, body: { mallId: mallIds[1] } })
  ]);
  assert.equal(b.status, 201);
  assert.equal(c.status, 201);
  assert.notEqual(b.body.trip.id, c.body.trip.id);
  assert.equal(b.body.trip.userId, users.bob.id);
  assert.equal(c.body.trip.userId, users.carol.id);
});

test('Trips: concurrent replace=true requests leave exactly one active trip and cancel the rest', async () => {
  const results = await Promise.all([mallIds[2], mallIds[3], mallIds[4]].map((mallId) => (
    api('POST', '/api/trips', { token: users.dave.token, body: { mallId, replace: true } })
  )));
  assert.ok(results.every((r) => r.status === 201));
  assert.equal(await scalar("SELECT COUNT(*) FROM trip_plans WHERE user_id = ? AND status IN ('PLANNING','NAVIGATING')", [users.dave.id]), 1);
  assert.equal(await scalar("SELECT COUNT(*) FROM trip_plans WHERE user_id = ? AND status = 'CANCELLED'", [users.dave.id]), 3);
});

test('Trips: a failure after cancelling the old trip rolls back, so the user keeps the previous active trip', async () => {
  const activeBefore = await trips.findActiveTrip(users.erin.id)
    || (await api('POST', '/api/trips', { token: users.erin.token, body: { mallId: mallIds[0] } })).body.trip;
  await assert.rejects(
    trips.withUserTripTransaction(users.erin.id, async (conn) => {
      const active = await trips.findActiveTrip(users.erin.id, conn);
      await trips.cancelTripRecord(active, conn);
      throw new Error('simulated insert failure');
    }),
    /simulated insert failure/
  );
  const activeAfter = await trips.findActiveTrip(users.erin.id);
  assert.equal(activeAfter.id, activeBefore.id);
  assert.equal(activeAfter.status, 'PLANNING');
  assert.equal(await scalar("SELECT COUNT(*) FROM interaction_logs WHERE user_id = ? AND interaction_type = 'trip_cancelled'", [users.erin.id]), 0);
});

test('Trips: repeated concurrent arrival is idempotent (one ARRIVED transition, one arrival log)', async () => {
  const trip = await trips.findActiveTrip(users.alice.id);
  assert.equal((await api('POST', `/api/trips/${trip.id}/navigate`, { token: users.alice.token })).status, 200);
  const results = await Promise.all(Array.from({ length: 4 }, () => (
    api('POST', `/api/trips/${trip.id}/arrive`, { token: users.alice.token })
  )));
  assert.ok(results.every((r) => r.status === 200 && r.body.trip.status === 'ARRIVED'));
  assert.equal(await scalar("SELECT COUNT(*) FROM interaction_logs WHERE user_id = ? AND interaction_type = 'arrival'", [users.alice.id]), 1);
});

test('Trips: repeated concurrent cancellation is idempotent (one CANCELLED transition, one cancel log)', async () => {
  const trip = await trips.findActiveTrip(users.bob.id);
  const results = await Promise.all(Array.from({ length: 4 }, () => (
    api('POST', `/api/trips/${trip.id}/cancel`, { token: users.bob.token })
  )));
  assert.ok(results.every((r) => r.status === 200 && r.body.trip.status === 'CANCELLED'));
  assert.equal(await scalar("SELECT COUNT(*) FROM interaction_logs WHERE user_id = ? AND interaction_type = 'trip_cancelled'", [users.bob.id]), 1);
});

test('Trips: invalid state transitions are rejected and another user cannot touch the trip', async () => {
  const planned = (await api('POST', '/api/trips', { token: users.bob.token, body: { mallId: mallIds[2] } })).body.trip;
  assert.equal((await api('POST', `/api/trips/${planned.id}/arrive`, { token: users.bob.token })).status, 400, 'PLANNING -> ARRIVED');
  assert.equal((await api('POST', `/api/trips/${planned.id}/navigate`, { token: users.carol.token })).status, 404, 'other user');
  assert.equal((await api('POST', `/api/trips/${planned.id}/cancel`, { token: users.bob.token })).status, 200);
  assert.equal((await api('POST', `/api/trips/${planned.id}/navigate`, { token: users.bob.token })).status, 400, 'CANCELLED -> NAVIGATING');
  const arrived = (await api('GET', '/api/trips?status=ARRIVED', { token: users.alice.token })).body.trips[0];
  assert.equal((await api('POST', `/api/trips/${arrived.id}/cancel`, { token: users.alice.token })).status, 400, 'ARRIVED -> CANCELLED');
});

// ---------- Privacy and authorisation ----------

test('Privacy: favourites, trip history and personalisation are isolated per user', async () => {
  assert.equal((await api('POST', `/api/saved/${mallIds[3]}`, { token: users.alice.token })).status, 201);
  const aliceSaved = (await api('GET', '/api/saved', { token: users.alice.token })).body;
  const bobSaved = (await api('GET', '/api/saved', { token: users.bob.token })).body;
  assert.ok(aliceSaved.some((m) => Number(m.id) === mallIds[3]));
  assert.equal(bobSaved.some((m) => Number(m.id) === mallIds[3]), false);

  const aliceTrip = (await api('GET', '/api/trips', { token: users.alice.token })).body.trips[0];
  assert.equal((await api('GET', `/api/trips/${aliceTrip.id}`, { token: users.carol.token })).status, 404);
  const carolTrips = (await api('GET', '/api/trips', { token: users.carol.token })).body.trips;
  assert.ok(carolTrips.every((t) => t.userId === users.carol.id));

  await createUser('newbie');
  const fresh = (await api('GET', '/api/malls/for-you', { token: users.newbie.token })).body;
  assert.equal(fresh.personalised, false, 'a new user is not personalised by other users\' favourites');
  assert.ok(fresh.recommendations.length > 0, 'cold start still returns recommendations');
  assert.equal(fresh.recommendations[0].scoreBreakdown.mode, 'coldStart');
});

test('Authorisation: admin endpoints require an admin token on the server', async () => {
  assert.equal((await api('GET', '/api/admin/summary')).status, 401);
  assert.equal((await api('GET', '/api/admin/summary', { token: users.alice.token })).status, 403);
  const ok = await api('GET', '/api/admin/summary?source=real', { token: users.admin.token });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.dataSourceFilter, 'real');
  assert.ok(ok.body.dataSourceBreakdown.syntheticTotal > 0);
});

// ---------- Password reset ----------

test('Password reset: generic response for known/unknown email; raw token never returned; only hash stored', async () => {
  const unknown = await api('POST', '/api/auth/forgot-password', { body: { email: 'nobody@itest.local' } });
  const known = await api('POST', '/api/auth/forgot-password', { body: { email: 'erin@itest.local' } });
  assert.equal(unknown.status, 200);
  assert.deepEqual(known.body, unknown.body);
  const [[row]] = await db.execute('SELECT token_hash FROM password_reset_tokens WHERE user_id = ? ORDER BY id DESC LIMIT 1', [users.erin.id]);
  assert.match(row.token_hash, /^[a-f0-9]{64}$/);
  assert.equal(known.raw.includes(row.token_hash), false);
});

test('Password reset: invalid, expired, valid, reused and concurrent tokens; brute force hits 429', async () => {
  const insertToken = async (minutesFromNow) => {
    const raw = passwordReset.generateResetToken();
    await db.execute(
      'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))',
      [users.erin.id, passwordReset.hashResetToken(raw), minutesFromNow]
    );
    return raw;
  };
  const reset = (token, newPassword = 'NewPassword456!') => api('POST', '/api/auth/reset-password', { body: { token, newPassword } });

  assert.equal((await reset('not-a-real-token')).status, 400);
  assert.equal((await reset(await insertToken(-5))).status, 400, 'expired');

  const valid = await insertToken(30);
  assert.equal((await reset(valid)).status, 200);
  const [[user]] = await db.execute('SELECT password_hash FROM users WHERE id = ?', [users.erin.id]);
  assert.equal(await bcrypt.compare('NewPassword456!', user.password_hash), true);
  assert.equal(await scalar('SELECT COUNT(*) FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL', [users.erin.id]), 0,
    'all outstanding tokens invalidated');
  assert.equal((await reset(valid)).status, 400, 'reused');

  const concurrent = await insertToken(30);
  const pair = await Promise.all([reset(concurrent, 'Concurrent789!'), reset(concurrent, 'Concurrent789!')]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 400]);

  const guesses = [];
  for (let i = 0; i < 4; i += 1) guesses.push((await reset(`guess-${i}`)).status);
  assert.ok(guesses.includes(429), `brute-force guesses were rate limited: ${guesses.join(',')}`);
});

test('Compare (HTTP): duration cost uses the structured stepped tariff end-to-end; missing rates stay unavailable', async () => {
  const { dayTypeFor } = await import('../src/services/parkingRates.js');
  const utama = await scalar("SELECT id FROM malls WHERE name LIKE '1 Utama%' LIMIT 1");
  const pyramid = await scalar("SELECT id FROM malls WHERE name LIKE 'Sunway Pyramid Indoor%' LIMIT 1");
  const unrated = await scalar(
    `SELECT m.id FROM malls m WHERE m.status = 'active' AND NOT EXISTS (
       SELECT 1 FROM parking_facilities p JOIN parking_rates r ON r.parking_facility_id = p.id AND r.is_active = 1
       WHERE p.mall_id = m.id) LIMIT 1`
  );
  assert.ok(utama && pyramid && unrated, 'seeded malls with and without structured rates exist');

  const five = await api('GET', `/api/malls/compare?mallIds=${utama},${pyramid},${unrated}&durationMinutes=300`);
  assert.equal(five.status, 200);
  const byId = new Map(five.body.items.map((item) => [Number(item.id), item]));
  assert.equal(byId.get(Number(utama)).estimatedCost.amount, 6, '1 Utama: RM4 first 4h + 1 × RM2');
  assert.equal(byId.get(Number(pyramid)).estimatedCost.amount, dayTypeFor() === 'weekend' ? 7 : 6);
  assert.equal(byId.get(Number(unrated)).estimatedCost.available, false);
  assert.equal(byId.get(Number(unrated)).estimatedCost.amount, null);

  const short = await api('GET', `/api/malls/compare?mallIds=${utama},${pyramid}&durationMinutes=90`);
  assert.equal(short.body.items.find((item) => Number(item.id) === Number(utama)).estimatedCost.amount, 4);
});
