import test from 'node:test';
import assert from 'node:assert/strict';
import {
  distanceScoreFromKm,
  uniqueDecayedCounts,
  tripPressureFromRows,
  classifyByScore
} from './demand.js';
import {
  runPdiSensitivityAnalysis,
  evaluateForecastChronological
} from './evaluation.js';
import {
  isValidLatLng,
  straightLineDistanceKm,
  computeRouteMetrics,
  clearRouteCache
} from './routeEta.js';

test('2.1 PDI sensitivity analysis reports baseline, deltas, and navigation dominance', () => {
  const result = runPdiSensitivityAnalysis(
    { searches: 2, views: 3, navigationRequests: 6, favourites: 1 },
    { inbound: 2, occupying: 1, cancelled: 1 },
    0.25
  );
  // Signal: 2*2 + 3*3 + 6*7 + 1*1 = 4 + 9 + 42 + 1 = 56
  // Trip: 2*8 + 1*5 - 1*4 = 17 => total 73 (high)
  assert.equal(result.baseline.score, 73);
  assert.equal(result.baseline.level, 'high');
  const navFactor = result.factors.find((f) => f.factor === 'navigationRequests');
  const favFactor = result.factors.find((f) => f.factor === 'favourites');
  assert.ok(navFactor.maxDelta > favFactor.maxDelta, 'navigation should have larger sensitivity than favourite');
});

test('2.1 PDI scenario checks: repeated single-user spam, decay, and cancelled trips', () => {
  const now = new Date('2026-12-02T12:00:00Z');
  const spamEvents = [
    { id: 1, mall_id: 1, user_id: 99, interaction_type: 'navigation', created_at: '2026-12-02T11:55:00Z' },
    { id: 2, mall_id: 1, user_id: 99, interaction_type: 'navigation', created_at: '2026-12-02T11:56:00Z' },
    { id: 3, mall_id: 1, user_id: 99, interaction_type: 'navigation', created_at: '2026-12-02T11:57:00Z' }
  ];
  const decayed = uniqueDecayedCounts(spamEvents, now).get(1);
  assert.equal(decayed.navigationRequests, 1);
  assert.equal(decayed.uniqueUsers, 1);

  const pressure = tripPressureFromRows([
    { mall_id: 1, status: 'CANCELLED', cancelled_at: '2026-12-02T11:45:00Z' }
  ], now).get(1);
  assert.ok(pressure.proxy < 0, 'cancelled trip should not add positive demand');
  assert.equal(classifyByScore(pressure.proxy).score, 0, 'PDI score never drops below 0');
});

test('2.3 Chronological forecast evaluation enforces minimum-data guard on sparse series', () => {
  const sparse = [
    { timestamp: '2026-12-01T10:00:00Z', actualScore: 20 },
    { timestamp: '2026-12-01T11:00:00Z', actualScore: 30 }
  ];
  const res = evaluateForecastChronological(sparse);
  assert.equal(res.sufficient, false);
  assert.equal(res.models, null);
});

test('2.3 Chronological forecast evaluation computes MAE, RMSE, and F1 without leaking future data', () => {
  // Repeating weekday/hour pattern across 4 weeks (chronological).
  const series = [];
  const start = new Date('2026-11-01T12:00:00Z').getTime();
  for (let week = 0; week < 4; week += 1) {
    for (const [hourOffset, score] of [[0, 20], [3, 45], [7, 75]]) {
      const ts = new Date(start + (week * 7 * 24 + hourOffset) * 3600000).toISOString();
      series.push({ timestamp: ts, actualScore: score });
    }
  }
  assert.equal(evaluateForecastChronological(series).sufficient, false, 'a 12-point fixture is below the default minimum-data rule');
  const res = evaluateForecastChronological(series, { splitRatio: 0.7, minSpanDays: 0, minTrainSamples: 4, minTestSamples: 1, minNonZeroObservations: 0 });
  assert.equal(res.sufficient, true);
  assert.equal(res.trainSize + res.testSize, series.length);
  assert.ok(res.models.seasonal_average.mae <= res.models.persistence.mae);
  assert.ok(res.models.parkwise_blended.rmse < res.models.persistence.rmse);
  assert.ok(res.models.parkwise_blended.highRiskF1 >= 0 && res.models.parkwise_blended.highRiskF1 <= 1);
});

test('2.4 Route ETA validates coordinate ranges and never invents ETA when unconfigured', async () => {
  assert.equal(isValidLatLng(3.0733, 101.6078), true);
  assert.equal(isValidLatLng(95, 101.6), false);
  assert.equal(isValidLatLng(3.07, 190), false);
  assert.equal(straightLineDistanceKm({ lat: 95, lng: 101 }, { lat: 3.07, lng: 101.6 }), null);

  clearRouteCache();
  const prevKey = process.env.GOOGLE_ROUTES_API_KEY;
  const prevMaps = process.env.GOOGLE_MAPS_API_KEY;
  delete process.env.GOOGLE_ROUTES_API_KEY;
  delete process.env.GOOGLE_MAPS_API_KEY;
  try {
    const res = await computeRouteMetrics(
      { lat: 3.0733, lng: 101.6078 },
      { lat: 3.1579, lng: 101.7116 }
    );
    assert.equal(res.available, false);
    assert.equal(res.etaLabel, null);
    assert.ok(res.straightLineKm > 0);
  } finally {
    if (prevKey !== undefined) process.env.GOOGLE_ROUTES_API_KEY = prevKey;
    if (prevMaps !== undefined) process.env.GOOGLE_MAPS_API_KEY = prevMaps;
  }
});

test('2.5 Recommendation distance score treats unavailable distance neutrally (50)', () => {
  assert.equal(distanceScoreFromKm(null), 50);
  assert.equal(distanceScoreFromKm(undefined), 50);
  assert.equal(distanceScoreFromKm(''), 50);
  assert.ok(distanceScoreFromKm(1) > distanceScoreFromKm(5));
});
