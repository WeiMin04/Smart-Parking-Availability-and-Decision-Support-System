import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { createRateLimiter } from '../middleware/rateLimit.js';
import {
  DECISION_WEIGHTS,
  classifyByScore,
  computeDecisionScore,
  decisionScoreBreakdown,
  rankMalls,
  recommendedVisitingTime
} from './demand.js';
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

function candidate(id, { score, forecast, distanceKm, intentQuality = 0, firstHour = null }) {
  return {
    id,
    distanceKm,
    demand: {
      ...classifyByScore(score),
      forecast: { ...classifyByScore(forecast), method: 'historical_hour' },
      funnel: { intentQuality }
    },
    rateBundle: firstHour == null ? null : { primary: { firstHourAmount: firstHour } }
  };
}

const CANDIDATES = [
  candidate(1, { score: 20, forecast: 22, distanceKm: 2.0, firstHour: 3 }),
  candidate(2, { score: 55, forecast: 58, distanceKm: 2.0, firstHour: 4 }),
  candidate(3, { score: 80, forecast: 82, distanceKm: 6.0, firstHour: 6 })
];

test('5.3 Multi-user: different preference/history contexts produce different rankings; cold start is sensible', () => {
  const newUser = rankMalls(CANDIDATES, new Map(), { hasHistory: false });
  const userA = rankMalls(CANDIDATES, new Map([[1, 60]]), { hasHistory: true, preferLowCrowding: true });
  const userB = rankMalls(CANDIDATES, new Map([[2, 100]]), {
    hasHistory: true,
    favouriteIds: new Set([2]),
    plannedMallId: 2
  });

  assert.equal(newUser[0].id, 1, 'cold start ranks the quietest nearby lot first');
  assert.equal(newUser[0].scoreBreakdown.mode, 'coldStart');
  assert.equal(userA[0].id, 1);
  assert.equal(userB[0].id, 2, 'saved + planned lot rises for user B');
  assert.notDeepEqual(userA.map((m) => m.id), userB.map((m) => m.id));

  // Shared PDI stays the same regardless of who is asking.
  const pdi = (list, id) => list.find((m) => m.id === id).demand.score;
  assert.equal(pdi(userA, 2), pdi(userB, 2));
});

test('5.3 Identical contexts produce identical rankings (no hidden per-user state in the ranker)', () => {
  const prefs = new Map([[2, 40]]);
  const first = rankMalls(CANDIDATES, prefs, { hasHistory: true });
  const second = rankMalls(CANDIDATES, new Map(prefs), { hasHistory: true });
  assert.deepEqual(first.map((m) => [m.id, m.decisionScore]), second.map((m) => [m.id, m.decisionScore]));
});

test('D2 decision score breakdown: contributions sum to the score and use the documented weights', () => {
  const breakdown = decisionScoreBreakdown({
    forecastScore: 30,
    preferenceScore: 80,
    intentQuality: 40,
    tripMatch: 70,
    distanceScore: 75,
    affordabilityScore: 60,
    hasHistory: true,
    preferLowCrowding: true
  });
  assert.equal(breakdown.mode, 'personalised');
  assert.deepEqual(breakdown.weights, DECISION_WEIGHTS.personalised);
  const sum = Object.values(breakdown.contributions).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - breakdown.total) <= 0.5, 'rounded total matches contribution sum');
  assert.equal(breakdown.contributions.quiet, 19.6);
  assert.equal(breakdown.contributions.preference, 17.6);
  assert.equal(computeDecisionScore({
    forecastScore: 30, preferenceScore: 80, intentQuality: 40, tripMatch: 70,
    distanceScore: 75, affordabilityScore: 60, hasHistory: true, preferLowCrowding: true
  }), breakdown.total);
});

test('D2 missing distance stays neutral (50, weight kept); a genuine 0 distance score is not replaced by 50', () => {
  const missing = decisionScoreBreakdown({ forecastScore: 20, distanceScore: null, hasHistory: false });
  assert.equal(missing.inputs.distance, 50);
  assert.equal(missing.weights.distance, 0.15, 'weight is not redistributed');

  const far = decisionScoreBreakdown({ forecastScore: 20, distanceScore: 0, hasHistory: false });
  assert.equal(far.inputs.distance, 0);
  assert.ok(far.total < missing.total, 'a lot 8+ km away scores below an unknown-distance lot');

  const overBudget = decisionScoreBreakdown({ forecastScore: 20, affordabilityScore: 0, hasHistory: false });
  assert.equal(overBudget.inputs.affordability, 0);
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
  const forecastEval = evaluateForecastChronological(series, { minSpanDays: 0, minTrainSamples: 4, minTestSamples: 1, minNonZeroObservations: 0 });
  assert.equal(forecastEval.sufficient, true);
  assert.ok(forecastEval.models.parkwise_blended.mae != null);
});

test('C3/D2 functional 3-way ranking comparison (not a quality evaluation): non-personalised vs preference-only vs hybrid', () => {
  const preferences = new Map([[1, 10], [2, 95], [3, 30]]);
  const nonPersonalised = rankMalls(CANDIDATES, new Map(), { hasHistory: false }).map((m) => m.id);
  const preferenceOnly = [...CANDIDATES]
    .sort((a, b) => (preferences.get(b.id) || 0) - (preferences.get(a.id) || 0))
    .map((m) => m.id);
  const hybrid = rankMalls(CANDIDATES, preferences, { hasHistory: true }).map((m) => m.id);

  assert.deepEqual(nonPersonalised, [1, 2, 3]);
  assert.deepEqual(preferenceOnly, [2, 3, 1]);
  assert.equal(hybrid[hybrid.length - 1], 3, 'hybrid still demotes the very-high-risk, distant lot');
  assert.notDeepEqual(hybrid, preferenceOnly, 'hybrid is not preference-only');
});

test('C6/D3 recommendedVisitingTime handles missing hours and sparse history honestly', () => {
  const res = recommendedVisitingTime([], 999, null);
  assert.equal(res.available, false);
  assert.match(res.label, /not enough|unavailable|insufficient|history/i);
});
