#!/usr/bin/env node
/**
 * Verified backup of the live database (DB_NAME). Read-only against DB_NAME:
 *   1. checks MySQL is reachable and DB_NAME exists
 *   2. mysqldump (schema + data, routines, triggers) to backups/<db>-<timestamp>.sql
 *   3. checks the file exists and is non-empty, records size and SHA-256
 *   4. restores it into a disposable parkwise_backupcheck_* database and compares exact
 *      row counts table by table, then drops only that disposable database
 *   5. writes backups/<file>.manifest.json and optionally docs/evidence/live-backup-manifest.json
 * Never prints the password. Never deletes a backup file.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
dotenv.config({ path: path.resolve(here, '../.env') });

const LIVE_DB = process.env.DB_NAME;
const conn = {
  host: process.env.DB_HOST === 'localhost' ? '127.0.0.1' : process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD
};
const childEnv = { ...process.env, MYSQL_PWD: conn.password };
const cliArgs = ['-h', conn.host, '-P', String(conn.port), '-u', conn.user];

async function exactCounts(admin, dbName) {
  const [tables] = await admin.query(
    "SELECT TABLE_NAME t FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' ORDER BY t",
    [dbName]
  );
  const out = {};
  for (const { t } of tables) {
    const [[row]] = await admin.query(`SELECT COUNT(*) n FROM \`${dbName}\`.\`${t}\``);
    out[t] = Number(row.n);
  }
  return out;
}

async function main() {
  if (!/^[a-zA-Z0-9_]+$/.test(LIVE_DB || '')) throw new Error('DB_NAME is not set in backend/.env.');
  const admin = await mysql.createConnection(conn);
  const [[server]] = await admin.query('SELECT VERSION() version, @@hostname hostname');
  const [[exists]] = await admin.query('SELECT COUNT(*) n FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [LIVE_DB]);
  if (!Number(exists.n)) throw new Error(`Database ${LIVE_DB} does not exist on ${conn.host}:${conn.port}.`);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(root, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${LIVE_DB}-${stamp}.sql`);

  const liveCountsBefore = await exactCounts(admin, LIVE_DB);
  const out = fs.openSync(file, 'wx', 0o600);
  const dump = spawnSync('mysqldump', [
    ...cliArgs, '--single-transaction', '--no-tablespaces', '--routines', '--triggers', '--hex-blob', ...(server.version.includes('MariaDB') ? [] : ['--set-gtid-purged=OFF']), LIVE_DB
  ], { env: childEnv, stdio: ['ignore', out, 'pipe'], encoding: 'utf8' });
  fs.closeSync(out);
  if (dump.status !== 0) throw new Error(`mysqldump failed: ${String(dump.stderr).replace(conn.password || '\u0000', '***')}`);

  const stat = fs.statSync(file);
  if (!stat.size) throw new Error(`Backup file ${file} is empty.`);
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

  const checkDb = `parkwise_backupcheck_${Date.now()}`;
  await admin.query(`CREATE DATABASE \`${checkDb}\``);
  let restoredCounts = null;
  let restoreError = null;
  try {
    const restore = spawnSync('mysql', [...cliArgs, checkDb], {
      env: childEnv, input: fs.readFileSync(file), maxBuffer: 1024 * 1024 * 1024
    });
    if (restore.status !== 0) restoreError = String(restore.stderr);
    else restoredCounts = await exactCounts(admin, checkDb);
  } finally {
    if (!checkDb.startsWith('parkwise_backupcheck_')) throw new Error('Refusing to drop a non-disposable database.');
    await admin.query(`DROP DATABASE IF EXISTS \`${checkDb}\``);
  }
  await admin.end();

  const mismatches = restoredCounts
    ? Object.keys(liveCountsBefore).filter((t) => liveCountsBefore[t] !== restoredCounts[t])
    : Object.keys(liveCountsBefore);
  const manifest = {
    createdAt: new Date().toISOString(),
    database: LIVE_DB,
    server: { host: conn.host, port: conn.port, mysqlVersion: server.version, hostname: server.hostname },
    file: path.relative(root, file),
    sizeBytes: stat.size,
    sha256,
    liveRowCounts: liveCountsBefore,
    restoreCheck: {
      disposableDatabase: checkDb,
      restored: !restoreError,
      error: restoreError,
      restoredRowCounts: restoredCounts,
      tablesWithCountMismatch: mismatches,
      disposableDatabaseDropped: true
    },
    verified: !restoreError && mismatches.length === 0
  };
  fs.writeFileSync(`${file}.manifest.json`, JSON.stringify(manifest, null, 2));
  if (process.env.WRITE_BACKUP_EVIDENCE === 'true') {
    const evidenceDir = path.join(root, 'docs/evidence');
    fs.mkdirSync(evidenceDir, { recursive: true });
    fs.writeFileSync(path.join(evidenceDir, 'live-backup-manifest.json'), JSON.stringify(manifest, null, 2));
  }
  console.log(JSON.stringify({ verified: manifest.verified, file: manifest.file, sizeBytes: stat.size, sha256, mismatches }, null, 2));
  if (!manifest.verified) process.exit(2);
}

main().catch((error) => {
  console.error(`Backup failed: ${error?.message || error}`);
  console.error('Manual fallback: mysqldump -h 127.0.0.1 -u <user> -p --single-transaction --routines --triggers smart_parking > smart_parking-backup.sql');
  process.exit(1);
});
