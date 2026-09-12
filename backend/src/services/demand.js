import { db } from '../config/db.js';

const LEVELS = [
  { max: 24, level: 'low', label: 'Low demand' },
  { max: 59, level: 'moderate', label: 'Moderate demand' },
  { max: 79, level: 'high', label: 'High demand' },
  { max: 100, level: 'very_high', label: 'Very high demand' }
];

// This deliberately estimates interest, not physical occupancy. Weights can be
// recalibrated later against approved historical data.
export function countsFromRow(row = {}) {
  return {
    searches: Number(row.searches) || 0,
    views: Number(row.views) || 0,
    navigationRequests: Number(row.navigationRequests) || 0,
    favourites: Number(row.favourites) || 0
  };
}

export function classifyDemand({ searches = 0, views = 0, navigationRequests = 0, favourites = 0 }) {
  const score = Math.min(100, Math.round(searches * 2 + views * 3 + navigationRequests * 7 + favourites));
  const classification = LEVELS.find(({ max }) => score <= max);
  return { score, level: classification.level, label: classification.label };
}

export function demandFromCounts(counts) {
  return {
    ...classifyDemand(counts),
    counts,
    window: 'today',
    timezone: 'Asia/Kuala_Lumpur',
    calculatedAt: new Date().toISOString()
  };
}

export async function demandFor(mallId) {
  const [rows] = await db.execute(`SELECT
    SUM(interaction_type = 'search') searches, SUM(interaction_type = 'view') views,
    SUM(interaction_type = 'navigation') navigationRequests, SUM(interaction_type = 'favourite') favourites
    FROM interaction_logs
    WHERE mall_id = ? AND created_at >= CURDATE()`, [mallId]);
  return demandFromCounts(countsFromRow(rows[0]));
}

export function alternativeReasons({ currentDemand, alternative, hasHistory, compareDemand = true, plannedTrip = false }) {
  const reasons = [];
  if (plannedTrip) reasons.unshift('Suitable alternative for your planned trip');
  if (compareDemand && alternative.demand.score < currentDemand.score) reasons.push('Lower estimated demand than this mall');
  if (hasHistory && alternative.preferenceScore > 0) reasons.push('Matches your previous parking interest');
  if (!hasHistory) reasons.push('No personal history yet, so this is ranked by current estimated demand');
  else if (alternative.preferenceScore === 0) reasons.push('A quieter alternative based on recent application activity');
  return reasons;
}

export function recommendationText(demand) {
  if (demand.level === 'low') return 'A good time to visit: estimated parking demand is low.';
  if (demand.level === 'moderate') return 'Parking demand is moderate. Arriving slightly earlier may help.';
  if (demand.level === 'high') return 'Estimated parking demand is high. Consider another time or mall.';
  return 'Estimated parking demand is very high. Consider an alternative mall or travel time.';
}
