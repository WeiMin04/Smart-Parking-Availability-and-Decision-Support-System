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
  serverPublicKey: process.env.DB_SERVER_PUBLIC_KEY,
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
let ensureHistoricalDemandSamples;
let syntheticAfterProductionBootstrap = null;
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
  const schemaModule = await import('../src/config/ensureSchema.js');
  ensureHistoricalDemandSamples = schemaModule.ensureHistoricalDemandSamples;
  await schemaModule.runBootstrap();
  syntheticAfterProductionBootstrap = await scalar("SELECT COUNT(*) FROM interaction_logs WHERE data_source = 'synthetic'");
  // Labelled demo history, as a DEMO_MODE deployment would have, for the separation tests.
  await ensureHistoricalDemandSamples({ ...process.env, DEMO_MODE: 'true' });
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
  app.use('/api/parking-rates', (await import('../src/routes/parkingRates.js')).default);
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

// ---------- PDI data-source separation ----------

async function quietMallId(offset = 12) {
  return scalar(`SELECT id FROM malls WHERE status = 'active' ORDER BY id LIMIT 1 OFFSET ${offset}`);
}

test('PDI (DB): production bootstrap seeds no synthetic rows; relabelling touches only seeder-fingerprint rows', async () => {
  assert.equal(syntheticAfterProductionBootstrap, 0, 'without DEMO_MODE the bootstrap does not generate synthetic history');
  const mall = await quietMallId(15);
  const [realAnon] = await db.execute(
    "INSERT INTO interaction_logs (user_id, mall_id, interaction_type, created_at) VALUES (NULL, ?, 'search', TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 5 DAY), '19:12:37'))",
    [mall]
  );
  const [seedLike] = await db.execute(
    "INSERT INTO interaction_logs (user_id, mall_id, interaction_type, created_at) VALUES (NULL, ?, 'navigation', TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 5 DAY), '19:13:00'))",
    [mall]
  );
  const result = await ensureHistoricalDemandSamples({ ...process.env, DEMO_MODE: '' });
  assert.equal(result.seeded, 0);
  assert.equal(await scalar('SELECT COUNT(*) FROM interaction_logs WHERE id = ? AND data_source = ?', [realAnon.insertId, 'real']), 1,
    'genuine signed-out activity (irregular seconds) stays real');
  assert.equal(await scalar('SELECT COUNT(*) FROM interaction_logs WHERE id = ? AND data_source = ?', [seedLike.insertId, 'synthetic']), 1,
    'a row with the seeder fingerprint is labelled synthetic');
  await db.execute('DELETE FROM interaction_logs WHERE id IN (?, ?)', [realAnon.insertId, seedLike.insertId]);
});

test('PDI (DB): recent synthetic interactions and synthetic trips never affect production PDI; DEMO_MODE includes and labels them', async () => {
  const mall = await quietMallId(12);
  await createUser('synthdriver');
  const production = () => demand.loadDemandContext({ ...process.env, DEMO_MODE: '' });
  const demo = () => demand.loadDemandContext({ ...process.env, DEMO_MODE: 'true' });

  const empty = demand.snapshotForMall(await production(), mall, 1);
  assert.equal(empty.level, 'insufficient_data');
  assert.equal(empty.score, null, 'no fabricated score without activity');
  assert.equal(empty.decision.action, 'no_estimate');
  assert.equal(empty.isOccupancy, false);

  const synthIds = [];
  for (let i = 0; i < 6; i += 1) {
    const [row] = await db.execute(
      "INSERT INTO interaction_logs (user_id, mall_id, interaction_type, data_source, created_at) VALUES (NULL, ?, 'navigation', 'synthetic', DATE_SUB(NOW(), INTERVAL 2 MINUTE))",
      [mall]
    );
    synthIds.push(row.insertId);
  }
  const [synthTrip] = await db.execute(
    "INSERT INTO trip_plans (user_id, mall_id, status, data_source) VALUES (?, ?, 'NAVIGATING', 'synthetic')",
    [users.synthdriver.id, mall]
  );

  const prod = demand.snapshotForMall(await production(), mall, 1);
  assert.equal(prod.level, 'insufficient_data', 'recent synthetic rows are excluded regardless of timestamp');
  assert.equal(prod.tripPressure.inbound, 0, 'synthetic trips add no production trip pressure');
  assert.equal(prod.dataSource, 'real');
  assert.equal(prod.isDemo, false);

  const withDemo = demand.snapshotForMall(await demo(), mall, 1);
  assert.equal(withDemo.tripPressure.inbound, 1);
  assert.ok(withDemo.score > 0);
  assert.equal(withDemo.isDemo, true);
  assert.equal(withDemo.dataSource, 'real+synthetic');
  assert.match(withDemo.dataNote, /synthetic/i);

  await db.execute(
    "INSERT INTO interaction_logs (user_id, mall_id, interaction_type) VALUES (?, ?, 'view'), (?, ?, 'navigation')",
    [users.alice.id, mall, users.bob.id, mall]
  );
  for (let i = 0; i < 5; i += 1) {
    await db.execute("INSERT INTO interaction_logs (user_id, mall_id, interaction_type) VALUES (?, ?, 'view')", [users.alice.id, mall]);
  }
  const real = demand.snapshotForMall(await production(), mall, 1);
  assert.equal(real.score, 10, 'view (3) + navigation (7); alice\'s repeated views count once');
  assert.equal(real.level, 'low');
  assert.equal(real.uniqueUsers, 2);
  assert.equal(real.confidence, 'low');
  assert.equal(real.confidenceMeaning, 'data_sufficiency');

  await db.execute(`DELETE FROM interaction_logs WHERE id IN (${synthIds.map(() => '?').join(', ')})`, synthIds);
  await db.execute('DELETE FROM trip_plans WHERE id = ?', [synthTrip.insertId]);
});

test('PDI (HTTP): a car park without real activity reports insufficient data instead of a low score', async () => {
  const mall = await quietMallId(18);
  const detail = await api('GET', `/api/malls/${mall}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.demand.score, null);
  assert.equal(detail.body.demand.level, 'insufficient_data');
  assert.equal(detail.body.demand.label, 'Insufficient activity data');
  assert.equal(detail.body.demand.dataSource, 'real');
  assert.equal(detail.body.demand.isOccupancy, false);
  assert.equal(detail.body.visitingTime.available, false, 'synthetic history does not produce a visiting time in production');
  const list = await api('GET', '/api/malls');
  const row = list.body.find((m) => Number(m.id) === Number(mall));
  assert.equal(row.demand.score, null);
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

test('Trips: non-Boolean replacement never cancels the active trip', async () => {
  for (const replace of ['false', 'true', 1, null, {}]) {
    const result = await api('POST', '/api/trips', { token: users.alice.token, body: { mallId: mallIds[1], replace } });
    assert.equal(result.status, 400);
  }
  assert.equal((await trips.findActiveTrip(users.alice.id)).mallId, mallIds[0]);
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

test('Report moderation requires an administrator and a Boolean visibility choice', async () => {
  const token = users.alice.token;
  assert.equal((await api('GET', '/api/admin/reports')).status, 401);
  assert.equal((await api('GET', '/api/admin/reports', { token })).status, 403);
  assert.equal((await api('PATCH', '/api/admin/reports/1', { token, body: { hidden: true } })).status, 403);
  assert.equal((await api('PATCH', '/api/admin/reports/1', { token: users.admin.token, body: { hidden: 'false' } })).status, 400);
});

// ---------- Password reset ----------

test('Password reset: generic response for known/unknown email; without SMTP no undeliverable token is created', async () => {
  const unknown = await api('POST', '/api/auth/forgot-password', { body: { email: 'nobody@itest.local' } });
  const known = await api('POST', '/api/auth/forgot-password', { body: { email: 'erin@itest.local' } });
  assert.equal(unknown.status, 200);
  assert.deepEqual(known.body, unknown.body);
  assert.equal(known.body.deliveryConfigured, false);
  assert.equal(await scalar('SELECT COUNT(*) FROM password_reset_tokens WHERE user_id = ?', [users.erin.id]), 0);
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
  const utama = await scalar("SELECT id FROM malls WHERE name LIKE '1 Utama%' LIMIT 1");
  const pyramid = await scalar("SELECT id FROM malls WHERE name LIKE 'Sunway Pyramid Indoor%' LIMIT 1");
  const unrated = await scalar(
    `SELECT m.id FROM malls m WHERE m.status = 'active' AND NOT EXISTS (
       SELECT 1 FROM parking_facilities p JOIN parking_rates r ON r.parking_facility_id = p.id AND r.is_active = 1
       WHERE p.mall_id = m.id) LIMIT 1`
  );
  assert.ok(utama && pyramid && unrated, 'seeded malls with and without structured rates exist');

  const five = await api('GET', `/api/malls/compare?mallIds=${utama},${pyramid},${unrated}&durationMinutes=300&arrivalAt=2026-12-17T02:00:00Z`);
  assert.equal(five.status, 200);
  const byId = new Map(five.body.items.map((item) => [Number(item.id), item]));
  assert.equal(byId.get(Number(utama)).estimatedCost.amount, 6, '1 Utama: RM4 first 4h + 1 × RM2');
  assert.equal(byId.get(Number(pyramid)).estimatedCost.amount, 6);
  assert.equal(byId.get(Number(unrated)).estimatedCost.available, false);
  assert.equal(byId.get(Number(unrated)).estimatedCost.amount, null);

  const short = await api('GET', `/api/malls/compare?mallIds=${utama},${pyramid}&durationMinutes=90`);
  assert.equal(short.body.items.find((item) => Number(item.id) === Number(utama)).estimatedCost.amount, 4);
});

// ---------- Rate provenance, review status and the admin rate workflow ----------

test('Rates: KLCC uses the official standard schedule and keeps curated estimates distinct', async () => {
  assert.equal(await scalar("SELECT COUNT(*) FROM parking_rates WHERE verification_status = 'official_verified' AND source_reference IS NULL"), 0);
  const suriaId = await scalar("SELECT id FROM malls WHERE name = 'Suria KLCC Parking'");
  const utama = await scalar("SELECT id FROM malls WHERE name LIKE '1 Utama%' LIMIT 1");
  const compare = await api('GET', `/api/malls/compare?mallIds=${suriaId},${utama}&durationMinutes=120&arrivalAt=2026-12-17T02:00:00Z`);
  assert.equal(compare.status, 200);
  assert.ok(compare.body.pricingContext.dayType);
  const suriaItem = compare.body.items.find((item) => Number(item.id) === Number(suriaId));
  assert.equal(suriaItem.estimatedCost.amount, 10);
  assert.equal(suriaItem.structuredRate.verificationStatus, 'official_verified');
  const utamaItem = compare.body.items.find((item) => Number(item.id) === Number(utama));
  assert.equal(utamaItem.estimatedCost.verified, false, 'a curated price is shown but not claimed as verified');
});

test('Rates (DB): upgrade reclassifies legacy labels once; re-bootstrap is insert-only and preserves admin edits', async () => {
  const { ensureCuratedParkingRates } = await import('../src/services/parkingRates.js');
  await db.execute('ALTER TABLE parking_rates DROP COLUMN verification_status');
  await db.execute(`UPDATE parking_rates r JOIN parking_facilities p ON p.id = r.parking_facility_id JOIN malls m ON m.id = p.mall_id
    SET r.confidence_status = 'verified'`);
  const before = await scalar('SELECT COUNT(*) FROM parking_rates');
  await ensureCuratedParkingRates();
  assert.equal(await scalar('SELECT COUNT(*) FROM parking_rates'), before, 'upgrade adds no rows');
  assert.equal(await scalar("SELECT COUNT(*) FROM parking_rates WHERE confidence_status = 'verified' AND source_reference IS NULL"), 0,
    'legacy "verified" without an official source URL is downgraded to manually curated');
  assert.equal(await scalar("SELECT COUNT(*) FROM parking_rates WHERE verification_status = 'official_verified'"), 7);

  const rateId = await scalar(`SELECT r.id FROM parking_rates r JOIN parking_facilities p ON p.id = r.parking_facility_id
    JOIN malls m ON m.id = p.mall_id WHERE m.name LIKE '1 Utama%' LIMIT 1`);
  const otherId = await scalar(`SELECT r.id FROM parking_rates r JOIN parking_facilities p ON p.id = r.parking_facility_id
    JOIN malls m ON m.id = p.mall_id WHERE m.name LIKE 'Mid Valley%' LIMIT 1`);
  const edit = await api('PATCH', `/api/parking-rates/${rateId}`, {
    token: users.admin.token,
    body: { notes: 'Admin edit — keep', verificationStatus: 'operator_confirmed', sourceReference: 'Operator email 2026-11-30', lastVerifiedAt: '2026-11-30' }
  });
  assert.equal(edit.status, 200, edit.raw);
  assert.equal(edit.body.rate.steps.length > 0, true, 'a partial PATCH keeps the existing tariff steps');
  assert.equal(edit.body.rate.confidenceStatus, 'verified');
  assert.equal((await api('POST', `/api/parking-rates/${otherId}/deactivate`, { token: users.admin.token })).status, 200);

  await ensureCuratedParkingRates();
  assert.equal(await scalar('SELECT COUNT(*) FROM parking_rates'), before, 'restart inserts nothing for facilities that already have rates');
  const [[kept]] = await db.execute('SELECT notes, verification_status AS status FROM parking_rates WHERE id = ?', [rateId]);
  assert.deepEqual([kept.notes, kept.status], ['Admin edit — keep', 'operator_confirmed']);
  assert.equal(await scalar('SELECT is_active FROM parking_rates WHERE id = ?', [otherId]), 0, 'a deactivated rate is not resurrected');
});

test('Rates (HTTP): admin rate workflow validates evidence, steps and downgrades; coverage is measured', async () => {
  const facility = await scalar(`SELECT p.id FROM parking_facilities p WHERE p.status = 'active' AND NOT EXISTS (
    SELECT 1 FROM parking_rates r WHERE r.parking_facility_id = p.id) LIMIT 1`);
  const manual = await scalar("SELECT id FROM parking_rate_sources WHERE source_type = 'manual' LIMIT 1");
  const token = users.admin.token;
  assert.equal((await api('GET', '/api/parking-rates/admin', { token: users.alice.token })).status, 403);
  const base = { parkingFacilityId: facility, sourceId: manual, rateType: 'progressive', dayType: 'all_days' };

  const noEvidence = await api('POST', '/api/parking-rates', { token, body: { ...base, verificationStatus: 'official_verified', lastVerifiedAt: '2026-11-30', steps: [{ fromHour: 0, toHour: null, amount: 3 }] } });
  assert.equal(noEvidence.status, 400);
  assert.match(noEvidence.body.message, /official source URL/);
  const gap = await api('POST', '/api/parking-rates', { token, body: { ...base, steps: [{ fromHour: 0, toHour: 2, amount: 3 }, { fromHour: 3, toHour: null, amount: 1 }] } });
  assert.equal(gap.status, 400);
  assert.match(gap.body.message, /no gaps/);

  const created = await api('POST', '/api/parking-rates', {
    token,
    body: { ...base, verificationStatus: 'official_verified', sourceReference: 'https://example.test/tariff.pdf', lastVerifiedAt: '2026-11-30',
      steps: [{ fromHour: 0, toHour: 2, amount: 3 }, { fromHour: 2, toHour: null, amount: 1.5 }] }
  });
  assert.equal(created.status, 201, created.raw);
  assert.equal(created.body.rate.verificationStatus, 'official_verified');
  assert.equal(created.body.rate.freshnessLabel, 'Official source verified 2026-11-30');
  assert.equal(created.body.rate.steps.length, 2);

  const downgrade = await api('PATCH', `/api/parking-rates/${created.body.id}`, { token, body: { verificationStatus: 'user_reported' } });
  assert.equal(downgrade.status, 409);
  const forced = await api('PATCH', `/api/parking-rates/${created.body.id}`, { token, body: { verificationStatus: 'needs_review', force: true } });
  assert.equal(forced.status, 200);
  assert.equal(forced.body.rate.confidenceStatus, 'unverified');
  assert.ok(await scalar('SELECT COUNT(*) FROM parking_rate_history WHERE rate_id = ?', [created.body.id]));
  const { saveRate } = await import('../src/services/parkingRates.js');
  await assert.rejects(saveRate({ ...forced.body.rate, isActive: 1 }), { code: 'RATE_OVERLAP' });

  const badSource = await api('POST', '/api/parking-rates/sources', { token, body: { name: 'Some official page', sourceType: 'official_website' } });
  assert.equal(badSource.status, 400);

  const admin = await api('GET', '/api/parking-rates/admin', { token });
  assert.equal(admin.status, 200);
  const coverage = admin.body.coverage;
  const activeMalls = await scalar("SELECT COUNT(*) FROM malls WHERE status = 'active'");
  assert.equal(coverage.totalActiveCarParks, activeMalls);
  assert.equal(coverage.carParksWithStructuredRates + coverage.carParksWithoutStructuredRates, activeMalls);
  assert.equal(coverage.activeRateRecords,
    coverage.officialSourceVerified + coverage.operatorConfirmed + coverage.manuallyCurated + coverage.userReported + coverage.needsReview
    + admin.body.rates.filter((rate) => rate.isActive && rate.verificationStatus === 'expired').length);
  assert.ok(admin.body.rates.some((rate) => rate.mallName && rate.facilityName));
});

test('Concurrent monitor runs deduplicate trip alerts, stop after cancellation and expire stale plans', async () => {
  const { evaluateTrips, notifyActive } = await import('../src/services/monitor.js');
  await createUser('monitor');
  const { id, token } = users.monitor;
  const mallId = mallIds[0];
  const plan = () => api('POST', '/api/trips', { token, body: { mallId } });
  assert.equal((await plan()).status, 201);
  const trip = await trips.findActiveTrip(id);
  await db.execute("UPDATE malls SET status = 'inactive' WHERE id = ?", [mallId]);
  try {
    await Promise.all([evaluateTrips(), evaluateTrips()]);
    const count = () => scalar('SELECT COUNT(*) FROM notifications WHERE user_id = ?', [id]);
    assert.equal(await count(), 1);
    await db.execute('UPDATE trip_plans SET planned_at = NOW() - INTERVAL 7 HOUR WHERE id = ?', [trip.id]);
    await evaluateTrips();
    assert.equal(await trips.findActiveTrip(id), null);
    assert.equal(await notifyActive(trip, 'risk', 'late alert'), null);
    assert.equal(await count(), 1);
  } finally {
    await db.execute("UPDATE malls SET status = 'active' WHERE id = ?", [mallId]);
  }
});
