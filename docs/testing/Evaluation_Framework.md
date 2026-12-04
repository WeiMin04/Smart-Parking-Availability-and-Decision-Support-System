# Parkwise — Evaluation Framework

This framework states how forecast and recommendation quality will be measured, and the rules that stop a metric from being reported when the data cannot support it. **No forecast-accuracy or recommendation-accuracy result exists yet.** The latest report (`docs/evidence/evaluation-report.json`) records why.

## 1. What can and cannot be measured

| Question | Measurable with Parkwise data? | Why |
| --- | --- | --- |
| How full is a car park / how many bays are free? | **No** | Parkwise has no sensor, gate or operator occupancy data. PDI is a behaviour-derived crowding-risk estimate, not occupancy. Google TrafficLayer is road traffic, not parking. |
| Does the forecast predict the later PDI score? | Yes, once enough **real** history exists | Both forecast and outcome come from the same real activity logs. |
| Do recommendations match what drivers find useful? | Only with relevance labels from a documented user evaluation | No such labels exist today. |

## 2. Forecast evaluation

- **Data:** `interaction_logs` rows with `data_source = 'real'` only, last 56 days. Synthetic/demo rows are counted in the report's inventory and excluded from evaluation. On a database without the `data_source` column the report stops with `schema_not_upgraded`.
- **Series:** one observation per car park per hour from the first real activity onwards, zero-filled for hours without activity. The observed value is the production PDI signal classification (`classifyDemand`) of that hour's distinct-user counts.
- **Split:** chronological, 70% train / 30% test; no future observation is used for training.
- **Models compared:** Parkwise blended forecast (0.6 × same weekday/hour history + 0.4 × previous hour), persistence (previous hour), seasonal weekday/hour average.
- **Metrics:** MAE, RMSE, risk-category accuracy, and high-risk precision, recall and F1. Precision, recall and F1 are reported as `null` when no high-risk hour was predicted or observed. They are never reported as 1.0.
- **Minimum-data rules** (`FORECAST_EVALUATION_RULES` in `backend/src/services/evaluation.js`). A car park is evaluated only if all of these hold:
  - the history spans at least 14 days;
  - there are at least 48 training hours;
  - there are at least 24 test hours;
  - at least 30 hours have any activity.

  Otherwise the result is `sufficient: false` and lists each failed rule.
- **Interpretation limit:** a low error means the forecast tracks later app activity, not that it predicts occupancy.

The unit tests in `evaluation.test.js`, `phase2.test.js` and `phase5.integration.test.js` use small invented fixtures that explicitly relax the rules. They only show that the code computes the metrics correctly, and must not be quoted as accuracy.

## 3. Recommendation evaluation

- **Labels needed:** for each participant, the ranking Parkwise showed and the car parks the participant judged relevant (for example, where they would actually go), collected with consent in a documented session.
- **File format:** see `docs/testing/recommendation-labels.example.json`. Pass a filled copy with `--labels <file>`.
- **Metrics:** precision@3, recall@3 and hit rate@3.
- **Minimum:** labels for at least 10 users (`RECOMMENDATION_EVALUATION_RULES`). Without labels the report says `no_labels`; with fewer users it says `insufficient_labels`. Neither produces a metric.

## 4. Running the report

```bash
cd backend
node scripts/run-evaluation-report.js --database smart_parking            # read-only
node scripts/run-evaluation-report.js --database smart_parking --labels ../docs/testing/recommendation-labels.json
```

The script opens a MySQL `READ ONLY` transaction, writes `docs/evidence/evaluation-report.json`, and never changes data.

## 5. Results

| Run | Database | Status | Notes |
| --- | --- | --- | --- |
| See `docs/evidence/evaluation-report.json` | — | — | Fill in only from an actual report run. |
