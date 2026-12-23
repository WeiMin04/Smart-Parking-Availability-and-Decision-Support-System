#!/usr/bin/env node
/**
 * Builds the disposable browser-test database (default parkwise_e2e) from
 * database/schema/001_initial.sql + seed + the runtime bootstrap, then creates one driver and
 * one administrator test account with random passwords. Credentials are written to
 * e2e/.e2e-accounts.json (git-ignored) and never printed. DB_NAME is never touched.
 *   node scripts/prepare-e2e-db.js [--db parkwise_e2e]
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
dotenv.config({ path: path.resolve(here, '../.env') });

const argIndex = process.argv.indexOf('--db');
const target = argIndex > -1 ? process.argv[argIndex + 1] : 'parkwise_e2e';
if (!/^parkwise_e2e\w*$/.test(target) || target === process.env.DB_NAME) {
  console.error(`Refusing to use ${target}: the E2E database name must start with parkwise_e2e and differ from DB_NAME.`);
  process.exit(2);
}

function sqlFor(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8')
    .split('\n').filter((line) => !/^\s*(USE\s|CREATE DATABASE|-- Active:)/i.test(line)).join('\n');
}

const conn = {
  host: process.env.DB_HOST === 'localhost' ? '127.0.0.1' : process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  serverPublicKey: process.env.DB_SERVER_PUBLIC_KEY,
  password: process.env.DB_PASSWORD,
  multipleStatements: true
};

const admin = await mysql.createConnection(conn);
await admin.query(`DROP DATABASE IF EXISTS \`${target}\``);
await admin.query(`CREATE DATABASE \`${target}\``);
await admin.changeUser({ database: target });
await admin.query(sqlFor('database/schema/001_initial.sql'));
await admin.query(sqlFor('database/seed/001_malls.sql'));

const bootstrap = spawnSync(process.execPath, [path.join(here, 'run-bootstrap.js')], {
  env: { ...process.env, TEST_DB_NAME: target, DEMO_MODE: 'false' },
  encoding: 'utf8'
});
if (bootstrap.status !== 0) {
  console.error('Bootstrap failed:', (bootstrap.stderr || bootstrap.stdout).trim());
  process.exit(1);
}

const accounts = {};
for (const [key, role] of [['driver', 'driver'], ['admin', 'admin']]) {
  const email = `e2e-${key}@parkwise.test`;
  const password = `E2e-${crypto.randomBytes(9).toString('base64url')}`;
  await admin.query('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)', [`E2E ${key}`, email, await bcrypt.hash(password, 10), role]);
  accounts[key] = { email, password };
}
const [[{ connected }]] = await admin.query('SELECT DATABASE() AS connected');
await admin.end();

const out = path.join(root, 'e2e/.e2e-accounts.json');
fs.writeFileSync(out, `${JSON.stringify({ database: connected, createdAt: new Date().toISOString(), ...accounts }, null, 2)}\n`, { mode: 0o600 });
console.log(`Prepared ${connected}; test accounts written to e2e/.e2e-accounts.json`);
