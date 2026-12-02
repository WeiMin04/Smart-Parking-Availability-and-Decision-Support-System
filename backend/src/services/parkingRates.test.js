import test from 'node:test';
import assert from 'node:assert/strict';
import { dateOnly, freshnessLabel, isRateCurrent, mapRateRow, summariseRate, validateRateBody } from './parkingRates.js';
import { recommendedVisitingTime } from './demand.js';
import { straightLineDistanceKm } from './routeEta.js';

test('summariseRate formats weekday progressive tariffs', () => {
  const summary = summariseRate({
    dayType: 'weekday',
    firstHourAmount: 2,
    subsequentHourAmount: 1,
    dailyMaxAmount: 12,
    currency: 'MYR'
  });
  assert.equal(summary.available, true);
  assert.match(summary.summary, /Weekday/i);
  assert.match(summary.summary, /RM2/);
});

test('missing rate stays unavailable', () => {
  assert.equal(summariseRate(null).available, false);
  assert.equal(freshnessLabel(null), 'Rate unavailable');
});

test('validateRateBody rejects negative amounts', () => {
  const parsed = validateRateBody({
    parkingFacilityId: 1,
    sourceId: 1,
    firstHourAmount: -2
  });
  assert.ok(parsed.error);
});

test('mapRateRow exposes freshness labels', () => {
  const mapped = mapRateRow({
    id: 1,
    parking_facility_id: 9,
    source_id: 2,
    rate_type: 'hourly',
    day_type: 'all_days',
    first_hour_amount: 4,
    subsequent_hour_amount: 4,
    daily_max_amount: 40,
    currency: 'MYR',
    confidence_status: 'verified',
    last_verified_at: '2026-11-01',
    source_name: 'Parkwise curated operator notes',
    is_active: 1
  });
  assert.equal(mapped.available, true);
  assert.match(mapped.freshnessLabel, /Verified/);
});

test('recommended visiting time returns honest sparse-data state', () => {
  const result = recommendedVisitingTime([], 1, '10:00 AM - 10:00 PM');
  assert.equal(result.available, false);
  assert.match(result.label, /Not enough data/i);
});

test('recommended visiting time picks a quieter historical hour', () => {
  const rows = [
    { mallId: 1, hour: 10, searches: 1, views: 1, navigationRequests: 0, favourites: 0, sampleDays: 4, uniqueUsers: 8 },
    { mallId: 1, hour: 19, searches: 8, views: 10, navigationRequests: 4, favourites: 2, sampleDays: 4, uniqueUsers: 12 }
  ];
  const result = recommendedVisitingTime(rows, 1, '10:00 AM - 10:00 PM');
  assert.equal(result.available, true);
  assert.match(result.label, /Best time/i);
  assert.equal(result.windowStartHour, 10);
});

test('straight-line distance is labelled separately from ETA', () => {
  const km = straightLineDistanceKm({ latitude: 3.139, longitude: 101.6869 }, { latitude: 3.149, longitude: 101.7133 });
  assert.ok(km > 0);
});

test('rate dates: DATE columns render as Kuala Lumpur calendar dates, not Date.toString()', () => {
  const mysqlDate = new Date('2026-10-31T16:00:00.000Z'); // DATE 2026-11-01 read in a UTC+8 process
  assert.equal(dateOnly(mysqlDate), '2026-11-01');
  assert.equal(dateOnly('2026-10-31T16:00:00.000Z'), '2026-11-01');
  assert.equal(dateOnly('2026-11-01'), '2026-11-01');
  assert.equal(dateOnly(null), null);
  assert.equal(dateOnly('not a date'), null);
  const mapped = mapRateRow({ id: 1, confidence_status: 'verified', last_verified_at: mysqlDate, first_hour_amount: 2 });
  assert.equal(mapped.lastVerifiedAt, '2026-11-01');
  assert.equal(mapped.freshnessLabel, 'Verified 2026-11-01');
});

test('rate dates: validity windows compare calendar dates (a Date valid_from no longer hides a current rate)', () => {
  const asOf = new Date('2026-12-02T04:00:00Z');
  assert.equal(isRateCurrent({ validFrom: new Date('2026-10-31T16:00:00Z') }, asOf), true);
  assert.equal(isRateCurrent({ validFrom: '2026-12-03' }, asOf), false);
  assert.equal(isRateCurrent({ validUntil: '2026-12-01' }, asOf), false);
  assert.equal(isRateCurrent({ validUntil: new Date('2026-12-01T16:00:00Z') }, asOf), true, 'valid until 2 Dec (KL) is still current on 2 Dec');
});
