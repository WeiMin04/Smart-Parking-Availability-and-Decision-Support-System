import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateParkingCost,
  isValidHttpUrl,
  isRateStaleForReview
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
