USE smart_parking;

-- Completes relational integrity for the CP2 ERD.
-- Safe only after orphan audit returns zero for each relationship.
-- Backup recommended before applying.

-- Preferred mall on a user profile (nullable).
ALTER TABLE users
  ADD CONSTRAINT fk_users_usual_mall
  FOREIGN KEY (usual_mall_id) REFERENCES malls(id)
  ON DELETE SET NULL;

-- Trip funnel history.
ALTER TABLE trip_plans
  ADD CONSTRAINT fk_trip_user
  FOREIGN KEY (user_id) REFERENCES users(id)
  ON DELETE CASCADE;

ALTER TABLE trip_plans
  ADD CONSTRAINT fk_trip_mall
  FOREIGN KEY (mall_id) REFERENCES malls(id)
  ON DELETE CASCADE;

-- Short-lived community situation notes.
ALTER TABLE situation_reports
  ADD CONSTRAINT fk_situation_user
  FOREIGN KEY (user_id) REFERENCES users(id)
  ON DELETE CASCADE;

ALTER TABLE situation_reports
  ADD CONSTRAINT fk_situation_mall
  FOREIGN KEY (mall_id) REFERENCES malls(id)
  ON DELETE CASCADE;

-- Operator busy-day events (present in schema file, often missing on live DBs created via ensureSchema).
ALTER TABLE mall_events
  ADD CONSTRAINT fk_event_mall
  FOREIGN KEY (mall_id) REFERENCES malls(id)
  ON DELETE CASCADE;
