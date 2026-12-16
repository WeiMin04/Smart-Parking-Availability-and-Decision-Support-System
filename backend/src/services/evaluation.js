import {
  SIGNAL_WEIGHTS,
  TRIP_PRESSURE_WEIGHTS,
  classifyByScore,
  classifyDemand
} from './demand.js';

/**
 * Minimum data before forecast metrics are reported. Below these, the result is
 * { sufficient: false } with the failed rules listed, never a number.
 */
export const FORECAST_EVALUATION_RULES = Object.freeze({
  splitRatio: 0.7,
  minSpanDays: 14,
  minTrainSamples: 48,
  minTestSamples: 24,
  minNonZeroObservations: 30
});

/** Minimum labelled users before recommendation metrics are reported. */
export const RECOMMENDATION_EVALUATION_RULES = Object.freeze({ k: 3, minLabelledUsers: 10 });

/**
 * Perturbs each PDI signal and trip-pressure weight by ±deltaPct to measure
 * score sensitivity and risk-level stability on a given scenario.
 */
export function runPdiSensitivityAnalysis(
  counts = { searches: 0, views: 0, navigationRequests: 0, favourites: 0 },
  tripPressure = { inbound: 0, occupying: 0, cancelled: 0 },
  deltaPct = 0.25
) {
  const scoreWith = (sw, tw) => {
    const signal = (counts.searches || 0) * sw.searches
      + (counts.views || 0) * sw.views
      + (counts.navigationRequests || 0) * sw.navigationRequests
      + (counts.favourites || 0) * sw.favourites;
    const trip = (tripPressure.inbound || 0) * tw.inbound
      + (tripPressure.occupying || 0) * tw.occupying
      - (tripPressure.cancelled || 0) * tw.cancelled;
    return classifyByScore(signal + trip);
  };

  const baseline = scoreWith(SIGNAL_WEIGHTS, TRIP_PRESSURE_WEIGHTS);
  const factors = [];

  for (const [name, weight] of Object.entries(SIGNAL_WEIGHTS)) {
    const low = scoreWith({ ...SIGNAL_WEIGHTS, [name]: weight * (1 - deltaPct) }, TRIP_PRESSURE_WEIGHTS);
    const high = scoreWith({ ...SIGNAL_WEIGHTS, [name]: weight * (1 + deltaPct) }, TRIP_PRESSURE_WEIGHTS);
    factors.push({
      factor: name,
      group: 'signal',
      baseWeight: weight,
      lowScore: low.score,
      highScore: high.score,
      maxDelta: Math.max(Math.abs(low.score - baseline.score), Math.abs(high.score - baseline.score)),
      levelChanged: low.level !== baseline.level || high.level !== baseline.level
    });
  }

  for (const [name, weight] of Object.entries(TRIP_PRESSURE_WEIGHTS)) {
    const low = scoreWith(SIGNAL_WEIGHTS, { ...TRIP_PRESSURE_WEIGHTS, [name]: weight * (1 - deltaPct) });
    const high = scoreWith(SIGNAL_WEIGHTS, { ...TRIP_PRESSURE_WEIGHTS, [name]: weight * (1 + deltaPct) });
    factors.push({
      factor: name,
      group: 'trip_pressure',
      baseWeight: weight,
      lowScore: low.score,
      highScore: high.score,
      maxDelta: Math.max(Math.abs(low.score - baseline.score), Math.abs(high.score - baseline.score)),
      levelChanged: low.level !== baseline.level || high.level !== baseline.level
    });
  }

  return { baseline, deltaPct, factors };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function scoreMetrics(pairs) {
  if (!pairs.length) {
    return { mae: null, rmse: null, categoryAccuracy: null, highRiskPrecision: null, highRiskRecall: null, highRiskF1: null };
  }
  let absErr = 0;
  let sqErr = 0;
  let exactCat = 0;
  let tp = 0;
  let fp = 0;
  let fn = 0;

  for (const { actual, predicted } of pairs) {
    const err = predicted - actual;
    absErr += Math.abs(err);
    sqErr += err * err;
    const actualCat = classifyByScore(actual).level;
    const predCat = classifyByScore(predicted).level;
    if (actualCat === predCat) exactCat += 1;
    const actualHigh = actualCat === 'high' || actualCat === 'very_high';
    const predHigh = predCat === 'high' || predCat === 'very_high';
    if (predHigh && actualHigh) tp += 1;
    else if (predHigh && !actualHigh) fp += 1;
    else if (!predHigh && actualHigh) fn += 1;
  }

  // Undefined when there is nothing to measure (no predicted or no actual high-risk hours).
  const precision = tp + fp > 0 ? tp / (tp + fp) : null;
  const recall = tp + fn > 0 ? tp / (tp + fn) : null;
  const f1 = precision != null && recall != null && precision + recall > 0
    ? (2 * precision * recall) / (precision + recall)
    : (precision != null && recall != null ? 0 : null);

  return {
    mae: round2(absErr / pairs.length),
    rmse: round2(Math.sqrt(sqErr / pairs.length)),
    categoryAccuracy: round2(exactCat / pairs.length),
    highRiskPrecision: precision == null ? null : round2(precision),
    highRiskRecall: recall == null ? null : round2(recall),
    highRiskF1: f1 == null ? null : round2(f1),
    actualHighRiskHours: tp + fn,
    predictedHighRiskHours: tp + fp
  };
}

/**
 * Builds an hourly series of the behaviour-derived PDI signal score per mall from grouped
 * real-activity rows ({ mallId, hourStart, searches, views, navigationRequests, favourites }),
 * zero-filling hours with no activity (all 24 hours unless openHour/closeHour narrow it, because
 * drivers also plan outside mall opening hours). The score is the same
 * interest-score classification production uses, so the evaluation measures how well the
 * forecast predicts later PDI — not parking occupancy.
 */
export function hourlySeriesFromRows(rows = [], { from, to, openHour = 0, closeHour = 24 } = {}) {
  const byKey = new Map(rows.map((row) => [`${row.mallId}|${new Date(row.hourStart).toISOString()}`, row]));
  const mallIds = [...new Set(rows.map((row) => Number(row.mallId)))].sort((a, b) => a - b);
  const start = new Date(from);
  start.setUTCMinutes(0, 0, 0);
  const end = new Date(to);
  const series = new Map(mallIds.map((id) => [id, []]));
  for (let t = start.getTime(); t < end.getTime(); t += 3600000) {
    const at = new Date(t);
    const local = new Date(t + 28800000);
    if (local.getUTCHours() < openHour || local.getUTCHours() >= closeHour) continue;
    for (const mallId of mallIds) {
      const row = byKey.get(`${mallId}|${at.toISOString()}`);
      const counts = {
        searches: Number(row?.searches) || 0,
        views: Number(row?.views) || 0,
        navigationRequests: Number(row?.navigationRequests) || 0,
        favourites: Number(row?.favourites) || 0
      };
      series.get(mallId).push({ timestamp: at.toISOString(), weekday: local.getUTCDay(), hour: local.getUTCHours(), actualScore: classifyDemand(counts).score });
    }
  }
  return series;
}

/**
 * Precision@k, recall@k and hit rate@k for recommendation rankings against relevance
 * labels ({ userId, mallId, relevant }) that come from a documented user evaluation.
 * Without enough labelled users it returns { status: 'no_labels' | 'insufficient_labels' }
 * and no metrics.
 */
export function evaluateRecommendationRanking(rankings = new Map(), labels = [], { k = RECOMMENDATION_EVALUATION_RULES.k, minLabelledUsers = RECOMMENDATION_EVALUATION_RULES.minLabelledUsers } = {}) {
  const relevantByUser = new Map();
  for (const label of labels) {
    if (!label || label.userId == null || label.mallId == null) continue;
    const set = relevantByUser.get(String(label.userId)) || new Set();
    if (label.relevant === true) set.add(Number(label.mallId));
    relevantByUser.set(String(label.userId), set);
  }
  const users = [...relevantByUser.keys()].filter((user) => rankings.has(user) && relevantByUser.get(user).size > 0);
  if (!labels.length) return { status: 'no_labels', reason: 'No relevance labels have been collected, so recommendation quality cannot be measured.', labelledUsers: 0, metrics: null };
  if (users.length < minLabelledUsers) {
    return { status: 'insufficient_labels', reason: `Need relevance labels for at least ${minLabelledUsers} users with a ranking; have ${users.length}.`, labelledUsers: users.length, metrics: null };
  }
  let precision = 0;
  let recall = 0;
  let hits = 0;
  for (const user of users) {
    const top = (rankings.get(user) || []).slice(0, k).map(Number);
    const relevant = relevantByUser.get(user);
    const found = top.filter((id) => relevant.has(id)).length;
    precision += found / k;
    recall += found / relevant.size;
    if (found > 0) hits += 1;
  }
  return {
    status: 'ok',
    labelledUsers: users.length,
    k,
    metrics: { precisionAtK: round2(precision / users.length), recallAtK: round2(recall / users.length), hitRateAtK: round2(hits / users.length) }
  };
}

/**
 * Chronological train/test forecast evaluation comparing Parkwise's blended
 * forecast against persistence and seasonal weekday/hour baselines.
 * Never mixes future observations into the training split.
 */
export function evaluateForecastChronological(observations = [], options = {}) {
  const rules = { ...FORECAST_EVALUATION_RULES, ...options };
  const sorted = [...observations]
    .filter((o) => o && o.timestamp != null && Number.isFinite(Number(o.actualScore)))
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  const sampleSize = sorted.length;
  const splitIdx = Math.floor(sampleSize * rules.splitRatio);
  const train = sorted.slice(0, splitIdx);
  const test = sorted.slice(splitIdx);
  const spanDays = sampleSize > 1
    ? (new Date(sorted[sampleSize - 1].timestamp) - new Date(sorted[0].timestamp)) / 86400000
    : 0;
  const nonZero = sorted.filter((o) => Number(o.actualScore) > 0).length;
  const failed = [
    spanDays < rules.minSpanDays && `history spans ${Math.round(spanDays * 10) / 10} days (need ${rules.minSpanDays})`,
    train.length < rules.minTrainSamples && `${train.length} training hours (need ${rules.minTrainSamples})`,
    test.length < Math.max(1, rules.minTestSamples) && `${test.length} test hours (need ${Math.max(1, rules.minTestSamples)})`,
    nonZero < rules.minNonZeroObservations && `${nonZero} hours with any activity (need ${rules.minNonZeroObservations})`
  ].filter(Boolean);

  if (failed.length) {
    return {
      sufficient: false,
      reason: `Not enough data for a forecast evaluation: ${failed.join('; ')}.`,
      failedRules: failed,
      rules,
      sampleSize,
      nonZeroObservations: nonZero,
      trainSize: train.length,
      testSize: test.length,
      dateRange: sampleSize
        ? { from: sorted[0].timestamp, to: sorted[sampleSize - 1].timestamp }
        : null,
      models: null
    };
  }

  const slotKey = (o) => {
    const d = new Date(Date.parse(o.timestamp) + 28800000);
    const wd = o.weekday ?? d.getUTCDay();
    const hr = o.hour ?? d.getUTCHours();
    return `${wd}:${hr}`;
  };

  const buckets = new Map();
  let trainSum = 0;
  for (const row of train) {
    const score = Number(row.actualScore);
    trainSum += score;
    const key = slotKey(row);
    const b = buckets.get(key) || { sum: 0, count: 0 };
    b.sum += score;
    b.count += 1;
    buckets.set(key, b);
  }
  const globalMean = trainSum / train.length;

  const blendedPairs = [];
  const persistencePairs = [];
  const seasonalPairs = [];

  let prevScore = Number(train[train.length - 1].actualScore);
  for (const row of test) {
    const actual = Number(row.actualScore);
    const b = buckets.get(slotKey(row));
    const seasonal = b && b.count > 0 ? b.sum / b.count : globalMean;
    const blended = b && b.count >= 2 ? 0.6 * seasonal + 0.4 * prevScore : prevScore;

    blendedPairs.push({ actual, predicted: blended });
    persistencePairs.push({ actual, predicted: prevScore });
    seasonalPairs.push({ actual, predicted: seasonal });
    prevScore = actual;
  }

  return {
    sufficient: true,
    rules,
    sampleSize,
    nonZeroObservations: nonZero,
    trainSize: train.length,
    testSize: test.length,
    dateRange: { from: sorted[0].timestamp, to: sorted[sampleSize - 1].timestamp },
    models: {
      parkwise_blended: scoreMetrics(blendedPairs),
      persistence: scoreMetrics(persistencePairs),
      seasonal_average: scoreMetrics(seasonalPairs)
    }
  };
}
