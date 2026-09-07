USE smart_parking;

-- Keep names unique so this seed can be re-run after the original three malls.
INSERT INTO malls (name, address, city, opening_hours, description)
SELECT v.name, v.address, v.city, v.opening_hours, v.description
FROM (
  SELECT 'Mid Valley Megamall' AS name, 'Lingkaran Syed Putra' AS address, 'Kuala Lumpur' AS city, '10:00 AM - 10:00 PM' AS opening_hours, 'A shopping and lifestyle destination with multi-level parking.' AS description
  UNION ALL SELECT 'Sunway Pyramid', '3 Jalan PJS 11/15', 'Petaling Jaya', '10:00 AM - 10:00 PM', 'A large shopping mall with several parking zones.'
  UNION ALL SELECT '1 Utama Shopping Centre', '1 Lebuh Bandar Utama', 'Petaling Jaya', '10:00 AM - 10:00 PM', 'A major mall with indoor and outdoor parking options.'
  UNION ALL SELECT 'Pavilion Kuala Lumpur', '168 Jalan Bukit Bintang', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'A premium Bukit Bintang mall with multi-level basement parking.'
  UNION ALL SELECT 'Suria KLCC', 'Kuala Lumpur City Centre', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'An iconic city-centre mall beside Petronas Twin Towers.'
  UNION ALL SELECT 'The Gardens Mall', 'Lingkaran Syed Putra', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'An upscale mall next to Mid Valley with connected parking.'
  UNION ALL SELECT 'Pavilion Bukit Jalil', '2 Persiaran Jalil 8', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'A large southern KL mall with extensive parking podiums.'
  UNION ALL SELECT 'IOI City Mall', 'Lebuh IRC, IOI Resort City', 'Putrajaya', '10:00 AM - 10:00 PM', 'One of the largest malls in Malaysia, with multiple car park zones.'
  UNION ALL SELECT 'The Curve', '6 Jalan PJU 7/3, Mutiara Damansara', 'Petaling Jaya', '10:00 AM - 10:00 PM', 'An open-air lifestyle mall with surface and basement parking.'
  UNION ALL SELECT 'IPC Shopping Centre', '2 Jalan PJU 7/2, Mutiara Damansara', 'Petaling Jaya', '10:00 AM - 10:00 PM', 'A neighbourhood mall next to The Curve with convenient parking.'
  UNION ALL SELECT 'Paradigm Mall', '1 Jalan SS 7/26A, Kelana Jaya', 'Petaling Jaya', '10:00 AM - 10:00 PM', 'A family mall beside the LRT with multi-storey parking.'
  UNION ALL SELECT 'Tropicana Gardens Mall', '2 Persiaran Surian, Kota Damansara', 'Petaling Jaya', '10:00 AM - 10:00 PM', 'A newer mall with basement parking serving Kota Damansara.'
  UNION ALL SELECT 'MyTOWN Shopping Centre', '6 Jalan Cochrane', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'A Cheras mall linked to IKEA with large shared parking.'
  UNION ALL SELECT 'Sunway Velocity Mall', 'Lingkaran SV, Jalan Peel', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'A compact urban mall with multi-level parking near Maluri.'
  UNION ALL SELECT 'Nu Sentral', '201 Jalan Tun Sambanthan', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'A transit mall at KL Sentral with connected parking.'
  UNION ALL SELECT 'Berjaya Times Square', '1 Jalan Imbi', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'A large indoor mall and indoor theme park with multi-storey parking.'
  UNION ALL SELECT 'Quill City Mall', '1018 Jalan Sultan Ismail', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'A city mall near Chow Kit with basement and podium parking.'
  UNION ALL SELECT 'Setia City Mall', '6 Persiaran Setia Dagang, Setia Alam', 'Shah Alam', '10:00 AM - 10:00 PM', 'A suburban mall in Setia Alam with ample surface parking.'
  UNION ALL SELECT 'AEON Mall Shah Alam', 'Persiaran Kayangan, Seksyen 13', 'Shah Alam', '10:00 AM - 10:00 PM', 'A community mall with rooftop and basement parking.'
  UNION ALL SELECT 'Empire Shopping Gallery', 'Jalan SS 16/1, Subang Jaya', 'Subang Jaya', '10:00 AM - 10:00 PM', 'A Subang Jaya mall with basement parking beside the KTM station.'
  UNION ALL SELECT 'IOI Mall Puchong', 'Jalan Puchong, Bandar Puchong Jaya', 'Puchong', '10:00 AM - 10:00 PM', 'A long-standing Puchong mall with indoor and outdoor parking.'
  UNION ALL SELECT 'The Starling', '6 Jalan SS 21/37, Damansara Utama', 'Petaling Jaya', '10:00 AM - 10:00 PM', 'A Damansara Uptown mall with basement parking.'
  UNION ALL SELECT 'Publika', '1 Jalan Dutamas 1, Solaris Dutamas', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'A lifestyle and arts precinct with outdoor and basement parking.'
  UNION ALL SELECT 'Lalaport BBCC', '2 Jalan Hang Tuah', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'A Japanese-inspired mall at Bukit Bintang City Centre.'
  UNION ALL SELECT 'Central i-City', '1 Jalan 241/2, Seksyen 7', 'Shah Alam', '10:00 AM - 10:00 PM', 'An entertainment-led mall next to i-City with large parking decks.'
  UNION ALL SELECT 'Sunway Putra Mall', '100 Jalan Putra', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'A refurbished city mall near PWTC with multi-storey parking.'
  UNION ALL SELECT 'Avenue K', '156 Jalan Ampang', 'Kuala Lumpur', '10:00 AM - 10:00 PM', 'A compact Ampang mall opposite KLCC with basement parking.'
  UNION ALL SELECT 'Mitsui Outlet Park KLIA', 'Persiaran Komersial, Sepang', 'Sepang', '10:00 AM - 10:00 PM', 'An airport outlet mall with large open-air parking lots.'
) AS v
WHERE NOT EXISTS (SELECT 1 FROM malls m WHERE m.name = v.name);

INSERT INTO parking_facilities (mall_id, name, total_bays, rate_description, operating_hours)
SELECT m.id, v.parking_name, v.total_bays, v.rate_description, v.operating_hours
FROM (
  SELECT 'Mid Valley Megamall' AS mall_name, 'Main mall car park' AS parking_name, 4300 AS total_bays, 'RM3 first hour; charges may vary' AS rate_description, '10:00 AM - 10:00 PM' AS operating_hours
  UNION ALL SELECT 'Sunway Pyramid', 'Pyramid indoor parking', 5200, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT '1 Utama Shopping Centre', 'Shopping centre parking', 6000, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Pavilion Kuala Lumpur', 'Pavilion basement parking', 2500, 'RM5 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Suria KLCC', 'KLCC convention centre parking', 5400, 'RM4 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'The Gardens Mall', 'Gardens linked car park', 2800, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Pavilion Bukit Jalil', 'Pavilion Bukit Jalil parking', 7000, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'IOI City Mall', 'IOI City Mall parking', 10000, 'RM2 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'The Curve', 'The Curve car park', 3200, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'IPC Shopping Centre', 'IPC parking', 1800, 'RM2 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Paradigm Mall', 'Paradigm Mall parking', 3500, 'RM2 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Tropicana Gardens Mall', 'Tropicana Gardens parking', 2400, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'MyTOWN Shopping Centre', 'MyTOWN / IKEA parking', 4500, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Sunway Velocity Mall', 'Sunway Velocity parking', 2200, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Nu Sentral', 'Nu Sentral parking', 2100, 'RM4 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Berjaya Times Square', 'Times Square parking', 4200, 'RM4 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Quill City Mall', 'Quill City Mall parking', 1600, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Setia City Mall', 'Setia City Mall parking', 4000, 'RM2 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'AEON Mall Shah Alam', 'AEON Mall parking', 2500, 'RM2 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Empire Shopping Gallery', 'Empire Gallery parking', 1400, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'IOI Mall Puchong', 'IOI Mall parking', 3000, 'RM2 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'The Starling', 'The Starling parking', 1500, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Publika', 'Publika parking', 1800, 'RM4 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Lalaport BBCC', 'Lalaport BBCC parking', 2600, 'RM5 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Central i-City', 'Central i-City parking', 3800, 'RM2 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Sunway Putra Mall', 'Sunway Putra parking', 1700, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Avenue K', 'Avenue K parking', 900, 'RM5 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Mitsui Outlet Park KLIA', 'Mitsui Outlet Park parking', 2800, 'Free parking; charges may apply at peak times', '10:00 AM - 10:00 PM'
) AS v
JOIN malls m ON m.name = v.mall_name
WHERE NOT EXISTS (SELECT 1 FROM parking_facilities p WHERE p.mall_id = m.id);
