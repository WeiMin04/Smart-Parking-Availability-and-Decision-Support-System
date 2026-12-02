import test from 'node:test';
import assert from 'node:assert/strict';
import {
  costFromSteps,
  dayTypeFor,
  estimateParkingCost,
  isValidHttpUrl,
  isRateStaleForReview,
  selectRateForDay
} from './parkingRates.js';

const baseRate = {
  rateType: 'hourly',
  dayType: 'weekday',
  vehicleType: 'car',
  firstHourAmount: 4,
  subsequentHourAmount: 2,
  dailyMaxAmount: 12,
  currency: 'MYR',
  confidenceStatus: 'verified',
  lastVerifiedAt: '2026-11-15',
  isActive: true
};

test('3.2 duration cost handles 59, 60, and 61 minute boundaries', () => {
  const r59 = estimateParkingCost(baseRate, 59, { asOfDate: new Date('2026-12-02') });
  const r60 = estimateParkingCost(baseRate, 60, { asOfDate: new Date('2026-12-02') });
  const r61 = estimateParkingCost(baseRate, 61, { asOfDate: new Date('2026-12-02') });
  assert.equal(r59.available, true);
  assert.equal(r59.billableHours, 1);
  assert.equal(r59.amount, 4);
  assert.equal(r60.billableHours, 1);
  assert.equal(r60.amount, 4);
  assert.equal(r61.billableHours, 2);
  assert.equal(r61.amount, 6);
});

test('3.2 duration cost applies daily max cap and flat/overnight rates', () => {
  const capped = estimateParkingCost(baseRate, 600, { asOfDate: new Date('2026-12-02') });
  assert.equal(capped.available, true);
  assert.equal(capped.amount, 12);
  assert.equal(capped.capApplied, true);

  const overnight = estimateParkingCost(
    { ...baseRate, rateType: 'overnight', flatAmount: 15, dailyMaxAmount: null },
    480,
    { asOfDate: new Date('2026-12-02') }
  );
  assert.equal(overnight.available, true);
  assert.equal(overnight.amount, 15);
});

test('3.2 duration cost rejects expired, mismatched day/vehicle, and missing subsequent step', () => {
  const expired = estimateParkingCost(
    { ...baseRate, validUntil: '2026-11-01' },
    120,
    { asOfDate: new Date('2026-12-02') }
  );
  assert.equal(expired.available, false);

  const weekendMismatch = estimateParkingCost(baseRate, 120, {
    asOfDate: new Date('2026-12-02'),
    dayType: 'weekend'
  });
  assert.equal(weekendMismatch.available, false);

  const motoMismatch = estimateParkingCost(baseRate, 120, {
    asOfDate: new Date('2026-12-02'),
    vehicleType: 'motorcycle'
  });
  assert.equal(motoMismatch.available, false);

  const missingNext = estimateParkingCost(
    { ...baseRate, subsequentHourAmount: null },
    120,
    { asOfDate: new Date('2026-12-02') }
  );
  assert.equal(missingNext.available, false);
});

test('3.3 source URL validation and stale-rate review flagging', () => {
  assert.equal(isValidHttpUrl('https://www.sunwaypyramid.com/parking'), true);
  assert.equal(isValidHttpUrl('javascript:alert(1)'), false);
  assert.equal(isValidHttpUrl('not-a-url'), false);

  const now = new Date('2026-12-02T00:00:00Z');
  assert.equal(isRateStaleForReview({ confidenceStatus: 'verified', lastVerifiedAt: '2026-11-15' }, 90, now), false);
  assert.equal(isRateStaleForReview({ confidenceStatus: 'verified', lastVerifiedAt: '2026-01-01' }, 90, now), true);
  assert.equal(isRateStaleForReview({ confidenceStatus: 'unverified', lastVerifiedAt: '2026-11-15' }, 90, now), true);
});

const asOf = { asOfDate: new Date('2026-12-02') };
const oneUtama = {
  ...baseRate, rateType: 'progressive', dayType: 'all_days', firstHourAmount: 4, subsequentHourAmount: 2, dailyMaxAmount: null,
  steps: [{ stepOrder: 1, fromHour: 0, toHour: 4, amount: 4 }, { stepOrder: 2, fromHour: 4, toHour: null, amount: 2 }]
};

test('3.2 stepped tariff: "RM4 first 4 hours, then RM2/hour" (1 Utama) uses the steps, not first+subsequent', () => {
  assert.equal(estimateParkingCost(oneUtama, 1, asOf).amount, 4);
  assert.equal(estimateParkingCost(oneUtama, 90, asOf).amount, 4);
  assert.equal(estimateParkingCost(oneUtama, 240, asOf).amount, 4);
  assert.equal(estimateParkingCost(oneUtama, 241, asOf).amount, 6);
  assert.equal(estimateParkingCost(oneUtama, 360, asOf).amount, 8);
});

test('3.2 stepped tariff with a one-hour middle step (Mid Valley) and a daily cap (Sunway Square)', () => {
  const midValley = {
    ...baseRate, rateType: 'progressive', dailyMaxAmount: null,
    steps: [
      { stepOrder: 1, fromHour: 0, toHour: 3, amount: 3 },
      { stepOrder: 2, fromHour: 3, toHour: 4, amount: 1 },
      { stepOrder: 3, fromHour: 4, toHour: null, amount: 2.5 }
    ]
  };
  assert.equal(estimateParkingCost(midValley, 180, asOf).amount, 3);
  assert.equal(estimateParkingCost(midValley, 240, asOf).amount, 4);
  assert.equal(estimateParkingCost(midValley, 300, asOf).amount, 6.5);

  const square = {
    ...baseRate, rateType: 'progressive', dailyMaxAmount: 10,
    steps: [{ stepOrder: 1, fromHour: 0, toHour: 2, amount: 2 }, { stepOrder: 2, fromHour: 2, toHour: null, amount: 1 }]
  };
  assert.equal(estimateParkingCost(square, 120, asOf).amount, 2);
  const capped = estimateParkingCost(square, 900, asOf);
  assert.equal(capped.amount, 10);
  assert.equal(capped.capApplied, true);
});

test('3.2 stepped tariff refuses incomplete or ambiguous step data', () => {
  assert.match(costFromSteps([{ fromHour: 0, toHour: 2, amount: 2 }], 3).error, /beyond 2 hour/);
  assert.match(costFromSteps([{ fromHour: 0, toHour: 2, amount: 2 }, { fromHour: 2, toHour: 5, amount: 1 }], 4).error, /ambiguous/);
  assert.match(costFromSteps([{ fromHour: 0, toHour: 2, amount: 2 }, { fromHour: 3, toHour: null, amount: 1 }], 4).error, /gap/);
  assert.match(costFromSteps([{ fromHour: 1, toHour: null, amount: 2 }], 2).error, /hour 0/);
  assert.match(costFromSteps([{ fromHour: 0, toHour: 1.5, amount: 2 }, { fromHour: 1.5, toHour: null, amount: 1 }], 3).error, /part-hour/);
  assert.equal(estimateParkingCost({ ...oneUtama, steps: [{ fromHour: 0, toHour: 4, amount: 4 }] }, 300, asOf).available, false);
});

test('3.2 day-type rate selection never applies a weekday-only rate on a weekend', () => {
  assert.equal(dayTypeFor(new Date('2026-12-02T04:00:00Z')), 'weekday');
  assert.equal(dayTypeFor(new Date('2026-12-05T04:00:00Z')), 'weekend');
  assert.equal(dayTypeFor(new Date('2026-12-04T17:00:00Z')), 'weekend', 'Fri 17:00 UTC is Sat 01:00 in Kuala Lumpur');
  const weekday = { id: 1, dayType: 'weekday' };
  const weekend = { id: 2, dayType: 'weekend' };
  const allDays = { id: 3, dayType: 'all_days' };
  assert.equal(selectRateForDay([weekday, weekend], 'weekend').id, 2);
  assert.equal(selectRateForDay([weekday, allDays], 'weekend').id, 3);
  assert.equal(selectRateForDay([weekday], 'weekend'), null);
});
