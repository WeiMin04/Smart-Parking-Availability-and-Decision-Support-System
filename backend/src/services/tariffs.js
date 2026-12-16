// Source snapshots checked 16 December 2026. Only standard passenger cars.
export const published = [
  {
    mall: 'Suria KLCC Parking', url: 'https://www.suriaklcc.com.my/mall-services/parking',
    rules: [{ day: 'all_days', code: 'klcc-202612', description: 'Standard car • RM5 first hour, RM5 second, then RM4/hour. Sat after noon, Sun and PH RM5 first 3 hours. Weekday evening cap RM18.' }]
  },
  {
    mall: 'Sunway Velocity Parking', url: 'https://www.sunwayvelocitymall.com/getting-here',
    rules: ['weekday', 'weekend', 'public_holiday'].map(day => ({
      day, cap: 20, steps: [[0, 2, day === 'weekday' ? 3 : 4], [2, null, 1]]
    }))
  },
  {
    mall: 'Mid Valley Megamall Parking', url: 'https://www.midvalley.com.my/locate/by-car/',
    rules: [
      { day: 'weekday', steps: [[0, 3, 3], [3, 4, 1], [4, null, 2.5]] },
      ...['weekend', 'public_holiday'].map(day => ({ day, steps: [[0, 3, 4], [3, null, 1]] }))
    ]
  }
];

export function klccCharge(arrival, minutes, holiday) {
  const local = new Date(+arrival + 28800000);
  const day = local.getUTCDay();
  const start = local.getUTCHours() * 60 + local.getUTCMinutes();
  const end = start + minutes;
  const evening = !holiday && day >= 1 && day <= 5 && start >= 1020 && end <= 1740;
  // No published split method for crossing bands or entering during the prior night's cap.
  if ((!evening && end > 1440) || (!holiday && (
    (day === 6 && start < 720 && end > 720) ||
    (day >= 1 && day <= 5 && start < 1020 && end > 1020) ||
    (day >= 2 && start < 300)))) return null;
  const special = holiday || day === 0 || (day === 6 && start >= 720);
  const hours = Math.ceil(minutes / 60);
  const raw = special
    ? 5 + (hours >= 4 ? 5 : 0) + 4 * Math.max(0, hours - 4)
    : 5 * Math.min(hours, 2) + 4 * Math.max(0, hours - 2);
  return { amount: evening ? Math.min(18, raw) : raw, capApplied: evening && raw > 18,
    basis: special ? 'KLCC weekend/holiday schedule' : evening ? 'KLCC weekday evening' : 'KLCC standard daytime' };
}

function windows(rule) {
  if (!rule.startTime) return [[0, 1440]];
  const minute = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const a = minute(rule.startTime);
  const b = minute(rule.endTime);
  return a < b ? [[a, b]] : [[a, 1440], [0, b]];
}

export function overlaps(a, b) {
  if (a.dayType !== b.dayType || (a.zone || 'standard') !== (b.zone || 'standard')
      || (a.vehicleType || 'car') !== (b.vehicleType || 'car')) return false;
  if ((a.validUntil && b.validFrom && a.validUntil < b.validFrom)
      || (b.validUntil && a.validFrom && b.validUntil < a.validFrom)) return false;
  // Explicit windows override a base rate.
  if (Boolean(a.startTime) !== Boolean(b.startTime)) return false;
  return windows(a).some(([s, e]) => windows(b).some(([x, y]) => s < y && x < e));
}
