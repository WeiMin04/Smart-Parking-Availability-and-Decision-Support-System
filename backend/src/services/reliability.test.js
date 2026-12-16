import test from 'node:test';
import assert from 'node:assert/strict';
import { compareChoices } from './comparison.js';
import { klccCharge, overlaps } from './tariffs.js';
import { journey, quote } from './journey.js';
import { googleJson } from './google.js';
import { costSuitability, evidenceConfidence, decisionScoreBreakdown, averageTwoHourCounts } from './demand.js';

test('KLCC standard car schedule handles Saturday noon, PH, rounding and overnight cap', () => {
  const price = (day, time, minutes, holiday = false) =>
    klccCharge(new Date('2026-12-' + day + 'T' + time + ':00+08:00'), minutes, holiday)?.amount;
  assert.deepEqual([60, 61, 180, 240].map(m => price(17, '09:00', m)), [5, 10, 14, 18]);
  assert.equal(price(19, '09:00', 120), 10);
  assert.equal(price(19, '11:30', 60), undefined);
  assert.equal(price(19, '12:00', 180), 5);
  assert.equal(price(20, '12:00', 241), 14);
  assert.equal(price(17, '10:00', 120, true), 5);
  assert.equal(price(17, '21:00', 480), 18);
  assert.equal(price(17, '21:00', 481), undefined);
});

test('arrival and zone govern grace, validity and midnight windows', () => {
  const plan = journey({ arrivalAt: '2026-12-17T15:55:00Z', durationMinutes: 10, zone: 'B' });
  const rule = { rateType: 'overnight', zone: 'b', flatAmount: 20, startTime: '21:00', endTime: '05:00',
    verificationStatus: 'official_verified', graceMinutes: 10, validFrom: '2026-12-17' };
  const cost = options => quote({ rates: [rule] }, { ...plan, ...options });
  assert.equal(cost({}).amount, 0);
  assert.equal(cost({ durationMinutes: 11 }).amount, 20);
  assert.equal(cost({ zone: 'a' }).amount, null);
  assert.equal(cost({ durationMinutes: 360 }).amount, null);
  assert.equal(cost({ arrival: new Date('2026-12-16T15:55:00Z') }).amount, null);
  assert.equal(journey({ arrivalAt: '2026-12-01T09:00' }), null);
  assert.equal(overlaps(rule, { ...rule, startTime: '04:59', endTime: '08:00' }), true);
  assert.equal(overlaps(rule, { ...rule, startTime: '05:00', endTime: '08:00' }), false);
});

test('confidence, missing price, MCDM and midnight history', () => {
  assert.equal(costSuitability({ available: false, amount: null }), 40);
  assert.equal(costSuitability({ available: true, amount: 0, verified: true, currency: 'MYR' }), 100);
  assert.equal(evidenceConfidence({ score: null }, {}, 0), 'insufficient');
  const history = { consistent: true, sampleDays: 4 };
  assert.equal(evidenceConfidence({ score: 45, uniqueUsers: 12 }, history, 1), 'high');
  assert.equal(evidenceConfidence({ score: 45, uniqueUsers: 12, verifiedEvent: 'Exhibition' }, history, 1), 'low');
  assert.equal(decisionScoreBreakdown({ currentScore: 10, forecastScore: 40, affordabilityScore: 80,
    distanceScore: 70, preferenceScore: 50 }).total, 75);
  assert.equal(averageTwoHourCounts([{ mallId: 1, weekday: 7, hour: 23, searches: 5 }], 1, 1, 0).counts.searches, 5);
});

test('all baselines evaluate the same independent choice', () => {
  const candidates = [1, 2, 3, 4].map(id => ({ id, distanceKm: id, demand: { score: 100 - id * 24 } }));
  assert.deepEqual(compareChoices([{ candidates, choice: 4 }]).top3, { nearest: 0, demand: 1, weighted: 1 });
  assert.equal(compareChoices([]).top3.weighted, null);
});

test('Google shares in-flight work, retries once, and discards completed results', async () => {
  let calls = 0;
  const request = async () => ({ status: ++calls === 1 ? 503 : 200, ok: calls > 1, json: async () => ({}) });
  const lookup = () => googleJson('mock', {}, request);
  await Promise.all([lookup(), lookup()]);
  assert.equal(calls, 2);
  await lookup();
  assert.equal(calls, 3);
});
