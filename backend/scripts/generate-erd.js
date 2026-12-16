#!/usr/bin/env node
// Generates docs/erd/Parkwise_ERD.md from information_schema (SELECT statements only).
//   node scripts/generate-erd.js --database parkwise_e2e [--compare smart_parking] [--check]
// --compare lists tables, columns and indexes that exist in only one of the two databases.
// --check exits with status 1 when the committed ERD differs from the generated one.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.join(root, 'backend/.env'), override: true });
const OUT = path.join(root, 'docs/erd/Parkwise_ERD.md');

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const database = option('--database');
const compare = option('--compare');
const check = args.includes('--check');
if (!database || !/^\w+$/.test(database) || (compare && !/^\w+$/.test(compare))) {
  console.error('Usage: node scripts/generate-erd.js --database <name> [--compare <name>] [--check]');
  process.exit(2);
}

const LEGACY = {
  'users.reset_token_hash': 'Legacy. Superseded by `password_reset_tokens`; not read or written by the application.',
  'users.reset_token_expires': 'Legacy. Superseded by `password_reset_tokens`; not read or written by the application.',
  'parking_rates.confidence_status': 'Legacy label kept for older clients; derived from `verification_status` on every write.',
  'parking_facilities.rate_description': 'Free-text rate shown only when no structured rate exists; never used for cost estimates.'
};
const NOTES = {
  'parking_rate_history.rate_id': 'Application reference to parking_rates.id. Indexed without a database foreign key.',
  'parking_rate_history.snapshot': 'Prior rate and its steps captured during a rate change.',
  'parking_rates.zone': 'Tariff zone selected for a quote.',
  'parking_rates.grace_minutes': 'Maximum free exit period. Longer stays use the full duration.',
  'parking_rates.rule_code': 'Optional identifier for conditional pricing.',
  'notifications.trigger_key': 'Unique with user_id when present. Trip alerts encode the trip and trigger here.',
  'trip_plans.last_level': 'Last crowding band observed by the monitor.',
  'mall_events.source_url': 'Source for the event schedule.',
  'users.session_version': 'Incremented on password change, password reset and "sign out of all devices"; tokens carrying an older value are rejected.',
  'parking_rates.verification_status': 'official_verified, operator_confirmed, manually_curated, user_reported, needs_review or expired. Only the first two count as confirmed; needs_review and expired are never priced.',
  'parking_rates.source_reference': 'Evidence for the rate (URL or operator reference). Required for official_verified and operator_confirmed.',
  'password_reset_tokens.token_hash': 'SHA-256 of the emailed token; the raw token is never stored.',
  'interaction_logs.user_id': 'Nullable: anonymous activity and deleted accounts keep a mall-level signal.',
  'users.usual_mall_id': 'Nullable preferred car park.'
};

const pool = mysql.createPool({
  host: process.env.DB_HOST === 'localhost' ? '127.0.0.1' : process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  connectionLimit: 2
});

async function describe(schema) {
  const [tables] = await pool.query(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME", [schema]);
  if (!tables.length) throw new Error(`Database ${schema} has no tables or does not exist.`);
  const [columns] = await pool.query(
    `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS name, DATA_TYPE AS dataType, COLUMN_TYPE AS columnType,
            IS_NULLABLE AS nullable, COLUMN_KEY AS columnKey, COLUMN_DEFAULT AS defaultValue
       FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION`, [schema]);
  const [foreignKeys] = await pool.query(
    `SELECT k.TABLE_NAME AS tableName, k.COLUMN_NAME AS columnName, k.REFERENCED_TABLE_NAME AS refTable,
            k.REFERENCED_COLUMN_NAME AS refColumn, r.DELETE_RULE AS onDelete, k.CONSTRAINT_NAME AS name
       FROM information_schema.KEY_COLUMN_USAGE k
       JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA = k.TABLE_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
      WHERE k.TABLE_SCHEMA = ? ORDER BY k.TABLE_NAME, k.COLUMN_NAME`, [schema]);
  const [indexes] = await pool.query(
    `SELECT TABLE_NAME AS tableName, INDEX_NAME AS name, NON_UNIQUE AS nonUnique,
            GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS columns
       FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? GROUP BY TABLE_NAME, INDEX_NAME, NON_UNIQUE
      ORDER BY TABLE_NAME, INDEX_NAME`, [schema]);
  const [[version]] = await pool.query('SELECT VERSION() AS v');
  return { tables: tables.map((t) => t.name), columns, foreignKeys, indexes, version: version.v };
}

const mermaidType = (c) => c.dataType.replace(/[^a-z]/gi, '') || 'value';

function render(schema, s, diff) {
  const lines = [];
  const fkByColumn = new Map(s.foreignKeys.map((f) => [`${f.tableName}.${f.columnName}`, f]));
  const uniqueColumns = new Set(s.indexes.filter((i) => !i.nonUnique && i.name !== 'PRIMARY' && !i.columns.includes(',')).map((i) => `${i.tableName}.${i.columns}`));
  const pkColumns = new Set(s.indexes.filter((i) => i.name === 'PRIMARY').flatMap((i) => i.columns.split(',').map((c) => `${i.tableName}.${c}`)));

  lines.push('# Parkwise Entity-Relationship Diagram', '');
  lines.push('<!-- Generated by backend/scripts/generate-erd.js from information_schema. Do not edit by hand; rerun the script. -->', '');
  lines.push(`Schema snapshot of \`${schema}\` on MySQL ${s.version}. The reference build uses \`database/schema/001_initial.sql\`, \`database/seed/001_malls.sql\` and the application bootstrap. Upgraded installations may retain legacy columns.`, '');
  lines.push(`Run \`cd backend && node scripts/generate-erd.js --database ${schema}${diff ? ` --compare ${diff.other}` : ''}\` to regenerate. Add \`--check\` to check for differences.`, '');
  lines.push('See the [schema audit and UML diagrams](../system-design/Parkwise_Diagrams.md). The ERD draws enforced foreign keys. The application links `parking_rate_history.rate_id` to `parking_rates.id` without a foreign key.', '');

  lines.push('## 1. Tables', '');
  lines.push(`${s.tables.length} tables: ${s.tables.map((t) => `\`${t}\``).join(', ')}.`, '');

  lines.push('## 2. Relationships (foreign keys)', '');
  lines.push('| Child column | Parent | ON DELETE | Constraint |', '| --- | --- | --- | --- |');
  for (const f of s.foreignKeys) lines.push(`| \`${f.tableName}.${f.columnName}\` | \`${f.refTable}.${f.refColumn}\` | ${f.onDelete} | \`${f.name}\` |`);
  lines.push('');

  lines.push('## 3. Diagram', '', '```mermaid', 'erDiagram');
  for (const table of s.tables) {
    lines.push(`    ${table} {`);
    for (const c of s.columns.filter((col) => col.tableName === table)) {
      const key = `${table}.${c.name}`;
      const keys = [pkColumns.has(key) && 'PK', fkByColumn.has(key) && 'FK', uniqueColumns.has(key) && 'UK'].filter(Boolean).join(', ');
      const comment = LEGACY[key] ? 'LEGACY' : c.nullable === 'YES' ? 'nullable' : '';
      lines.push(`        ${mermaidType(c)} ${c.name}${keys ? ` ${keys}` : ''}${comment ? ` "${comment}"` : ''}`);
    }
    lines.push('    }');
  }
  for (const f of s.foreignKeys) {
    const child = s.columns.find((c) => c.tableName === f.tableName && c.name === f.columnName);
    const left = child?.nullable === 'YES' ? '|o' : '||';
    const isUniqueChild = pkColumns.has(`${f.tableName}.${f.columnName}`) && s.indexes.filter((i) => i.tableName === f.tableName && i.name === 'PRIMARY')[0]?.columns === f.columnName;
    const edge = pkColumns.has(`${f.tableName}.${f.columnName}`) ? '--' : '..';
    lines.push(`    ${f.refTable} ${left}${edge}${isUniqueChild ? 'o|' : 'o{'} ${f.tableName} : "${f.columnName}"`);
  }
  lines.push('```', '');

  lines.push('## 4. Columns', '');
  for (const table of s.tables) {
    lines.push(`### \`${table}\``, '', '| Column | Type | Null | Key | Default | Notes |', '| --- | --- | --- | --- | --- | --- |');
    for (const c of s.columns.filter((col) => col.tableName === table)) {
      const key = `${table}.${c.name}`;
      const f = fkByColumn.get(key);
      const keys = [pkColumns.has(key) && 'PK', f && `FK → ${f.refTable}`, uniqueColumns.has(key) && 'UK'].filter(Boolean).join(', ');
      const note = LEGACY[key] ? `**${LEGACY[key]}**` : (NOTES[key] || '');
      const def = c.defaultValue == null ? '' : `\`${String(c.defaultValue).replace(/\|/g, '\\|')}\``;
      lines.push(`| \`${c.name}\` | \`${c.columnType.replace(/\|/g, '\\|')}\` | ${c.nullable === 'YES' ? 'yes' : 'no'} | ${keys} | ${def} | ${note.replace(/\|/g, '\\|')} |`);
    }
    const idx = s.indexes.filter((i) => i.tableName === table && i.name !== 'PRIMARY');
    if (idx.length) lines.push('', `Indexes: ${idx.map((i) => `\`${i.name}\` (${i.columns}${i.nonUnique ? '' : ', unique'})`).join('; ')}.`);
    lines.push('');
  }

  lines.push('## 5. Legacy fields', '');
  for (const [key, text] of Object.entries(LEGACY)) {
    const [table, column] = key.split('.');
    const present = s.columns.some((c) => c.tableName === table && c.name === column);
    lines.push(`- \`${key}\`${present ? '' : ' (not in this database; present only in databases created by older scripts)'}: ${text}`);
  }
  lines.push('', 'Legacy columns are kept during this upgrade. Removing them needs a separate, tested migration.', '');

  if (diff) {
    lines.push(`## 6. Differences from \`${diff.other}\``, '');
    lines.push(`Read-only comparison of \`${schema}\` against \`${diff.other}\` (structure only; no rows read). If \`${diff.other}\` has not been upgraded yet, items that exist only in \`${schema}\` are what the upgrade adds; items that exist only in \`${diff.other}\` are legacy objects the upgrade keeps.`, '');
    if (!diff.items.length) lines.push('No structural differences.');
    for (const item of diff.items) lines.push(`- ${item}`);
    lines.push('');
  }
  return `${lines.join('\n')}`;
}

function structuralDiff(a, b, aName, bName) {
  const items = [];
  const cols = (s) => new Map(s.columns.map((c) => [`${c.tableName}.${c.name}`, c.columnType + (c.nullable === 'YES' ? ' NULL' : ' NOT NULL')]));
  const idx = (s) => new Set(s.indexes.map((i) => `${i.tableName}.${i.name}(${i.columns})`));
  for (const t of b.tables.filter((t) => !a.tables.includes(t))) items.push(`Table \`${t}\` exists only in \`${bName}\`.`);
  for (const t of a.tables.filter((t) => !b.tables.includes(t))) items.push(`Table \`${t}\` exists only in \`${aName}\`.`);
  const [ca, cb] = [cols(a), cols(b)];
  for (const k of cb.keys()) {
    if (!ca.has(k)) items.push(`Column \`${k}\` exists only in \`${bName}\`${LEGACY[k] ? ' (legacy)' : ''}.`);
  }
  for (const [k, v] of ca) {
    if (!cb.has(k)) items.push(`Column \`${k}\` exists only in \`${aName}\`.`);
    else if (cb.get(k) !== v) items.push(`Column \`${k}\` is \`${v}\` in \`${aName}\` but \`${cb.get(k)}\` in \`${bName}\`.`);
  }
  const [ia, ib] = [idx(a), idx(b)];
  for (const k of ib) if (!ia.has(k)) items.push(`Index \`${k}\` exists only in \`${bName}\`.`);
  for (const k of ia) if (!ib.has(k)) items.push(`Index \`${k}\` exists only in \`${aName}\`.`);
  return items;
}

try {
  const schema = await describe(database);
  const diff = compare ? { other: compare, items: structuralDiff(schema, await describe(compare), database, compare) } : null;
  const output = `${render(database, schema, diff)}\n`;
  if (check) {
    const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (current !== output) { console.error(`${path.relative(root, OUT)} is out of date; rerun without --check.`); process.exitCode = 1; }
    else console.log(`${path.relative(root, OUT)} matches ${database}.`);
  } else {
    fs.writeFileSync(OUT, output);
    console.log(`Wrote ${path.relative(root, OUT)} from ${database} (${schema.tables.length} tables, ${schema.foreignKeys.length} foreign keys)${diff ? `; ${diff.items.length} differences from ${compare}` : ''}.`);
  }
} finally {
  await pool.end();
}
