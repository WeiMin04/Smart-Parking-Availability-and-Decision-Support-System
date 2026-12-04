#!/usr/bin/env node
/**
 * Migration verification against disposable databases only:
 *   parkwise_verify_sqlchain  - applies database/schema/*.sql in order (plain SQL path)
 *   parkwise_verify_fresh     - 001_initial.sql + seed + runtime bootstrap (x2 for idempotency)
 *   parkwise_verify_upgrade   - mysqldump copy of DB_NAME + runtime bootstrap (x2)
 * The live DB_NAME database is only read (mysqldump), never modified.
 * Writes docs/evidence/migration-verification.json. Pass --keep to keep the databases.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
dotenv.config({ path: path.resolve(here, '../.env') });

const LIVE_DB = process.env.DB_NAME;
const DBS = { sqlchain: 'parkwise_verify_sqlchain', fresh: 'parkwise_verify_fresh', upgrade: 'parkwise_verify_upgrade' };
const conn = {
  host: process.env.DB_HOST === 'localhost' ? '127.0.0.1' : process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD
};
const TABLES = [
  'users', 'malls', 'parking_facilities', 'interaction_logs', 'notifications', 'saved_malls', 'trip_plans',
  'mall_events', 'situation_reports', 'parking_rate_sources', 'parking_rates', 'parking_rate_steps', 'password_reset_tokens'
];

function sqlFor(file) {
  return fs.readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => !/^\s*(USE\s|CREATE DATABASE|-- Active:)/i.test(line))
    .join('\n');
}

function statements(sql) {
  return sql.split(/;\s*(?:\n|$)/).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);
}

async function recreate(admin, name) {
  if (!name.startsWith('parkwise_verify_')) throw new Error(`Refusing to recreate ${name}`);
  await admin.query(`DROP DATABASE IF EXISTS \`${name}\``);
  await admin.query(`CREATE DATABASE \`${name}\``);
}

function bootstrap(dbName) {
  const result = spawnSync(process.execPath, [path.join(here, 'run-bootstrap.js')], {
    env: { ...process.env, TEST_DB_NAME: dbName },
    encoding: 'utf8'
  });
  return { ok: result.status === 0, output: (result.stdout + result.stderr).trim() };
}

async function counts(admin, dbName) {
  const out = {};
  for (const table of TABLES) {
    try {
      const [[row]] = await admin.query(`SELECT COUNT(*) n FROM \`${dbName}\`.\`${table}\``);
      out[table] = Number(row.n);
    } catch {
      out[table] = null;
    }
  }
  try {
    const [[row]] = await admin.query(`SELECT SUM(user_id IS NOT NULL) signedIn, SUM(user_id IS NULL) anon FROM \`${dbName}\`.interaction_logs`);
    out.interaction_logs_signed_in = Number(row.signedIn) || 0;
    out.interaction_logs_anonymous = Number(row.anon) || 0;
  } catch { /* table missing */ }
  try {
    const [rows] = await admin.query(`SELECT data_source, COUNT(*) n FROM \`${dbName}\`.interaction_logs GROUP BY data_source`);
    out.interaction_logs_by_source = Object.fromEntries(rows.map((r) => [r.data_source, Number(r.n)]));
  } catch {
    out.interaction_logs_by_source = 'data_source column missing';
  }
  return out;
}

async function schema(admin, dbName) {
  const [cols] = await admin.query(
    `SELECT TABLE_NAME t, COLUMN_NAME c, COLUMN_TYPE ty, IS_NULLABLE n, COLUMN_DEFAULT d
     FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY t, c`, [dbName]);
  const [idx] = await admin.query(
    `SELECT TABLE_NAME t, INDEX_NAME i, NON_UNIQUE nu, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) cols
     FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? GROUP BY t, i, nu ORDER BY t, i`, [dbName]);
  const [fks] = await admin.query(
    `SELECT k.TABLE_NAME t, k.COLUMN_NAME c, k.REFERENCED_TABLE_NAME rt, k.REFERENCED_COLUMN_NAME rc, r.DELETE_RULE del
     FROM information_schema.KEY_COLUMN_USAGE k
     JOIN information_schema.REFERENTIAL_CONSTRAINTS r
       ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
     WHERE k.TABLE_SCHEMA = ? AND k.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY t, c`, [dbName]);
  return {
    columns: cols.map((r) => `${r.t}.${r.c} ${r.ty} null=${r.n} default=${r.d}`),
    indexes: idx.map((r) => `${r.t}.${r.i} unique=${r.nu === 0 ? 'yes' : 'no'} (${r.cols})`),
    foreignKeys: fks.map((r) => `${r.t}.${r.c} -> ${r.rt}.${r.rc} ON DELETE ${r.del}`)
  };
}

function diff(left, right) {
  const out = {};
  for (const key of Object.keys(left)) {
    const a = new Set(left[key]);
    const b = new Set(right[key]);
    out[key] = { onlyFresh: [...a].filter((x) => !b.has(x)), onlyUpgrade: [...b].filter((x) => !a.has(x)) };
  }
  return out;
}

async function orphanCheck(admin, dbName, foreignKeys) {
  const results = [];
  for (const fk of foreignKeys) {
    const match = fk.match(/^(\w+)\.(\w+) -> (\w+)\.(\w+)/);
    if (!match) continue;
    const [, t, c, rt, rc] = match;
    const [[row]] = await admin.query(
      `SELECT COUNT(*) n FROM \`${dbName}\`.\`${t}\` x LEFT JOIN \`${dbName}\`.\`${rt}\` y ON x.\`${c}\` = y.\`${rc}\`
       WHERE x.\`${c}\` IS NOT NULL AND y.\`${rc}\` IS NULL`);
    results.push({ relation: `${t}.${c} -> ${rt}.${rc}`, orphans: Number(row.n) });
  }
  return results;
}

async function main() {
  const admin = await mysql.createConnection({ ...conn, multipleStatements: true });
  const [[version]] = await admin.query('SELECT VERSION() v');
  const report = { generatedAt: new Date().toISOString(), mysqlVersion: version.v, liveDatabase: LIVE_DB };

  // 1. Plain SQL chain on an empty database, applied twice: the second pass proves re-runs are safe.
  await recreate(admin, DBS.sqlchain);
  await admin.changeUser({ database: DBS.sqlchain });
  const files = fs.readdirSync(path.join(root, 'database/schema')).filter((f) => f.endsWith('.sql')).sort();
  const applyChain = async () => {
    const results = [];
    for (const file of files) {
      const failures = [];
      for (const statement of statements(sqlFor(path.join(root, 'database/schema', file)))) {
        try { await admin.query(statement); } catch (error) {
          failures.push(`${error.code}: ${error.sqlMessage || error.message}`);
        }
      }
      results.push({ file, ok: failures.length === 0, failures });
    }
    return results;
  };
  report.sqlChain = await applyChain();
  const chainSchemaRun1 = await schema(admin, DBS.sqlchain);
  report.sqlChainRerun = await applyChain();
  report.sqlChainRerunSchemaDiff = diff(chainSchemaRun1, await schema(admin, DBS.sqlchain));

  // 2. Fresh install via the documented path.
  await recreate(admin, DBS.fresh);
  await admin.changeUser({ database: DBS.fresh });
  for (const file of ['database/schema/001_initial.sql', 'database/seed/001_malls.sql']) {
    for (const statement of statements(sqlFor(path.join(root, file)))) await admin.query(statement);
  }
  const freshRun1 = bootstrap(DBS.fresh);
  const freshAfter1 = await counts(admin, DBS.fresh);
  const freshRun2 = bootstrap(DBS.fresh);
  const freshAfter2 = await counts(admin, DBS.fresh);
  report.fresh = { bootstrapRun1: freshRun1, bootstrapRun2: freshRun2, countsAfterRun1: freshAfter1, countsAfterRun2: freshAfter2 };

  // 3. Upgrade a copy of the live database.
  await recreate(admin, DBS.upgrade);
  const dump = spawnSync('mysqldump', [
    '-h', conn.host, '-P', String(conn.port), '-u', conn.user, '--no-tablespaces', '--single-transaction', LIVE_DB
  ], { env: { ...process.env, MYSQL_PWD: conn.password }, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  if (dump.status !== 0) throw new Error(`mysqldump failed: ${dump.stderr}`);
  const load = spawnSync('mysql', ['-h', conn.host, '-P', String(conn.port), '-u', conn.user, DBS.upgrade], {
    env: { ...process.env, MYSQL_PWD: conn.password }, input: dump.stdout, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024
  });
  if (load.status !== 0) throw new Error(`restore failed: ${load.stderr}`);
  const upgradeBefore = await counts(admin, DBS.upgrade);
  const schemaBefore = await schema(admin, DBS.upgrade);
  const upgradeRun1 = bootstrap(DBS.upgrade);
  const upgradeAfter1 = await counts(admin, DBS.upgrade);
  const upgradeRun2 = bootstrap(DBS.upgrade);
  const upgradeAfter2 = await counts(admin, DBS.upgrade);
  report.upgrade = {
    bootstrapRun1: upgradeRun1,
    bootstrapRun2: upgradeRun2,
    countsBefore: upgradeBefore,
    countsAfterRun1: upgradeAfter1,
    countsAfterRun2: upgradeAfter2,
    schemaAddedByUpgrade: diff(schemaBefore, await schema(admin, DBS.upgrade))
  };

  const freshSchema = await schema(admin, DBS.fresh);
  const upgradeSchema = await schema(admin, DBS.upgrade);
  report.freshVsUpgradeSchemaDiff = diff(freshSchema, upgradeSchema);
  report.sqlChainVsBootstrapSchemaDiff = diff(await schema(admin, DBS.sqlchain), freshSchema);
  report.freshSchema = freshSchema;
  report.orphans = {
    fresh: await orphanCheck(admin, DBS.fresh, freshSchema.foreignKeys),
    upgrade: await orphanCheck(admin, DBS.upgrade, upgradeSchema.foreignKeys)
  };

  if (!process.argv.includes('--keep')) {
    for (const name of Object.values(DBS)) await admin.query(`DROP DATABASE IF EXISTS \`${name}\``);
  }
  await admin.end();

  const outDir = path.join(root, 'docs/evidence');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'migration-verification.json'), JSON.stringify(report, null, 2));

  const summary = {
    sqlChain: report.sqlChain.map((r) => `${r.file}: ${r.ok ? 'ok' : `FAILED (${r.failures.length})`}`),
    sqlChainRerunFailures: report.sqlChainRerun.filter((r) => !r.ok).map((r) => ({ file: r.file, failures: r.failures })),
    sqlChainRerunSchemaChanged: Object.values(report.sqlChainRerunSchemaDiff).some((v) => v.onlyFresh.length || v.onlyUpgrade.length),
    sqlChainVsBootstrapDiffCounts: Object.fromEntries(Object.entries(report.sqlChainVsBootstrapSchemaDiff)
      .map(([k, v]) => [k, { onlyChain: v.onlyFresh.length, onlyBootstrap: v.onlyUpgrade.length }])),
    freshBootstrap: [freshRun1.ok, freshRun2.ok],
    upgradeBootstrap: [upgradeRun1.ok, upgradeRun2.ok],
    freshIdempotent: JSON.stringify(freshAfter1) === JSON.stringify(freshAfter2),
    upgradeIdempotent: JSON.stringify(upgradeAfter1) === JSON.stringify(upgradeAfter2),
    freshVsUpgradeDiffCounts: Object.fromEntries(Object.entries(report.freshVsUpgradeSchemaDiff)
      .map(([k, v]) => [k, { onlyFresh: v.onlyFresh.length, onlyUpgrade: v.onlyUpgrade.length }])),
    orphanRelationsWithRows: [...report.orphans.fresh, ...report.orphans.upgrade].filter((o) => o.orphans > 0)
  };
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
