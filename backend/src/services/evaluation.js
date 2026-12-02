import {
  SIGNAL_WEIGHTS,
  TRIP_PRESSURE_WEIGHTS,
  classifyByScore
} from './demand.js';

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

  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  return {
    mae: round2(absErr / pairs.length),
    rmse: round2(Math.sqrt(sqErr / pairs.length)),
    categoryAccuracy: round2(exactCat / pairs.length),
    highRiskPrecision: round2(precision),
    highRiskRecall: round2(recall),
    highRiskF1: round2(f1)
  };
}

/**
 * Chronological train/test forecast evaluation comparing Parkwise's blended
 * forecast against persistence and seasonal weekday/hour baselines.
 * Never mixes future observations into the training split.
 */
export function evaluateForecastChronological(
  observations = [],
  { splitRatio = 0.7, minTrainSamples = 4 } = {}
) {
  const sorted = [...observations]
    .filter((o) => o && o.timestamp != null && Number.isFinite(Number(o.actualScore)))
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  const sampleSize = sorted.length;
  const splitIdx = Math.floor(sampleSize * splitRatio);
  const train = sorted.slice(0, splitIdx);
  const test = sorted.slice(splitIdx);

  if (train.length < minTrainSamples || test.length < 1) {
    return {
      sufficient: false,
      reason: `Need at least ${minTrainSamples} training observations and 1 test observation.`,
      sampleSize,
      trainSize: train.length,
      testSize: test.length,
      dateRange: sampleSize
        ? { from: sorted[0].timestamp, to: sorted[sampleSize - 1].timestamp }
        : null,
      models: null
    };
  }

  const slotKey = (o) => {
    const d = new Date(o.timestamp);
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
    sampleSize,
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
