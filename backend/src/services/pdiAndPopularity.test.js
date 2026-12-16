import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregatePopularity,
  classifyByScore,
  confidenceFromActivity,
  decayWeight,
  demandFromCounts,
  interestScore,
  rankPopularity,
  resolvePopularSource,
  tripPressureFromRows,
  uniqueDecayedCounts
} from './demand.js';

const NOW = new Date('2026-12-02T12:00:00Z');
const minsAgo = (m) => new Date(NOW.getTime() - m * 60000).toISOString();

test('PDI: multiple malls and signals are counted independently (a view of A does not suppress a view of B)', () => {
  const counts = uniqueDecayedCounts([
    { id: 1, mall_id: 1, user_id: 7, interaction_type: 'view', created_at: minsAgo(5) },
    { id: 2, mall_id: 1, user_id: 8, interaction_type: 'view', created_at: minsAgo(5) },
    { id: 3, mall_id: 1, user_id: 7, interaction_type: 'search', created_at: minsAgo(5) },
    { id: 4, mall_id: 2, user_id: 7, interaction_type: 'view', created_at: minsAgo(5) }
  ], NOW);
  assert.deepEqual(
    { ...counts.get(1) },
    { searches: 1, views: 2, navigationRequests: 0, favourites: 0, recency: 1, uniqueUsers: 2, events: 3 }
  );
  assert.equal(counts.get(2).views, 1);
  assert.equal(counts.get(2).uniqueUsers, 1);
});

test('PDI: repeated actions by one signed-in user count once per (mall, signal) using the freshest weight', () => {
  const counts = uniqueDecayedCounts([
    { id: 1, mall_id: 1, user_id: 7, interaction_type: 'view', created_at: minsAgo(50) },
    { id: 2, mall_id: 1, user_id: 7, interaction_type: 'view', created_at: minsAgo(30) },
    { id: 3, mall_id: 1, user_id: 7, interaction_type: 'view', created_at: minsAgo(5) }
  ], NOW).get(1);
  assert.equal(counts.views, 1);
  assert.equal(interestScore(counts), 3);
});

test('PDI limitation: anonymous events cannot be de-duplicated and each counts separately', () => {
  const counts = uniqueDecayedCounts([
    { id: 1, mall_id: 1, user_id: null, interaction_type: 'view', created_at: minsAgo(5) },
    { id: 2, mall_id: 1, user_id: null, interaction_type: 'view', created_at: minsAgo(5) }
  ], NOW).get(1);
  assert.equal(counts.views, 2);
});

test('PDI: step decay boundaries at 20 / 40 / 60 minutes', () => {
  assert.equal(decayWeight(0), 1);
  assert.equal(decayWeight(20), 1);
  assert.equal(decayWeight(20.01), 0.55);
  assert.equal(decayWeight(40), 0.55);
  assert.equal(decayWeight(40.01), 0.25);
  assert.equal(decayWeight(60), 0.25);
  assert.equal(decayWeight(60.01), 0);
  const counts = uniqueDecayedCounts([
    { id: 1, mall_id: 1, user_id: 1, interaction_type: 'navigation', created_at: minsAgo(61) }
  ], NOW);
  assert.equal(counts.has(1), false, 'activity older than the 1-hour window is ignored');
});

test('PDI: trip status mapping to inbound / occupying / cancelled and the trip-pressure proxy', () => {
  const pressure = tripPressureFromRows([
    { mall_id: 1, status: 'PLANNING' },
    { mall_id: 1, status: 'NAVIGATING' },
    { mall_id: 1, status: 'ARRIVED', arrived_at: minsAgo(30) },
    { mall_id: 1, status: 'ARRIVED', arrived_at: minsAgo(180) },
    { mall_id: 1, status: 'CANCELLED', cancelled_at: minsAgo(30) },
    { mall_id: 1, status: 'CANCELLED', cancelled_at: minsAgo(120) }
  ], NOW).get(1);
  assert.equal(pressure.inbound, 2, 'PLANNING and NAVIGATING are inbound');
  assert.equal(pressure.occupying, 1, 'ARRIVED counts only within the 2-hour dwell');
  assert.equal(pressure.cancelled, 1, 'CANCELLED counts only within the 1-hour window');
  assert.equal(pressure.proxy, 2 * 8 + 1 * 5 - 1 * 4);
});

test('PDI: score is clamped to 0..100 and cancelled-only pressure never produces positive demand', () => {
  const zero = { searches: 0, views: 0, navigationRequests: 0, favourites: 0 };
  const cancelledOnly = demandFromCounts(zero, { tripPressure: { inbound: 0, occupying: 0, cancelled: 3, proxy: -12 } });
  assert.equal(cancelledOnly.score, 0);
  assert.equal(cancelledOnly.isOccupancy, false);
  const saturated = demandFromCounts({ searches: 0, views: 0, navigationRequests: 20, favourites: 0 });
  assert.equal(saturated.score, 100);
});

test('PDI: risk thresholds 0-24 / 25-59 / 60-79 / 80-100', () => {
  assert.equal(classifyByScore(24).level, 'low');
  assert.equal(classifyByScore(25).level, 'moderate');
  assert.equal(classifyByScore(59).level, 'moderate');
  assert.equal(classifyByScore(60).level, 'high');
  assert.equal(classifyByScore(79).level, 'high');
  assert.equal(classifyByScore(80).level, 'very_high');
});

test('PDI: activity-based confidence thresholds (data sufficiency, not prediction accuracy)', () => {
  assert.equal(confidenceFromActivity(15, 0), 'high');
  assert.equal(confidenceFromActivity(0, 40), 'high');
  assert.equal(confidenceFromActivity(5, 0), 'medium');
  assert.equal(confidenceFromActivity(0, 12), 'medium');
  assert.equal(confidenceFromActivity(4, 11), 'low');
});

const POPULAR_EVENTS = [
  { id: 1, mall_id: 10, user_id: 1, interaction_type: 'view', data_source: 'real' },
  { id: 2, mall_id: 10, user_id: 2, interaction_type: 'view', data_source: 'real' },
  { id: 3, mall_id: 10, user_id: 1, interaction_type: 'planning', data_source: 'real' },
  ...Array.from({ length: 20 }, (_, i) => ({
    id: 100 + i, mall_id: 20, user_id: 1, interaction_type: 'view', data_source: 'real'
  })),
  ...Array.from({ length: 6 }, (_, i) => ({
    id: 200 + i, mall_id: 30, user_id: null, interaction_type: 'navigation', data_source: 'synthetic'
  })),
  { id: 300, mall_id: 40, user_id: null, interaction_type: 'navigation', data_source: 'real' },
  { id: 301, mall_id: 40, user_id: null, interaction_type: 'navigation', data_source: 'real' }
];

test('Popular Parking real-only: synthetic and unidentifiable anonymous rows are excluded', () => {
  const ranked = rankPopularity(aggregatePopularity(POPULAR_EVENTS, { source: 'real' }));
  assert.deepEqual(ranked.map((r) => r.mallId), [10]);
  assert.deepEqual(ranked[0].counts, {
    distinctViewers: 2, distinctSearchers: 0, distinctNavigators: 0, distinctTrips: 1, distinctFavourites: 0, distinctUsers: 2
  });
});

test('Popular Parking: one user doing every kind of action still cannot list a lot alone', () => {
  const soloUser = ['view', 'search', 'navigation', 'planning', 'favourite'].flatMap((type, i) => [
    { id: 500 + i * 2, mall_id: 50, user_id: 9, interaction_type: type, data_source: 'real' },
    { id: 501 + i * 2, mall_id: 50, user_id: 9, interaction_type: type, data_source: 'real' }
  ]);
  const byMall = aggregatePopularity(soloUser, { source: 'real' });
  assert.equal(byMall.get(50).distinctUsers, 1);
  assert.ok(rankPopularity(byMall).length === 0, 'eligibility 9 but only one distinct user');
  const withSecond = aggregatePopularity([...soloUser, { id: 600, mall_id: 50, user_id: 10, interaction_type: 'view', data_source: 'real' }], { source: 'real' });
  assert.deepEqual(rankPopularity(withSecond).map((r) => r.mallId), [50]);
});

test('Popular Parking: 20 repeated views by one user count as one viewer and cannot make a lot popular', () => {
  const byMall = aggregatePopularity(POPULAR_EVENTS, { source: 'real' });
  assert.equal(byMall.get(20).distinctViewers, 1);
  assert.equal(rankPopularity(byMall).some((r) => r.mallId === 20), false);
});

test('Popular Parking synthetic-only and combined demo views', () => {
  const synthetic = rankPopularity(aggregatePopularity(POPULAR_EVENTS, { source: 'synthetic' }));
  assert.deepEqual(synthetic.map((r) => r.mallId), [30]);
  const combined = rankPopularity(aggregatePopularity(POPULAR_EVENTS, { source: 'all' }));
  assert.deepEqual(combined.map((r) => r.mallId).sort(), [10, 30]);
});

test('Popular Parking source resolution: production is always real; demo needs DEMO_MODE and an explicit request', () => {
  assert.equal(resolvePopularSource('synthetic', false), 'real');
  assert.equal(resolvePopularSource('all', false), 'real');
  assert.equal(resolvePopularSource(undefined, true), 'real');
  assert.equal(resolvePopularSource('synthetic', true), 'synthetic');
  assert.equal(resolvePopularSource('all', true), 'all');
  assert.equal(resolvePopularSource('bogus', true), 'real');
});
