import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDatabaseName } from '../config/db.js';
import { activeDataSources, dataSourceLabel, isDemoMode } from '../config/dataPolicy.js';
import {
  classifyByScore,
  decayWeight,
  decisionScoreBreakdown,
  demandFromCounts,
  forecastFromHistory,
  leaveHomeDecision,
  recommendationText,
  uniqueDecayedCounts
} from './demand.js';

const zero = { searches: 0, views: 0, navigationRequests: 0, favourites: 0 };

test('DB guard: tests never fall back to the live database', () => {
  assert.equal(resolveDatabaseName({ DB_NAME: 'smart_parking' }), 'smart_parking');
  assert.equal(resolveDatabaseName({ DB_NAME: 'smart_parking', TEST_DB_NAME: 'parkwise_itest' }), 'parkwise_itest');
  assert.equal(resolveDatabaseName({ DB_NAME: 'smart_parking', NODE_TEST_CONTEXT: 'child-v8' }), undefined,
    'under node --test without TEST_DB_NAME no database is selected');
  assert.throws(() => resolveDatabaseName({ DB_NAME: 'smart_parking', TEST_DB_NAME: 'smart_parking' }), /disposable/);
});

test('Data policy: production uses real rows only; demo mode is explicit and labelled', () => {
  assert.equal(isDemoMode({}), false);
  assert.equal(isDemoMode({ DEMO_MODE: 'yes' }), false);
  assert.deepEqual(activeDataSources({}), ['real']);
  assert.deepEqual(activeDataSources({ DEMO_MODE: 'true' }), ['real', 'synthetic']);
  assert.deepEqual(dataSourceLabel({}).isDemo, false);
  assert.match(dataSourceLabel({ DEMO_MODE: 'TRUE' }).dataNote, /not actual driver activity/);
});

test('PDI: no activity and no trip signal gives "insufficient data", not a fabricated low score', () => {
  const demand = demandFromCounts(zero, { tripPressure: { inbound: 0, occupying: 0, cancelled: 0, proxy: 0 }, dataPolicy: dataSourceLabel({}) });
  assert.equal(demand.score, null);
  assert.equal(demand.level, 'insufficient_data');
  assert.equal(demand.sufficientData, false);
  assert.equal(demand.isOccupancy, false);
  assert.equal(demand.confidenceMeaning, 'data_sufficiency');
  const decision = leaveHomeDecision(demand, null);
  assert.equal(decision.action, 'no_estimate');
  assert.match(decision.text, /occupancy data is unavailable/i);
  assert.doesNotMatch(recommendationText(demand, null), /low/i);
});

test('PDI: a trip signal alone is evidence; a single real view is a (low-confidence) estimate', () => {
  const tripOnly = demandFromCounts(zero, { tripPressure: { inbound: 1, occupying: 0, cancelled: 0, proxy: 8 } });
  assert.equal(tripOnly.score, 8);
  assert.equal(tripOnly.sufficientData, true);
  const oneView = demandFromCounts({ ...zero, views: 1 }, { uniqueUsers: 1, events: 1 });
  assert.equal(oneView.score, 3);
  assert.equal(oneView.confidence, 'low');
});

test('PDI: time-decay boundaries are 1.0 to 20 min, 0.55 to 40 min, 0.25 to 60 min, then 0', () => {
  const cases = [[0, 1], [20, 1], [20.01, 0.55], [40, 0.55], [40.01, 0.25], [60, 0.25], [60.01, 0]];
  for (const [minutes, weight] of cases) assert.equal(decayWeight(minutes), weight, `${minutes} min`);
  const now = new Date('2026-12-03T12:00:00Z');
  const ago = (m) => new Date(now.getTime() - m * 60000).toISOString();
  const counts = uniqueDecayedCounts([
    { id: 1, mallId: 1, userId: 7, type: 'view', createdAt: ago(50) },
    { id: 2, mallId: 1, userId: 7, type: 'view', createdAt: ago(5) },
    { id: 3, mallId: 1, userId: 7, type: 'view', createdAt: ago(30) }
  ], now);
  assert.equal(counts.get(1).views, 1, 'one user counts once, at their most recent (highest) weight');
});

test('PDI: score stays within 0–100 for extreme inputs', () => {
  assert.equal(demandFromCounts({ ...zero, navigationRequests: 500 }).score, 100);
  assert.equal(demandFromCounts({ ...zero, views: 1 }, { tripPressure: { inbound: 0, occupying: 0, cancelled: 3, proxy: -12 } }).score, 0);
  assert.equal(classifyByScore(-40).score, 0);
  assert.equal(classifyByScore(1e9).score, 100);
});

test('Recommendation: unknown crowding is neutral (50), not "quietest"', () => {
  const unknown = decisionScoreBreakdown({ forecastScore: null, hasHistory: false });
  const knownZero = decisionScoreBreakdown({ forecastScore: 0, hasHistory: false });
  assert.equal(unknown.inputs.quiet, 50);
  assert.equal(knownZero.inputs.forecast, 100);
  assert.ok(unknown.total < knownZero.total);
});

test('Forecast: weak history + no current signal stays insufficient; history alone is used without blending in a fake 0', () => {
  const insufficient = demandFromCounts(zero);
  const none = forecastFromHistory([], 1, 1, insufficient, new Date('2026-12-03T10:00:00+08:00'));
  assert.equal(none.level, 'insufficient_data');
  assert.equal(none.method, 'fallback_current');
  const at = new Date('2026-12-03T10:00:00+08:00');
  const target = new Date(at.getTime() + 3600000);
  const hourly = [{ mallId: 1, weekday: new Date(+target + 28800000).getUTCDay() + 1, hour: new Date(+target + 28800000).getUTCHours(), searches: 0, views: 0, navigationRequests: 6, favourites: 0, sampleDays: 3, uniqueUsers: 4, events: 18 }];
  const historyOnly = forecastFromHistory(hourly, 1, 1, insufficient, at);
  assert.equal(historyOnly.method, 'historical_hour');
  assert.equal(historyOnly.score, historyOnly.historicalScore);
});
