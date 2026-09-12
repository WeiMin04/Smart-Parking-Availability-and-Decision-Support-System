import { db } from '../config/db.js';

const LEVELS = [
  { max: 24, level: 'low', label: 'Low demand' },
  { max: 59, level: 'moderate', label: 'Moderate demand' },
  { max: 79, level: 'high', label: 'High demand' },
  { max: 100, level: 'very_high', label: 'Very high demand' }
];

export function countsFromRow(row = {}) {
  return {
    searches: Number(row.searches) || 0,
    views: Number(row.views) || 0,
    navigationRequests: Number(row.navigationRequests) || 0,
    favourites: Number(row.favourites) || 0
  };
}

export function classifyByScore(score) {
  const bounded = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const classification = LEVELS.find(({ max }) => bounded <= max);
  return { score: bounded, level: classification.level, label: classification.label };
}

export function classifyDemand({ searches = 0, views = 0, navigationRequests = 0, favourites = 0 }) {
  return classifyByScore(searches * 2 + views * 3 + navigationRequests * 7 + favourites);
}

export function levelRank(level) {
  return { low: 0, moderate: 1, high: 2, very_high: 3 }[level] ?? 0;
}

export function confidenceFromActivity(uniqueUsers = 0, events = 0) {
  if (uniqueUsers >= 15 || events >= 40) return 'high';
  if (uniqueUsers >= 5 || events >= 12) return 'medium';
  return 'low';
}

export function funnelFromRow(row = {}) {
  const searches = Number(row.searches) || 0;
  const views = Number(row.views) || 0;
  const favourites = Number(row.favourites) || 0;
  const planning = Number(row.planning) || 0;
  const navigation = Number(row.navigationRequests ?? row.navigation) || 0;
  const arrivals = Number(row.arrivals) || 0;
  const viewers = Number(row.viewers) || 0;
  const planners = Number(row.planners) || 0;
  const navigators = Number(row.navigators) || 0;
  const arriverUsers = Number(row.arriverUsers) || 0;
  const intentQuality = viewers > 0
    ? Math.round((planners / viewers) * 100)
    : views > 0
      ? Math.round((planning / views) * 100)
      : 0;
  const rate = (numerator, denominator) => (denominator > 0 ? Math.round((numerator / denominator) * 100) : 0);
  return {
    searches,
    views,
    favourites,
    planning,
    navigation,
    arrivals,
    uniqueViewers: viewers,
    uniquePlanners: planners,
    uniqueNavigators: navigators,
    uniqueArrivals: arriverUsers,
    intentQuality: Math.max(0, Math.min(100, intentQuality)),
    searchToPlanRate: rate(planning || planners, searches || viewers),
    planToArrivalRate: rate(arrivals || arriverUsers, planning || planners),
    navigationToArrivalRate: rate(arrivals || arriverUsers, navigation || navigators)
  };
}

export function demandFromCounts(counts, extras = {}) {
  const events = Number(extras.events) || (counts.searches + counts.views + counts.navigationRequests + counts.favourites);
  return {
    ...classifyDemand(counts),
    counts,
    window: '2 hours',
    timezone: 'Asia/Kuala_Lumpur',
    uniqueUsers: Number(extras.uniqueUsers) || 0,
    events,
    funnel: extras.funnel || funnelFromRow(extras),
    confidence: extras.confidence || confidenceFromActivity(extras.uniqueUsers, events),
    isOccupancy: false,
    calculatedAt: new Date().toISOString()
  };
}

export function scalePreference(preferenceScore) {
  return Math.max(0, Math.min(100, Number(preferenceScore) || 0));
}

export function computeDecisionScore({
  forecastScore = 0,
  preferenceScore = 0,
  intentQuality = 0,
  tripMatch = 0,
  distanceScore = 50,
  hasHistory = true
}) {
  const quiet = 100 - (Number(forecastScore) || 0);
  const preference = scalePreference(preferenceScore);
  const intent = Math.max(0, Math.min(100, Number(intentQuality) || 0));
  const trip = Math.max(0, Math.min(100, Number(tripMatch) || 0));
  const distance = Math.max(0, Math.min(100, Number(distanceScore) || 50));
  if (!hasHistory) return Math.round(0.7 * quiet + 0.2 * intent + 0.1 * distance);
  return Math.round(0.35 * quiet + 0.25 * preference + 0.2 * intent + 0.15 * trip + 0.05 * distance);
}

export function averageTwoHourCounts(hourlyRows, mallId, weekday, hour) {
  const hours = [((hour - 2) + 24) % 24, ((hour - 1) + 24) % 24, hour];
  const matching = hourlyRows.filter((row) => (
    Number(row.mallId) === Number(mallId)
    && Number(row.weekday) === Number(weekday)
    && hours.includes(Number(row.hour))
  ));
  const sampleDays = matching.reduce((sum, row) => sum + (Number(row.sampleDays) || 0), 0);
  const uniqueUsers = matching.reduce((sum, row) => sum + (Number(row.uniqueUsers) || 0), 0);
  const divisor = Math.max(1, matching.reduce((max, row) => Math.max(max, Number(row.sampleDays) || 0), 0));
  const total = (key) => matching.reduce((sum, row) => sum + (Number(row[key]) || 0), 0) / divisor;
  return {
    counts: {
      searches: total('searches'),
      views: total('views'),
      navigationRequests: total('navigationRequests'),
      favourites: total('favourites')
    },
    sampleDays,
    uniqueUsers,
    events: total('events') * divisor
  };
}

export function forecastFromHistory(hourlyRows, mallId, horizonHours, currentDemand, now = new Date()) {
  const target = new Date(now.getTime() + Number(horizonHours || 0) * 3600000);
  const weekday = target.getDay() + 1;
  const hour = target.getHours();
  const historical = averageTwoHourCounts(hourlyRows || [], mallId, weekday, hour);
  const historicalClass = classifyDemand(historical.counts);
  const weakHistory = historical.sampleDays < 2 || historicalClass.score < 1;
  if (weakHistory) {
    return {
      ...classifyByScore(currentDemand.score),
      at: target.toISOString(),
      horizonHours: Number(horizonHours) || 0,
      confidence: 'low',
      method: 'fallback_current',
      historicalScore: null
    };
  }
  const blended = Math.round(0.6 * historicalClass.score + 0.4 * currentDemand.score);
  return {
    ...classifyByScore(blended),
    at: target.toISOString(),
    horizonHours: Number(horizonHours) || 0,
    confidence: historical.sampleDays >= 4 && historical.uniqueUsers >= 8 ? 'high' : 'medium',
    method: 'historical_hour',
    historicalScore: historicalClass.score
  };
}

function formatHourLabel(iso) {
  try {
    return new Date(iso).toLocaleTimeString('en-MY', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kuala_Lumpur' });
  } catch {
    return 'that time';
  }
}

export function recommendationText(demand, forecast) {
  if (forecast?.method === 'historical_hour' && forecast.level && forecast.level !== demand.level) {
    const when = formatHourLabel(forecast.at);
    const nowLabel = demand.level.replace('_', ' ');
    const laterLabel = forecast.level.replace('_', ' ');
    if (levelRank(forecast.level) > levelRank(demand.level)) {
      return `Estimated demand is ${nowLabel} now, but it is usually ${laterLabel} around ${when}. Consider another time or mall.`;
    }
    return `Estimated demand is ${nowLabel} now. Around ${when} it is usually ${laterLabel}.`;
  }
  if (demand.level === 'low') return 'A good time to visit: estimated parking demand is low.';
  if (demand.level === 'moderate') return 'Parking demand is moderate. Arriving slightly earlier may help.';
  if (demand.level === 'high') return 'Estimated parking demand is high. Consider another time or mall.';
  return 'Estimated parking demand is very high. Consider an alternative mall or travel time.';
}

export function decisionReasons({
  currentDemand,
  alternative,
  hasHistory,
  compareDemand = true,
  plannedTrip = false
}) {
  const reasons = [];
  const currentForecast = currentDemand.forecast?.score ?? currentDemand.score;
  const alternativeForecast = alternative.demand.forecast?.score ?? alternative.demand.score;
  if (plannedTrip) reasons.push('Suitable alternative for your planned trip');
  if (compareDemand && alternativeForecast < currentForecast) {
    reasons.push(alternative.demand.forecast?.method === 'historical_hour'
      ? 'Lower forecasted demand at the usual arrival time'
      : 'Lower estimated demand than this mall');
  }
  if (hasHistory && alternative.preferenceScore > 0) reasons.push('Matches your previous parking interest');
  if ((alternative.demand.funnel?.intentQuality || 0) >= 25) {
    reasons.push('More users here are planning trips, not only browsing');
  }
  if (!hasHistory) reasons.push('No personal history yet, so this is ranked by forecasted demand');
  else if (alternative.preferenceScore === 0 && reasons.length < 2) {
    reasons.push('A quieter alternative based on recent application activity');
  }
  return reasons.slice(0, 3);
}

export function alternativeReasons(options) {
  return decisionReasons(options);
}

export function shouldNotifyForecastChange(previousForecast, currentForecast, plannedHere) {
  if (!plannedHere || !currentForecast) return false;
  if (currentForecast.method === 'fallback_current') return false;
  if (!['high', 'very_high'].includes(currentForecast.level)) return false;
  return levelRank(currentForecast.level) > levelRank(previousForecast?.level);
}

export function snapshotForMall(context, mallId, horizonHours = 2) {
  const recent = context.recent.get(Number(mallId)) || {};
  const funnelRow = { ...recent, ...(context.funnel.get(Number(mallId)) || {}) };
  const demand = demandFromCounts(countsFromRow(recent), {
    uniqueUsers: recent.uniqueUsers,
    events: recent.events,
    funnel: funnelFromRow(funnelRow)
  });
  const forecast = forecastFromHistory(context.hourly, mallId, horizonHours, demand);
  return { ...demand, forecast };
}

export function forecastsForMall(context, mallId, demand) {
  return {
    0: forecastFromHistory(context.hourly, mallId, 0, demand),
    1: forecastFromHistory(context.hourly, mallId, 1, demand),
    2: forecastFromHistory(context.hourly, mallId, 2, demand)
  };
}

export function scoreCandidate(mall, { preferenceScore = 0, hasHistory = false, plannedMallId = null, currentForecastScore = null }) {
  const forecastScore = mall.demand.forecast?.score ?? mall.demand.score;
  const tripMatch = Number(plannedMallId) === Number(mall.id) ? 100 : preferenceScore > 0 ? 70 : 0;
  const decisionScore = computeDecisionScore({
    forecastScore,
    preferenceScore,
    intentQuality: mall.demand.funnel?.intentQuality || 0,
    tripMatch,
    hasHistory
  });
  return {
    ...mall,
    preferenceScore,
    decisionScore,
    recommendationScore: decisionScore,
    comparedForecast: currentForecastScore
  };
}

export function rankMalls(malls, preferenceByMall, options = {}) {
  const { hasHistory = false, plannedMallId = null, currentDemand = null } = options;
  const currentForecastScore = currentDemand?.forecast?.score ?? currentDemand?.score ?? null;
  return malls
    .map((mall) => scoreCandidate(mall, {
      preferenceScore: preferenceByMall.get(mall.id) || 0,
      hasHistory,
      plannedMallId,
      currentForecastScore
    }))
    .sort((left, right) => right.decisionScore - left.decisionScore);
}

export async function loadDemandContext() {
  const [recent] = await db.execute(`SELECT mall_id AS mallId,
      SUM(interaction_type = 'search') searches,
      SUM(interaction_type = 'view') views,
      SUM(interaction_type = 'navigation') navigationRequests,
      SUM(interaction_type = 'favourite') favourites,
      SUM(interaction_type = 'planning') planning,
      SUM(interaction_type = 'arrival') arrivals,
      COUNT(*) events,
      COUNT(DISTINCT user_id) uniqueUsers
    FROM interaction_logs
    WHERE created_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR)
    GROUP BY mall_id`);
  const [funnel] = await db.execute(`SELECT mall_id AS mallId,
      COUNT(DISTINCT CASE WHEN interaction_type = 'view' THEN user_id END) viewers,
      COUNT(DISTINCT CASE WHEN interaction_type = 'planning' THEN user_id END) planners,
      COUNT(DISTINCT CASE WHEN interaction_type = 'navigation' THEN user_id END) navigators,
      COUNT(DISTINCT CASE WHEN interaction_type = 'arrival' THEN user_id END) arriverUsers
    FROM interaction_logs
    WHERE created_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR)
    GROUP BY mall_id`);
  const [funnel7d] = await db.execute(`SELECT mall_id AS mallId,
      SUM(interaction_type = 'search') searches,
      SUM(interaction_type = 'view') views,
      SUM(interaction_type = 'favourite') favourites,
      SUM(interaction_type = 'planning') planning,
      SUM(interaction_type = 'navigation') navigation,
      SUM(interaction_type = 'arrival') arrivals,
      COUNT(DISTINCT CASE WHEN interaction_type = 'view' THEN user_id END) viewers,
      COUNT(DISTINCT CASE WHEN interaction_type = 'planning' THEN user_id END) planners,
      COUNT(DISTINCT CASE WHEN interaction_type = 'navigation' THEN user_id END) navigators,
      COUNT(DISTINCT CASE WHEN interaction_type = 'arrival' THEN user_id END) arriverUsers
    FROM interaction_logs
    WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
    GROUP BY mall_id`);
  const [hourly] = await db.execute(`SELECT mall_id AS mallId,
      DAYOFWEEK(created_at) weekday,
      HOUR(created_at) hour,
      SUM(interaction_type = 'search') searches,
      SUM(interaction_type = 'view') views,
      SUM(interaction_type = 'navigation') navigationRequests,
      SUM(interaction_type = 'favourite') favourites,
      COUNT(*) events,
      COUNT(DISTINCT user_id) uniqueUsers,
      COUNT(DISTINCT DATE(created_at)) sampleDays
    FROM interaction_logs
    WHERE created_at >= DATE_SUB(NOW(), INTERVAL 28 DAY)
      AND created_at < DATE_SUB(NOW(), INTERVAL 2 HOUR)
    GROUP BY mall_id, weekday, hour`);
  return {
    recent: new Map(recent.map((row) => [Number(row.mallId), row])),
    funnel: new Map(funnel.map((row) => [Number(row.mallId), row])),
    funnel7d: new Map(funnel7d.map((row) => [Number(row.mallId), row])),
    hourly
  };
}

export async function demandFor(mallId, horizonHours = 2) {
  const context = await loadDemandContext();
  return snapshotForMall(context, mallId, horizonHours);
}

export function analyticsForMall(context, mall) {
  const demand = snapshotForMall(context, mall.id, 2);
  const weekly = funnelFromRow({
    ...(context.recent.get(Number(mall.id)) || {}),
    ...(context.funnel7d.get(Number(mall.id)) || {})
  });
  return {
    id: mall.id,
    name: mall.name,
    demand,
    forecast: demand.forecast,
    funnel: weekly,
    confidence: demand.confidence
  };
}
