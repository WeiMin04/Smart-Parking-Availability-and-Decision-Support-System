-- Historical patch: users.usual_mall_id + FK (now also in 001) and situation_reports.
-- Idempotent: each change is skipped when it already exists. The FK check looks for any
-- constraint on users.usual_mall_id -> malls, whatever its name, to avoid duplicate FKs.

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'usual_mall_id') = 0,
  'ALTER TABLE users ADD COLUMN usual_mall_id BIGINT UNSIGNED NULL',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'usual_mall_id' AND REFERENCED_TABLE_NAME = 'malls') = 0,
  'ALTER TABLE users ADD CONSTRAINT fk_users_usual_mall FOREIGN KEY (usual_mall_id) REFERENCES malls(id) ON DELETE SET NULL',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS situation_reports (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  mall_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('traffic', 'entrance_queue', 'lot_closed', 'other') NOT NULL,
  detail VARCHAR(180) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_situation_mall_time (mall_id, created_at),
  INDEX idx_situation_user_time (user_id, created_at),
  CONSTRAINT fk_situation_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_situation_mall FOREIGN KEY (mall_id) REFERENCES malls(id) ON DELETE CASCADE
);
