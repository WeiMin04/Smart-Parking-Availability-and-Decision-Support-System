import { db } from '../config/db.js';

export const PDI_WINDOW_HOURS = 1;
export const DWELL_HOURS = 2;
export const SIGNAL_WEIGHTS = { searches: 2, views: 3, navigationRequests: 7, favourites: 1 };
export const TRIP_PRESSURE_WEIGHTS = { inbound: 8, occupying: 5, cancelled: 4 };

const LEVELS = [
  { max: 24, level: 'low', label: 'Low crowding risk' },
  { max: 59, level: 'moderate', label: 'Moderate crowding risk' },
  { max: 79, level: 'high', label: 'High crowding risk' },
  { max: 100, level: 'very_high', label: 'Very high crowding risk' }
];

const TYPE_TO_COUNT = {
  search: 'searches',
  view: 'views',
  navigation: 'navigationRequests',
  favourite: 'favourites'
};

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

export function interestScore({ searches = 0, views = 0, navigationRequests = 0, favourites = 0 }) {
  return searches * SIGNAL_WEIGHTS.searches
    + views * SIGNAL_WEIGHTS.views
    + navigationRequests * SIGNAL_WEIGHTS.navigationRequests
    + favourites * SIGNAL_WEIGHTS.favourites;
}

export function classifyDemand(counts = {}) {
  return classifyByScore(interestScore(counts));
}

export function decayWeight(ageMinutes) {
  if (ageMinutes > PDI_WINDOW_HOURS * 60) return 0;
  if (ageMinutes <= 20) return 1;
  if (ageMinutes <= 40) return 0.55;
  if (ageMinutes <= 60) return 0.25;
  return 0;
}

export function uniqueDecayedCounts(events = [], now = new Date()) {
  const best = new Map();
  for (const event of events) {
    const typeKey = TYPE_TO_COUNT[event.type || event.interaction_type];
    if (!typeKey) continue;
    const created = new Date(event.createdAt || event.created_at);
    if (Number.isNaN(created.getTime())) continue;
    const weight = decayWeight((now.getTime() - created.getTime()) / 60000);
    if (weight <= 0) continue;
    const mallId = Number(event.mallId ?? event.mall_id);
    const userId = event.userId ?? event.user_id;
    const userKey = userId != null ? `u:${userId}` : `anon:${event.id}`;
    const key = `${mallId}|${typeKey}|${userKey}`;
    const previous = best.get(key);
    if (!previous || weight > previous.weight) best.set(key, { mallId, typeKey, weight, userKey });
  }
  const byMall = new Map();
  for (const { mallId, typeKey, weight, userKey } of best.values()) {
    const row = byMall.get(mallId) || {
      searches: 0,
      views: 0,
      navigationRequests: 0,
      favourites: 0,
      uniqueUsers: new Set(),
      events: 0
    };
    row[typeKey] += weight;
    row.uniqueUsers.add(userKey);
    row.events += 1;
    byMall.set(mallId, row);
  }
  const normalised = new Map();
  for (const [mallId, row] of byMall) {
    normalised.set(mallId, {
      searches: row.searches,
      views: row.views,
      navigationRequests: row.navigationRequests,
      favourites: row.favourites,
      uniqueUsers: row.uniqueUsers.size,
      events: row.events
    });
  }
  return normalised;
}

export function tripPressureFromRows(trips = [], now = new Date()) {
  const dwellMs = DWELL_HOURS * 3600000;
  const windowMs = PDI_WINDOW_HOURS * 3600000;
  const byMall = new Map();
  const bump = (mallId, field) => {
    const row = byMall.get(mallId) || { inbound: 0, occupying: 0, cancelled: 0 };
    row[field] += 1;
    byMall.set(mallId, row);
  };
  for (const trip of trips) {
    const mallId = Number(trip.mallId ?? trip.mall_id);
    const status = trip.status;
    if (status === 'PLANNING' || status === 'NAVIGATING') bump(mallId, 'inbound');
    else if (status === 'ARRIVED') {
      const arrived = trip.arrivedAt || trip.arrived_at;
      if (arrived && now.getTime() - new Date(arrived).getTime() <= dwellMs) bump(mallId, 'occupying');
    } else if (status === 'CANCELLED') {
      const cancelled = trip.cancelledAt || trip.cancelled_at;
      if (cancelled && now.getTime() - new Date(cancelled).getTime() <= windowMs) bump(mallId, 'cancelled');
    }
  }
  for (const [mallId, row] of byMall) {
    byMall.set(mallId, {
      ...row,
      proxy: row.inbound * TRIP_PRESSURE_WEIGHTS.inbound
        + row.occupying * TRIP_PRESSURE_WEIGHTS.occupying
        - row.cancelled * TRIP_PRESSURE_WEIGHTS.cancelled
    });
  }
  return byMall;
}

export function emptyTripPressure() {
  return { inbound: 0, occupying: 0, cancelled: 0, proxy: 0 };
}

export function levelRank(level) {
  return { low: 0, moderate: 1, high: 2, very_high: 3 }[level] ?? 0;
}

export function confidenceFromActivity(uniqueUsers = 0, events = 0) {
  if (uniqueUsers >= 15 || events >= 40) return 'high';
  if (uniqueUsers >= 5 || events >= 12) return 'medium';
  return 'low';
}

export function confidenceHint(confidence) {
  if (confidence === 'high') return 'Based on stronger recent activity';
  if (confidence === 'medium') return 'Based on a moderate amount of recent activity';
  return 'Based on few users today — treat this as a light estimate';
}

/** Nearer lots score higher. Unknown distance stays neutral (50). */
export function distanceScoreFromKm(distanceKm) {
  if (distanceKm == null || distanceKm === '') return 50;
  const km = Number(distanceKm);
  if (!Number.isFinite(km) || km < 0) return 50;
  return Math.max(0, Math.min(100, Math.round(100 - (km / 8) * 100)));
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

export function leaveHomeDecision(demand, forecast) {
  const nowRank = levelRank(demand?.level);
  const laterRank = levelRank(forecast?.level || demand?.level);
  const when = forecast?.at ? formatHourLabel(forecast.at) : null;
  const hasTiming = Boolean(when && forecast?.method === 'historical_hour' && forecast?.level && forecast.level !== demand?.level);
  if (nowRank <= 1 && laterRank <= 1) {
    return {
      action: 'go_now',
      label: 'Go now',
      text: 'Crowding risk is low enough to leave now. This is estimated demand from recent app use, not empty bays.',
      timingHint: null
    };
  }
  if (nowRank >= 2 && laterRank < nowRank) {
    return {
      action: 'wait',
      label: 'Wait',
      text: hasTiming
        ? `Crowding risk is high now. It is usually quieter around ${when} — waiting may waste less time than leaving now.`
        : 'Crowding risk is high now and is usually lower later. Waiting may waste less time than leaving now.',
      timingHint: hasTiming ? `Usually quieter around ${when}` : 'Usually quieter later'
    };
  }
  if (nowRank <= 1 && laterRank >= 2) {
    return {
      action: 'go_now',
      label: 'Go now',
      text: hasTiming
        ? `Now is better than around ${when}, when crowding risk is usually higher. Leaving now may waste less time.`
        : 'Crowding risk is still manageable now, but it is usually higher later. Leaving now may waste less time.',
      timingHint: hasTiming ? `Now is better than ~${when}` : 'Now looks better than later'
    };
  }
  return {
    action: 'try_another',
    label: 'Try another car park',
    text: 'Crowding risk is high. Another Klang Valley car park nearby may reduce the chance of finding no parking.',
    timingHint: hasTiming ? `Still busy around ${when}` : null
  };
}

export function demandFromCounts(counts, extras = {}) {
  const interest = interestScore(counts);
  const tripPressure = extras.tripPressure || { ...emptyTripPressure(), proxy: Number(extras.tripProxy) || 0 };
  const classified = classifyByScore(interest + (Number(tripPressure.proxy) || 0));
  const events = Number(extras.events) || (counts.searches + counts.views + counts.navigationRequests + counts.favourites);
  return {
    ...classified,
    counts,
    interestScore: Math.round(interest),
    tripPressure,
    window: `${PDI_WINDOW_HOURS} hour`,
    timezone: 'Asia/Kuala_Lumpur',
    uniqueUsers: Number(extras.uniqueUsers) || 0,
    events,
    funnel: extras.funnel || funnelFromRow(extras),
    confidence: extras.confidence || confidenceFromActivity(extras.uniqueUsers, events),
    method: 'unique_decay_trip_pressure',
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
  affordabilityScore = 50,
  hasHistory = true,
  preferLowCrowding = false
}) {
  const quiet = 100 - (Number(forecastScore) || 0);
  const preference = scalePreference(preferenceScore);
  const intent = Math.max(0, Math.min(100, Number(intentQuality) || 0));
  const trip = Math.max(0, Math.min(100, Number(tripMatch) || 0));
  const distance = Math.max(0, Math.min(100, Number(distanceScore) || 50));
  const affordability = Math.max(0, Math.min(100, Number(affordabilityScore) || 50));
  const crowdingBoost = preferLowCrowding ? quiet : 50;
  if (!hasHistory) {
    return Math.round(0.55 * quiet + 0.15 * intent + 0.15 * distance + 0.1 * affordability + 0.05 * crowdingBoost);
  }
  return Math.round(
    0.28 * quiet
    + 0.22 * preference
    + 0.16 * intent
    + 0.12 * trip
    + 0.1 * distance
    + 0.07 * affordability
    + 0.05 * crowdingBoost
  );
}

export function averageTwoHourCounts(hourlyRows, mallId, weekday, hour) {
  const hours = [((hour - 1) + 24) % 24, hour];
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
  const decision = demand?.decision || leaveHomeDecision(demand, forecast);
  if (forecast?.method === 'historical_hour' && forecast.level && forecast.level !== demand.level) {
    const when = formatHourLabel(forecast.at);
    const nowLabel = demand.level.replace('_', ' ');
    const laterLabel = forecast.level.replace('_', ' ');
    if (levelRank(forecast.level) > levelRank(demand.level)) {
      return `${decision.label}: now is better than around ${when}. Crowding risk is ${nowLabel} now, but usually ${laterLabel} then. Not empty bays.`;
    }
    return `${decision.label}: crowding risk is ${nowLabel} now. Around ${when} it is usually ${laterLabel} — waiting may help.`;
  }
  return `${decision.label}: ${decision.text}`;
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
      ? 'Lower forecasted crowding risk at the usual arrival time'
      : 'Lower crowding risk than this car park');
  }
  if (alternative.distanceKm != null && Number.isFinite(Number(alternative.distanceKm)) && Number(alternative.distanceKm) <= 3) {
    reasons.push(`Only about ${Number(alternative.distanceKm)} km away`);
  }
  if (hasHistory && alternative.preferenceScore > 0) reasons.push('Matches your previous parking interest');
  if ((alternative.demand.funnel?.intentQuality || 0) >= 25) {
    reasons.push('More users here are planning trips, not only browsing');
  }
  if (!hasHistory) reasons.push('No personal history yet, so this is ranked by crowding risk and distance');
  else if (alternative.preferenceScore === 0 && reasons.length < 2) {
    reasons.push('A quieter nearby car park based on recent application activity');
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

export function snapshotForMall(context, mallId, horizonHours = 1) {
  const recent = context.recent.get(Number(mallId)) || {};
  const tripPressure = context.trips?.get(Number(mallId)) || emptyTripPressure();
  const funnelRow = { ...recent, ...(context.funnel.get(Number(mallId)) || {}) };
  const demand = demandFromCounts(countsFromRow(recent), {
    uniqueUsers: recent.uniqueUsers,
    events: recent.events,
    funnel: funnelFromRow(funnelRow),
    tripPressure
  });
  const forecast = forecastFromHistory(context.hourly, mallId, horizonHours, demand);
  const decision = leaveHomeDecision(demand, forecast);
  return {
    ...demand,
    forecast,
    decision,
    confidenceHint: confidenceHint(demand.confidence)
  };
}

export function forecastsForMall(context, mallId, demand) {
  return {
    0: forecastFromHistory(context.hourly, mallId, 0, demand),
    1: forecastFromHistory(context.hourly, mallId, 1, demand),
    2: forecastFromHistory(context.hourly, mallId, 2, demand)
  };
}

export function affordabilityScoreFromRate(rateBundle, preferredMaxCost = null) {
  if (preferredMaxCost == null || preferredMaxCost === '') return 50;
  const maxCost = Number(preferredMaxCost);
  if (!Number.isFinite(maxCost) || maxCost < 0) return 50;
  const amount = Number(
    rateBundle?.primary?.dailyMaxAmount
    ?? rateBundle?.primary?.firstHourAmount
    ?? rateBundle?.primary?.flatAmount
  );
  if (!Number.isFinite(amount)) return 40;
  if (amount <= maxCost) return Math.max(55, Math.min(100, Math.round(100 - (amount / Math.max(maxCost, 1)) * 40)));
  return Math.max(0, Math.min(45, Math.round(45 - ((amount - maxCost) / Math.max(maxCost, 1)) * 45)));
}

export function scoreCandidate(mall, {
  preferenceScore = 0,
  hasHistory = false,
  plannedMallId = null,
  currentForecastScore = null,
  preferLowCrowding = false,
  preferredMaxCost = null,
  preferredMaxDistanceKm = null,
  favouriteIds = null
}) {
  const forecastScore = mall.demand.forecast?.score ?? mall.demand.score;
  const isFavourite = favouriteIds?.has?.(Number(mall.id));
  const boostedPreference = isFavourite ? Math.max(preferenceScore, 80) : preferenceScore;
  const tripMatch = Number(plannedMallId) === Number(mall.id) ? 100 : boostedPreference > 0 ? 70 : 0;
  let distanceScore = distanceScoreFromKm(mall.distanceKm);
  if (preferredMaxDistanceKm != null && mall.distanceKm != null && Number(mall.distanceKm) > Number(preferredMaxDistanceKm)) {
    distanceScore = Math.min(distanceScore, 25);
  }
  const affordabilityScore = affordabilityScoreFromRate(mall.rateBundle, preferredMaxCost);
  const highRiskFavourite = isFavourite && levelRank(mall.demand?.level) >= 2;
  const decisionScore = computeDecisionScore({
    forecastScore,
    preferenceScore: boostedPreference,
    intentQuality: mall.demand.funnel?.intentQuality || 0,
    tripMatch,
    distanceScore,
    affordabilityScore,
    hasHistory: hasHistory || Boolean(isFavourite),
    preferLowCrowding
  });
  return {
    ...mall,
    preferenceScore: boostedPreference,
    distanceScore,
    affordabilityScore,
    highRiskFavourite,
    decisionScore,
    recommendationScore: decisionScore,
    comparedForecast: currentForecastScore
  };
}

export function rankMalls(malls, preferenceByMall, options = {}) {
  const {
    hasHistory = false,
    plannedMallId = null,
    currentDemand = null,
    preferLowCrowding = false,
    preferredMaxCost = null,
    preferredMaxDistanceKm = null,
    favouriteIds = null
  } = options;
  const currentForecastScore = currentDemand?.forecast?.score ?? currentDemand?.score ?? null;
  return malls
    .map((mall) => scoreCandidate(mall, {
      preferenceScore: preferenceByMall.get(mall.id) || 0,
      hasHistory,
      plannedMallId,
      currentForecastScore,
      preferLowCrowding,
      preferredMaxCost,
      preferredMaxDistanceKm,
      favouriteIds
    }))
    .sort((left, right) => (
      right.decisionScore - left.decisionScore
      || (Number(left.distanceKm) || 99) - (Number(right.distanceKm) || 99)
    ));
}

/** Lowest-risk visiting window from historical hourly patterns. */
export function recommendedVisitingTime(hourlyRows, mallId, openingHours = null) {
  const rows = (hourlyRows || []).filter((row) => Number(row.mallId) === Number(mallId));
  if (!rows.length) {
    return {
      available: false,
      label: 'Not enough data to recommend a time',
      explanation: 'Historical app activity is too sparse for a defensible visiting window.',
      confidence: 'low',
      windowStartHour: null,
      windowEndHour: null
    };
  }
  const byHour = new Map();
  for (const row of rows) {
    const hour = Number(row.hour);
    const prev = byHour.get(hour) || { scoreSum: 0, samples: 0, users: 0 };
    const classed = classifyDemand({
      searches: Number(row.searches) || 0,
      views: Number(row.views) || 0,
      navigationRequests: Number(row.navigationRequests) || 0,
      favourites: Number(row.favourites) || 0
    });
    prev.scoreSum += classed.score * (Number(row.sampleDays) || 1);
    prev.samples += Number(row.sampleDays) || 1;
    prev.users += Number(row.uniqueUsers) || 0;
    byHour.set(hour, prev);
  }
  const ranked = [...byHour.entries()]
    .map(([hour, stats]) => ({
      hour,
      avgScore: stats.scoreSum / Math.max(1, stats.samples),
      samples: stats.samples,
      users: stats.users
    }))
    .filter((row) => row.samples >= 2)
    .sort((a, b) => a.avgScore - b.avgScore || b.samples - a.samples);
  if (!ranked.length) {
    return {
      available: false,
      label: 'Not enough data to recommend a time',
      explanation: 'Historical app activity is too sparse for a defensible visiting window.',
      confidence: 'low',
      windowStartHour: null,
      windowEndHour: null
    };
  }
  const best = ranked[0];
  const openHour = parseOpeningHour(openingHours, 'open');
  const closeHour = parseOpeningHour(openingHours, 'close');
  let start = best.hour;
  if (openHour != null && start < openHour) start = openHour;
  if (closeHour != null && start >= closeHour) {
    return {
      available: false,
      label: 'Not enough data to recommend a time',
      explanation: 'Lowest historical crowding falls outside published opening hours.',
      confidence: 'low',
      windowStartHour: null,
      windowEndHour: null
    };
  }
  const end = Math.min(23, start + 2);
  const confidence = best.samples >= 6 && best.users >= 10 ? 'high' : best.samples >= 3 ? 'medium' : 'low';
  return {
    available: true,
    label: `Best time: ${formatClockHour(start)}–${formatClockHour(end)}`,
    explanation: 'Lower predicted crowding based on historical app activity. Not a guarantee of empty bays.',
    confidence,
    windowStartHour: start,
    windowEndHour: end,
    historicalScore: Math.round(best.avgScore)
  };
}

function parseOpeningHour(openingHours, which) {
  if (!openingHours || /24\s*hours/i.test(openingHours)) return which === 'open' ? 0 : 24;
  const match = String(openingHours).match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM).*?(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
  if (!match) return null;
  const toHour = (hour, minute, meridiem) => {
    let value = Number(hour) % 12;
    if (/pm/i.test(meridiem)) value += 12;
    if (/am/i.test(meridiem) && Number(hour) === 12) value = 0;
    return value + (Number(minute) || 0) / 60;
  };
  return which === 'open'
    ? Math.floor(toHour(match[1], match[2], match[3]))
    : Math.ceil(toHour(match[4], match[5], match[6]));
}

function formatClockHour(hour) {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve}:00 ${suffix}`;
}

/** Aggregate popularity across signed-in users only (excludes anonymous seed rows). */
export async function loadPopularMalls({ limit = 12, days = 30 } = {}) {
  const windowDays = Math.max(1, Math.min(90, Number(days) || 30));
  const [rows] = await db.execute(
    `SELECT m.id, m.name, m.city, m.address, m.latitude, m.longitude, m.opening_hours,
        p.rate_description AS parking_rate, p.layout_description AS parking_layout,
        COUNT(DISTINCT CASE WHEN i.interaction_type = 'view' THEN i.user_id END) AS distinctViewers,
        COUNT(DISTINCT CASE WHEN i.interaction_type = 'search' THEN i.user_id END) AS distinctSearchers,
        COUNT(DISTINCT CASE WHEN i.interaction_type = 'navigation' THEN i.user_id END) AS distinctNavigators,
        COUNT(DISTINCT CASE WHEN i.interaction_type IN ('planning', 'arrival') THEN i.user_id END) AS distinctTrips,
        COUNT(DISTINCT CASE WHEN i.interaction_type = 'favourite' THEN i.user_id END) AS distinctFavourites
      FROM malls m
      LEFT JOIN parking_facilities p ON p.mall_id = m.id AND p.status = 'active'
      LEFT JOIN interaction_logs i
        ON i.mall_id = m.id
        AND i.user_id IS NOT NULL
        AND i.created_at >= DATE_SUB(NOW(), INTERVAL ${windowDays} DAY)
        AND i.interaction_type IN ('search', 'view', 'navigation', 'favourite', 'planning', 'arrival')
      WHERE m.status = 'active'
      GROUP BY m.id, m.name, m.city, m.address, m.latitude, m.longitude, m.opening_hours, p.rate_description, p.layout_description
      HAVING (
        COUNT(DISTINCT CASE WHEN i.interaction_type = 'view' THEN i.user_id END)
        + COUNT(DISTINCT CASE WHEN i.interaction_type = 'search' THEN i.user_id END)
        + COUNT(DISTINCT CASE WHEN i.interaction_type = 'navigation' THEN i.user_id END) * 2
        + COUNT(DISTINCT CASE WHEN i.interaction_type IN ('planning', 'arrival') THEN i.user_id END) * 3
        + COUNT(DISTINCT CASE WHEN i.interaction_type = 'favourite' THEN i.user_id END) * 2
      ) >= 2
      ORDER BY (
        COUNT(DISTINCT CASE WHEN i.interaction_type = 'view' THEN i.user_id END)
        + COUNT(DISTINCT CASE WHEN i.interaction_type = 'search' THEN i.user_id END) * 1.5
        + COUNT(DISTINCT CASE WHEN i.interaction_type = 'navigation' THEN i.user_id END) * 3
        + COUNT(DISTINCT CASE WHEN i.interaction_type IN ('planning', 'arrival') THEN i.user_id END) * 4
        + COUNT(DISTINCT CASE WHEN i.interaction_type = 'favourite' THEN i.user_id END) * 2.5
      ) DESC, m.name ASC
      LIMIT ${Math.max(1, Math.min(50, Number(limit) || 12))}`
  );
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    city: row.city,
    address: row.address,
    latitude: row.latitude,
    longitude: row.longitude,
    opening_hours: row.opening_hours,
    parking_rate: row.parking_rate,
    parking_layout: row.parking_layout,
    popularity: {
      windowDays,
      distinctViewers: Number(row.distinctViewers) || 0,
      distinctSearchers: Number(row.distinctSearchers) || 0,
      distinctNavigators: Number(row.distinctNavigators) || 0,
      distinctTrips: Number(row.distinctTrips) || 0,
      distinctFavourites: Number(row.distinctFavourites) || 0
    }
  }));
}

export async function loadDemandContext() {
  const [events] = await db.execute(`SELECT id, mall_id AS mallId, user_id AS userId,
      interaction_type AS type, created_at AS createdAt
    FROM interaction_logs
    WHERE created_at >= DATE_SUB(NOW(), INTERVAL ${PDI_WINDOW_HOURS} HOUR)
      AND interaction_type IN ('search', 'view', 'navigation', 'favourite')`);
  const [tripRows] = await db.execute(`SELECT mall_id AS mallId, status,
      arrived_at AS arrivedAt, cancelled_at AS cancelledAt
    FROM trip_plans
    WHERE status IN ('PLANNING', 'NAVIGATING')
      OR (status = 'ARRIVED' AND arrived_at >= DATE_SUB(NOW(), INTERVAL ${DWELL_HOURS} HOUR))
      OR (status = 'CANCELLED' AND cancelled_at >= DATE_SUB(NOW(), INTERVAL ${PDI_WINDOW_HOURS} HOUR))`);
  const [funnel] = await db.execute(`SELECT mall_id AS mallId,
      COUNT(DISTINCT CASE WHEN interaction_type = 'view' THEN user_id END) viewers,
      COUNT(DISTINCT CASE WHEN interaction_type = 'planning' THEN user_id END) planners,
      COUNT(DISTINCT CASE WHEN interaction_type = 'navigation' THEN user_id END) navigators,
      COUNT(DISTINCT CASE WHEN interaction_type = 'arrival' THEN user_id END) arriverUsers
    FROM interaction_logs
    WHERE created_at >= DATE_SUB(NOW(), INTERVAL ${PDI_WINDOW_HOURS} HOUR)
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
      COUNT(DISTINCT CASE WHEN interaction_type = 'search' THEN COALESCE(user_id, id) END) searches,
      COUNT(DISTINCT CASE WHEN interaction_type = 'view' THEN COALESCE(user_id, id) END) views,
      COUNT(DISTINCT CASE WHEN interaction_type = 'navigation' THEN COALESCE(user_id, id) END) navigationRequests,
      COUNT(DISTINCT CASE WHEN interaction_type = 'favourite' THEN COALESCE(user_id, id) END) favourites,
      COUNT(*) events,
      COUNT(DISTINCT COALESCE(user_id, id)) uniqueUsers,
      COUNT(DISTINCT DATE(created_at)) sampleDays
    FROM interaction_logs
    WHERE created_at >= DATE_SUB(NOW(), INTERVAL 28 DAY)
      AND created_at < DATE_SUB(NOW(), INTERVAL ${PDI_WINDOW_HOURS} HOUR)
      AND interaction_type IN ('search', 'view', 'navigation', 'favourite')
    GROUP BY mall_id, weekday, hour`);
  return {
    recent: uniqueDecayedCounts(events),
    trips: tripPressureFromRows(tripRows),
    funnel: new Map(funnel.map((row) => [Number(row.mallId), row])),
    funnel7d: new Map(funnel7d.map((row) => [Number(row.mallId), row])),
    hourly
  };
}

export async function demandFor(mallId, horizonHours = 1) {
  const context = await loadDemandContext();
  return snapshotForMall(context, mallId, horizonHours);
}

export function analyticsForMall(context, mall) {
  const demand = snapshotForMall(context, mall.id, 1);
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
