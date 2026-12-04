-- Historical patch for databases created before 001 included idx_interaction_user_time.
-- Idempotent: skipped when the index already exists (001 now creates it).
-- Run against an explicitly selected database: mysql -u <user> -p <database> < this_file.sql

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'interaction_logs' AND INDEX_NAME = 'idx_interaction_user_time') = 0,
  'ALTER TABLE interaction_logs ADD INDEX idx_interaction_user_time (user_id, created_at)',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
