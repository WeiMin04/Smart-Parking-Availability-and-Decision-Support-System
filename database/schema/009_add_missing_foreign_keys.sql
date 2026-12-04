-- Completes relational integrity for databases created through the runtime bootstrap,
-- which originally created these tables without foreign keys.
-- Idempotent: each FK is skipped when any constraint already links the same column to the
-- same parent table (whatever its name), so it never creates a duplicate FK.
-- Run the orphan audit first; the ALTER fails (and changes nothing) if orphans exist.

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'usual_mall_id' AND REFERENCED_TABLE_NAME = 'malls') = 0,
  'ALTER TABLE users ADD CONSTRAINT fk_users_usual_mall FOREIGN KEY (usual_mall_id) REFERENCES malls(id) ON DELETE SET NULL',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'trip_plans' AND COLUMN_NAME = 'user_id' AND REFERENCED_TABLE_NAME = 'users') = 0,
  'ALTER TABLE trip_plans ADD CONSTRAINT fk_trip_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'trip_plans' AND COLUMN_NAME = 'mall_id' AND REFERENCED_TABLE_NAME = 'malls') = 0,
  'ALTER TABLE trip_plans ADD CONSTRAINT fk_trip_mall FOREIGN KEY (mall_id) REFERENCES malls(id) ON DELETE CASCADE',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'situation_reports' AND COLUMN_NAME = 'user_id' AND REFERENCED_TABLE_NAME = 'users') = 0,
  'ALTER TABLE situation_reports ADD CONSTRAINT fk_situation_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'situation_reports' AND COLUMN_NAME = 'mall_id' AND REFERENCED_TABLE_NAME = 'malls') = 0,
  'ALTER TABLE situation_reports ADD CONSTRAINT fk_situation_mall FOREIGN KEY (mall_id) REFERENCES malls(id) ON DELETE CASCADE',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl := IF(
  (SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mall_events' AND COLUMN_NAME = 'mall_id' AND REFERENCED_TABLE_NAME = 'malls') = 0,
  'ALTER TABLE mall_events ADD CONSTRAINT fk_event_mall FOREIGN KEY (mall_id) REFERENCES malls(id) ON DELETE CASCADE',
  'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
