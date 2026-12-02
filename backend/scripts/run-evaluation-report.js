#!/usr/bin/env node
import { runPdiSensitivityAnalysis, evaluateForecastChronological } from '../src/services/evaluation.js';
import { estimateParkingCost } from '../src/services/parkingRates.js';

const sensitivity = runPdiSensitivityAnalysis(
  { searches: 3, views: 4, navigationRequests: 6, favourites: 2 },
  { inbound: 2, occupying: 1, cancelled: 1 },
  0.25
);

const series = [];
const start = new Date('2026-11-01T10:00:00Z').getTime();
for (let week = 0; week < 5; week += 1) {
  for (const [hourOffset, score] of [[0, 18], [3, 44], [7, 74], [10, 62]]) {
    series.push({
      timestamp: new Date(start + (week * 7 * 24 + hourOffset) * 3600000).toISOString(),
      actualScore: score
    });
  }
}
const forecast = evaluateForecastChronological(series, { splitRatio: 0.7 });

const sampleRate = {
  rateType: 'hourly',
  dayType: 'weekday',
  vehicleType: 'car',
  firstHourAmount: 4,
  subsequentHourAmount: 2,
  dailyMaxAmount: 12,
  currency: 'MYR',
  confidenceStatus: 'verified',
  lastVerifiedAt: '2026-11-15',
  isActive: true
};

const costChecks = {
  min59: estimateParkingCost(sampleRate, 59, { asOfDate: new Date('2026-12-02') }).formatted,
  min60: estimateParkingCost(sampleRate, 60, { asOfDate: new Date('2026-12-02') }).formatted,
  min61: estimateParkingCost(sampleRate, 61, { asOfDate: new Date('2026-12-02') }).formatted,
  min600_capped: estimateParkingCost(sampleRate, 600, { asOfDate: new Date('2026-12-02') }).formatted
};

console.log(JSON.stringify({
  generatedAt: new Date().toISOString(),
  pdiSensitivity: sensitivity,
  chronologicalForecastEvaluation: forecast,
  durationCostBoundaryChecks: costChecks
}, null, 2));
