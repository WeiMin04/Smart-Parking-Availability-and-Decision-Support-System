import { dateOnly } from './parkingRates.js';
import { db } from '../config/db.js';
import { activeDataSources, dataSourceLabel } from '../config/dataPolicy.js';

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

/** Shown instead of a score when no recorded activity or trip signal exists in the window. */
export const INSUFFICIENT_DATA = Object.freeze({
  score: null,
  level: 'insufficient_data',
  label: 'Insufficient activity data'
});

export function hasDemandEvidence(counts = {}, tripPressure = {}) {
  const signals = (counts.searches || 0) + (counts.views || 0) + (counts.navigationRequests || 0) + (counts.favourites || 0);
  const trips = (tripPressure.inbound || 0) + (tripPressure.occupying || 0) + (tripPressure.cancelled || 0);
  return signals > 0 || trips > 0;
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
    row.recency = Math.max(row.recency || 0, weight);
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
      recency: row.recency,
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
  if (confidence === 'insufficient') return 'Insufficient evidence to predict crowding';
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
  if (demand?.level === INSUFFICIENT_DATA.level) {
    return {
      action: 'no_estimate',
      label: 'No estimate yet',
      text: 'Not enough recent Parkwise activity to estimate crowding risk here. Actual occupancy data is unavailable.',
      timingHint: null
    };
  }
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
  const sufficientData = hasDemandEvidence(counts, tripPressure) || Number(tripPressure.proxy) !== 0;
  const classified = sufficientData
    ? classifyByScore(interest + (Number(tripPressure.proxy) || 0))
    : { ...INSUFFICIENT_DATA };
  const events = Number(extras.events) || (counts.searches + counts.views + counts.navigationRequests + counts.favourites);
  return {
    ...classified,
    sufficientData,
    counts,
    interestScore: Math.round(interest),
    tripPressure,
    window: `${PDI_WINDOW_HOURS} hour`,
    timezone: 'Asia/Kuala_Lumpur',
    uniqueUsers: Number(extras.uniqueUsers) || 0,
    events,
    funnel: extras.funnel || funnelFromRow(extras),
    confidence: extras.confidence || confidenceFromActivity(extras.uniqueUsers, events),
    confidenceMeaning: 'data_sufficiency',
    method: 'unique_decay_trip_pressure',
    isOccupancy: false,
    ...(extras.dataPolicy || dataSourceLabel()),
    calculatedAt: new Date().toISOString()
  };
}

export function scalePreference(preferenceScore) {
  return Math.max(0, Math.min(100, Number(preferenceScore) || 0));
}

const weights = Object.freeze({ quiet: 0.30, affordability: 0.25, distance: 0.20, forecast: 0.15, preference: 0.10 });
export const DECISION_WEIGHTS = { personalised: weights, coldStart: weights };

function boundedScore(value, fallback) {
  if (value == null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : fallback;
}

export function decisionScoreBreakdown({
  forecastScore = null, currentScore = null, preferenceScore = 0, distanceScore = 50,
  affordabilityScore = 40, hasHistory = true, preferLowCrowding = false
}) {
  const quiet = 100 - boundedScore(currentScore, 50);
  const interest = hasHistory ? scalePreference(preferenceScore) : 50;
  const inputs = {
    quiet, forecast: 100 - boundedScore(forecastScore, 50),
    preference: preferLowCrowding ? (interest + quiet) / 2 : interest,
    distance: boundedScore(distanceScore, 50),
    affordability: boundedScore(affordabilityScore, 40)
  };
  const mode = hasHistory ? 'personalised' : 'coldStart';
  const weights = DECISION_WEIGHTS[mode];
  const raw = Object.entries(weights).map(([factor, weight]) => [factor, inputs[factor] * weight]);
  const contributions = Object.fromEntries(raw.map(([factor, value]) => [factor, Math.round(value * 100) / 100]));
  const total = Math.round(raw.reduce((sum, [, value]) => sum + value, 0));
  return { mode, inputs, weights, contributions, total };
}

export function computeDecisionScore(options) {
  return decisionScoreBreakdown(options).total;
}

export function averageTwoHourCounts(hourlyRows, mallId, weekday, hour) {
  const hours = [((hour - 1) + 24) % 24, hour];
  const matching = hourlyRows.filter((row) => (
    Number(row.mallId) === Number(mallId)
    && Number(row.weekday) === (hour === 0 && Number(row.hour) === 23 ? (weekday === 1 ? 7 : weekday - 1) : weekday)
    && hours.includes(Number(row.hour))
  ));
  const sampleDays = Math.max(0, ...matching.map(row => Number(row.sampleDays) || 0));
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
    consistent: matching.length > 0 && matching.every(row => row.variation != null && Number(row.variation) <= 0.5),
    events: total('events') * divisor
  };
}

export function forecastFromHistory(hourlyRows, mallId, horizonHours, currentDemand, now = new Date()) {
  const target = new Date(now.getTime() + Number(horizonHours || 0) * 3600000);
  const local = new Date(target.getTime() + 8 * 3600000);
  const weekday = local.getUTCDay() + 1;
  const hour = local.getUTCHours();
  const historical = averageTwoHourCounts(hourlyRows || [], mallId, weekday, hour);
  const historicalClass = classifyDemand(historical.counts);
  const weakHistory = historical.sampleDays < 2 || historicalClass.score < 1;
  if (weakHistory) {
    const current = currentDemand.score == null ? { ...INSUFFICIENT_DATA } : classifyByScore(currentDemand.score);
    return {
      ...current,
      at: target.toISOString(),
      horizonHours: Number(horizonHours) || 0,
      confidence: 'low',
      method: 'fallback_current',
      historicalScore: null
    };
  }
  // No current signal: the forecast rests on history alone rather than treating "no data" as 0.
  const blended = currentDemand.score == null
    ? historicalClass.score
    : Math.round(0.6 * historicalClass.score + 0.4 * currentDemand.score);
  return {
    ...classifyByScore(blended),
    at: target.toISOString(),
    horizonHours: Number(horizonHours) || 0,
    confidence: historical.sampleDays >= 4 && historical.uniqueUsers >= 8 && historical.consistent ? 'high' : 'medium',
    sampleDays: historical.sampleDays, consistent: historical.consistent,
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
  if (demand?.level === INSUFFICIENT_DATA.level) {
    return forecast?.method === 'historical_hour'
      ? `${decision.label}: no recent activity here. Around ${formatHourLabel(forecast.at)} it is usually ${forecast.level.replace('_', ' ')} based on past activity. Not empty bays.`
      : `${decision.label}: ${decision.text}`;
  }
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
  const currentForecast = currentDemand.forecast?.eligible ? currentDemand.forecast.score : currentDemand.score;
  const alternativeForecast = alternative.demand.forecast?.eligible ? alternative.demand.forecast.score : alternative.demand.score;
  if (plannedTrip) reasons.push('Suitable alternative for your planned trip');
  if (alternative.demand.verifiedEvent) reasons.push('Scheduled event: ' + alternative.demand.verifiedEvent);
  if (alternative.demand.evidence === 'insufficient') reasons.push('Insufficient activity to predict crowding');
  if (alternative.estimatedCost?.available) reasons.push('Estimated parking cost ' + alternative.estimatedCost.formatted);
  if (compareDemand && alternativeForecast != null && currentForecast != null && alternativeForecast < currentForecast) {
    reasons.push(alternative.demand.forecast?.eligible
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
  if (!hasHistory) reasons.push('Ranked using available crowding, cost and distance data');
  else if (alternative.preferenceScore === 0 && alternativeForecast != null && currentForecast != null && alternativeForecast < currentForecast && reasons.length < 2) {
    reasons.push('A quieter nearby car park based on recent application activity');
  }
  return reasons.slice(0, 3);
}

export function alternativeReasons(options) {
  return decisionReasons(options);
}

export function shouldNotifyForecastChange(previousForecast, currentForecast, plannedHere) {
  if (!plannedHere || !currentForecast) return false;
  if (currentForecast.eligible === false || currentForecast.method === 'fallback_current') return false;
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
    tripPressure,
    dataPolicy: context.dataPolicy
  });
  const forecast = forecastFromHistory(context.hourly, mallId, horizonHours, demand);
  demand.verifiedEvent = context.events?.get(Number(mallId) + '|' + dateOnly(forecast.at)) || null;
  forecast.eligible = process.env.VALIDATED_FORECAST === 'true' && forecast.method === 'historical_hour'
    && Boolean(forecast.consistent) && !demand.verifiedEvent;
  demand.evidence = evidenceConfidence(demand, forecast, recent.recency);
  const decision = leaveHomeDecision(demand, forecast);
  demand.confidence = demand.evidence;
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
  const status = rateBundle?.primary?.verificationStatus;
  if (status === 'needs_review' || status === 'expired') return 40;
  const amount = Number(
    rateBundle?.primary?.dailyMaxAmount
    ?? rateBundle?.primary?.firstHourAmount
    ?? rateBundle?.primary?.flatAmount
  );
  if (!Number.isFinite(amount)) return 40;
  if (amount <= maxCost) return Math.max(55, Math.min(100, Math.round(100 - (amount / Math.max(maxCost, 1)) * 40)));
  return Math.max(0, Math.min(45, Math.round(45 - ((amount - maxCost) / Math.max(maxCost, 1)) * 45)));
}

export function evidenceConfidence(demand, forecast, recency = 0) {
  if (demand.score == null && forecast.historicalScore == null) return 'insufficient';
  if (demand.uniqueUsers < 3 || recency < 0.5 || demand.verifiedEvent) return 'low';
  if (demand.uniqueUsers >= 10 && recency === 1 && forecast.consistent && forecast.sampleDays >= 4) return 'high';
  return 'medium';
}

export function costSuitability(estimate, budget) {
  if (!estimate?.available || estimate.amount == null || estimate.currency !== 'MYR') return 40;
  const amount = Number(estimate.amount);
  if (!Number.isFinite(amount) || amount < 0) return 40;
  const reference = budget == null ? 10 : Math.max(0.01, Number(budget));
  const score = 100 / (1 + amount / reference);
  return estimate.verified ? score : 40 + (score - 40) * 0.5;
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
  const { forecast, evidence, score } = mall.demand;
  const reliability = { insufficient: 0, low: 0.35, medium: 0.75, high: 1 }[evidence] ?? 1;
  const currentScore = score == null ? null : 50 + (score - 50) * reliability;
  const forecastScore = forecast?.eligible ? forecast.score : null;
  const isFavourite = favouriteIds?.has?.(Number(mall.id));
  const boostedPreference = isFavourite ? Math.max(preferenceScore, 80) : preferenceScore;

  let distanceScore = distanceScoreFromKm(mall.distanceKm);
  if (preferredMaxDistanceKm != null && mall.distanceKm != null && Number(mall.distanceKm) > Number(preferredMaxDistanceKm)) {
    distanceScore = Math.min(distanceScore, 25);
  }
  const affordabilityScore = costSuitability(mall.estimatedCost, preferredMaxCost);
  const highRiskFavourite = isFavourite && levelRank(mall.demand?.level) >= 2;
  const scoreBreakdown = decisionScoreBreakdown({
    forecastScore,
    preferenceScore: boostedPreference,
    currentScore,
    distanceScore,
    affordabilityScore,
    hasHistory: hasHistory || Boolean(isFavourite),
    preferLowCrowding
  });
  const decisionScore = scoreBreakdown.total;
  return {
    ...mall,
    preferenceScore: boostedPreference,
    distanceScore,
    affordabilityScore,
    highRiskFavourite,
    scoreBreakdown,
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
      || (left.distanceKm ?? 99) - (right.distanceKm ?? 99) || left.id - right.id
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

const POPULARITY_FIELD_BY_TYPE = {
  view: 'distinctViewers',
  search: 'distinctSearchers',
  navigation: 'distinctNavigators',
  planning: 'distinctTrips',
  arrival: 'distinctTrips',
  favourite: 'distinctFavourites'
};
// Ranking weights favour intent (trips, navigation) over passive browsing.
export const POPULARITY_RANK_WEIGHTS = {
  distinctViewers: 1,
  distinctSearchers: 1.5,
  distinctNavigators: 3,
  distinctTrips: 4,
  distinctFavourites: 2.5
};
// A lot must reach this many weighted distinct-user signals to be listed at all.
const POPULARITY_ELIGIBILITY_WEIGHTS = {
  distinctViewers: 1,
  distinctSearchers: 1,
  distinctNavigators: 2,
  distinctTrips: 3,
  distinctFavourites: 2
};
export const POPULARITY_MIN_ELIGIBILITY = 2;
// One person's mix of actions must never list a lot on its own (and would reveal that person's activity).
export const POPULARITY_MIN_DISTINCT_USERS = 2;

/**
 * Production Popular Parking uses genuine signed-in activity only. Synthetic/demo
 * rows are included only when DEMO_MODE is enabled and the caller explicitly asks.
 */
export function resolvePopularSource(requested, demoModeEnabled = process.env.DEMO_MODE === 'true') {
  const value = String(requested || 'real').toLowerCase();
  if (!demoModeEnabled) return 'real';
  return ['real', 'synthetic', 'all'].includes(value) ? value : 'real';
}

function emptyPopularity() {
  return { distinctViewers: 0, distinctSearchers: 0, distinctNavigators: 0, distinctTrips: 0, distinctFavourites: 0 };
}

function weightedPopularity(counts, weights) {
  return Object.entries(weights).reduce((sum, [field, weight]) => sum + (counts[field] || 0) * weight, 0);
}

/**
 * Counts each user at most once per (mall, signal group). Anonymous rows have no
 * identity, so they are only accepted for synthetic/demo data where each row is a
 * labelled pseudo-user; real anonymous rows cannot be de-duplicated and are skipped.
 */
export function aggregatePopularity(events = [], { source = 'real' } = {}) {
  const allowedSources = source === 'all' ? new Set(['real', 'synthetic']) : new Set([source]);
  const seen = new Set();
  const byMall = new Map();
  const usersByMall = new Map();
  for (const event of events) {
    const dataSource = event.dataSource || event.data_source || 'real';
    if (!allowedSources.has(dataSource)) continue;
    const field = POPULARITY_FIELD_BY_TYPE[event.type || event.interaction_type];
    if (!field) continue;
    const userId = event.userId ?? event.user_id;
    if (userId == null && dataSource !== 'synthetic') continue;
    const userKey = userId != null ? `u:${userId}` : `demo:${event.id}`;
    const mallId = Number(event.mallId ?? event.mall_id);
    const key = `${mallId}|${field}|${userKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const row = byMall.get(mallId) || emptyPopularity();
    row[field] += 1;
    byMall.set(mallId, row);
    const users = usersByMall.get(mallId) || new Set();
    users.add(userKey);
    usersByMall.set(mallId, users);
  }
  for (const [mallId, row] of byMall) row.distinctUsers = usersByMall.get(mallId).size;
  return byMall;
}

export function rankPopularity(byMall, { limit = 12 } = {}) {
  return [...byMall.entries()]
    .map(([mallId, counts]) => ({
      mallId,
      counts,
      score: weightedPopularity(counts, POPULARITY_RANK_WEIGHTS),
      eligibility: weightedPopularity(counts, POPULARITY_ELIGIBILITY_WEIGHTS)
    }))
    .filter((row) => row.eligibility >= POPULARITY_MIN_ELIGIBILITY && (row.counts.distinctUsers || 0) >= POPULARITY_MIN_DISTINCT_USERS)
    .sort((a, b) => b.score - a.score || a.mallId - b.mallId)
    .slice(0, Math.max(1, Math.min(50, Number(limit) || 12)));
}

export async function loadPopularMalls({ limit = 12, days = 30, source = 'real' } = {}) {
  const windowDays = Math.max(1, Math.min(90, Number(days) || 30));
  const sources = source === 'all' ? ['real', 'synthetic'] : [source === 'synthetic' ? 'synthetic' : 'real'];
  const placeholders = sources.map(() => '?').join(', ');
  const [events] = await db.execute(
    `SELECT id, mall_id AS mallId, user_id AS userId, interaction_type AS type, data_source AS dataSource
      FROM interaction_logs
      WHERE created_at >= DATE_SUB(NOW(), INTERVAL ${windowDays} DAY)
        AND interaction_type IN ('search', 'view', 'navigation', 'favourite', 'planning', 'arrival')
        AND data_source IN (${placeholders})
        AND (user_id IS NOT NULL OR data_source = 'synthetic')`,
    sources
  );
  const ranked = rankPopularity(aggregatePopularity(events, { source }), { limit });
  if (!ranked.length) return [];
  const ids = ranked.map((row) => row.mallId);
  const [malls] = await db.execute(
    `SELECT m.id, m.name, m.city, m.address, m.latitude, m.longitude, m.opening_hours,
        p.rate_description AS parking_rate, p.layout_description AS parking_layout
      FROM malls m
      LEFT JOIN parking_facilities p ON p.mall_id = m.id AND p.status = 'active'
      WHERE m.status = 'active' AND m.id IN (${ids.map(() => '?').join(', ')})`,
    ids
  );
  const byId = new Map(malls.map((row) => [Number(row.id), row]));
  return ranked
    .filter((row) => byId.has(row.mallId))
    .map((row) => {
      const mall = byId.get(row.mallId);
      return {
        id: Number(mall.id),
        name: mall.name,
        city: mall.city,
        address: mall.address,
        latitude: mall.latitude,
        longitude: mall.longitude,
        opening_hours: mall.opening_hours,
        parking_rate: mall.parking_rate,
        parking_layout: mall.parking_layout,
        popularity: { windowDays, dataSource: source, score: row.score, ...row.counts }
      };
    });
}

/**
 * Every PDI, funnel, forecast-history and trip-pressure query is restricted to the active
 * data sources: 'real' only in production, regardless of timestamps; synthetic rows are
 * added only when DEMO_MODE=true, and the context carries that label for the responses.
 */
export async function loadDemandContext(env = process.env) {
  const sources = activeDataSources(env);
  const sourceSql = `data_source IN (${sources.map((s) => `'${s}'`).join(', ')})`;
  const [events] = await db.execute(`SELECT id, mall_id AS mallId, user_id AS userId,
      interaction_type AS type, created_at AS createdAt
    FROM interaction_logs
    WHERE created_at >= DATE_SUB(NOW(), INTERVAL ${PDI_WINDOW_HOURS} HOUR)
      AND interaction_type IN ('search', 'view', 'navigation', 'favourite')
      AND ${sourceSql}`);
  const [tripRows] = await db.execute(`SELECT mall_id AS mallId, status,
      arrived_at AS arrivedAt, cancelled_at AS cancelledAt
    FROM trip_plans
    WHERE ${sourceSql} AND (status IN ('PLANNING', 'NAVIGATING')
      OR (status = 'ARRIVED' AND arrived_at >= DATE_SUB(NOW(), INTERVAL ${DWELL_HOURS} HOUR))
      OR (status = 'CANCELLED' AND cancelled_at >= DATE_SUB(NOW(), INTERVAL ${PDI_WINDOW_HOURS} HOUR)))`);
  const [funnel] = await db.execute(`SELECT mall_id AS mallId,
      COUNT(DISTINCT CASE WHEN interaction_type = 'view' THEN user_id END) viewers,
      COUNT(DISTINCT CASE WHEN interaction_type = 'planning' THEN user_id END) planners,
      COUNT(DISTINCT CASE WHEN interaction_type = 'navigation' THEN user_id END) navigators,
      COUNT(DISTINCT CASE WHEN interaction_type = 'arrival' THEN user_id END) arriverUsers
    FROM interaction_logs
    WHERE created_at >= DATE_SUB(NOW(), INTERVAL ${PDI_WINDOW_HOURS} HOUR) AND ${sourceSql}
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
    WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) AND ${sourceSql}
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
      AND ${sourceSql}
    GROUP BY mall_id, weekday, hour`);
  const [variations] = await db.execute(`SELECT mall_id, DAYOFWEEK(d) weekday, h, STDDEV_POP(n) / AVG(n) variation
    FROM (SELECT mall_id, DATE(created_at) d, HOUR(created_at) h, COUNT(DISTINCT user_id) n
      FROM interaction_logs WHERE created_at >= NOW() - INTERVAL 28 DAY AND created_at < NOW() - INTERVAL 1 HOUR
      AND interaction_type IN ('search','view','navigation','favourite') AND ${sourceSql}
      GROUP BY mall_id, d, h) daily GROUP BY mall_id, DAYOFWEEK(d), h`);
  const byHour = new Map(variations.map(v => [[v.mall_id, v.weekday, v.h].join(), v.variation]));
  for (const row of hourly) row.variation = byHour.get([row.mallId, row.weekday, row.hour].join());
  const [schedule] = await db.execute(`SELECT mall_id, title, event_date FROM mall_events
    WHERE source_url IS NOT NULL AND event_date BETWEEN CURDATE() AND CURDATE() + INTERVAL 1 DAY ORDER BY id`);
  return {
    events: new Map(schedule.map(e => [e.mall_id + '|' + dateOnly(e.event_date), e.title])),
    recent: uniqueDecayedCounts(events),
    trips: tripPressureFromRows(tripRows),
    funnel: new Map(funnel.map((row) => [Number(row.mallId), row])),
    funnel7d: new Map(funnel7d.map((row) => [Number(row.mallId), row])),
    hourly,
    dataPolicy: dataSourceLabel(env)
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
