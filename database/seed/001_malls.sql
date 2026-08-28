USE smart_parking;

INSERT INTO malls (name, address, city, opening_hours, description) VALUES
('Mid Valley Megamall', 'Lingkaran Syed Putra', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'A shopping and lifestyle destination with multi-level parking.'),
('Sunway Pyramid', '3 Jalan PJS 11/15', 'Petaling Jaya', '10:00 AM - 10:00 PM', 'A large shopping mall with several parking zones.'),
('1 Utama Shopping Centre', '1 Lebuh Bandar Utama', 'Petaling Jaya', '10:00 AM - 10:00 PM', 'A major mall with indoor and outdoor parking options.');

INSERT INTO parking_facilities (mall_id, name, total_bays, rate_description, operating_hours) VALUES
(1, 'Main mall car park', 4300, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'),
(2, 'Pyramid indoor parking', 5200, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'),
(3, 'Shopping centre parking', 6000, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM');
