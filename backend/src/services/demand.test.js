import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDemand,
  computeDecisionScore,
  confidenceFromActivity,
  demandFromCounts,
  forecastFromHistory,
  funnelFromRow,
  recommendationText,
  shouldNotifyForecastChange
} from './demand.js';

test('classifies no activity as low demand', () => {
  assert.deepEqual(classifyDemand({}), { score: 0, level: 'low', label: 'Low demand' });
});

test('weights navigation activity more heavily than a view', () => {
  assert.equal(classifyDemand({ navigationRequests: 5 }).level, 'moderate');
  assert.equal(classifyDemand({ views: 5 }).level, 'low');
});

test('matches the proposal PDI example of 76 as high demand', () => {
  const demand = classifyDemand({ searches: 8, views: 10, navigationRequests: 4, favourites: 2 });
  assert.equal(demand.score, 76);
  assert.equal(demand.level, 'high');
});

test('attaches a two-hour PDI window', () => {
  const demand = demandFromCounts({ searches: 1, views: 0, navigationRequests: 0, favourites: 0 });
  assert.equal(demand.window, '2 hours');
  assert.equal(demand.score, 2);
  assert.equal(demand.isOccupancy, false);
});

test('caps demand at 100 and gives a matching recommendation', () => {
  const demand = classifyDemand({ searches: 30, views: 30, navigationRequests: 30 });
  assert.equal(demand.score, 100);
  assert.equal(demand.level, 'very_high');
  assert.match(recommendationText(demand), /alternative mall/i);
});

test('assigns confidence from unique users and event volume', () => {
  assert.equal(confidenceFromActivity(2, 4), 'low');
  assert.equal(confidenceFromActivity(6, 8), 'medium');
  assert.equal(confidenceFromActivity(16, 10), 'high');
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
  const demand = { level: 'moderate', label: 'Moderate demand' };
  const forecast = { method: 'historical_hour', level: 'high', label: 'High demand', at: '2026-09-12T19:00:00.000Z' };
  assert.match(recommendationText(demand, forecast), /usually high/i);
});

test('forecast notifications fire only for a planned trip that is getting busier', () => {
  assert.equal(shouldNotifyForecastChange({ level: 'moderate' }, { level: 'high', method: 'historical_hour' }, true), true);
  assert.equal(shouldNotifyForecastChange({ level: 'high' }, { level: 'high', method: 'historical_hour' }, true), false);
  assert.equal(shouldNotifyForecastChange({ level: 'moderate' }, { level: 'high', method: 'historical_hour' }, false), false);
});
