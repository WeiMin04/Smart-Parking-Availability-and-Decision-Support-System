const LEVELS = [
  { max: 24, level: 'low', label: 'Low demand' },
  { max: 59, level: 'moderate', label: 'Moderate demand' },
  { max: 79, level: 'high', label: 'High demand' },
  { max: 100, level: 'very_high', label: 'Very high demand' }
];

// This deliberately estimates interest, not physical occupancy. Weights can be
// recalibrated later against approved historical data.
export function classifyDemand({ searches = 0, views = 0, navigationRequests = 0, favourites = 0 }) {
  const score = Math.min(100, Math.round(searches * 2 + views * 3 + navigationRequests * 7 + favourites));
  const classification = LEVELS.find(({ max }) => score <= max);
  return { score, level: classification.level, label: classification.label };
}

export function recommendationText(demand) {
  if (demand.level === 'low') return 'A good time to visit: estimated parking demand is low.';
  if (demand.level === 'moderate') return 'Parking demand is moderate. Arriving slightly earlier may help.';
  if (demand.level === 'high') return 'Estimated parking demand is high. Consider another time or mall.';
  return 'Estimated parking demand is very high. Consider an alternative mall or travel time.';
}
