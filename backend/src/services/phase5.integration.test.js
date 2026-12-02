import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { computeDecisionScore, classifyByScore, recommendedVisitingTime } from './demand.js';
import { evaluateForecastChronological, runPdiSensitivityAnalysis } from './evaluation.js';

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('5.1 HTTP integration: CORS allowlist permits approved origin and rejects unapproved origin', async () => {
  const allowed = new Set(['http://localhost:5173']);
  const app = express();
  app.use(cors({
    origin(origin, cb) {
      if (!origin || allowed.has(origin)) return cb(null, true);
      return cb(null, false);
    }
  }));
  app.get('/api/ping', (_req, res) => res.json({ ok: true }));

  await withServer(app, async (baseUrl) => {
    const okRes = await fetch(`${baseUrl}/api/ping`, { headers: { Origin: 'http://localhost:5173' } });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    const badRes = await fetch(`${baseUrl}/api/ping`, { headers: { Origin: 'https://evil.example.com' } });
    assert.equal(badRes.headers.get('access-control-allow-origin'), null);
  });
});

test('5.1 HTTP integration: rate limiter returns 429 with standard headers over HTTP', async () => {
  const app = express();
  app.use(createRateLimiter({ name: 'http-test', windowMs: 60_000, max: 2 }));
  app.get('/api/limited', (_req, res) => res.json({ ok: true }));

  await withServer(app, async (baseUrl) => {
    const r1 = await fetch(`${baseUrl}/api/limited`);
    const r2 = await fetch(`${baseUrl}/api/limited`);
    const r3 = await fetch(`${baseUrl}/api/limited`);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 429);
    assert.ok(Number(r3.headers.get('retry-after')) >= 1);
    const body = await r3.json();
    assert.match(body.message, /too many requests/i);
  });
});

test('5.3 Multi-user scenario: different user profiles produce different rankings while cold-start stays sensible', () => {
  // Two candidate lots: Lot A is quieter; Lot B is busier but preferred by User B's personal history.
  const lotA = { demandScore: 20, forecastScore: 22, distanceKm: 2.0 };
  const lotB = { demandScore: 55, forecastScore: 58, distanceKm: 2.0 };

  // Cold-start user (no personal preference history) -> prefers quieter Lot A.
  const coldA = computeDecisionScore({ ...lotA, preferenceScore: 0, coldStart: true });
  const coldB = computeDecisionScore({ ...lotB, preferenceScore: 0, coldStart: true });
  assert.ok(coldA > coldB, 'cold-start user should prefer quieter lot');

  // User with strong personal affinity for Lot B gets higher score for Lot B than cold-start.
  const prefB = computeDecisionScore({ ...lotB, preferenceScore: 95, coldStart: false });
  assert.ok(prefB > coldB, 'personal affinity should boost preferred lot score');

  // Risk classification remains shared and independent of user preference.
  assert.equal(classifyByScore(lotA.demandScore).level, 'low');
  assert.equal(classifyByScore(lotB.demandScore).level, 'moderate');
});

test('5.5 Reproducible evaluation suite runs end-to-end without errors', () => {
  const sensitivity = runPdiSensitivityAnalysis(
    { searches: 3, views: 4, navigationRequests: 5, favourites: 2 },
    { inbound: 2, occupying: 1, cancelled: 0 }
  );
  assert.equal(sensitivity.factors.length, 7);

  const series = [];
  const start = new Date('2026-11-01T10:00:00Z').getTime();
  for (let week = 0; week < 4; week += 1) {
    for (const [h, s] of [[0, 18], [4, 42], [8, 72]]) {
      series.push({ timestamp: new Date(start + (week * 7 * 24 + h) * 3600000).toISOString(), actualScore: s });
    }
  }
  const forecastEval = evaluateForecastChronological(series);
  assert.equal(forecastEval.sufficient, true);
  assert.ok(forecastEval.models.parkwise_blended.mae != null);
});

test('C3/D2 3-way recommendation baseline comparison: non-personalised vs preference-only vs hybrid', () => {
  const candidates = [
    { id: 1, demandScore: 15, forecastScore: 18, distanceKm: 1.5, preferenceScore: 10 },
    { id: 2, demandScore: 45, forecastScore: 48, distanceKm: 2.0, preferenceScore: 95 },
    { id: 3, demandScore: 80, forecastScore: 82, distanceKm: 4.0, preferenceScore: 30 }
  ];
  const nonPersonalised = [...candidates].sort(
    (a, b) => computeDecisionScore({ ...b, preferenceScore: 0, coldStart: true })
      - computeDecisionScore({ ...a, preferenceScore: 0, coldStart: true })
  );
  const preferenceOnly = [...candidates].sort((a, b) => b.preferenceScore - a.preferenceScore);
  const hybrid = [...candidates].sort(
    (a, b) => computeDecisionScore({ ...b, coldStart: false })
      - computeDecisionScore({ ...a, coldStart: false })
  );

  assert.equal(nonPersonalised[0].id, 1, 'non-personalised picks quietest nearest lot');
  assert.equal(preferenceOnly[0].id, 2, 'preference-only picks highest affinity lot');
  assert.equal(hybrid[hybrid.length - 1].id, 3, 'hybrid keeps high-crowding distant lot last');
});

test('C6/D3 recommendedVisitingTime handles missing hours and sparse history honestly', () => {
  const res = recommendedVisitingTime([], 999, null);
  assert.equal(res.available, false);
  assert.match(res.label, /not enough|unavailable|insufficient|history/i);
});
