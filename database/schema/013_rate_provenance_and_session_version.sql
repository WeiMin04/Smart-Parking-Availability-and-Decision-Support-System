-- Per-rate provenance for parking tariffs and a per-user session version for JWT revocation.
-- Idempotent: columns are skipped when they already exist, and the one-time relabel of legacy
-- rates runs only in the same execution that adds verification_status. Rate amounts are never
-- changed. The backend bootstrap (parkingRates.ensureRateTables / ensureSchema) applies the
-- same change on startup.

SET @had_verification := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'parking_rates' AND COLUMN_NAME = 'verification_status');

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'parking_rates' AND COLUMN_NAME = 'source_reference') = 0,
  'ALTER TABLE parking_rates ADD COLUMN source_reference VARCHAR(500) NULL AFTER source_id',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(@had_verification = 0,
  'ALTER TABLE parking_rates ADD COLUMN verification_status ENUM(''official_verified'', ''operator_confirmed'', ''manually_curated'', ''user_reported'', ''needs_review'', ''expired'') NOT NULL DEFAULT ''manually_curated'' AFTER confidence_status',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Legacy 'verified' stays confirmed only with an official source that has a URL.
UPDATE parking_rates r
INNER JOIN parking_rate_sources s ON s.id = r.source_id
SET r.verification_status = CASE
  WHEN r.confidence_status = 'expired' THEN 'expired'
  WHEN r.confidence_status = 'verified' AND s.source_type IN ('official_api', 'official_website') AND s.base_url IS NOT NULL THEN 'official_verified'
  WHEN r.confidence_status = 'unverified' THEN 'needs_review'
  ELSE 'manually_curated'
END
WHERE @had_verification = 0;

-- The Suria KLCC structured rate contradicts its own free-text source; flag it, do not change it.
UPDATE parking_rates r
INNER JOIN parking_facilities p ON p.id = r.parking_facility_id
INNER JOIN malls m ON m.id = p.mall_id
SET r.verification_status = 'needs_review',
    r.notes = LEFT(CONCAT_WS(' ', r.notes, 'Needs review: structured RM5 first hour + RM4/hour (RM9 for 2 h) conflicts with the free-text source (Mon–Sat before noon: RM5 first hour, RM5 second, then RM4/hour; Sat after noon / Sun / PH: RM5 first 3 hours). Confirm with the operator before pricing.'), 500)
WHERE @had_verification = 0 AND m.name = 'Suria KLCC Parking' AND r.first_hour_amount = 5 AND r.subsequent_hour_amount = 4;

UPDATE parking_rates SET confidence_status = CASE verification_status
  WHEN 'official_verified' THEN 'verified'
  WHEN 'operator_confirmed' THEN 'verified'
  WHEN 'user_reported' THEN 'reported'
  WHEN 'expired' THEN 'expired'
  ELSE 'unverified' END
WHERE @had_verification = 0;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'session_version') = 0,
  'ALTER TABLE users ADD COLUMN session_version INT UNSIGNED NOT NULL DEFAULT 0',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
