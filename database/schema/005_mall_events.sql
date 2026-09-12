USE smart_parking;

CREATE TABLE IF NOT EXISTS mall_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  mall_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(180) NOT NULL,
  event_date DATE NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_mall_event_day (mall_id, title, event_date),
  CONSTRAINT fk_event_mall FOREIGN KEY (mall_id) REFERENCES malls(id) ON DELETE CASCADE
);
