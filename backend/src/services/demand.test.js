import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDemand,
  computeDecisionScore,
  confidenceFromActivity,
  confidenceHint,
  decayWeight,
  demandFromCounts,
  distanceScoreFromKm,
  forecastFromHistory,
  funnelFromRow,
  leaveHomeDecision,
  recommendationText,
  shouldNotifyForecastChange,
  tripPressureFromRows,
  uniqueDecayedCounts
} from './demand.js';

test('classifies no activity as low crowding risk', () => {
  assert.deepEqual(classifyDemand({}), { score: 0, level: 'low', label: 'Low crowding risk' });
});

test('weights navigation activity more heavily than a view', () => {
  assert.equal(classifyDemand({ navigationRequests: 5 }).level, 'moderate');
  assert.equal(classifyDemand({ views: 5 }).level, 'low');
});

test('matches the proposal PDI example of 76 as high crowding risk', () => {
  const demand = classifyDemand({ searches: 8, views: 10, navigationRequests: 4, favourites: 2 });
  assert.equal(demand.score, 76);
  assert.equal(demand.level, 'high');
});

test('attaches a one-hour crowding-risk window', () => {
  const demand = demandFromCounts({ searches: 1, views: 0, navigationRequests: 0, favourites: 0 });
  assert.equal(demand.window, '1 hour');
  assert.equal(demand.score, 2);
  assert.equal(demand.isOccupancy, false);
  assert.equal(demand.method, 'unique_decay_trip_pressure');
});

test('caps demand at 100 and recommends another car park', () => {
  const demand = classifyDemand({ searches: 30, views: 30, navigationRequests: 30 });
  assert.equal(demand.score, 100);
  assert.equal(demand.level, 'very_high');
  assert.match(recommendationText(demand), /Try another car park/i);
});

test('counts each signed-in user once per signal even if they click repeatedly', () => {
  const now = new Date('2026-09-12T12:00:00.000Z');
  const events = [
    { id: 1, mallId: 1, userId: 9, type: 'search', createdAt: '2026-09-12T11:50:00.000Z' },
    { id: 2, mallId: 1, userId: 9, type: 'search', createdAt: '2026-09-12T11:55:00.000Z' },
    { id: 3, mallId: 1, userId: 8, type: 'search', createdAt: '2026-09-12T11:56:00.000Z' }
  ];
  const counts = uniqueDecayedCounts(events, now).get(1);
  assert.equal(counts.searches, 2);
  assert.equal(counts.uniqueUsers, 2);
});

test('older clicks inside the hour count less so silence lowers the score', () => {
  assert.equal(decayWeight(10), 1);
  assert.equal(decayWeight(30), 0.55);
  assert.equal(decayWeight(50), 0.25);
  assert.equal(decayWeight(90), 0);
  const now = new Date('2026-09-12T12:00:00.000Z');
  const recent = uniqueDecayedCounts([{ id: 1, mallId: 1, userId: 1, type: 'view', createdAt: '2026-09-12T11:50:00.000Z' }], now).get(1);
  const older = uniqueDecayedCounts([{ id: 2, mallId: 1, userId: 1, type: 'view', createdAt: '2026-09-12T11:15:00.000Z' }], now).get(1);
  assert.ok(recent.views > older.views);
});

test('active trips add crowding and a cancel or expired dwell reduces it', () => {
  const now = new Date('2026-09-12T12:00:00.000Z');
  const inbound = tripPressureFromRows([{ mallId: 1, status: 'NAVIGATING' }], now).get(1);
  const occupying = tripPressureFromRows([{ mallId: 1, status: 'ARRIVED', arrivedAt: '2026-09-12T11:00:00.000Z' }], now).get(1);
  const left = tripPressureFromRows([{ mallId: 1, status: 'ARRIVED', arrivedAt: '2026-09-12T09:00:00.000Z' }], now).get(1);
  const cancelled = tripPressureFromRows([{ mallId: 1, status: 'CANCELLED', cancelledAt: '2026-09-12T11:40:00.000Z' }], now).get(1);
  assert.equal(inbound.proxy, 8);
  assert.equal(occupying.proxy, 5);
  assert.equal(left, undefined);
  assert.equal(cancelled.proxy, -4);
  const withCancel = demandFromCounts({ searches: 4, views: 0, navigationRequests: 0, favourites: 0 }, { tripPressure: cancelled });
  const withoutCancel = demandFromCounts({ searches: 4, views: 0, navigationRequests: 0, favourites: 0 });
  assert.ok(withCancel.score < withoutCancel.score);
});

test('leave-home decision is go now, wait, or try another car park', () => {
  assert.equal(leaveHomeDecision({ level: 'low' }, { level: 'low' }).action, 'go_now');
  assert.equal(leaveHomeDecision({ level: 'high' }, { level: 'moderate' }).action, 'wait');
  assert.equal(leaveHomeDecision({ level: 'very_high' }, { level: 'very_high' }).action, 'try_another');
  assert.equal(leaveHomeDecision({ level: 'very_high' }, { level: 'very_high' }).label, 'Try another car park');
});

test('leave-home decision names a concrete quieter time when forecast falls', () => {
  const decision = leaveHomeDecision(
    { level: 'high' },
    { level: 'moderate', method: 'historical_hour', at: '2026-09-12T11:00:00.000Z' }
  );
  assert.equal(decision.action, 'wait');
  assert.match(decision.timingHint || '', /quieter/i);
  assert.match(decision.text, /around/i);
});

test('assigns confidence from unique users and event volume', () => {
  assert.equal(confidenceFromActivity(2, 4), 'low');
  assert.equal(confidenceFromActivity(6, 8), 'medium');
  assert.equal(confidenceFromActivity(16, 10), 'high');
  assert.match(confidenceHint('low'), /few users/i);
  assert.match(confidenceHint('high'), /stronger/i);
});

test('nearer lots get a higher distance score', () => {
  assert.equal(distanceScoreFromKm(null), 50);
  assert.ok(distanceScoreFromKm(1) > distanceScoreFromKm(6));
  assert.equal(distanceScoreFromKm(0), 100);
  assert.equal(distanceScoreFromKm(8), 0);
});

test('decision score prefers a nearer quiet lot when other inputs match', () => {
  const nearer = computeDecisionScore({ forecastScore: 30, preferenceScore: 20, intentQuality: 20, tripMatch: 0, distanceScore: 90, hasHistory: true });
  const farther = computeDecisionScore({ forecastScore: 30, preferenceScore: 20, intentQuality: 20, tripMatch: 0, distanceScore: 20, hasHistory: true });
  assert.ok(nearer > farther);
});

test('derives funnel intention quality from planners versus viewers', () => {
  const funnel = funnelFromRow({ viewers: 20, planners: 5, planning: 5, views: 20, searches: 40, navigation: 3, arrivals: 1 });
  assert.equal(funnel.intentQuality, 25);
  assert.equal(funnel.planToArrivalRate, 20);
});

test('forecast blends historical hour pattern with current PDI', () => {
  const now = new Date();
  now.setHours(10, 0, 0, 0);
  const weekday = now.getDay() + 1;
  const hourly = [
    { mallId: 1, weekday, hour: 11, searches: 8, views: 10, navigationRequests: 4, favourites: 2, sampleDays: 4, uniqueUsers: 12, events: 24 },
    { mallId: 1, weekday, hour: 12, searches: 8, views: 10, navigationRequests: 4, favourites: 2, sampleDays: 4, uniqueUsers: 12, events: 24 }
  ];
  const current = demandFromCounts({ searches: 1, views: 1, navigationRequests: 0, favourites: 0 });
  const forecast = forecastFromHistory(hourly, 1, 2, current, now);
  assert.equal(forecast.method, 'historical_hour');
  assert.equal(forecast.horizonHours, 2);
  assert.ok(forecast.score > current.score);
});

test('forecast falls back to current PDI when history is thin', () => {
  const current = demandFromCounts({ searches: 4, views: 2, navigationRequests: 0, favourites: 0 });
  const forecast = forecastFromHistory([], 9, 1, current);
  assert.equal(forecast.method, 'fallback_current');
  assert.equal(forecast.score, current.score);
  assert.equal(forecast.confidence, 'low');
});

test('decision score prefers a quieter forecasted mall when history exists', () => {
  const quiet = computeDecisionScore({ forecastScore: 20, preferenceScore: 40, intentQuality: 30, tripMatch: 70, hasHistory: true });
  const busy = computeDecisionScore({ forecastScore: 90, preferenceScore: 40, intentQuality: 30, tripMatch: 70, hasHistory: true });
  assert.ok(quiet > busy);
});

test('cold-start ranking ignores personal preference', () => {
  const preferredBusy = computeDecisionScore({ forecastScore: 90, preferenceScore: 100, hasHistory: false });
  const unknownQuiet = computeDecisionScore({ forecastScore: 15, preferenceScore: 0, hasHistory: false });
  assert.ok(unknownQuiet > preferredBusy);
});

test('recommendation mentions a rising forecast', () => {
  const demand = { level: 'moderate', label: 'Moderate crowding risk' };
  const forecast = { method: 'historical_hour', level: 'high', label: 'High crowding risk', at: '2026-09-12T19:00:00.000Z' };
  assert.match(recommendationText(demand, forecast), /usually high/i);
});

test('forecast notifications fire only for a planned trip that is getting busier', () => {
  assert.equal(shouldNotifyForecastChange({ level: 'moderate' }, { level: 'high', method: 'historical_hour' }, true), true);
  assert.equal(shouldNotifyForecastChange({ level: 'high' }, { level: 'high', method: 'historical_hour' }, true), false);
  assert.equal(shouldNotifyForecastChange({ level: 'moderate' }, { level: 'high', method: 'historical_hour' }, false), false);
});
