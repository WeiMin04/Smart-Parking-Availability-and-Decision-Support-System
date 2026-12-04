#!/usr/bin/env node
// Evaluation report from real activity only. Read-only: every query runs inside a MySQL
// READ ONLY transaction, and synthetic/demo rows are counted but never evaluated.
//   node scripts/run-evaluation-report.js --database <name> [--labels <file.json>] [--out <file.json>]
// Forecast metrics are reported only when FORECAST_EVALUATION_RULES are met; recommendation
// metrics only when a labels file from a documented user evaluation is supplied (see
// docs/testing/Evaluation_Framework.md). Otherwise the report states why no metric is given.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import {
  FORECAST_EVALUATION_RULES,
  RECOMMENDATION_EVALUATION_RULES,
  evaluateForecastChronological,
  evaluateRecommendationRanking,
  hourlySeriesFromRows
} from '../src/services/evaluation.js';

process.env.TZ = process.env.TZ || 'Asia/Kuala_Lumpur';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.join(root, 'backend/.env'), override: true });

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const database = option('--database');
const labelsPath = option('--labels');
const outPath = path.resolve(option('--out') || path.join(root, 'docs/evidence/evaluation-report.json'));
const HISTORY_DAYS = 56;
if (!database || !/^\w+$/.test(database)) {
  console.error('Usage: node scripts/run-evaluation-report.js --database <name> [--labels <file.json>] [--out <file.json>]');
  process.exit(2);
}

const connection = await mysql.createConnection({
  host: process.env.DB_HOST === 'localhost' ? '127.0.0.1' : process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database,
  timezone: '+08:00'
});

function loadLabels(file) {
  if (!file) return null;
  const parsed = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  const entries = Array.isArray(parsed.entries) ? parsed.entries : [];
  const rankings = new Map();
  const labels = [];
  for (const entry of entries) {
    if (entry.userId == null || !Array.isArray(entry.shownRanking)) continue;
    rankings.set(String(entry.userId), entry.shownRanking.map(Number));
    for (const mallId of entry.relevantMallIds || []) labels.push({ userId: entry.userId, mallId, relevant: true });
  }
  return { method: parsed.method || null, collectedFrom: parsed.collectedFrom || null, rankings, labels };
}

const report = {
  generatedAt: new Date().toISOString(),
  database,
  readOnly: true,
  timezone: process.env.TZ,
  scope: 'Forecast accuracy here means how well the forecast predicts the later behaviour-derived PDI score. PDI is not occupancy, so nothing in this report measures how full a car park is.',
  rules: { forecast: FORECAST_EVALUATION_RULES, recommendation: RECOMMENDATION_EVALUATION_RULES }
};

try {
  await connection.query('START TRANSACTION READ ONLY');
  const [[column]] = await connection.query(
    "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'interaction_logs' AND COLUMN_NAME = 'data_source'");
  if (!Number(column.n)) {
    report.status = 'schema_not_upgraded';
    report.reason = 'interaction_logs has no data_source column, so real activity cannot be separated from seeded synthetic rows. Upgrade the database (database/README.md) before evaluating.';
  } else {
    const [sources] = await connection.query(
      `SELECT data_source AS dataSource, COUNT(*) AS interactions, COUNT(DISTINCT user_id) AS signedInUsers,
              SUM(user_id IS NULL) AS anonymousInteractions, MIN(created_at) AS firstAt, MAX(created_at) AS lastAt
         FROM interaction_logs GROUP BY data_source`);
    const [trips] = await connection.query('SELECT data_source AS dataSource, COUNT(*) AS trips, COUNT(DISTINCT user_id) AS users FROM trip_plans GROUP BY data_source');
    report.dataInventory = {
      interactions: sources.map((row) => ({ ...row, interactions: Number(row.interactions), signedInUsers: Number(row.signedInUsers), anonymousInteractions: Number(row.anonymousInteractions) })),
      trips: trips.map((row) => ({ ...row, trips: Number(row.trips), users: Number(row.users) })),
      note: 'Synthetic rows are listed for transparency and are excluded from every evaluation below.'
    };

    const [rows] = await connection.query(
      `SELECT mall_id AS mallId, TIMESTAMP(DATE_FORMAT(created_at, '%Y-%m-%d %H:00:00')) AS hourStart,
              COUNT(DISTINCT CASE WHEN interaction_type = 'search' THEN COALESCE(user_id, id) END) AS searches,
              COUNT(DISTINCT CASE WHEN interaction_type = 'view' THEN COALESCE(user_id, id) END) AS views,
              COUNT(DISTINCT CASE WHEN interaction_type = 'navigation' THEN COALESCE(user_id, id) END) AS navigationRequests,
              COUNT(DISTINCT CASE WHEN interaction_type = 'favourite' THEN COALESCE(user_id, id) END) AS favourites
         FROM interaction_logs
        WHERE data_source = 'real' AND created_at >= DATE_SUB(NOW(), INTERVAL ${HISTORY_DAYS} DAY)
          AND interaction_type IN ('search', 'view', 'navigation', 'favourite')
        GROUP BY mall_id, hourStart`);
    const firstActivity = rows.length ? new Date(Math.min(...rows.map((row) => new Date(row.hourStart).getTime()))) : new Date();
    const series = hourlySeriesFromRows(rows, { from: firstActivity, to: new Date() });
    const perMall = [...series.entries()].map(([mallId, observations]) => ({ mallId, ...evaluateForecastChronological(observations) }));
    const sufficient = perMall.filter((row) => row.sufficient);
    report.forecastEvaluation = {
      historyDays: HISTORY_DAYS,
      mallsWithRealActivity: perMall.length,
      mallsMeetingRules: sufficient.length,
      status: sufficient.length ? 'evaluated' : 'insufficient_data',
      reason: sufficient.length ? null : (perMall.length
        ? 'No car park has enough real activity history to meet the minimum-data rules.'
        : 'There is no real activity in the history window.'),
      perMall
    };

    const labels = loadLabels(labelsPath);
    report.recommendationEvaluation = labels
      ? { source: path.relative(root, path.resolve(labelsPath)), method: labels.method, collectedFrom: labels.collectedFrom, ...evaluateRecommendationRanking(labels.rankings, labels.labels) }
      : evaluateRecommendationRanking(new Map(), []);
    report.status = report.forecastEvaluation.status === 'evaluated' || report.recommendationEvaluation.status === 'ok' ? 'partial_or_complete' : 'no_metrics_available';
  }
  await connection.query('ROLLBACK');
} finally {
  await connection.end();
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Wrote ${path.relative(root, outPath)}: status ${report.status}${report.forecastEvaluation ? `; forecast ${report.forecastEvaluation.status} (${report.forecastEvaluation.mallsMeetingRules}/${report.forecastEvaluation.mallsWithRealActivity} car parks meet the rules)` : ''}${report.recommendationEvaluation ? `; recommendations ${report.recommendationEvaluation.status}` : ''}.`);
