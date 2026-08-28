-- Run this once for an existing smart_parking database created before 001 was updated.
USE smart_parking;

ALTER TABLE interaction_logs
  ADD INDEX idx_interaction_user_time (user_id, created_at);
