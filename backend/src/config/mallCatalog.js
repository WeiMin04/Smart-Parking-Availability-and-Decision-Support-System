/** Sunway City car parks. Parking rates are copied from official operator / destination pages (Sep 2026) and may change on site. */
export const mallCatalog = [
  {
    name: 'Sunway Pyramid Indoor Parking',
    address: '3 Jalan PJS 11/15, Bandar Sunway',
    city: 'Bandar Sunway',
    openingHours: '10:00 AM - 10:00 PM',
    description: 'Main indoor mall parking under Sunway Pyramid. If crowding risk is high, Square, Lagoon, or outdoor lots are a short drive away.',
    parkingName: 'Pyramid indoor car park',
    totalBays: 2800,
    rate: 'Weekdays RM2 first hour, RM1 extra, max RM12. Weekends/PH RM3 first hour, RM1 extra, max RM15',
    layout: 'Multi-level indoor'
  },
  {
    name: 'Sunway Pyramid Outdoor Parking',
    address: 'Persiaran Lagoon, Bandar Sunway',
    city: 'Bandar Sunway',
    openingHours: '10:00 AM - 10:00 PM',
    description: 'Open-air and CP-level parking beside Pyramid. Same published mall car-park tariff as indoor lots. Valet/outside jockey is charged separately.',
    parkingName: 'Pyramid outdoor car park',
    totalBays: 1200,
    rate: 'Same as mall: weekdays RM2 first hour, max RM12; weekends/PH RM3 first hour, max RM15. Valet/outside RM25–RM30/entry',
    layout: 'Outdoor surface'
  },
  {
    name: 'Sunway Lagoon Parking',
    address: '3 Jalan PJS 11/11, Bandar Sunway',
    city: 'Bandar Sunway',
    openingHours: '10:00 AM - 8:00 PM',
    description: 'Sunway Lagoon does not publish its own parking tariff. Official FAQ directs drivers to Sunway Pyramid and Sunway Resort Hotel car parks.',
    parkingName: 'Lagoon visitor car park',
    totalBays: 1800,
    rate: 'No Lagoon-only tariff published. Use Pyramid or Resort Hotel rates (Resort outdoor: RM3 first 2 hours, RM1 extra, max RM10)',
    layout: 'Outdoor visitor lots'
  },
  {
    name: 'Sunway Geo Avenue Parking',
    address: 'Persiaran Tasik Selatan, Bandar Sunway',
    city: 'Bandar Sunway',
    openingHours: '8:00 AM - 12:00 AM',
    description: 'Lifestyle and F&B parking at Sunway Geo. Walkable from Pyramid for a nearby switch.',
    parkingName: 'Geo Avenue car park',
    totalBays: 900,
    rate: 'RM1 first 2 hours, then RM1/hour, max RM10. Premium: RM2 first 2 hours, then RM2/hour, max RM20',
    layout: 'Multi-level (basement and podium)'
  },
  {
    name: 'Sunway Square Mall Parking',
    address: 'Jalan Lagoon Selatan, Bandar Sunway',
    city: 'Bandar Sunway',
    openingHours: '10:00 AM - 10:00 PM',
    description: 'Newer mall parking on Jalan Lagoon Selatan, linked toward Geo and SunMed. A nearby switch when Pyramid or Lagoon crowding risk is high.',
    parkingName: 'Sunway Square car park',
    totalBays: 1600,
    rate: 'Weekdays RM2 first 2 hours, RM1 extra, max RM10. Weekends/PH RM3 first 2 hours, RM2 extra, max RM20',
    layout: 'Multi-level indoor'
  },
  {
    name: 'Sunway Medical Centre Parking',
    address: '5 Jalan Lagoon Selatan, Bandar Sunway',
    city: 'Bandar Sunway',
    openingHours: '24 hours',
    description: 'Hospital visitor parking at Towers A, D, E and F. Peak clinic hours can be busy; nearby Geo or Pyramid lots may be quieter for mall trips.',
    parkingName: 'SunMed visitor car park',
    totalBays: 1100,
    rate: 'RM3 first 4 hours; RM1 for hours 4–6; RM3 from the 6th hour; max RM16/day',
    layout: 'Multi-level basement'
  },
  {
    name: 'Sunway University Parking',
    address: '5 Jalan Universiti, Bandar Sunway',
    city: 'Bandar Sunway',
    openingHours: '7:00 AM - 11:00 PM',
    description: 'Campus parking for Sunway University and Sunway College. Evenings can be quieter than Pyramid.',
    parkingName: 'University campus car park',
    totalBays: 800,
    rate: 'Entrance A basement: RM2 first 2 hours, RM1 extra, max RM5/entry',
    layout: 'Basement B1 and B2'
  },
  {
    name: 'Monash University Parking',
    address: 'Jalan Lagoon Selatan, Bandar Sunway',
    city: 'Bandar Sunway',
    openingHours: '7:00 AM - 11:00 PM',
    description: 'Campus surface parking at Monash University Malaysia. Official visitor pages do not publish a campus tariff; they point the public to nearby BRT Park & Ride and Western Car Park.',
    parkingName: 'Monash campus car park',
    totalBays: 900,
    rate: 'No public campus tariff published. Nearby BRT Park & Ride: RM3 first 2 hours, RM1 extra, max RM7/day',
    layout: 'Outdoor surface'
  },
  {
    name: 'Sunway BRT Parking',
    address: 'Kompleks BRT SunU–Monash, Jalan Lagoon Selatan, Bandar Sunway',
    city: 'Bandar Sunway',
    openingHours: '24 hours',
    description: 'Official Sunway Line Park & Ride at SunU–Monash BRT, opposite Monash University. A nearby switch when mall lots are tight, or when combining a drive with the elevated bus.',
    parkingName: 'BRT park-and-ride',
    totalBays: 1153,
    rate: 'SunU–Monash Park & Ride: RM3 first 2 hours, RM1 extra, max RM7/day. BRT fare is separate',
    layout: 'Multi-level Park & Ride'
  },
  {
    name: 'Sunway Resort Hotel Parking',
    address: 'Persiaran Lagoon, Bandar Sunway',
    city: 'Bandar Sunway',
    openingHours: '24 hours',
    description: 'Hotel and banquet parking next to Pyramid and Lagoon. A nearby option during mall peak hours. Lagoon’s official FAQ also sends park visitors here.',
    parkingName: 'Resort hotel car park',
    totalBays: 700,
    rate: 'Hotel: RM3 first hour, RM1 extra, max RM15. Outdoor: RM3 first 2 hours, RM1 extra, max RM10',
    layout: 'Multi-level hotel car park'
  },
  {
    name: 'Menara Sunway Parking',
    address: 'Jalan Lagoon Timur, Bandar Sunway',
    city: 'Bandar Sunway',
    openingHours: '7:00 AM - 10:00 PM',
    description: 'Office-tower parking in Sunway City. Weekday office hours differ from weekend mall peaks.',
    parkingName: 'Menara Sunway car park',
    totalBays: 600,
    rate: 'Weekdays RM2 first hour, RM1 extra, max RM12. Weekends/PH RM3 first hour, RM1 extra, max RM15',
    layout: 'Basement and podium'
  }
];
