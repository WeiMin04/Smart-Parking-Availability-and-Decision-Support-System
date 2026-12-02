import { db } from '../config/db.js';

export const CONFIDENCE_ORDER = { verified: 4, reported: 3, unverified: 2, expired: 1 };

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

export function summariseRate(rate) {
  if (!rate) return { summary: 'Rate unavailable', available: false };
  const parts = [];
  const first = formatMoney(rate.firstHourAmount, rate.currency);
  const next = formatMoney(rate.subsequentHourAmount, rate.currency);
  const flat = formatMoney(rate.flatAmount, rate.currency);
  const max = formatMoney(rate.dailyMaxAmount, rate.currency);
  if (flat) parts.push(`${flat} flat`);
  if (first && next) parts.push(`${first} first hour, then ${next}/hour`);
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
    parkingFacilityId: Number(row.parkingFacilityId ?? row.parking_facility_id),
    sourceId: Number(row.sourceId ?? row.source_id),
    sourceName: row.sourceName || row.source_name || null,
    sourceType: row.sourceType || row.source_type || null,
    sourceUrl: row.sourceUrl || row.base_url || null,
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
  if (rate.confidenceStatus === 'expired') return 'Rate expired — confirm on site';
  if (rate.confidenceStatus === 'unverified') return 'Rate not verified';
  if (!rate.lastVerifiedAt) return rate.confidenceStatus === 'verified' ? 'Verified (date not recorded)' : 'Rate not verified';
  return `${rate.confidenceStatus === 'verified' ? 'Verified' : 'Reported'} ${dateOnly(rate.lastVerifiedAt) || 'date not recorded'}`;
}

export function isRateCurrent(rate, today = new Date()) {
  if (!rate || rate.isActive === false) return false;
  if (rate.confidenceStatus === 'expired') return false;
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
  if (rate.confidenceStatus === 'expired' || rate.confidenceStatus === 'unverified') return true;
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

/** Weekday/weekend in Asia/Kuala_Lumpur. Public holidays are not known to the system. */
export function dayTypeFor(date = new Date()) {
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Kuala_Lumpur' }).format(date);
  return weekday === 'Sat' || weekday === 'Sun' ? 'weekend' : 'weekday';
}

/** Picks the rate for the given day type; never applies a weekday-only rate on a weekend or vice versa. */
export function selectRateForDay(rates = [], dayType = 'weekday') {
  return rates.find((rate) => rate.dayType === dayType)
    || rates.find((rate) => !rate.dayType || rate.dayType === 'all_days')
    || null;
}

/**
 * Estimates parking cost for a chosen duration (in minutes) using explicit
 * structured rate rules. Never assumes missing steps are free.
 */
export function estimateParkingCost(rate, durationMinutes, options = {}) {
  const { asOfDate = new Date(), dayType = null, vehicleType = null } = options;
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
  if (vehicleType && rate.vehicleType && rate.vehicleType !== vehicleType) {
    return { available: false, amount: null, formatted: null, reason: `Rate applies to ${rate.vehicleType}, not ${vehicleType}.`, disclaimer };
  }
  if (dayType && rate.dayType && rate.dayType !== 'all_days' && rate.dayType !== dayType) {
    return { available: false, amount: null, formatted: null, reason: `Rate applies to ${rate.dayType.replace('_', ' ')}, not ${dayType.replace('_', ' ')}.`, disclaimer };
  }

  const billableHours = Math.ceil(mins / 60);
  const currency = rate.currency || 'MYR';
  const verified = rate.confidenceStatus === 'verified';
  let amount = null;
  let basis = '';
  let capApplied = false;

  if (rate.rateType === 'flat' || rate.rateType === 'entry' || rate.rateType === 'overnight') {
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
  await db.execute('ALTER TABLE parking_rates ADD CONSTRAINT fk_rates_facility FOREIGN KEY (parking_facility_id) REFERENCES parking_facilities(id) ON DELETE CASCADE').catch(() => {});
  await db.execute('ALTER TABLE parking_rates ADD CONSTRAINT fk_rates_source FOREIGN KEY (source_id) REFERENCES parking_rate_sources(id) ON DELETE RESTRICT').catch(() => {});
  await db.execute('ALTER TABLE parking_rate_steps ADD CONSTRAINT fk_rate_steps_rate FOREIGN KEY (parking_rate_id) REFERENCES parking_rates(id) ON DELETE CASCADE').catch(() => {});
  await db.execute('ALTER TABLE users ADD COLUMN preferred_max_cost DECIMAL(8,2) NULL').catch(() => {});
  await db.execute('ALTER TABLE users ADD COLUMN preferred_max_distance_km DECIMAL(6,2) NULL').catch(() => {});
  await db.execute('ALTER TABLE users ADD COLUMN prefer_low_crowding TINYINT(1) NOT NULL DEFAULT 0').catch(() => {});
  await db.execute('ALTER TABLE mall_events ADD COLUMN description VARCHAR(280) NULL').catch(() => {});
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

async function upsertCuratedRate({
  mallName,
  sourceId,
  rateType,
  dayType,
  firstHourAmount,
  subsequentHourAmount,
  flatAmount,
  dailyMaxAmount,
  original,
  verifiedAt,
  confidence = 'verified',
  notes = null,
  steps = []
}) {
  const facilityId = await facilityIdForMallName(mallName);
  if (!facilityId) return null;
  const [existing] = await db.execute(
    `SELECT id, confidence_status AS confidenceStatus FROM parking_rates
     WHERE parking_facility_id = ? AND day_type = ? AND rate_type = ? AND is_active = 1
     ORDER BY id LIMIT 1`,
    [facilityId, dayType, rateType]
  );
  if (existing[0]) {
    const existingRank = CONFIDENCE_ORDER[existing[0].confidenceStatus] || 0;
    const nextRank = CONFIDENCE_ORDER[confidence] || 0;
    if (existingRank > nextRank) return existing[0].id;
    await db.execute(
      `UPDATE parking_rates SET source_id = ?, first_hour_amount = ?, subsequent_hour_amount = ?,
        flat_amount = ?, daily_max_amount = ?, rate_description_original = ?, last_verified_at = ?,
        confidence_status = ?, notes = ?, currency = 'MYR' WHERE id = ?`,
      [sourceId, firstHourAmount, subsequentHourAmount, flatAmount, dailyMaxAmount, original, verifiedAt, confidence, notes, existing[0].id]
    );
    if (steps.length) {
      await db.execute('DELETE FROM parking_rate_steps WHERE parking_rate_id = ?', [existing[0].id]);
      for (const [index, step] of steps.entries()) {
        await db.execute(
          'INSERT INTO parking_rate_steps (parking_rate_id, step_order, from_hour, to_hour, amount) VALUES (?, ?, ?, ?, ?)',
          [existing[0].id, index + 1, step.fromHour, step.toHour ?? null, step.amount]
        );
      }
    }
    return existing[0].id;
  }
  const [result] = await db.execute(
    `INSERT INTO parking_rates (
      parking_facility_id, source_id, rate_type, day_type, vehicle_type,
      first_hour_amount, subsequent_hour_amount, flat_amount, daily_max_amount,
      currency, rate_description_original, last_verified_at, confidence_status, notes, is_active
    ) VALUES (?, ?, ?, ?, 'car', ?, ?, ?, ?, 'MYR', ?, ?, ?, ?, 1)`,
    [facilityId, sourceId, rateType, dayType, firstHourAmount, subsequentHourAmount, flatAmount, dailyMaxAmount, original, verifiedAt, confidence, notes]
  );
  for (const [index, step] of steps.entries()) {
    await db.execute(
      'INSERT INTO parking_rate_steps (parking_rate_id, step_order, from_hour, to_hour, amount) VALUES (?, ?, ?, ?, ?)',
      [result.insertId, index + 1, step.fromHour, step.toHour ?? null, step.amount]
    );
  }
  return result.insertId;
}

/** Seed only curated, source-labelled rates. Does not scrape external sites. */
export async function ensureCuratedParkingRates() {
  await ensureRateTables();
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
    },
    {
      mallName: 'Mid Valley Megamall Parking',
      rateType: 'progressive',
      dayType: 'weekday',
      firstHourAmount: 3,
      subsequentHourAmount: 2.5,
      dailyMaxAmount: null,
      original: 'From Jan 2026 weekdays: RM3 first 3 hours, then higher hourly rates',
      steps: [
        { fromHour: 0, toHour: 3, amount: 3 },
        { fromHour: 3, toHour: 4, amount: 1 },
        { fromHour: 4, toHour: null, amount: 2.5 }
      ]
    },
    {
      mallName: 'Suria KLCC Parking',
      rateType: 'hourly',
      dayType: 'weekday',
      firstHourAmount: 5,
      subsequentHourAmount: 4,
      dailyMaxAmount: null,
      original: 'Mon–Sat daytime progressive tariff (curated from Suria KLCC parking page)',
      confidence: 'reported'
    }
  ];
  for (const item of curated) {
    await upsertCuratedRate({
      ...item,
      sourceId: manualId,
      verifiedAt,
      confidence: item.confidence || 'verified',
      flatAmount: null
    });
  }
}

export async function ratesForFacility(facilityId) {
  const [rows] = await db.execute(
    `SELECT r.id, r.parking_facility_id AS parkingFacilityId, r.source_id AS sourceId,
      r.rate_type AS rateType, r.day_type AS dayType, r.vehicle_type AS vehicleType,
      r.start_time AS startTime, r.end_time AS endTime,
      r.first_hour_amount AS firstHourAmount, r.subsequent_hour_amount AS subsequentHourAmount,
      r.flat_amount AS flatAmount, r.daily_max_amount AS dailyMaxAmount, r.currency,
      r.rate_description_original AS rateDescriptionOriginal,
      r.valid_from AS validFrom, r.valid_until AS validUntil,
      r.last_verified_at AS lastVerifiedAt, r.confidence_status AS confidenceStatus,
      r.notes, r.is_active AS isActive,
      s.name AS sourceName, s.source_type AS sourceType, s.base_url AS sourceUrl
     FROM parking_rates r
     INNER JOIN parking_rate_sources s ON s.id = r.source_id
     WHERE r.parking_facility_id = ? AND r.is_active = 1
     ORDER BY FIELD(r.confidence_status, 'verified', 'reported', 'unverified', 'expired'), r.day_type`,
    [facilityId]
  );
  const mapped = [];
  for (const row of rows) {
    const [steps] = await db.execute(
      `SELECT id, step_order AS stepOrder, from_hour AS fromHour, to_hour AS toHour, amount
       FROM parking_rate_steps WHERE parking_rate_id = ? ORDER BY step_order`,
      [row.id]
    );
    const rate = mapRateRow(row, steps);
    if (isRateCurrent(rate)) mapped.push(rate);
  }
  return mapped;
}

export async function ratesForMallIds(mallIds = []) {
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
  for (const facility of facilities) {
    const rates = await ratesForFacility(facility.facilityId);
    const current = byMall.get(Number(facility.mallId)) || {
      mallId: Number(facility.mallId),
      facilityId: Number(facility.facilityId),
      rates: [],
      legacyRate: facility.legacyRate || null,
      primary: null
    };
    current.rates.push(...rates);
    if (!current.primary && rates[0]) current.primary = rates[0];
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

export function validateRateBody(body = {}) {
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
  return {
    value: {
      parkingFacilityId,
      sourceId,
      rateType,
      dayType,
      vehicleType: body.vehicleType || body.vehicle_type || 'car',
      firstHourAmount,
      subsequentHourAmount,
      flatAmount,
      dailyMaxAmount,
      currency: String(body.currency || 'MYR').toUpperCase().slice(0, 3),
      rateDescriptionOriginal: body.rateDescriptionOriginal || body.rate_description_original || null,
      validFrom: body.validFrom || body.valid_from || null,
      validUntil: body.validUntil || body.valid_until || null,
      lastVerifiedAt: body.lastVerifiedAt || body.last_verified_at || null,
      confidenceStatus: confidence,
      notes: body.notes || null,
      isActive: body.isActive === false || body.is_active === 0 ? 0 : 1
    }
  };
}
