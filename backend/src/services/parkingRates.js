import { published, klccCharge, overlaps } from './tariffs.js';
import { db } from '../config/db.js';
import { configuredHolidayDates, holidayCalendarStatus } from '../config/publicHolidays.js';

export const CONFIDENCE_ORDER = { verified: 4, reported: 3, unverified: 2, expired: 1 };

/**
 * Per-rate provenance. Only official_verified / operator_confirmed count as confirmed, and
 * both require a source reference. needs_review and expired rates are shown with their
 * label but are never priced.
 */
export const VERIFICATION_STATUSES = ['official_verified', 'operator_confirmed', 'manually_curated', 'user_reported', 'needs_review', 'expired'];
export const VERIFICATION_RANK = { official_verified: 6, operator_confirmed: 5, manually_curated: 4, user_reported: 3, needs_review: 2, expired: 1 };
export const LEGACY_CONFIDENCE_FOR = {
  official_verified: 'verified',
  operator_confirmed: 'verified',
  manually_curated: 'unverified',
  user_reported: 'reported',
  needs_review: 'unverified',
  expired: 'expired'
};

export function isConfirmedStatus(status) {
  return status === 'official_verified' || status === 'operator_confirmed';
}

export function isPriceableStatus(status) {
  return status !== 'needs_review' && status !== 'expired';
}

const KL_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Normalises DATE columns (mysql2 Date objects, ISO timestamps, or YYYY-MM-DD) to a Kuala Lumpur calendar date. */
export function dateOnly(value) {
  if (value == null || value === '') return null;
  if (!(value instanceof Date) && /^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value);
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : KL_DATE.format(date);
}

export function formatMoney(amount, currency = 'MYR') {
  if (amount == null || amount === '') return null;
  const value = Number(amount);
  if (!Number.isFinite(value)) return null;
  const rounded = Number.isInteger(value) ? String(value) : value.toFixed(2);
  return currency === 'MYR' ? `RM${rounded}` : `${currency} ${rounded}`;
}

function describeSteps(steps, currency) {
  const hours = (n) => `${n} hour${Number(n) === 1 ? '' : 's'}`;
  return [...steps].sort((a, b) => Number(a.fromHour) - Number(b.fromHour)).map((step, index) => {
    const amount = formatMoney(step.amount, currency);
    if (step.toHour == null) return index === 0 ? `${amount}/hour` : `then ${amount}/hour`;
    if (index === 0) return `${amount} first ${hours(step.toHour)}`;
    return `${amount} for hour ${step.toHour}`;
  }).join(', ');
}

export function summariseRate(rate) {
  if (!rate) return { summary: 'Rate unavailable', available: false };
  const parts = [];
  const first = formatMoney(rate.firstHourAmount, rate.currency);
  const next = formatMoney(rate.subsequentHourAmount, rate.currency);
  const flat = formatMoney(rate.flatAmount, rate.currency);
  const max = formatMoney(rate.dailyMaxAmount, rate.currency);
  if (flat) parts.push(`${flat} flat`);
  if (rate.steps?.length) parts.push(describeSteps(rate.steps, rate.currency));
  else if (first && next) parts.push(`${first} first hour, then ${next}/hour`);
  else if (first) parts.push(`${first} first hour`);
  else if (next) parts.push(`${next}/hour`);
  if (max) parts.push(`max ${max}`);
  if (!parts.length && rate.rateDescriptionOriginal) parts.push(rate.rateDescriptionOriginal);
  if (!parts.length) return { summary: 'Rate unavailable', available: false };
  const day = rate.dayType && rate.dayType !== 'all_days'
    ? rate.dayType.replace('_', ' ')
    : null;
  return {
    summary: [day ? day.charAt(0).toUpperCase() + day.slice(1) : null, parts.join(', ')].filter(Boolean).join(': '),
    available: true
  };
}

export function mapRateRow(row, steps = []) {
  if (!row) return null;
  const mapped = {
    id: Number(row.id),
    zone: row.zone || 'standard',
    graceMinutes: Number(row.graceMinutes || 0),
    ruleCode: row.ruleCode || null,
    parkingFacilityId: Number(row.parkingFacilityId ?? row.parking_facility_id),
    sourceId: Number(row.sourceId ?? row.source_id),
    sourceName: row.sourceName || row.source_name || null,
    sourceType: row.sourceType || row.source_type || null,
    sourceUrl: row.sourceUrl || row.base_url || null,
    sourceReference: row.sourceReference || row.source_reference || null,
    verificationStatus: row.verificationStatus || row.verification_status || null,
    rateType: row.rateType || row.rate_type,
    dayType: row.dayType || row.day_type,
    vehicleType: row.vehicleType || row.vehicle_type || null,
    startTime: row.startTime || row.start_time || null,
    endTime: row.endTime || row.end_time || null,
    firstHourAmount: row.firstHourAmount != null ? Number(row.firstHourAmount) : (row.first_hour_amount != null ? Number(row.first_hour_amount) : null),
    subsequentHourAmount: row.subsequentHourAmount != null ? Number(row.subsequentHourAmount) : (row.subsequent_hour_amount != null ? Number(row.subsequent_hour_amount) : null),
    flatAmount: row.flatAmount != null ? Number(row.flatAmount) : (row.flat_amount != null ? Number(row.flat_amount) : null),
    dailyMaxAmount: row.dailyMaxAmount != null ? Number(row.dailyMaxAmount) : (row.daily_max_amount != null ? Number(row.daily_max_amount) : null),
    currency: row.currency || 'MYR',
    rateDescriptionOriginal: row.rateDescriptionOriginal || row.rate_description_original || null,
    validFrom: dateOnly(row.validFrom || row.valid_from),
    validUntil: dateOnly(row.validUntil || row.valid_until),
    lastVerifiedAt: dateOnly(row.lastVerifiedAt || row.last_verified_at),
    confidenceStatus: row.confidenceStatus || row.confidence_status || 'unverified',
    notes: row.notes || null,
    isActive: row.isActive != null ? Boolean(row.isActive) : Boolean(row.is_active ?? 1),
    steps: steps.map((step) => ({
      id: Number(step.id),
      stepOrder: Number(step.stepOrder ?? step.step_order),
      fromHour: Number(step.fromHour ?? step.from_hour),
      toHour: step.toHour != null || step.to_hour != null ? Number(step.toHour ?? step.to_hour) : null,
      amount: Number(step.amount)
    }))
  };
  const summary = summariseRate(mapped);
  return {
    ...mapped,
    summary: summary.summary,
    available: summary.available,
    freshnessLabel: freshnessLabel(mapped),
    requiresReview: isRateStaleForReview(mapped)
  };
}

export function freshnessLabel(rate) {
  if (!rate) return 'Rate unavailable';
  if (rate.verificationStatus) {
    const date = dateOnly(rate.lastVerifiedAt) || '(date not recorded)';
    switch (rate.verificationStatus) {
      case 'official_verified': return `Official source verified ${date}`;
      case 'operator_confirmed': return `Operator-confirmed ${date}`;
      case 'manually_curated': return 'Manually curated — not officially verified';
      case 'user_reported': return 'User-reported — not verified';
      case 'needs_review': return 'Needs review — tariff not confirmed';
      case 'expired': return 'Rate expired — confirm on site';
      default: break;
    }
  }
  if (rate.confidenceStatus === 'expired') return 'Rate expired — confirm on site';
  if (rate.confidenceStatus === 'unverified') return 'Rate not verified';
  if (!rate.lastVerifiedAt) return rate.confidenceStatus === 'verified' ? 'Verified (date not recorded)' : 'Rate not verified';
  return `${rate.confidenceStatus === 'verified' ? 'Verified' : 'Reported'} ${dateOnly(rate.lastVerifiedAt) || 'date not recorded'}`;
}

export function isRateCurrent(rate, today = new Date()) {
  if (!rate || rate.isActive === false) return false;
  if (rate.confidenceStatus === 'expired' || rate.verificationStatus === 'expired') return false;
  const day = dateOnly(today);
  const from = dateOnly(rate.validFrom);
  const until = dateOnly(rate.validUntil);
  if (from && from > day) return false;
  if (until && until < day) return false;
  return true;
}

export function isValidHttpUrl(value) {
  if (!value) return false;
  try {
    const parsed = new URL(String(value));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isRateStaleForReview(rate, maxAgeDays = 90, now = new Date()) {
  if (!rate) return true;
  if (rate.verificationStatus) {
    if (!isConfirmedStatus(rate.verificationStatus)) return true;
  } else if (rate.confidenceStatus === 'expired' || rate.confidenceStatus === 'unverified') {
    return true;
  }
  if (!rate.lastVerifiedAt) return true;
  const verified = new Date(rate.lastVerifiedAt);
  if (Number.isNaN(verified.getTime())) return true;
  const ageDays = (now.getTime() - verified.getTime()) / 86400000;
  return ageDays > maxAgeDays;
}

/**
 * Prices stepped tariffs. A bounded first step (from hour 0) is a block charge for
 * that whole period ("RM4 first 4 hours"); a one-hour later step is charged once;
 * an open-ended step is charged per started hour. Multi-hour later steps, fractional
 * boundaries, gaps, or durations beyond the last bounded step are treated as
 * ambiguous/incomplete rather than guessed.
 */
export function costFromSteps(steps, billableHours) {
  const ordered = [...steps]
    .map((step) => ({
      from: Number(step.fromHour),
      to: step.toHour == null ? null : Number(step.toHour),
      amount: Number(step.amount),
      order: Number(step.stepOrder ?? 0)
    }))
    .sort((a, b) => a.order - b.order || a.from - b.from);
  if (ordered[0].from !== 0) return { error: 'Rate steps do not start at hour 0.' };
  let amount = 0;
  const parts = [];
  for (const [index, step] of ordered.entries()) {
    const isLast = index === ordered.length - 1;
    if (!Number.isFinite(step.amount) || step.amount < 0) return { error: 'A rate step amount is missing.' };
    if (!Number.isInteger(step.from) || (step.to != null && !Number.isInteger(step.to))) {
      return { error: 'Rate steps use part-hour boundaries that cannot be priced reliably.' };
    }
    if (index > 0 && step.from !== ordered[index - 1].to) return { error: 'Rate steps have a gap or overlap.' };
    if (step.to == null && !isLast) return { error: 'Only the last rate step may be open-ended.' };
    if (billableHours <= step.from) break;
    if (index === 0 && step.to != null) {
      amount += step.amount;
      parts.push(`first ${step.to}h block`);
    } else if (step.to == null) {
      const hours = billableHours - step.from;
      amount += hours * step.amount;
      parts.push(`${hours} extra hour(s)`);
    } else if (step.to - step.from === 1) {
      amount += step.amount;
      parts.push(`hour ${step.to}`);
    } else {
      return { error: 'A multi-hour rate step is ambiguous (per hour or per block).' };
    }
    if (isLast && step.to != null && billableHours > step.to) {
      return { error: `No published rate beyond ${step.to} hour(s) — cannot assume extra time is free.` };
    }
  }
  return { amount, basis: `Stepped tariff: ${parts.join(' + ')}` };
}

/**
 * weekday / weekend / public_holiday in Asia/Kuala_Lumpur. A date is a public holiday only
 * when it is listed in PUBLIC_HOLIDAY_DATES (see config/publicHolidays.js).
 */
export function dayTypeFor(date = new Date(), env = process.env) {
  if (configuredHolidayDates(env).has(dateOnly(date))) return 'public_holiday';
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Kuala_Lumpur' }).format(date);
  return weekday === 'Sat' || weekday === 'Sun' ? 'weekend' : 'weekday';
}

export function pricingContext(date = new Date(), env = process.env) {
  const calendar = holidayCalendarStatus(env);
  return {
    dayType: dayTypeFor(date, env),
    holidayCalendar: calendar,
    holidayNote: calendar === 'configured'
      ? null
      : 'Public holidays are not configured in Parkwise; on a public holiday the actual tariff may differ.'
  };
}

const KL_CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function klMinuteOfDay(date) {
  const [hour, minute] = KL_CLOCK.format(date).split(':').map(Number);
  return hour * 60 + minute;
}

function clockMinutes(value) {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function hasTimeWindow(rate) {
  return clockMinutes(rate?.startTime) != null && clockMinutes(rate?.endTime) != null;
}

/** Minutes from `minute` until the window closes, or null when outside it. Handles windows that wrap midnight. */
function minutesLeftInWindow(rate, minute) {
  const start = clockMinutes(rate.startTime);
  const end = clockMinutes(rate.endTime);
  const length = (end - start + 1440) % 1440 || 1440;
  const offset = (minute - start + 1440) % 1440;
  return offset < length ? length - offset : null;
}

/**
 * Picks the rate for the day type (exact match first, then all_days) and, when an arrival
 * time is given, a time-of-day rate whose window contains it. Never applies a weekday-only
 * rate on a weekend or a weekday/weekend rate on a configured public holiday. Within a group
 * a priceable rate is preferred over one flagged for review.
 */
export function selectRate(rates = [], { dayType = 'weekday', at = null, zone = 'standard', vehicleType = 'car' } = {}) {
  rates = rates.filter(rate => (!at || isRateCurrent(rate, at))
    && (rate.zone || 'standard') === zone && (!rate.vehicleType || rate.vehicleType === vehicleType));
  const minute = at ? klMinuteOfDay(at) : null;
  const pick = (group) => group.find((rate) => isPriceableStatus(rate.verificationStatus)) || group[0] || null;
  const groups = [
    rates.filter((rate) => rate.dayType === dayType),
    rates.filter((rate) => !rate.dayType || rate.dayType === 'all_days')
  ];
  for (const group of groups) {
    if (!group.length) continue;
    if (minute == null) return pick(group);
    const windowed = group.filter((rate) => hasTimeWindow(rate) && minutesLeftInWindow(rate, minute) != null);
    if (windowed.length) return pick(windowed);
    const plain = group.filter((rate) => !hasTimeWindow(rate));
    if (plain.length) return pick(plain);
  }
  return null;
}

/** Picks the rate for the given day type; never applies a weekday-only rate on a weekend or vice versa. */
export function selectRateForDay(rates = [], dayType = 'weekday') {
  return selectRate(rates, { dayType });
}

export function noRateReason(rates = [], dayType) {
  if (!rates.length) return 'No structured rate available — only a free-text description exists.';
  if (dayType === 'public_holiday') return 'No public-holiday tariff is recorded for this car park; the weekday/weekend rate may not apply today.';
  return `No structured ${dayType.replace('_', ' ')} rate is recorded for this car park at this time.`;
}

/**
 * Estimates parking cost for a chosen duration (in minutes) using explicit
 * structured rate rules. Never assumes missing steps are free.
 */
export function estimateParkingCost(rate, durationMinutes, options = {}) {
  const { asOfDate = new Date(), dayType = null, vehicleType = null, arrival = null } = options;
  const mins = Number(durationMinutes);
  const disclaimer = 'Estimate based on published rate structure; confirm actual charge with the operator on site.';

  if (!Number.isFinite(mins) || mins <= 0 || mins > 1440) {
    return { available: false, amount: null, formatted: null, reason: 'Duration must be between 1 and 1440 minutes.', disclaimer };
  }
  if (!rate) {
    return { available: false, amount: null, formatted: null, reason: 'No structured rate available.', disclaimer };
  }
  if (!isRateCurrent(rate, asOfDate)) {
    return { available: false, amount: null, formatted: null, reason: 'Rate is expired or outside its effective dates.', disclaimer };
  }
  if (rate.verificationStatus === 'needs_review') {
    return {
      available: false,
      amount: null,
      formatted: null,
      verificationStatus: rate.verificationStatus,
      reason: 'This tariff is flagged for review (conflicting or unconfirmed source), so no estimate is shown until an administrator confirms it.',
      disclaimer
    };
  }
  if (hasTimeWindow(rate) && arrival) {
    const left = minutesLeftInWindow(rate, klMinuteOfDay(arrival));
    if (left == null) {
      return { available: false, amount: null, formatted: null, reason: `This rate applies only between ${rate.startTime.slice(0, 5)} and ${rate.endTime.slice(0, 5)}.`, disclaimer };
    }
    if (mins > left) {
      return { available: false, amount: null, formatted: null, reason: `The stay runs past ${rate.endTime.slice(0, 5)}, when a different tariff applies that is not modelled.`, disclaimer };
    }
  }
  if (vehicleType && rate.vehicleType && rate.vehicleType !== vehicleType) {
    return { available: false, amount: null, formatted: null, reason: `Rate applies to ${rate.vehicleType}, not ${vehicleType}.`, disclaimer };
  }
  if (dayType && rate.dayType && rate.dayType !== 'all_days' && rate.dayType !== dayType) {
    return { available: false, amount: null, formatted: null, reason: `Rate applies to ${rate.dayType.replace('_', ' ')}, not ${dayType.replace('_', ' ')}.`, disclaimer };
  }

  if (arrival && !rate.ruleCode && !hasTimeWindow(rate) && rate.rateType !== 'overnight'
      && (rate.dayType !== 'all_days' || rate.dailyMaxAmount != null) && klMinuteOfDay(arrival) + mins > 1440) {
    return { available: false, amount: null, formatted: null, reason: 'A midnight tariff change requires operator confirmation.', disclaimer };
  }
  const billableHours = Math.ceil(mins / 60);
  const currency = rate.currency || 'MYR';
  const verified = rate.verificationStatus
    ? isConfirmedStatus(rate.verificationStatus)
    : rate.confidenceStatus === 'verified';
  let amount = null;
  let basis = '';
  let capApplied = false;

  if (rate.graceMinutes && mins <= rate.graceMinutes) {
    amount = 0;
    basis = 'Within the published grace period';
  } else if (rate.ruleCode === 'klcc-202612') {
    const charge = arrival && klccCharge(arrival, mins, (dayType || dayTypeFor(arrival)) === 'public_holiday');
    if (!charge) return { available: false, amount: null, formatted: null, reason: 'KLCC charging conditions require review for this time window.', disclaimer };
    ({ amount, basis, capApplied } = charge);
  } else if (rate.rateType === 'flat' || rate.rateType === 'entry' || rate.rateType === 'overnight') {
    if (rate.flatAmount == null) {
      return { available: false, amount: null, formatted: null, reason: 'Flat rate amount is missing.', disclaimer };
    }
    amount = Number(rate.flatAmount);
    basis = `${rate.rateType} rate`;
  } else if (Array.isArray(rate.steps) && rate.steps.length) {
    const stepped = costFromSteps(rate.steps, billableHours);
    if (stepped.error) {
      return { available: false, amount: null, formatted: null, reason: stepped.error, disclaimer };
    }
    amount = stepped.amount;
    basis = stepped.basis;
  } else {
    const first = rate.firstHourAmount != null ? Number(rate.firstHourAmount) : null;
    const next = rate.subsequentHourAmount != null ? Number(rate.subsequentHourAmount) : null;
    if (billableHours === 1) {
      if (first != null) {
        amount = first;
        basis = 'First-hour rate';
      } else if (next != null) {
        amount = next;
        basis = 'Hourly rate';
      } else if (rate.flatAmount != null) {
        amount = Number(rate.flatAmount);
        basis = 'Flat rate';
      } else {
        return { available: false, amount: null, formatted: null, reason: 'First-hour rate is missing.', disclaimer };
      }
    } else {
      if (first == null || next == null) {
        return { available: false, amount: null, formatted: null, reason: 'Subsequent-hour rate is missing — cannot assume additional hours are free.', disclaimer };
      }
      amount = first + (billableHours - 1) * next;
      basis = `First hour + ${billableHours - 1} subsequent hour(s)`;
    }
  }

  if (rate.dailyMaxAmount != null && amount > Number(rate.dailyMaxAmount)) {
    amount = Number(rate.dailyMaxAmount);
    capApplied = true;
    basis = `${basis} (daily max cap applied)`;
  }

  const rounded = Math.round(amount * 100) / 100;
  return {
    available: true,
    amount: rounded,
    formatted: formatMoney(rounded, currency),
    currency,
    billableHours,
    durationMinutes: mins,
    basis,
    capApplied,
    verified,
    verificationStatus: rate.verificationStatus || null,
    disclaimer
  };
}

export async function ensureRateTables() {
  await db.execute(`CREATE TABLE IF NOT EXISTS parking_rate_sources (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    source_type ENUM('official_api', 'official_website', 'directory', 'manual', 'dataset') NOT NULL DEFAULT 'manual',
    base_url VARCHAR(500) NULL,
    terms_url VARCHAR(500) NULL,
    notes VARCHAR(500) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_rate_source_name (name)
  )`);
  await db.execute(`CREATE TABLE IF NOT EXISTS parking_rates (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    parking_facility_id BIGINT UNSIGNED NOT NULL,
    source_id BIGINT UNSIGNED NOT NULL,
    source_reference VARCHAR(500) NULL,
    rate_type ENUM('hourly', 'flat', 'progressive', 'daily_max', 'entry', 'overnight', 'other') NOT NULL DEFAULT 'hourly',
    day_type ENUM('weekday', 'weekend', 'public_holiday', 'all_days') NOT NULL DEFAULT 'all_days',
    vehicle_type ENUM('car', 'motorcycle', 'other') NULL,
    start_time TIME NULL,
    end_time TIME NULL,
    first_hour_amount DECIMAL(8,2) NULL,
    subsequent_hour_amount DECIMAL(8,2) NULL,
    flat_amount DECIMAL(8,2) NULL,
    daily_max_amount DECIMAL(8,2) NULL,
    currency CHAR(3) NOT NULL DEFAULT 'MYR',
    rate_description_original VARCHAR(500) NULL,
    valid_from DATE NULL,
    valid_until DATE NULL,
    last_verified_at DATE NULL,
    confidence_status ENUM('verified', 'reported', 'unverified', 'expired') NOT NULL DEFAULT 'unverified',
    verification_status ENUM('official_verified', 'operator_confirmed', 'manually_curated', 'user_reported', 'needs_review', 'expired') NOT NULL DEFAULT 'manually_curated',
    notes VARCHAR(500) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_rates_facility (parking_facility_id, is_active),
    INDEX idx_rates_source (source_id),
    INDEX idx_rates_validity (valid_from, valid_until)
  )`);
  await db.execute(`CREATE TABLE IF NOT EXISTS parking_rate_steps (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    parking_rate_id BIGINT UNSIGNED NOT NULL,
    step_order INT UNSIGNED NOT NULL DEFAULT 1,
    from_hour DECIMAL(6,2) NOT NULL DEFAULT 0,
    to_hour DECIMAL(6,2) NULL,
    amount DECIMAL(8,2) NOT NULL,
    INDEX idx_rate_steps_rate (parking_rate_id, step_order)
  )`);
  for (const column of ["zone VARCHAR(50) NOT NULL DEFAULT 'standard'", 'grace_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 0', 'rule_code VARCHAR(40) NULL']) {
    await db.execute('ALTER TABLE parking_rates ADD COLUMN ' + column).catch(error => {
      if (error.code !== 'ER_DUP_FIELDNAME') throw error;
    });
  }
  await db.execute(`CREATE TABLE IF NOT EXISTS parking_rate_history (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, rate_id BIGINT UNSIGNED NOT NULL,
    snapshot JSON NOT NULL, reviewed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX(rate_id, reviewed_at))`);
  await db.execute('ALTER TABLE parking_rates ADD CONSTRAINT fk_rates_facility FOREIGN KEY (parking_facility_id) REFERENCES parking_facilities(id) ON DELETE CASCADE').catch(() => {});
  await db.execute('ALTER TABLE parking_rates ADD CONSTRAINT fk_rates_source FOREIGN KEY (source_id) REFERENCES parking_rate_sources(id) ON DELETE RESTRICT').catch(() => {});
  await db.execute('ALTER TABLE parking_rate_steps ADD CONSTRAINT fk_rate_steps_rate FOREIGN KEY (parking_rate_id) REFERENCES parking_rates(id) ON DELETE CASCADE').catch(() => {});
  await db.execute('ALTER TABLE parking_rates ADD COLUMN source_reference VARCHAR(500) NULL AFTER source_id').catch(() => {});
  const [[{ hasStatus }]] = await db.execute(
    `SELECT COUNT(*) hasStatus FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'parking_rates' AND COLUMN_NAME = 'verification_status'`
  );
  if (!Number(hasStatus)) {
    await db.execute(`ALTER TABLE parking_rates ADD COLUMN verification_status
      ENUM('official_verified', 'operator_confirmed', 'manually_curated', 'user_reported', 'needs_review', 'expired')
      NOT NULL DEFAULT 'manually_curated' AFTER confidence_status`);
    await reclassifyLegacyRates();
  }
  await db.execute('ALTER TABLE users ADD COLUMN preferred_max_cost DECIMAL(8,2) NULL').catch(() => {});
  await db.execute('ALTER TABLE users ADD COLUMN preferred_max_distance_km DECIMAL(6,2) NULL').catch(() => {});
  await db.execute('ALTER TABLE users ADD COLUMN prefer_low_crowding TINYINT(1) NOT NULL DEFAULT 0').catch(() => {});
  await db.execute('ALTER TABLE mall_events ADD COLUMN description VARCHAR(280) NULL').catch(() => {});
}

export const SURIA_REVIEW_NOTE = 'Needs review: structured RM5 first hour + RM4/hour (RM9 for 2 h) conflicts with the free-text source '
  + '(Mon–Sat before noon: RM5 first hour, RM5 second, then RM4/hour; Sat after noon / Sun / PH: RM5 first 3 hours). '
  + 'Confirm with the operator before pricing.';

/**
 * One-time relabel when verification_status is first added. A legacy 'verified' label is kept
 * as official_verified only when its source is an official source with a URL; otherwise it
 * becomes manually_curated. Legacy 'unverified' becomes needs_review. The Suria KLCC rate
 * whose amounts contradict its own source text is flagged needs_review. Amounts are unchanged.
 */
export async function reclassifyLegacyRates() {
  await db.execute(`UPDATE parking_rates r
    INNER JOIN parking_rate_sources s ON s.id = r.source_id
    SET r.verification_status = CASE
      WHEN r.confidence_status = 'expired' THEN 'expired'
      WHEN r.confidence_status = 'verified' AND s.source_type IN ('official_api', 'official_website') AND s.base_url IS NOT NULL THEN 'official_verified'
      WHEN r.confidence_status = 'unverified' THEN 'needs_review'
      ELSE 'manually_curated'
    END`);
  await db.execute(`UPDATE parking_rates r
    INNER JOIN parking_facilities p ON p.id = r.parking_facility_id
    INNER JOIN malls m ON m.id = p.mall_id
    SET r.verification_status = 'needs_review', r.notes = LEFT(CONCAT_WS(' ', r.notes, ?), 500)
    WHERE m.name = 'Suria KLCC Parking' AND r.first_hour_amount = 5 AND r.subsequent_hour_amount = 4`, [SURIA_REVIEW_NOTE]);
  await syncLegacyConfidence();
}

async function syncLegacyConfidence(rateId = null) {
  await db.execute(
    `UPDATE parking_rates SET confidence_status = CASE verification_status
      WHEN 'official_verified' THEN 'verified'
      WHEN 'operator_confirmed' THEN 'verified'
      WHEN 'user_reported' THEN 'reported'
      WHEN 'expired' THEN 'expired'
      ELSE 'unverified' END${rateId ? ' WHERE id = ?' : ''}`,
    rateId ? [rateId] : []
  );
}

async function ensureSource(name, sourceType, baseUrl, notes) {
  const [existing] = await db.execute('SELECT id FROM parking_rate_sources WHERE name = ?', [name]);
  if (existing[0]) return existing[0].id;
  const [result] = await db.execute(
    'INSERT INTO parking_rate_sources (name, source_type, base_url, notes, is_active) VALUES (?, ?, ?, ?, 1)',
    [name, sourceType, baseUrl, notes]
  );
  return result.insertId;
}

async function facilityIdForMallName(mallName) {
  const [rows] = await db.execute(
    `SELECT p.id FROM parking_facilities p
     INNER JOIN malls m ON m.id = p.mall_id
     WHERE m.name = ? AND p.status = 'active'
     ORDER BY p.id LIMIT 1`,
    [mallName]
  );
  return rows[0]?.id || null;
}

async function insertCuratedRate(facilityId, {
  sourceId,
  rateType,
  dayType,
  firstHourAmount,
  subsequentHourAmount,
  flatAmount,
  dailyMaxAmount,
  original,
  verifiedAt,
  verificationStatus = 'manually_curated',
  notes = null,
  steps = []
}) {
  const [result] = await db.execute(
    `INSERT INTO parking_rates (
      parking_facility_id, source_id, rate_type, day_type, vehicle_type,
      first_hour_amount, subsequent_hour_amount, flat_amount, daily_max_amount,
      currency, rate_description_original, last_verified_at, confidence_status, verification_status, notes, is_active
    ) VALUES (?, ?, ?, ?, 'car', ?, ?, ?, ?, 'MYR', ?, ?, ?, ?, ?, 1)`,
    [facilityId, sourceId, rateType, dayType, firstHourAmount, subsequentHourAmount, flatAmount ?? null, dailyMaxAmount,
      original, verifiedAt, LEGACY_CONFIDENCE_FOR[verificationStatus], verificationStatus, notes]
  );
  for (const [index, step] of steps.entries()) {
    await db.execute(
      'INSERT INTO parking_rate_steps (parking_rate_id, step_order, from_hour, to_hour, amount) VALUES (?, ?, ?, ?, ?)',
      [result.insertId, index + 1, step.fromHour, step.toHour ?? null, step.amount]
    );
  }
  return result.insertId;
}

/**
 * Seeds curated rates only into facilities that have no rate rows at all (active or not), so
 * a restart never overwrites or resurrects rates edited or deactivated by an administrator.
 * Curated rates are labelled manually_curated: no source URL or document was recorded for
 * them, so they are not presented as officially verified. Does not scrape external sites.
 */
export async function ensureCuratedParkingRates() {
  await ensureRateTables();
  await ensurePublishedRates();
  const [rated] = await db.execute('SELECT DISTINCT parking_facility_id AS id FROM parking_rates');
  const facilitiesWithRates = new Set(rated.map((row) => Number(row.id)));
  const manualId = await ensureSource(
    'Parkwise curated operator notes',
    'manual',
    null,
    'Manually curated from official mall/operator published tariffs. Verify on-site boards.'
  );
  const verifiedAt = '2026-11-01';
  const curated = [
    {
      mallName: 'Sunway Pyramid Indoor Parking',
      rateType: 'hourly',
      dayType: 'weekday',
      firstHourAmount: 2,
      subsequentHourAmount: 1,
      dailyMaxAmount: 12,
      original: 'Weekdays RM2 first hour, RM1 extra, max RM12'
    },
    {
      mallName: 'Sunway Pyramid Indoor Parking',
      rateType: 'hourly',
      dayType: 'weekend',
      firstHourAmount: 3,
      subsequentHourAmount: 1,
      dailyMaxAmount: 15,
      original: 'Weekends/PH RM3 first hour, RM1 extra, max RM15'
    },
    {
      mallName: 'Sunway Pyramid Outdoor Parking',
      rateType: 'hourly',
      dayType: 'weekday',
      firstHourAmount: 2,
      subsequentHourAmount: 1,
      dailyMaxAmount: 12,
      original: 'Same as mall weekdays: RM2 first hour, max RM12'
    },
    {
      mallName: 'Sunway Square Mall Parking',
      rateType: 'progressive',
      dayType: 'weekday',
      firstHourAmount: 2,
      subsequentHourAmount: 1,
      dailyMaxAmount: 10,
      original: 'Weekdays RM2 first 2 hours, RM1 extra, max RM10',
      steps: [
        { fromHour: 0, toHour: 2, amount: 2 },
        { fromHour: 2, toHour: null, amount: 1 }
      ]
    },
    {
      mallName: 'Sunway Geo Avenue Parking',
      rateType: 'progressive',
      dayType: 'all_days',
      firstHourAmount: 1,
      subsequentHourAmount: 1,
      dailyMaxAmount: 10,
      original: 'RM1 first 2 hours, then RM1/hour, max RM10',
      steps: [
        { fromHour: 0, toHour: 2, amount: 1 },
        { fromHour: 2, toHour: null, amount: 1 }
      ]
    },
    {
      mallName: 'Sunway BRT Parking',
      rateType: 'progressive',
      dayType: 'all_days',
      firstHourAmount: 3,
      subsequentHourAmount: 1,
      dailyMaxAmount: 7,
      original: 'SunU–Monash Park & Ride: RM3 first 2 hours, RM1 extra, max RM7/day',
      steps: [
        { fromHour: 0, toHour: 2, amount: 3 },
        { fromHour: 2, toHour: null, amount: 1 }
      ]
    },
    {
      mallName: 'Pavilion Kuala Lumpur Parking',
      rateType: 'hourly',
      dayType: 'all_days',
      firstHourAmount: 4,
      subsequentHourAmount: 4,
      dailyMaxAmount: 40,
      original: 'RM4 first hour, RM4 each extra hour, max RM40/day',
      notes: 'Source note: Pavilion KL carpark page (curated)'
    },
    {
      mallName: '1 Utama Parking',
      rateType: 'progressive',
      dayType: 'all_days',
      firstHourAmount: 4,
      subsequentHourAmount: 2,
      dailyMaxAmount: null,
      original: 'Regular (non-1PAY): RM4 first 4 hours, then RM2/hour',
      steps: [
        { fromHour: 0, toHour: 4, amount: 4 },
        { fromHour: 4, toHour: null, amount: 2 }
      ]
    }
  ];
  for (const item of curated) {
    const facilityId = await facilityIdForMallName(item.mallName);
    if (!facilityId || facilitiesWithRates.has(Number(facilityId))) continue;
    await insertCuratedRate(facilityId, { ...item, sourceId: manualId, verifiedAt });
  }
}

async function ensurePublishedRates() {
  for (const { mall, url, rules } of published) {
    const parkingFacilityId = await facilityIdForMallName(mall);
    if (!parkingFacilityId) continue;
    const sourceId = await ensureSource(mall + ' • official Dec 2026', 'official_website', url, 'Standard passenger car');
    for (const rule of rules) {
      const [existing] = await db.execute(
        'SELECT * FROM parking_rates WHERE parking_facility_id = ? AND (day_type = ? OR day_type = ? OR ? = ?)',
        [parkingFacilityId, rule.day, 'all_days', rule.day, 'all_days']);
      // Only upgrade the exact prototype rows. Preserve administrator changes and disabled records.
      const legacy = existing.length === 1 && existing[0];
      if (existing.length && !(legacy && legacy.is_active && !legacy.source_reference &&
          legacy.created_at.getTime() === legacy.updated_at.getTime() &&
          !legacy.valid_from && !legacy.valid_until && !legacy.start_time && legacy.zone === 'standard' &&
          !legacy.grace_minutes && legacy.vehicle_type === 'car' &&
          ['Mon–Sat daytime progressive tariff (curated from Suria KLCC parking page)',
           'From Jan 2026 weekdays: RM3 first 3 hours, then higher hourly rates'].includes(legacy.rate_description_original))) continue;
      await saveRate({
        parkingFacilityId, sourceId, sourceReference: url, rateType: rule.code ? 'other' : 'progressive',
        dayType: rule.day, vehicleType: 'car', startTime: null, endTime: null, firstHourAmount: null,
        subsequentHourAmount: null, flatAmount: null, dailyMaxAmount: rule.cap ?? null, currency: 'MYR',
        rateDescriptionOriginal: rule.description || 'Standard car parking', validFrom: '2026-12-16',
        validUntil: null, lastVerifiedAt: '2026-12-16', confidenceStatus: 'verified',
        verificationStatus: 'official_verified', notes: null, isActive: 1, ruleCode: rule.code || null,
        steps: (rule.steps || []).map(([fromHour, toHour, amount], i) => ({ fromHour, toHour, amount, stepOrder: i + 1 }))
      }, legacy?.id);
    }
  }
}

const RATE_SELECT = `SELECT r.id, r.zone, r.grace_minutes AS graceMinutes, r.rule_code AS ruleCode, r.parking_facility_id AS parkingFacilityId, r.source_id AS sourceId,
      r.source_reference AS sourceReference, r.verification_status AS verificationStatus,
      r.rate_type AS rateType, r.day_type AS dayType, r.vehicle_type AS vehicleType,
      TIME_FORMAT(r.start_time, '%H:%i') AS startTime, TIME_FORMAT(r.end_time, '%H:%i') AS endTime,
      r.first_hour_amount AS firstHourAmount, r.subsequent_hour_amount AS subsequentHourAmount,
      r.flat_amount AS flatAmount, r.daily_max_amount AS dailyMaxAmount, r.currency,
      r.rate_description_original AS rateDescriptionOriginal,
      r.valid_from AS validFrom, r.valid_until AS validUntil,
      r.last_verified_at AS lastVerifiedAt, r.confidence_status AS confidenceStatus,
      r.notes, r.is_active AS isActive,
      s.name AS sourceName, s.source_type AS sourceType, s.base_url AS sourceUrl
     FROM parking_rates r
     INNER JOIN parking_rate_sources s ON s.id = r.source_id`;
const RATE_ORDER = `FIELD(r.verification_status, 'official_verified', 'operator_confirmed', 'manually_curated', 'user_reported', 'needs_review', 'expired'), r.day_type, r.id`;

async function stepsFor(rateId) {
  const [steps] = await db.execute(
    `SELECT id, step_order AS stepOrder, from_hour AS fromHour, to_hour AS toHour, amount
     FROM parking_rate_steps WHERE parking_rate_id = ? ORDER BY step_order`,
    [rateId]
  );
  return steps;
}

export async function ratesForFacility(facilityId) {
  const [rows] = await db.execute(`${RATE_SELECT} WHERE r.parking_facility_id = ? AND r.is_active = 1 ORDER BY ${RATE_ORDER}`, [facilityId]);
  const mapped = [];
  for (const row of rows) {
    const rate = mapRateRow(row, await stepsFor(row.id));
    if (isRateCurrent(rate)) mapped.push(rate);
  }
  return mapped;
}

export async function rateById(id) {
  const [rows] = await db.execute(`${RATE_SELECT} WHERE r.id = ?`, [id]);
  return rows[0] ? mapRateRow(rows[0], await stepsFor(rows[0].id)) : null;
}

/** Every rate (including inactive / expired) for the admin console, with mall and facility names. */
export async function ratesForAdmin() {
  const [rows] = await db.execute(
    `${RATE_SELECT.replace('FROM parking_rates r', ', p.name AS facilityName, m.id AS mallId, m.name AS mallName FROM parking_rates r')}
     INNER JOIN parking_facilities p ON p.id = r.parking_facility_id
     INNER JOIN malls m ON m.id = p.mall_id
     ORDER BY m.name, r.is_active DESC, ${RATE_ORDER}`
  );
  const out = [];
  for (const row of rows) {
    out.push({ ...mapRateRow(row, await stepsFor(row.id)), facilityName: row.facilityName, mallId: Number(row.mallId), mallName: row.mallName });
  }
  return out;
}

/** Measurable coverage and provenance summary over active malls / active facilities. */
export async function rateCoverageSummary(now = new Date()) {
  const [[{ activeMalls }]] = await db.execute("SELECT COUNT(*) activeMalls FROM malls WHERE status = 'active'");
  const [rows] = await db.execute(
    `${RATE_SELECT} INNER JOIN parking_facilities p ON p.id = r.parking_facility_id AND p.status = 'active'
     INNER JOIN malls m ON m.id = p.mall_id AND m.status = 'active'
     WHERE r.is_active = 1`
  );
  const rates = rows.map((row) => ({ ...mapRateRow(row), mallId: null }));
  const [mallRows] = await db.execute(
    `SELECT DISTINCT p.mall_id AS mallId FROM parking_rates r
     INNER JOIN parking_facilities p ON p.id = r.parking_facility_id AND p.status = 'active'
     INNER JOIN malls m ON m.id = p.mall_id AND m.status = 'active'
     WHERE r.is_active = 1`
  );
  const count = (status) => rates.filter((rate) => rate.verificationStatus === status).length;
  const expired = rates.filter((rate) => rate.verificationStatus === 'expired' || !isRateCurrent(rate, now)).length;
  return {
    totalActiveCarParks: Number(activeMalls),
    carParksWithStructuredRates: mallRows.length,
    carParksWithoutStructuredRates: Number(activeMalls) - mallRows.length,
    activeRateRecords: rates.length,
    officialSourceVerified: count('official_verified'),
    operatorConfirmed: count('operator_confirmed'),
    manuallyCurated: count('manually_curated'),
    userReported: count('user_reported'),
    needsReview: count('needs_review'),
    expired,
    withoutSourceReference: rates.filter((rate) => !rate.sourceReference && !rate.sourceUrl).length
  };
}

export async function ratesForMallIds(mallIds = [], at = new Date()) {
  const ids = [...new Set(mallIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))];
  if (!ids.length) return new Map();
  const placeholders = ids.map(() => '?').join(', ');
  const [facilities] = await db.execute(
    `SELECT p.id AS facilityId, p.mall_id AS mallId, p.rate_description AS legacyRate
     FROM parking_facilities p
     WHERE p.mall_id IN (${placeholders}) AND p.status = 'active'`,
    ids
  );
  const byMall = new Map();
  const [rows] = await db.execute(`${RATE_SELECT} JOIN parking_facilities p ON p.id = r.parking_facility_id
    WHERE p.mall_id IN (${placeholders}) AND r.is_active = 1 ORDER BY ${RATE_ORDER}`, ids);
  const [steps] = await db.execute(`SELECT t.* FROM parking_rate_steps t JOIN parking_rates r ON t.parking_rate_id = r.id
    JOIN parking_facilities p ON p.id = r.parking_facility_id WHERE p.mall_id IN (${placeholders})
    AND r.is_active = 1 ORDER BY t.step_order`, ids);
  for (const facility of facilities) {
    const rates = rows.filter(row => row.parkingFacilityId === facility.facilityId)
      .map(row => mapRateRow(row, steps.filter(step => step.parking_rate_id === row.id)))
      .filter(rate => !at || isRateCurrent(rate, at));
    const current = byMall.get(Number(facility.mallId)) || {
      mallId: Number(facility.mallId),
      facilityId: Number(facility.facilityId),
      rates: [],
      legacyRate: facility.legacyRate || null,
      primary: null
    };
    current.rates.push(...rates);
    current.primary = (at && selectRate(current.rates, { at, dayType: dayTypeFor(at) })) || current.rates[0] || null;
    byMall.set(Number(facility.mallId), current);
  }
  for (const id of ids) {
    if (!byMall.has(id)) byMall.set(id, { mallId: id, facilityId: null, rates: [], legacyRate: null, primary: null });
  }
  return byMall;
}

export function displayRateBundle(bundle) {
  if (!bundle) {
    return {
      available: false,
      summary: 'Rate unavailable',
      freshnessLabel: 'Rate unavailable',
      sourceName: null,
      lastVerifiedAt: null,
      confidenceStatus: null,
      rates: [],
      legacyRate: null
    };
  }
  if (bundle.primary) {
    return {
      available: true,
      summary: bundle.primary.summary,
      freshnessLabel: bundle.primary.freshnessLabel,
      sourceName: bundle.primary.sourceName,
      lastVerifiedAt: bundle.primary.lastVerifiedAt,
      confidenceStatus: bundle.primary.confidenceStatus,
      verificationStatus: bundle.primary.verificationStatus,
      sourceReference: bundle.primary.sourceReference,
      requiresReview: bundle.primary.requiresReview,
      rates: bundle.rates,
      legacyRate: bundle.legacyRate
    };
  }
  if (bundle.legacyRate) {
    return {
      available: true,
      summary: bundle.legacyRate,
      freshnessLabel: 'Legacy free-text rate — not fully verified in structured store',
      sourceName: 'Legacy rate_description',
      lastVerifiedAt: null,
      confidenceStatus: 'unverified',
      verificationStatus: null,
      requiresReview: true,
      rates: [],
      legacyRate: bundle.legacyRate
    };
  }
  return {
    available: false,
    summary: 'Rate unavailable',
    freshnessLabel: 'Rate not verified',
    sourceName: null,
    lastVerifiedAt: null,
    confidenceStatus: null,
    rates: [],
    legacyRate: null
  };
}

export function validateRateBody(body = {}, options = {}) {
  const parkingFacilityId = Number(body.parkingFacilityId ?? body.parking_facility_id);
  const sourceId = Number(body.sourceId ?? body.source_id);
  if (!Number.isFinite(parkingFacilityId) || parkingFacilityId <= 0) {
    return { error: 'A valid parking facility is required.' };
  }
  if (!Number.isFinite(sourceId) || sourceId <= 0) {
    return { error: 'A valid rate source is required.' };
  }
  const rateType = String(body.rateType || body.rate_type || 'hourly');
  const dayType = String(body.dayType || body.day_type || 'all_days');
  const confidence = String(body.confidenceStatus || body.confidence_status || 'unverified');
  const allowedTypes = ['hourly', 'flat', 'progressive', 'daily_max', 'entry', 'overnight', 'other'];
  const allowedDays = ['weekday', 'weekend', 'public_holiday', 'all_days'];
  const allowedConfidence = ['verified', 'reported', 'unverified', 'expired'];
  if (!allowedTypes.includes(rateType)) return { error: 'Unsupported rate type.' };
  if (!allowedDays.includes(dayType)) return { error: 'Unsupported day type.' };
  if (!allowedConfidence.includes(confidence)) return { error: 'Unsupported confidence status.' };
  // A legacy confidenceStatus alone never yields a "confirmed" provenance: evidence must be explicit.
  const verificationStatus = String(body.verificationStatus || body.verification_status
    || (confidence === 'expired' ? 'expired' : confidence === 'reported' ? 'user_reported' : 'manually_curated'));
  if (!VERIFICATION_STATUSES.includes(verificationStatus)) return { error: 'Unsupported verification status.' };
  const sourceReference = String(body.sourceReference ?? body.source_reference ?? '').trim() || null;
  if (sourceReference && sourceReference.length > 500) return { error: 'Source reference is too long (500 characters max).' };
  const lastVerifiedAt = body.lastVerifiedAt || body.last_verified_at || null;
  if (verificationStatus === 'official_verified' && !isValidHttpUrl(sourceReference) && !isValidHttpUrl(options.sourceUrl)) {
    return { error: 'Official-source verification needs the official source URL (in the source reference or on the source record).' };
  }
  if (verificationStatus === 'operator_confirmed' && (!sourceReference || sourceReference.length < 5)) {
    return { error: 'Operator confirmation needs a document or correspondence reference.' };
  }
  if (isConfirmedStatus(verificationStatus) && !lastVerifiedAt) {
    return { error: 'A confirmed rate needs the date it was last verified.' };
  }
  const dates = {
    validFrom: body.validFrom || body.valid_from || null,
    validUntil: body.validUntil || body.valid_until || null,
    lastVerifiedAt
  };
  for (const [label, value] of Object.entries(dates)) {
    const calendarDate = /^\d{4}-\d{2}-\d{2}$/.test(String(value)) && new Date(`${value}T00:00:00Z`);
    if (value != null && !(calendarDate && !Number.isNaN(calendarDate.getTime()) && calendarDate.toISOString().slice(0, 10) === String(value))) {
      return { error: `Invalid ${label} (use YYYY-MM-DD).` };
    }
  }
  if (dates.validFrom && dates.validUntil && dates.validFrom > dates.validUntil) return { error: 'Valid-from must be on or before valid-until.' };
  if (dates.lastVerifiedAt && dates.lastVerifiedAt > dateOnly(options.today || new Date())) return { error: 'Last verified date cannot be in the future.' };
  const startTime = String(body.startTime ?? body.start_time ?? '').trim() || null;
  const endTime = String(body.endTime ?? body.end_time ?? '').trim() || null;
  if (Boolean(startTime) !== Boolean(endTime)) return { error: 'Give both a start and an end time, or neither.' };
  for (const value of [startTime, endTime]) {
    if (value && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return { error: 'Times must use 24-hour HH:MM.' };
  }
  if (startTime && startTime === endTime) return { error: 'Start and end time must differ.' };
  let steps = null;
  if (body.steps !== undefined) {
    const parsedSteps = validateSteps(body.steps);
    if (parsedSteps.error) return { error: parsedSteps.error };
    steps = parsedSteps.value;
  }
  const num = (value) => (value == null || value === '' ? null : Number(value));
  const firstHourAmount = num(body.firstHourAmount ?? body.first_hour_amount);
  const subsequentHourAmount = num(body.subsequentHourAmount ?? body.subsequent_hour_amount);
  const flatAmount = num(body.flatAmount ?? body.flat_amount);
  const dailyMaxAmount = num(body.dailyMaxAmount ?? body.daily_max_amount);
  for (const [label, value] of [
    ['first hour amount', firstHourAmount],
    ['subsequent hour amount', subsequentHourAmount],
    ['flat amount', flatAmount],
    ['daily max amount', dailyMaxAmount]
  ]) {
    if (value != null && (!Number.isFinite(value) || value < 0)) return { error: `Invalid ${label}.` };
  }
  const rateDescriptionOriginal = String(body.rateDescriptionOriginal || body.rate_description_original || '').trim() || null;
  const notes = String(body.notes || '').trim() || null;
  if ((rateDescriptionOriginal || '').length > 500 || (notes || '').length > 500) return { error: 'Description and notes are limited to 500 characters.' };
  if (['flat', 'entry', 'overnight'].includes(rateType) && flatAmount == null) return { error: `A ${rateType} rate needs a flat amount.` };
  if (rateType === 'progressive' && options.requireSteps !== false && !(steps ?? options.existingSteps ?? []).length) {
    return { error: 'A progressive rate needs its tariff steps.' };
  }
  if (rateType === 'hourly' && firstHourAmount == null && subsequentHourAmount == null) return { error: 'An hourly rate needs a first-hour or hourly amount.' };
  if (rateType === 'daily_max' && dailyMaxAmount == null) return { error: 'A daily-max rate needs the daily maximum amount.' };
  if (rateType === 'other' && !rateDescriptionOriginal) return { error: 'Describe the tariff for an "other" rate type.' };
  const zone = String(body.zone ?? 'standard').trim().toLowerCase();
  const graceMinutes = Number(body.graceMinutes ?? 0);
  if (!zone || zone.length > 50 || !Number.isInteger(graceMinutes) || graceMinutes < 0 || graceMinutes > 1440)
    return { error: 'Invalid zone or grace period.' };
  const vehicleType = String(body.vehicleType || body.vehicle_type || 'car');
  if (!['car', 'motorcycle', 'other'].includes(vehicleType)) return { error: 'Unsupported vehicle type.' };
  return {
    value: {
      parkingFacilityId,
      sourceId,
      sourceReference,
      rateType,
      dayType,
      vehicleType, zone, graceMinutes,
      startTime,
      endTime,
      firstHourAmount,
      subsequentHourAmount,
      flatAmount,
      dailyMaxAmount,
      currency: String(body.currency || 'MYR').toUpperCase().slice(0, 3),
      rateDescriptionOriginal,
      ...dates,
      verificationStatus,
      confidenceStatus: LEGACY_CONFIDENCE_FOR[verificationStatus],
      notes,
      steps,
      isActive: body.isActive === false || body.is_active === 0 ? 0 : 1
    }
  };
}

/** Structural rules shared with costFromSteps: start at 0, whole hours, contiguous, one-hour later steps, only the last open-ended. */
export function validateSteps(raw) {
  if (!Array.isArray(raw)) return { error: 'Rate steps must be a list.' };
  if (raw.length > 12) return { error: 'A tariff may have at most 12 steps.' };
  const toNumber = (value) => (value == null || value === '' ? null : Number(value));
  const steps = raw.map((step, index) => ({
    stepOrder: index + 1,
    fromHour: toNumber(step.fromHour ?? step.from_hour),
    toHour: toNumber(step.toHour ?? step.to_hour),
    amount: toNumber(step.amount)
  }));
  for (const [index, step] of steps.entries()) {
    const label = `Step ${index + 1}`;
    if (step.amount == null || !Number.isFinite(step.amount) || step.amount < 0) return { error: `${label}: enter an amount of 0 or more.` };
    if (!Number.isInteger(step.fromHour) || (step.toHour != null && !Number.isInteger(step.toHour))) return { error: `${label}: use whole-hour boundaries.` };
    if (index === 0 && step.fromHour !== 0) return { error: 'The first step must start at hour 0.' };
    if (index > 0 && step.fromHour !== steps[index - 1].toHour) return { error: `${label}: must start where the previous step ends (no gaps or overlaps).` };
    if (step.toHour != null && step.toHour <= step.fromHour) return { error: `${label}: the end hour must be after the start hour.` };
    if (step.toHour == null && index !== steps.length - 1) return { error: 'Only the last step may be open-ended.' };
    if (index > 0 && step.toHour != null && step.toHour - step.fromHour !== 1) {
      return { error: `${label}: a later step longer than one hour is ambiguous (per hour or per block) — split it into one-hour steps.` };
    }
  }
  return { value: steps };
}

/** Inserts or updates a validated rate and replaces its steps in one transaction. */
export async function saveRate(value, id = null) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute('SELECT id FROM parking_facilities WHERE id = ? FOR UPDATE', [value.parkingFacilityId]);
    const [others] = await conn.execute(`${RATE_SELECT} WHERE r.parking_facility_id = ? AND r.is_active = 1 AND r.id <> ?`, [value.parkingFacilityId, id || 0]);
    if (value.isActive && value.verificationStatus !== 'expired' && others.some(row =>
      row.verificationStatus !== 'expired' && overlaps(value, mapRateRow(row)))) {
      throw Object.assign(new Error('Conflicting tariff window'), { code: 'RATE_OVERLAP' });
    }
    if (id) {
      const [[previous]] = await conn.execute('SELECT * FROM parking_rates WHERE id = ? FOR UPDATE', [id]);
      const [steps] = await conn.execute('SELECT * FROM parking_rate_steps WHERE parking_rate_id = ?', [id]);
      await conn.execute('INSERT INTO parking_rate_history (rate_id, snapshot) VALUES (?, ?)', [id, JSON.stringify({ ...previous, steps })]);
    }
    const fields = [
      value.parkingFacilityId, value.sourceId, value.sourceReference, value.rateType, value.dayType, value.vehicleType,
      value.startTime, value.endTime, value.firstHourAmount, value.subsequentHourAmount, value.flatAmount, value.dailyMaxAmount,
      value.currency, value.rateDescriptionOriginal, value.validFrom, value.validUntil, value.lastVerifiedAt,
      value.confidenceStatus, value.verificationStatus, value.notes, value.isActive
    ];
    let rateId = id;
    if (id) {
      await conn.execute(
        `UPDATE parking_rates SET parking_facility_id = ?, source_id = ?, source_reference = ?, rate_type = ?, day_type = ?, vehicle_type = ?,
          start_time = ?, end_time = ?, first_hour_amount = ?, subsequent_hour_amount = ?, flat_amount = ?, daily_max_amount = ?,
          currency = ?, rate_description_original = ?, valid_from = ?, valid_until = ?, last_verified_at = ?,
          confidence_status = ?, verification_status = ?, notes = ?, is_active = ? WHERE id = ?`,
        [...fields, id]
      );
    } else {
      const [result] = await conn.execute(
        `INSERT INTO parking_rates (parking_facility_id, source_id, source_reference, rate_type, day_type, vehicle_type,
          start_time, end_time, first_hour_amount, subsequent_hour_amount, flat_amount, daily_max_amount,
          currency, rate_description_original, valid_from, valid_until, last_verified_at,
          confidence_status, verification_status, notes, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        fields
      );
      rateId = result.insertId;
    }
    await conn.execute('UPDATE parking_rates SET zone = ?, grace_minutes = ?, rule_code = ? WHERE id = ?',
      [value.zone || 'standard', value.graceMinutes || 0, value.ruleCode || null, rateId]);
    if (Array.isArray(value.steps)) {
      await conn.execute('DELETE FROM parking_rate_steps WHERE parking_rate_id = ?', [rateId]);
      for (const step of value.steps) {
        await conn.execute(
          'INSERT INTO parking_rate_steps (parking_rate_id, step_order, from_hour, to_hour, amount) VALUES (?, ?, ?, ?, ?)',
          [rateId, step.stepOrder, step.fromHour, step.toHour, step.amount]
        );
      }
    }
    await conn.commit();
    return rateId;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}
