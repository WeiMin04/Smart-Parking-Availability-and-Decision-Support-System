USE smart_parking;

ALTER TABLE parking_facilities
  ADD COLUMN layout_description VARCHAR(180) NULL;
