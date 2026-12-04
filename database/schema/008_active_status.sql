-- Historical patch: malls.status and parking_facilities.status (now also in 001).
-- Idempotent: each column is skipped when it already exists.

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'malls' AND COLUMN_NAME = 'status') = 0,
  'ALTER TABLE malls ADD COLUMN status ENUM(''active'', ''inactive'') NOT NULL DEFAULT ''active''',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'parking_facilities' AND COLUMN_NAME = 'status') = 0,
  'ALTER TABLE parking_facilities ADD COLUMN status ENUM(''active'', ''inactive'') NOT NULL DEFAULT ''active''',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
