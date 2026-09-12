USE smart_parking;

INSERT INTO malls (name, address, city, opening_hours, description)
SELECT v.name, v.address, v.city, v.opening_hours, v.description
FROM (
  SELECT 'Sunway Pyramid Indoor Parking' AS name, '3 Jalan PJS 11/15, Bandar Sunway' AS address, 'Bandar Sunway' AS city, '10:00 AM - 10:00 PM' AS opening_hours, 'Main indoor mall parking under Sunway Pyramid. If crowding risk is high, Square, Lagoon, or outdoor lots are a short drive away.' AS description
  UNION ALL SELECT 'Sunway Pyramid Outdoor Parking', 'Persiaran Lagoon, Bandar Sunway', 'Bandar Sunway', '10:00 AM - 10:00 PM', 'Open-air parking beside Pyramid. A nearby overflow option when indoor parking looks busy.'
  UNION ALL SELECT 'Sunway Lagoon Parking', '3 Jalan PJS 11/11, Bandar Sunway', 'Bandar Sunway', '10:00 AM - 8:00 PM', 'Theme-park parking a short hop from Pyramid. Useful when mall parking crowding risk is high.'
  UNION ALL SELECT 'Sunway Geo Avenue Parking', 'Persiaran Tasik Selatan, Bandar Sunway', 'Bandar Sunway', '8:00 AM - 12:00 AM', 'Lifestyle and F&B parking at Sunway Geo. Walkable from Pyramid for a nearby switch.'
  UNION ALL SELECT 'Sunway Square Mall Parking', 'Jalan Lagoon Selatan, Bandar Sunway', 'Bandar Sunway', '10:00 AM - 10:00 PM', 'Newer mall parking on Jalan Lagoon Selatan, linked toward Geo and SunMed. A nearby switch when Pyramid or Lagoon crowding risk is high.'
  UNION ALL SELECT 'Sunway Medical Centre Parking', '5 Jalan Lagoon Selatan, Bandar Sunway', 'Bandar Sunway', '24 hours', 'Hospital visitor parking. Peak clinic hours can be busy; nearby Geo or Pyramid lots may be quieter for mall trips.'
  UNION ALL SELECT 'Sunway University Parking', '5 Jalan Universiti, Bandar Sunway', 'Bandar Sunway', '7:00 AM - 11:00 PM', 'Campus parking for Sunway University and Sunway College. Evenings can be quieter than Pyramid.'
  UNION ALL SELECT 'Sunway Resort Hotel Parking', 'Persiaran Lagoon, Bandar Sunway', 'Bandar Sunway', '24 hours', 'Hotel and banquet parking next to Pyramid and Lagoon. A nearby option during mall peak hours.'
  UNION ALL SELECT 'Menara Sunway Parking', 'Jalan Lagoon Timur, Bandar Sunway', 'Bandar Sunway', '7:00 AM - 10:00 PM', 'Office-tower parking in Sunway City. Weekday office hours differ from weekend mall peaks.'
) AS v
WHERE NOT EXISTS (SELECT 1 FROM malls m WHERE m.name = v.name);

INSERT INTO parking_facilities (mall_id, name, total_bays, rate_description, operating_hours)
SELECT m.id, v.parking_name, v.total_bays, v.rate_description, v.operating_hours
FROM (
  SELECT 'Sunway Pyramid Indoor Parking' AS mall_name, 'Pyramid indoor car park' AS parking_name, 2800 AS total_bays, 'RM3 first hour; charges may vary' AS rate_description, '10:00 AM - 10:00 PM' AS operating_hours
  UNION ALL SELECT 'Sunway Pyramid Outdoor Parking', 'Pyramid outdoor car park', 1200, 'RM3 first hour; charges may vary', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Sunway Lagoon Parking', 'Lagoon visitor car park', 1800, 'Park rates vary with Lagoon tickets; mall visitors may be charged separately', '10:00 AM - 8:00 PM'
  UNION ALL SELECT 'Sunway Geo Avenue Parking', 'Geo Avenue car park', 900, 'RM3 first hour; charges may vary', '8:00 AM - 12:00 AM'
  UNION ALL SELECT 'Sunway Square Mall Parking', 'Sunway Square car park', 1600, 'RM2 first 2 hours; RM1 each extra hour; max RM10 (illustrative)', '10:00 AM - 10:00 PM'
  UNION ALL SELECT 'Sunway Medical Centre Parking', 'SunMed visitor car park', 1100, 'Hospital parking rates apply', '24 hours'
  UNION ALL SELECT 'Sunway University Parking', 'University campus car park', 800, 'Campus rates; visitor access may be limited at peak class times', '7:00 AM - 11:00 PM'
  UNION ALL SELECT 'Sunway Resort Hotel Parking', 'Resort hotel car park', 700, 'Hotel / valet rates may apply', '24 hours'
  UNION ALL SELECT 'Menara Sunway Parking', 'Menara Sunway car park', 600, 'Office parking rates; weekend access may differ', '7:00 AM - 10:00 PM'
) AS v
JOIN malls m ON m.name = v.mall_name
WHERE NOT EXISTS (SELECT 1 FROM parking_facilities p WHERE p.mall_id = m.id);
