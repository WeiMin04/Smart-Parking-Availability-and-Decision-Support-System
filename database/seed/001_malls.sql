USE smart_parking;

INSERT INTO malls (name, address, city, opening_hours, description)
SELECT v.name, v.address, v.city, v.opening_hours, v.description
FROM (
  SELECT 'Sunway Pyramid Indoor Parking' AS name, '3 Jalan PJS 11/15, Bandar Sunway' AS address, 'Bandar Sunway' AS city, '10:00 AM - 10:00 PM' AS opening_hours, 'Main indoor mall parking under Sunway Pyramid. If crowding risk is high, Square, Lagoon, or outdoor lots are a short drive away.' AS description
  UNION ALL SELECT 'Sunway Pyramid Outdoor Parking', 'Persiaran Lagoon, Bandar Sunway', 'Bandar Sunway', '10:00 AM - 10:00 PM', 'Open-air parking beside Pyramid. A nearby overflow option when indoor parking looks busy.'
  UNION ALL SELECT 'Sunway Lagoon Parking', '3 Jalan PJS 11/11, Bandar Sunway', 'Bandar Sunway', '10:00 AM - 8:00 PM', 'Sunway Lagoon does not publish its own parking tariff. Official FAQ directs drivers to Sunway Pyramid and Sunway Resort Hotel car parks.'
  UNION ALL SELECT 'Sunway Geo Avenue Parking', 'Persiaran Tasik Selatan, Bandar Sunway', 'Bandar Sunway', '8:00 AM - 12:00 AM', 'Lifestyle and F&B parking at Sunway Geo. Walkable from Pyramid for a nearby switch.'
  UNION ALL SELECT 'Sunway Square Mall Parking', 'Jalan Lagoon Selatan, Bandar Sunway', 'Bandar Sunway', '10:00 AM - 10:00 PM', 'Newer mall parking on Jalan Lagoon Selatan, linked toward Geo and SunMed. A nearby switch when Pyramid or Lagoon crowding risk is high.'
  UNION ALL SELECT 'Sunway Medical Centre Parking', '5 Jalan Lagoon Selatan, Bandar Sunway', 'Bandar Sunway', '24 hours', 'Hospital visitor parking. Peak clinic hours can be busy; nearby Geo or Pyramid lots may be quieter for mall trips.'
  UNION ALL SELECT 'Sunway University Parking', '5 Jalan Universiti, Bandar Sunway', 'Bandar Sunway', '7:00 AM - 11:00 PM', 'Campus parking for Sunway University and Sunway College. Evenings can be quieter than Pyramid.'
  UNION ALL SELECT 'Monash University Parking', 'Jalan Lagoon Selatan, Bandar Sunway', 'Bandar Sunway', '7:00 AM - 11:00 PM', 'Campus surface parking at Monash University Malaysia. Official visitor pages do not publish a campus tariff; they point the public to nearby BRT Park & Ride and Western Car Park.'
  UNION ALL SELECT 'Sunway BRT Parking', 'Kompleks BRT SunU–Monash, Jalan Lagoon Selatan, Bandar Sunway', 'Bandar Sunway', '24 hours', 'Official Sunway Line Park & Ride at SunU–Monash BRT, opposite Monash University. A nearby switch when mall lots are tight, or when combining a drive with the elevated bus.'
  UNION ALL SELECT 'Sunway Resort Hotel Parking', 'Persiaran Lagoon, Bandar Sunway', 'Bandar Sunway', '24 hours', 'Hotel and banquet parking next to Pyramid and Lagoon. A nearby option during mall peak hours.'
  UNION ALL SELECT 'Menara Sunway Parking', 'Jalan Lagoon Timur, Bandar Sunway', 'Bandar Sunway', '7:00 AM - 10:00 PM', 'Office-tower parking in Sunway City. Weekday office hours differ from weekend mall peaks.'
) AS v
WHERE NOT EXISTS (SELECT 1 FROM malls m WHERE m.name = v.name);

INSERT INTO parking_facilities (mall_id, name, total_bays, rate_description, operating_hours, layout_description)
SELECT m.id, v.parking_name, v.total_bays, v.rate_description, v.operating_hours, v.layout_description
FROM (
  SELECT 'Sunway Pyramid Indoor Parking' AS mall_name, 'Pyramid indoor car park' AS parking_name, 2800 AS total_bays, 'Weekdays RM2 first hour, RM1 extra, max RM12. Weekends/PH RM3 first hour, RM1 extra, max RM15' AS rate_description, '10:00 AM - 10:00 PM' AS operating_hours, 'Multi-level indoor' AS layout_description
  UNION ALL SELECT 'Sunway Pyramid Outdoor Parking', 'Pyramid outdoor car park', 1200, 'Same as mall: weekdays RM2 first hour, max RM12; weekends/PH RM3 first hour, max RM15. Valet/outside RM25–RM30/entry', '10:00 AM - 10:00 PM', 'Outdoor surface'
  UNION ALL SELECT 'Sunway Lagoon Parking', 'Lagoon visitor car park', 1800, 'No Lagoon-only tariff published. Use Pyramid or Resort Hotel rates (Resort outdoor: RM3 first 2 hours, RM1 extra, max RM10)', '10:00 AM - 8:00 PM', 'Outdoor visitor lots'
  UNION ALL SELECT 'Sunway Geo Avenue Parking', 'Geo Avenue car park', 900, 'RM1 first 2 hours, then RM1/hour, max RM10. Premium: RM2 first 2 hours, then RM2/hour, max RM20', '8:00 AM - 12:00 AM', 'Multi-level (basement and podium)'
  UNION ALL SELECT 'Sunway Square Mall Parking', 'Sunway Square car park', 1600, 'Weekdays RM2 first 2 hours, RM1 extra, max RM10. Weekends/PH RM3 first 2 hours, RM2 extra, max RM20', '10:00 AM - 10:00 PM', 'Multi-level indoor'
  UNION ALL SELECT 'Sunway Medical Centre Parking', 'SunMed visitor car park', 1100, 'RM3 first 4 hours; RM1 for hours 4–6; RM3 from the 6th hour; max RM16/day', '24 hours', 'Multi-level basement'
  UNION ALL SELECT 'Sunway University Parking', 'University campus car park', 800, 'Entrance A basement: RM2 first 2 hours, RM1 extra, max RM5/entry', '7:00 AM - 11:00 PM', 'Basement B1 and B2'
  UNION ALL SELECT 'Monash University Parking', 'Monash campus car park', 900, 'No public campus tariff published. Nearby BRT Park & Ride: RM3 first 2 hours, RM1 extra, max RM7/day', '7:00 AM - 11:00 PM', 'Outdoor surface'
  UNION ALL SELECT 'Sunway BRT Parking', 'BRT park-and-ride', 1153, 'SunU–Monash Park & Ride: RM3 first 2 hours, RM1 extra, max RM7/day. BRT fare is separate', '24 hours', 'Multi-level Park & Ride'
  UNION ALL SELECT 'Sunway Resort Hotel Parking', 'Resort hotel car park', 700, 'Hotel: RM3 first hour, RM1 extra, max RM15. Outdoor: RM3 first 2 hours, RM1 extra, max RM10', '24 hours', 'Multi-level hotel car park'
  UNION ALL SELECT 'Menara Sunway Parking', 'Menara Sunway car park', 600, 'Weekdays RM2 first hour, RM1 extra, max RM12. Weekends/PH RM3 first hour, RM1 extra, max RM15', '7:00 AM - 10:00 PM', 'Basement and podium'
) AS v
JOIN malls m ON m.name = v.mall_name
WHERE NOT EXISTS (SELECT 1 FROM parking_facilities p WHERE p.mall_id = m.id);
