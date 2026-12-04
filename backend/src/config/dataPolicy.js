/**
 * Production/demo data-source policy.
 * Production (default): only data_source = 'real' rows feed PDI, forecasts, visiting
 * times and Popular Parking. Demo (DEMO_MODE=true): synthetic rows are also used and
 * every affected response is labelled as demonstration data.
 */
export function isDemoMode(env = process.env) {
  return String(env.DEMO_MODE || '').toLowerCase() === 'true';
}

export function activeDataSources(env = process.env) {
  return isDemoMode(env) ? ['real', 'synthetic'] : ['real'];
}

export function dataSourceLabel(env = process.env) {
  return isDemoMode(env)
    ? { dataSource: 'real+synthetic', isDemo: true, dataNote: 'Demonstration mode: includes synthetic sample activity, not actual driver activity.' }
    : { dataSource: 'real', isDemo: false, dataNote: 'Based on recent recorded Parkwise activity only. Not actual occupancy.' };
}

/**
 * SQL predicate matching rows written by the historical demand seeder:
 * anonymous, HH:MM:00 at 12/15/19/21h, minute 10–18, with the seeder's fixed type cycle.
 * Real signed-out activity has arbitrary seconds and is never matched.
 */
export const SEED_FINGERPRINT_SQL = `user_id IS NULL
  AND SECOND(created_at) = 0
  AND HOUR(created_at) IN (12, 15, 19, 21)
  AND MINUTE(created_at) BETWEEN 10 AND 18
  AND interaction_type = ELT(MINUTE(created_at) - 9, 'search', 'view', 'view', 'navigation', 'favourite', 'planning', 'search', 'view', 'view')`;
