-- Separates real user activity from synthetic/demo activity.
-- Idempotent: each column/index is skipped when it already exists. The backend bootstrap
-- (ensureSchema.js) applies the same change on startup and then labels rows written by the
-- historical demand seeder (exact timestamp/type fingerprint) as 'synthetic'.

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'interaction_logs' AND COLUMN_NAME = 'data_source') = 0,
  'ALTER TABLE interaction_logs ADD COLUMN data_source ENUM(''real'', ''synthetic'') NOT NULL DEFAULT ''real''',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'trip_plans' AND COLUMN_NAME = 'data_source') = 0,
  'ALTER TABLE trip_plans ADD COLUMN data_source ENUM(''real'', ''synthetic'') NOT NULL DEFAULT ''real''',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'interaction_logs' AND INDEX_NAME = 'idx_interaction_logs_source_created') = 0,
  'CREATE INDEX idx_interaction_logs_source_created ON interaction_logs (data_source, created_at)',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'trip_plans' AND INDEX_NAME = 'idx_trip_plans_source_status') = 0,
  'CREATE INDEX idx_trip_plans_source_status ON trip_plans (data_source, status)',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
