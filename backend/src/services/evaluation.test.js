import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FORECAST_EVALUATION_RULES,
  evaluateForecastChronological,
  evaluateRecommendationRanking,
  hourlySeriesFromRows
} from './evaluation.js';

function hourlyFixture(days, scoreAt) {
  const rows = [];
  const start = new Date('2026-10-01T00:00:00+08:00').getTime();
  for (let h = 0; h < days * 24; h += 1) {
    rows.push({ timestamp: new Date(start + h * 3600000).toISOString(), actualScore: scoreAt(h) });
  }
  return rows;
}

test('default rules refuse to report metrics for short or empty histories, listing each failed rule', () => {
  const quiet = hourlyFixture(20, () => 0);
  const result = evaluateForecastChronological(quiet);
  assert.equal(result.sufficient, false);
  assert.equal(result.models, null);
  assert.match(result.reason, /hours with any activity/);
  assert.equal(result.rules.minSpanDays, FORECAST_EVALUATION_RULES.minSpanDays);

  const short = evaluateForecastChronological(hourlyFixture(5, (h) => (h % 24 > 12 ? 40 : 10)));
  assert.equal(short.sufficient, false);
  assert.ok(short.failedRules.some((rule) => /spans/.test(rule)));
});

test('metrics are reported once the history satisfies every rule', () => {
  const result = evaluateForecastChronological(hourlyFixture(21, (h) => (h % 24 >= 18 ? 70 : 15)));
  assert.equal(result.sufficient, true);
  assert.ok(result.models.parkwise_blended.mae != null);
  assert.ok(result.models.persistence.rmse != null);
});

test('precision and recall are null, not 1.0, when no high-risk hours were predicted or observed', () => {
  const result = evaluateForecastChronological(hourlyFixture(21, (h) => (h % 24 >= 18 ? 20 : 5)));
  assert.equal(result.sufficient, true);
  const blended = result.models.parkwise_blended;
  assert.equal(blended.actualHighRiskHours, 0);
  assert.equal(blended.highRiskPrecision, null);
  assert.equal(blended.highRiskRecall, null);
  assert.equal(blended.highRiskF1, null);
});

test('hourly series zero-fills opening hours and scores counts with the production PDI classification', () => {
  const series = hourlySeriesFromRows(
    [{ mallId: 7, hourStart: new Date('2026-10-01T12:00:00+08:00'), searches: 0, views: 3, navigationRequests: 1, favourites: 0 }],
    { from: new Date('2026-10-01T00:00:00+08:00'), to: new Date('2026-10-02T00:00:00+08:00'), openHour: 10, closeHour: 22 }
  );
  const mall = series.get(7);
  assert.equal(mall.length, 12, 'one row per opening hour');
  assert.equal(mall.filter((row) => row.actualScore > 0).length, 1);
  assert.equal(mall.find((row) => row.hour === 12).actualScore > 0, true);
});

test('recommendation metrics refuse to run without labels and with too few labelled users', () => {
  const rankings = new Map([['1', [3, 5, 8]], ['2', [5, 3, 1]]]);
  const none = evaluateRecommendationRanking(rankings, []);
  assert.equal(none.status, 'no_labels');
  assert.equal(none.metrics, null);

  const few = evaluateRecommendationRanking(rankings, [{ userId: 1, mallId: 3, relevant: true }]);
  assert.equal(few.status, 'insufficient_labels');
  assert.equal(few.metrics, null);

  const many = new Map();
  const labels = [];
  for (let user = 1; user <= 10; user += 1) {
    many.set(String(user), [1, 2, 3]);
    labels.push({ userId: user, mallId: user % 2 ? 1 : 9, relevant: true });
  }
  const ok = evaluateRecommendationRanking(many, labels);
  assert.equal(ok.status, 'ok');
  assert.equal(ok.metrics.hitRateAtK, 0.5);
  assert.equal(ok.metrics.recallAtK, 0.5);
});
