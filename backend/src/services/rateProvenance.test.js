import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEGACY_CONFIDENCE_FOR,
  SURIA_REVIEW_NOTE,
  dayTypeFor,
  displayRateBundle,
  estimateParkingCost,
  formatMoney,
  freshnessLabel,
  isRateCurrent,
  isRateStaleForReview,
  noRateReason,
  pricingContext,
  selectRate,
  summariseRate,
  validateRateBody,
  validateSteps
} from './parkingRates.js';
import { affordabilityScoreFromRate } from './demand.js';

const asOfDate = new Date('2026-12-02T04:00:00Z');
const hourly = {
  id: 1,
  rateType: 'hourly',
  dayType: 'weekday',
  vehicleType: 'car',
  firstHourAmount: 4,
  subsequentHourAmount: 2.5,
  currency: 'MYR',
  confidenceStatus: 'unverified',
  verificationStatus: 'manually_curated',
  lastVerifiedAt: '2026-11-15',
  isActive: true
};
const validBody = { parkingFacilityId: 3, sourceId: 1, rateType: 'hourly', dayType: 'weekday', firstHourAmount: 4, subsequentHourAmount: 2 };

test('freshness labels describe provenance without overstating it', () => {
  assert.equal(freshnessLabel({ ...hourly, verificationStatus: 'official_verified' }), 'Official source verified 2026-11-15');
  assert.equal(freshnessLabel({ ...hourly, verificationStatus: 'operator_confirmed' }), 'Operator-confirmed 2026-11-15');
  assert.equal(freshnessLabel(hourly), 'Manually curated — not officially verified');
  assert.equal(freshnessLabel({ ...hourly, verificationStatus: 'user_reported' }), 'User-reported — not verified');
  assert.equal(freshnessLabel({ ...hourly, verificationStatus: 'needs_review' }), 'Needs review — tariff not confirmed');
  assert.equal(freshnessLabel({ ...hourly, verificationStatus: 'expired' }), 'Rate expired — confirm on site');
});

test('only official/operator statuses map to the legacy "verified" confidence', () => {
  assert.deepEqual(
    Object.entries(LEGACY_CONFIDENCE_FOR).filter(([, legacy]) => legacy === 'verified').map(([status]) => status).sort(),
    ['official_verified', 'operator_confirmed']
  );
  assert.equal(isRateStaleForReview(hourly, 90, asOfDate), true, 'curated rates stay flagged for review');
  assert.equal(isRateStaleForReview({ ...hourly, verificationStatus: 'official_verified' }, 90, asOfDate), false);
});

test('a manually curated rate is priced but not reported as verified', () => {
  const cost = estimateParkingCost(hourly, 150, { asOfDate });
  assert.equal(cost.available, true);
  assert.equal(cost.amount, 9);
  assert.equal(cost.verified, false);
  assert.equal(cost.verificationStatus, 'manually_curated');
  assert.equal(estimateParkingCost({ ...hourly, verificationStatus: 'official_verified' }, 60, { asOfDate }).verified, true);
});

test('needs_review and expired rates are never priced', () => {
  const review = estimateParkingCost({ ...hourly, verificationStatus: 'needs_review', notes: SURIA_REVIEW_NOTE }, 120, { asOfDate });
  assert.equal(review.available, false);
  assert.equal(review.amount, null);
  assert.match(review.reason, /flagged for review/);
  const expired = estimateParkingCost({ ...hourly, verificationStatus: 'expired' }, 120, { asOfDate });
  assert.equal(expired.available, false);
  assert.equal(isRateCurrent({ ...hourly, verificationStatus: 'expired' }, asOfDate), false);
});

test('the Suria KLCC discrepancy is recorded, not resolved by guessing', () => {
  assert.match(SURIA_REVIEW_NOTE, /RM9/);
  assert.match(SURIA_REVIEW_NOTE, /review/i);
});

test('rate selection prefers a priceable rate over one flagged for review', () => {
  const flagged = { ...hourly, id: 2, verificationStatus: 'needs_review' };
  assert.equal(selectRate([flagged, hourly], { dayType: 'weekday' }).id, 1);
  assert.equal(selectRate([flagged], { dayType: 'weekday' }).id, 2, 'still returned so the UI can show why there is no estimate');
});

test('public holidays are recognised only from configuration and never fall back to weekday rates', () => {
  const env = { PUBLIC_HOLIDAY_DATES: '2026-12-25, 2027-01-01' };
  const christmas = new Date('2026-12-25T04:00:00Z');
  assert.equal(dayTypeFor(christmas, env), 'public_holiday');
  assert.equal(dayTypeFor(christmas, {}), 'weekday');
  assert.equal(pricingContext(christmas, env).holidayCalendar, 'configured');
  assert.equal(pricingContext(christmas, env).holidayNote, null);
  assert.match(pricingContext(christmas, {}).holidayNote, /not configured/);
  const weekend = { ...hourly, id: 3, dayType: 'weekend' };
  assert.equal(selectRate([hourly, weekend], { dayType: 'public_holiday' }), null);
  assert.match(noRateReason([hourly], 'public_holiday'), /public-holiday tariff/);
  const allDays = { ...hourly, id: 4, dayType: 'all_days' };
  assert.equal(selectRate([hourly, allDays], { dayType: 'public_holiday' }).id, 4);
});

test('time-of-day windows select the matching tariff and refuse stays that cross the boundary', () => {
  const day = { ...hourly, id: 10, startTime: '07:00', endTime: '18:00' };
  const night = { ...hourly, id: 11, rateType: 'overnight', flatAmount: 10, startTime: '18:00', endTime: '07:00' };
  const at10 = new Date('2026-12-02T02:00:00Z');
  const at23 = new Date('2026-12-02T15:00:00Z');
  const at17 = new Date('2026-12-02T09:00:00Z');
  assert.equal(selectRate([day, night], { dayType: 'weekday', at: at10 }).id, 10);
  assert.equal(selectRate([day, night], { dayType: 'weekday', at: at23 }).id, 11, 'overnight window wraps midnight');
  assert.equal(estimateParkingCost(day, 60, { asOfDate, arrival: at17 }).available, true);
  const crossing = estimateParkingCost(day, 120, { asOfDate, arrival: at17 });
  assert.equal(crossing.available, false);
  assert.match(crossing.reason, /runs past 18:00/);
  assert.equal(estimateParkingCost(day, 60, { asOfDate, arrival: at23 }).available, false);
});

test('money is shown in ringgit with two decimals when fractional', () => {
  assert.equal(formatMoney(6.5), 'RM6.50');
  assert.equal(formatMoney(4), 'RM4');
  assert.equal(estimateParkingCost(hourly, 120, { asOfDate }).formatted, 'RM6.50');
});

test('confirmed statuses require evidence', () => {
  assert.match(validateRateBody({ ...validBody, verificationStatus: 'official_verified', lastVerifiedAt: '2026-11-01' }).error, /official source URL/);
  assert.equal(validateRateBody({ ...validBody, verificationStatus: 'official_verified', lastVerifiedAt: '2026-11-01' }, { sourceUrl: 'https://example.com/parking' }).error, undefined);
  assert.match(validateRateBody({ ...validBody, verificationStatus: 'official_verified', sourceReference: 'https://example.com/rates.pdf' }).error, /last verified/);
  assert.match(validateRateBody({ ...validBody, verificationStatus: 'operator_confirmed', lastVerifiedAt: '2026-11-01' }).error, /reference/);
  const ok = validateRateBody({ ...validBody, verificationStatus: 'operator_confirmed', sourceReference: 'Email from operator, ref 42', lastVerifiedAt: '2026-11-01' });
  assert.equal(ok.value.confidenceStatus, 'verified');
});

test('a legacy confidenceStatus alone never produces a confirmed provenance', () => {
  const parsed = validateRateBody({ ...validBody, confidenceStatus: 'verified' });
  assert.equal(parsed.value.verificationStatus, 'manually_curated');
  assert.equal(parsed.value.confidenceStatus, 'unverified');
  assert.match(validateRateBody({ ...validBody, verificationStatus: 'trust_me' }).error, /verification status/);
});

test('rate validation rejects bad dates, times and incomplete rate types', () => {
  assert.match(validateRateBody({ ...validBody, validFrom: '2026-02-30' }).error, /validFrom/);
  assert.match(validateRateBody({ ...validBody, validFrom: '2026-12-01', validUntil: '2026-11-01' }).error, /Valid-from/);
  assert.match(validateRateBody({ ...validBody, lastVerifiedAt: '2026-12-10' }, { today: asOfDate }).error, /future/);
  assert.match(validateRateBody({ ...validBody, startTime: '07:00' }).error, /both a start and an end/);
  assert.match(validateRateBody({ ...validBody, startTime: '7am', endTime: '18:00' }).error, /HH:MM/);
  assert.match(validateRateBody({ ...validBody, rateType: 'flat' }).error, /flat amount/);
  assert.match(validateRateBody({ ...validBody, rateType: 'progressive' }).error, /tariff steps/);
  assert.match(validateRateBody({ ...validBody, firstHourAmount: null, subsequentHourAmount: null }).error, /hourly amount/);
  const windowed = validateRateBody({ ...validBody, startTime: '07:00', endTime: '18:00' });
  assert.equal(windowed.value.startTime, '07:00');
});

test('tariff steps are validated with the same structure the calculator enforces', () => {
  assert.deepEqual(validateSteps([{ fromHour: 0, toHour: 3, amount: 3 }, { fromHour: 3, toHour: 4, amount: 1 }, { fromHour: 4, toHour: null, amount: 2.5 }]).value.length, 3);
  assert.match(validateSteps([{ fromHour: 1, toHour: 2, amount: 1 }]).error, /hour 0/);
  assert.match(validateSteps([{ fromHour: 0, toHour: 2, amount: 1 }, { fromHour: 3, toHour: 4, amount: 1 }]).error, /no gaps/);
  assert.match(validateSteps([{ fromHour: 0, toHour: null, amount: 1 }, { fromHour: 1, toHour: 2, amount: 1 }]).error, /open-ended/);
  assert.match(validateSteps([{ fromHour: 0, toHour: 1, amount: 1 }, { fromHour: 1, toHour: 3, amount: 1 }]).error, /ambiguous/);
  assert.match(validateSteps([{ fromHour: 0, toHour: 1, amount: -1 }]).error, /amount/);
  const parsed = validateRateBody({ ...validBody, rateType: 'progressive', steps: [{ fromHour: 0, toHour: 1, amount: 2 }, { fromHour: 1, toHour: null, amount: 1 }] });
  assert.equal(parsed.value.steps.length, 2);
  assert.match(validateRateBody({ ...validBody, steps: [{ fromHour: 0, toHour: 0, amount: 1 }] }).error, /after the start/);
});

test('step-only tariffs are summarised from their steps instead of "Rate unavailable"', () => {
  const summary = summariseRate({ rateType: 'progressive', dayType: 'all_days', currency: 'MYR', steps: [{ fromHour: 0, toHour: 2, amount: 3 }, { fromHour: 2, toHour: 3, amount: 1 }, { fromHour: 3, toHour: null, amount: 1.5 }] });
  assert.equal(summary.available, true);
  assert.equal(summary.summary, 'RM3 first 2 hours, RM1 for hour 3, then RM1.50/hour');
});

test('rate bundles and affordability expose and respect review status', () => {
  const flagged = { ...hourly, verificationStatus: 'needs_review', summary: 'x', freshnessLabel: 'y', requiresReview: true };
  const bundle = displayRateBundle({ primary: flagged, rates: [flagged], legacyRate: null });
  assert.equal(bundle.verificationStatus, 'needs_review');
  assert.equal(bundle.requiresReview, true);
  assert.equal(affordabilityScoreFromRate({ primary: flagged }, 10), 40, 'an unconfirmed tariff is not treated as cheap');
  assert.ok(affordabilityScoreFromRate({ primary: hourly }, 10) > 50);
});
