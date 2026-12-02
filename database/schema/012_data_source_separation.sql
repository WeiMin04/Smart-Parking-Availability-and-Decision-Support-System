-- Phase 2.2: Separate real user activity from synthetic/demo activity.
-- MySQL 8 has no ADD COLUMN IF NOT EXISTS; run once. The backend bootstrap
-- (ensureSchema.js) applies the same change idempotently on startup.
USE smart_parking;

ALTER TABLE interaction_logs
  ADD COLUMN data_source ENUM('real', 'synthetic') NOT NULL DEFAULT 'real';

ALTER TABLE trip_plans
  ADD COLUMN data_source ENUM('real', 'synthetic') NOT NULL DEFAULT 'real';

CREATE INDEX idx_interaction_logs_source_created
  ON interaction_logs (data_source, created_at);

CREATE INDEX idx_trip_plans_source_status
  ON trip_plans (data_source, status);
