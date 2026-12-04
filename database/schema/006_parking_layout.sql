-- Historical patch: parking_facilities.layout_description (now also in 001).
-- Idempotent: skipped when the column already exists.

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'parking_facilities' AND COLUMN_NAME = 'layout_description') = 0,
  'ALTER TABLE parking_facilities ADD COLUMN layout_description VARCHAR(180) NULL',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
