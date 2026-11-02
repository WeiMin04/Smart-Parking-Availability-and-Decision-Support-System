USE smart_parking;

ALTER TABLE malls
  ADD COLUMN status ENUM('active', 'inactive') NOT NULL DEFAULT 'active';

ALTER TABLE parking_facilities
  ADD COLUMN status ENUM('active', 'inactive') NOT NULL DEFAULT 'active';
