/**
 * Password-reset delivery (SMTP via a mock transport) and JWT session revocation, against a
 * disposable database (parkwise_itest_auth). No real email is sent and DB_NAME is never used.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const TEST_DB = 'parkwise_itest_auth';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
dotenv.config({ path: path.resolve(here, '../.env') });
process.env.TEST_DB_NAME = TEST_DB;
for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'SMTP_SECURE', 'APP_BASE_URL', 'DEMO_MODE']) delete process.env[key];

const adminConfig = {
  host: process.env.DB_HOST === 'localhost' ? '127.0.0.1' : process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  serverPublicKey: process.env.DB_SERVER_PUBLIC_KEY,
  password: process.env.DB_PASSWORD,
  multipleStatements: true
};
const SMTP_ENV = { SMTP_HOST: 'smtp.mock.invalid', SMTP_PORT: '587', SMTP_FROM: 'Parkwise <no-reply@parkwise.test>', APP_BASE_URL: 'http://localhost:5173' };

let server;
let baseUrl;
let db;
let jwt;
let bcrypt;
let mailer;
let passwordReset;
const users = {};

function sqlFile(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8')
    .split('\n').filter((line) => !/^\s*(USE\s|CREATE DATABASE|-- Active:)/i.test(line)).join('\n');
}

async function api(method, url, { token, body } = {}) {
  const response = await fetch(`${baseUrl}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: response.status, body: json, raw: text };
}

async function login(email, password) {
  return api('POST', '/api/auth/login', { body: { email, password } });
}

async function createUser(key, role = 'driver') {
  const hash = await bcrypt.hash('Password123!', 4);
  const [result] = await db.execute('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)', [`Test ${key}`, `${key}@itest.local`, hash, role]);
  users[key] = { id: result.insertId, email: `${key}@itest.local` };
  return users[key];
}

function withSmtp(fn) {
  return async () => {
    Object.assign(process.env, SMTP_ENV);
    try { await fn(); } finally { for (const key of Object.keys(SMTP_ENV)) delete process.env[key]; mailer.setMailTransport(null); }
  };
}

function mockTransport({ fail = false } = {}) {
  const sent = [];
  return { sent, sendMail: async (message) => { if (fail) { const error = new Error('Connection refused'); error.code = 'ECONNECTION'; throw error; } sent.push(message); return { messageId: 'mock' }; } };
}

/** Captures everything written to the console while `fn` runs. */
async function captureLogs(fn) {
  const lines = [];
  const originals = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const name of Object.keys(originals)) console[name] = (...args) => lines.push(args.map(String).join(' '));
  try { await fn(); } finally { Object.assign(console, originals); }
  return lines.join('\n');
}

function tokenFromMail(message) {
  const match = message.text.match(/#reset=([a-f0-9]{64})/);
  return match ? match[1] : null;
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
  jwt = (await import('jsonwebtoken')).default;
  bcrypt = (await import('bcryptjs')).default;
  mailer = await import('../src/services/mailer.js');
  passwordReset = await import('../src/services/passwordReset.js');

  const express = (await import('express')).default;
  const app = express();
  app.use(express.json());
  app.use('/api/auth', (await import('../src/routes/auth.js')).default);
  app.use('/api/malls', (await import('../src/routes/malls.js')).default);
  app.use('/api/admin', (await import('../src/routes/admin.js')).default);
  app.use((error, _req, res, _next) => res.status(500).json({ message: 'An unexpected server error occurred.', debug: error.message }));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  for (const key of ['reset1', 'reset2', 'reset3', 'device', 'legacy', 'gone']) await createUser(key);
  await createUser('boss', 'admin');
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

test('1. Without SMTP configuration the request is answered honestly and no usable token is created', async () => {
  const response = await api('POST', '/api/auth/forgot-password', { body: { email: users.reset1.email } });
  assert.equal(response.status, 200);
  assert.equal(response.body.deliveryConfigured, false);
  assert.match(response.body.message, /not set up/);
  const [[{ n }]] = await db.execute('SELECT COUNT(*) n FROM password_reset_tokens WHERE user_id = ?', [users.reset1.id]);
  assert.equal(Number(n), 0);
});

test('2. Known and unknown addresses get an identical response; only the known one receives an email', withSmtp(async () => {
  const transport = mockTransport();
  mailer.setMailTransport(transport);
  const known = await api('POST', '/api/auth/forgot-password', { body: { email: users.reset1.email } });
  const unknown = await api('POST', '/api/auth/forgot-password', { body: { email: 'nobody@itest.local' } });
  await mailer.flushDeliveries();
  assert.equal(known.status, unknown.status);
  assert.deepEqual(known.body, unknown.body);
  assert.equal(known.body.deliveryConfigured, true);
  assert.equal(transport.sent.length, 1);
  assert.equal(transport.sent[0].to, users.reset1.email);
  assert.equal(transport.sent[0].from, SMTP_ENV.SMTP_FROM);
}));

test('3. The emailed link carries the token in the URL fragment; only its SHA-256 hash is stored and it is never logged or returned', withSmtp(async () => {
  const transport = mockTransport();
  mailer.setMailTransport(transport);
  let response;
  const logs = await captureLogs(async () => {
    response = await api('POST', '/api/auth/forgot-password', { body: { email: users.reset2.email } });
    await mailer.flushDeliveries();
  });
  const raw = tokenFromMail(transport.sent[0]);
  assert.ok(raw, 'token present in the email');
  assert.ok(transport.sent[0].text.includes(`${SMTP_ENV.APP_BASE_URL}/#reset=${raw}`));
  assert.equal(response.raw.includes(raw), false);
  assert.equal(logs.includes(raw), false);
  const [[row]] = await db.execute('SELECT token_hash FROM password_reset_tokens WHERE user_id = ? ORDER BY id DESC LIMIT 1', [users.reset2.id]);
  assert.equal(row.token_hash, passwordReset.hashResetToken(raw));
  assert.notEqual(row.token_hash, raw);
}));

test('4. An SMTP failure keeps the generic response, logs only an error code, and voids the undelivered token', withSmtp(async () => {
  mailer.setMailTransport(mockTransport({ fail: true }));
  let response;
  const logs = await captureLogs(async () => {
    response = await api('POST', '/api/auth/forgot-password', { body: { email: users.reset3.email } });
    await mailer.flushDeliveries();
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.deliveryConfigured, true);
  assert.match(logs, /not delivered \(ECONNECTION\)/);
  assert.equal(logs.includes(users.reset3.email), false, 'the address is not logged');
  const [[{ n }]] = await db.execute('SELECT COUNT(*) n FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL', [users.reset3.id]);
  assert.equal(Number(n), 0);
}));

test('5. Resetting with the emailed token works once and revokes every existing session', withSmtp(async () => {
  const transport = mockTransport();
  mailer.setMailTransport(transport);
  const session = await login(users.reset1.email, 'Password123!');
  assert.equal((await api('GET', '/api/auth/me', { token: session.body.token })).status, 200);
  await api('POST', '/api/auth/forgot-password', { body: { email: users.reset1.email } });
  await mailer.flushDeliveries();
  const raw = tokenFromMail(transport.sent[0]);
  const reset = await api('POST', '/api/auth/reset-password', { body: { token: raw, newPassword: 'BrandNew789!' } });
  assert.equal(reset.status, 200);
  assert.equal((await api('GET', '/api/auth/me', { token: session.body.token })).status, 401, 'old session revoked');
  assert.equal((await api('POST', '/api/auth/reset-password', { body: { token: raw, newPassword: 'Another789!' } })).status, 400, 'token is single-use');
  assert.equal((await login(users.reset1.email, 'Password123!')).status, 401);
  const fresh = await login(users.reset1.email, 'BrandNew789!');
  assert.equal(fresh.status, 200);
  assert.equal((await api('GET', '/api/auth/me', { token: fresh.body.token })).status, 200);
}));

test('6. Changing the password signs out other devices and returns a working token for this one', async () => {
  const phone = await login(users.device.email, 'Password123!');
  const laptop = await login(users.device.email, 'Password123!');
  const change = await api('PATCH', '/api/auth/password', { token: laptop.body.token, body: { currentPassword: 'Password123!', newPassword: 'Changed456!' } });
  assert.equal(change.status, 200);
  assert.ok(change.body.token);
  assert.equal(change.body.user.sessionVersion, undefined, 'internal session counter is not exposed');
  assert.equal((await api('GET', '/api/auth/me', { token: phone.body.token })).status, 401);
  assert.equal((await api('GET', '/api/auth/me', { token: laptop.body.token })).status, 401);
  assert.equal((await api('GET', '/api/auth/me', { token: change.body.token })).status, 200);
});

test('7. A wrong current password is rejected with 400 and does not end the session', async () => {
  const session = await login(users.device.email, 'Changed456!');
  const wrong = await api('PATCH', '/api/auth/password', { token: session.body.token, body: { currentPassword: 'nope-nope', newPassword: 'Whatever123!' } });
  assert.equal(wrong.status, 400);
  assert.equal((await api('GET', '/api/auth/me', { token: session.body.token })).status, 200);
});

test('8. Sign out on all devices revokes every token for the account', async () => {
  const a = await login(users.device.email, 'Changed456!');
  const b = await login(users.device.email, 'Changed456!');
  assert.equal((await api('POST', '/api/auth/logout-all', { token: a.body.token })).status, 200);
  assert.equal((await api('GET', '/api/auth/me', { token: a.body.token })).status, 401);
  assert.equal((await api('GET', '/api/auth/me', { token: b.body.token })).status, 401);
});

test('9. Tokens issued before session versions existed (no sv claim) stay valid until the first revocation', async () => {
  const legacy = jwt.sign({ id: users.legacy.id, role: 'driver', name: 'Test legacy' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  assert.equal((await api('GET', '/api/auth/me', { token: legacy })).status, 200);
  await db.execute('UPDATE users SET session_version = session_version + 1 WHERE id = ?', [users.legacy.id]);
  assert.equal((await api('GET', '/api/auth/me', { token: legacy })).status, 401);
});

test('10. Role comes from the database: a demoted administrator loses admin access with the same token', async () => {
  const session = await login(users.boss.email, 'Password123!');
  assert.equal((await api('GET', '/api/admin/summary', { token: session.body.token })).status, 200);
  await db.execute("UPDATE users SET role = 'driver' WHERE id = ?", [users.boss.id]);
  assert.equal((await api('GET', '/api/admin/summary', { token: session.body.token })).status, 403);
  await db.execute("UPDATE users SET role = 'admin' WHERE id = ?", [users.boss.id]);
});

test('11. A deleted account and a forged signature are both rejected; a revoked token on a public route is treated as anonymous', async () => {
  const gone = await login(users.gone.email, 'Password123!');
  await db.execute('DELETE FROM users WHERE id = ?', [users.gone.id]);
  assert.equal((await api('GET', '/api/auth/me', { token: gone.body.token })).status, 401);
  const forged = jwt.sign({ id: users.device.id, role: 'admin', name: 'x', sv: 0 }, 'not-the-secret');
  assert.equal((await api('GET', '/api/auth/me', { token: forged })).status, 401);
  const publicCall = await api('GET', '/api/malls', { token: gone.body.token });
  assert.equal(publicCall.status, 200);
});

test('12. Mail configuration is validated: https is required in production and credentials must come as a pair', () => {
  assert.equal(mailer.mailerConfig({ ...SMTP_ENV }).configured, true);
  assert.match(mailer.mailerConfig({ ...SMTP_ENV, NODE_ENV: 'production' }).problems.join(), /https/);
  assert.equal(mailer.mailerConfig({ ...SMTP_ENV, NODE_ENV: 'production', APP_BASE_URL: 'https://parkwise.example' }).configured, true);
  assert.match(mailer.mailerConfig({ ...SMTP_ENV, SMTP_USER: 'mailer' }).problems.join(), /together/);
  assert.match(mailer.mailerConfig({}).problems.join(), /SMTP_HOST/);
  const email = mailer.passwordResetEmail({ name: '<b>x</b>', link: 'http://localhost:5173/#reset=abc', ttlMinutes: 20 });
  assert.equal(email.html.includes('<b>x</b>'), false, 'user-controlled name is escaped in HTML');
  assert.match(email.text, /20 minutes/);
});
