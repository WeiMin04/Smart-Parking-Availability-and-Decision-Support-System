-- Structured parking rates + optional driver preference fields + optional event descriptions.
-- Backward compatible: keeps parking_facilities.rate_description unchanged.

CREATE TABLE IF NOT EXISTS parking_rate_sources (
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
);

CREATE TABLE IF NOT EXISTS parking_rates (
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
  INDEX idx_rates_validity (valid_from, valid_until),
  CONSTRAINT fk_rates_facility FOREIGN KEY (parking_facility_id) REFERENCES parking_facilities(id) ON DELETE CASCADE,
  CONSTRAINT fk_rates_source FOREIGN KEY (source_id) REFERENCES parking_rate_sources(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS parking_rate_steps (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  parking_rate_id BIGINT UNSIGNED NOT NULL,
  step_order INT UNSIGNED NOT NULL DEFAULT 1,
  from_hour DECIMAL(6,2) NOT NULL DEFAULT 0,
  to_hour DECIMAL(6,2) NULL,
  amount DECIMAL(8,2) NOT NULL,
  CONSTRAINT fk_rate_steps_rate FOREIGN KEY (parking_rate_id) REFERENCES parking_rates(id) ON DELETE CASCADE,
  INDEX idx_rate_steps_rate (parking_rate_id, step_order)
);

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'preferred_max_cost') = 0,
  'ALTER TABLE users ADD COLUMN preferred_max_cost DECIMAL(8,2) NULL',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'preferred_max_distance_km') = 0,
  'ALTER TABLE users ADD COLUMN preferred_max_distance_km DECIMAL(6,2) NULL',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'prefer_low_crowding') = 0,
  'ALTER TABLE users ADD COLUMN prefer_low_crowding TINYINT(1) NOT NULL DEFAULT 0',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mall_events' AND COLUMN_NAME = 'description') = 0,
  'ALTER TABLE mall_events ADD COLUMN description VARCHAR(280) NULL',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
