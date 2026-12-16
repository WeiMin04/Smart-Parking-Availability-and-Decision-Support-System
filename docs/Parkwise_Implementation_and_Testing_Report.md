# Parkwise implementation and testing report

**Smart Parking Availability and Decision Support System · Capstone Project 2**
**Evidence date** 16 December 2026 · **Implementation** `54b6c19` · **CI configuration** `9539d48` · **Previous revision** `9d8a37e`

[Implementation](#1-implementation) · [Test methodology](#2-test-methodology) · [Detailed results](#3-detailed-results) · [Reproduction](#4-reproduction) · [Limitations](#5-limitations) · [Test register](#6-test-register)

Parkwise helps drivers compare parking options using estimated crowding risk, travel distance, price and preferences. The update retained React, Express and MySQL and preserved the existing page layouts and controls. The Parking Demand Index (PDI) describes activity in the app. A low score cannot establish that a parking bay is vacant.

## 1. Implementation

### 1.1 What changed

| Area | Implementation and purpose | Source |
|---|---|---|
| Ranking | Applied a five-factor weighted model to recommendations and alternatives. The response includes each input, weight and contribution so a ranking can be explained. A usual lot contributes to preference instead of automatically taking first place. | [Demand service](../backend/src/services/demand.js), [mall routes](../backend/src/routes/malls.js) |
| Arrival time | Added a common journey parser and quote function. Explicit arrival, travel time and route ETA can affect the applicable tariff. The forecast uses the Malaysia weekday and hour, including the previous day when a window spans midnight. | [Journey](../backend/src/services/journey.js) |
| Confidence | Combined user activity, recency, history, variability and scheduled events. Insufficient evidence, low, medium and high confidence produce different levels of influence on ranking. | [Demand service](../backend/src/services/demand.js) |
| Tariff calculation | Extended the existing stepped, hourly, flat, overnight and capped rates with zones, exit grace periods, overlapping-rule checks and conditional KLCC pricing. Batched facility, tariff and step reads across candidates. | [Tariffs](../backend/src/services/tariffs.js), [rate engine](../backend/src/services/parkingRates.js) |
| Trip integrity | Retained the centralized transition rules and per-user transaction lock. Added strict Boolean replacement checks, locked destination validation and a cancellation guard. Repeated same-destination requests reuse the active trip. | [Trip routes](../backend/src/routes/trips.js), [transactions](../backend/src/services/trips.js) |
| Alerts | Added periodic evaluation, persistent trigger keys, risk cooldowns, event and inactive-destination alerts, alternative suggestions and stale-trip expiry. The monitor checks the active trip again under the user lock. | [Monitor](../backend/src/services/monitor.js), [events](../backend/src/services/events.js) |
| Search resilience | Debounced submitted searches by 250 ms. Abort controllers and request versions suppress obsolete results. Nearby queries can use active catalogue coordinates when Google fails. Identical pending Google requests share work. | [Driver app](../frontend/src/main.tsx), [Google requests](../backend/src/services/google.js), [Places route](../backend/src/routes/places.js) |
| Password recovery | Added SMTP connection, greeting and socket timeouts to the existing mailer. Retained random reset tokens, hashed storage, generic responses, one-time use and session revocation. The default expiry is 20 minutes. | [Mailer](../backend/src/services/mailer.js), [authentication](../backend/src/routes/auth.js) |
| Calendar consistency | Aligned MySQL sessions and the driver at UTC+8, calculated local business hours independently of host timezone and formatted displayed dates for Kuala Lumpur. Existing records were left intact. | [Database pool](../backend/src/config/db.js), [evaluation](../backend/src/services/evaluation.js) |
| Data quality | Added duplicate constraints, operating-hour validation, tariff history, daily counts of missing and stale rates, and expired event counts. Retained coordinate validation and introduced sourced event schedules. | [Bootstrap](../backend/src/config/ensureSchema.js), [admin validators](../backend/src/services/admin.js) |
| Operations | Added production configuration checks, structured error logging, conflict responses, a scheduled-backup wrapper and a CI workflow. Updated API documentation and browser tests. | [Server](../backend/src/server.js), [backup](../backend/scripts/nightly-backup.sh), [workflow](../.github/workflows/parkwise.yml), [OpenAPI](api/openapi.yaml) |
| Evaluation | Added a command-line comparison of nearest parking, lowest estimated demand and weighted ranking on the same candidate sets. | [Evaluator](../backend/src/services/comparison.js), [command](../backend/scripts/evaluate-choices.js) |

### 1.2 Driver inputs and decision rules

PDI measures estimated crowding from Parkwise activity. The service has no physical occupancy feed. Compare uses a two-hour stay by default. When the driver shares an origin, each available driving ETA sets the arrival for that lot. Without an ETA the comparison assumes immediate arrival. Recommendations default to a one-hour planning horizon. The existing views and controls remain in place.

Pass an ISO 8601 `arrivalAt` with an explicit offset or Z, or `travelMinutes` from 0 to 1440. Explicit arrival takes priority over travel time. Pass `durationMinutes` from 1 to 1440 and optionally `zone` (default standard). For example, `/api/malls/compare?mallIds=1,2&arrivalAt=2026-12-17T02:00:00Z&durationMinutes=120`. The authenticated `/api/malls/for-you` endpoint accepts the same inputs plus `destinationLat` and `destinationLng`. Alternatives use the destination car park as the distance reference. Individual quotes carry their arrival, day category and rate identifier.

### 1.3 Scoring and confidence

All five desirability scales run from 0 to 100. Weights are initial hypotheses.

| Factor | Weight | Rule |
|---|---:|---|
| Current risk | 30% | Invert PDI after moving it toward 50 according to evidence. Low, medium and high evidence retain 35%, 75% and 100% of the deviation. |
| Cost | 25% | Divide 100 by one plus cost divided by budget. The default reference is RM10. Unknown gets 40. Unconfirmed estimates move halfway toward 40. |
| Distance | 20% | Linear decline from 100 at the destination to 0 at 8 km. Beyond the driver’s limit the score is at most 25. |
| Arrival demand | 15% | Invert the historical forecast only when eligible. Otherwise use 50. |
| Preference | 10% | Bound personal interest to 0–100. Saved and usual lots get at least 80. Cold start uses 50. A quiet preference averages personal interest with quietness. |

Unknown distance and risk get 50. No weights are redistributed. Current evidence considers distinct interactions, decay, repeated days, variability of hourly signed-in user counts and event context. Anonymous events cannot reliably identify unique people. A coefficient of variation at most 0.5 across observed days is a heuristic. Sparse and absent samples are a limitation. Before setting `VALIDATED_FORECAST=true`, evaluate later held-out PDI against persistence and seasonal baselines using the chronological evaluator. Without validation the forecast slot stays neutral. Event dates can prompt warnings and reduce confidence. No fixed event uplift is assumed.

### 1.4 Tariff coverage and official sources

Checked the following operator pages on 16 December 2026. The seed uses this observation date as the earliest supported quote date. Earlier effective dates are unknown.

| Standard car park | Source and scope |
|---|---|
| [Suria KLCC](https://www.suriaklcc.com.my/mall-services/parking) | RM5 each for hours one and two, then RM4 per started hour. Weekdays 5 pm to 5 am cap RM18. Saturday from noon, Sunday and configured holidays cost RM5 for three hours, RM5 for hour four and RM4 per subsequent hour. Unclear split periods return unavailable. Premium and valet excluded. |
| [Mid Valley Megamall](https://www.midvalley.com.my/locate/by-car/) | Weekday first three hours RM3, fourth RM1, then RM2.50 per hour. Weekend and holiday first three hours RM4, then RM1 per hour. |
| [Sunway Velocity](https://www.sunwayvelocitymall.com/getting-here) | First two hours RM3 on weekdays or RM4 on weekends and holidays. Then RM1 per hour with RM20 daily maximum. |

Fresh bootstrap covers 10 of 23 locations. Seven other locations retain curated rates. The remaining 13 have no structured price. Check active coverage via the administrator rate endpoint. The engine supports an exit grace period, after which the full stay is billable. Explicit time windows override base rules and day-specific rules override all-days rates. Unsupported split windows stay unavailable. Rate edits save the prior row and its steps in `parking_rate_history`. Zone, grace and schedule-source inputs are available through the API.

### 1.5 Worked example

The model adds five weighted desirability scores. In the unit fixture, a current PDI of 10 gives quietness 90, and forecast risk 40 gives forecast suitability 60. With cost suitability 80, distance suitability 70 and preference 50, the result is **75 out of 100**.

```text
0.30 × 90 + 0.25 × 80 + 0.20 × 70 + 0.15 × 60 + 0.10 × 50 = 75
```

This fixture checks the arithmetic with a supplied forecast. In the default deployment the forecast component stays at 50 until validation is enabled. The same other inputs then give 73.5 before rounding. Neither value represents a percentage of free bays.

### 1.6 State and database changes

A driver can move from PLANNING to NAVIGATING and then ARRIVED, or cancel during either active state. ARRIVED and CANCELLED are terminal. A different destination requires explicit JSON `replace: true`. A failed replacement rolls back the cancellation. Stale plans expire six hours after planning or starting navigation, whichever is later.

| Storage | Purpose |
|---|---|
| `parking_rates.zone`, `grace_minutes`, `rule_code` | Select the applicable vehicle zone, grace period and conditional rule. |
| `parking_rate_history` | Store the earlier row and its tariff steps on edit or deactivation. |
| `trip_plans.last_level` | Compare successive observations of crowding risk. |
| `notifications.trigger_key` | A unique user and trigger pair prevents duplicate delivery. Risk and forecast alerts share a 30-minute cooldown. |
| `mall_events.source_url` | Record the schedule source. Production excludes unsourced event advice. |
| Mall, facility and event indexes | Reject duplicate names within a city or facility group and support date-based event lookups. |

The API evaluates active trips every five minutes. A suggested alternative must be within 2 km, score at least 25 PDI points lower and have medium or high evidence. The next tick retries conditions that are still present after an error. These are in-app messages. The daily audit reports counts for administrator follow-up.

## 2. Test methodology

The following results come from the final local runs for the implementation revision. The backend suite initially had 111 passing tests. The final 116 include five new reliability cases and updated expectations for existing behavior. The register includes both regression coverage and new tests.

| Layer | Environment and method | Final result |
|---|---|---|
| Backend service tests | Node.js 24.22.3 test runner with TZ set to UTC. Includes isolated functions and some in-process HTTP checks. | 116 passed, 0 failed, 0 skipped in 4.26 s |
| Database and API | Disposable MariaDB 11.8.9 databases, Express HTTP requests, seeded catalogue, simulated SMTP and concurrent requests. Integration files ran serially. | 41 passed, 0 failed, 0 skipped in 11.08 s |
| Browser | Playwright with headless Chromium 156.0.8078.79, disposable driver account and no Google credentials. | 58 passed, 0 failed, 7 observations |
| Production bundle | TypeScript checking followed by Vite 6.4.3. | Passed. Vite transformed 31 modules and built in 1.48 s. |
| API documentation | Compared implemented Express operations with the generated specification. | 60 implemented and 60 documented. Live Google operations excluded from HTTP contract coverage. |
| Recovery | Logical dump, SHA-256 digest, restore into a temporary database and row-count comparison. | All 14 table counts matched. |
| Timing | One warm-up and 30 sequential requests per endpoint, including response parsing. | Both local p95 measurements below 500 ms. |

## 3. Detailed results

### 3.1 Functional and integration scenarios

| Scenario | Procedure and expected outcome | Recorded outcome |
|---|---|---|
| KLCC weekday | Quote 60, 61, 180 and 240 minutes from 9 am on 17 December 2026. Charge each started hour. | RM5, RM10, RM14 and RM18 respectively. |
| Weekend and holiday | Quote two hours from Saturday 9 am, three hours from Saturday noon, 241 minutes on Sunday and two hours with a holiday flag. | RM10, RM5, RM14 and RM5 respectively. |
| Ambiguous boundaries | Cross Saturday noon from 11.30 am. Compare 480 and 481 minutes from Thursday 9 pm. | Noon crossover unavailable. The stay ending at 5 am cost RM18. Beyond 5 am the estimate was unavailable. |
| Zone and grace | Use a synthetic zone B overnight rule with a 10-minute grace period and RM20 flat price. Check 10 and 11 minutes, another zone and a date before validity. | RM0 and RM20. Wrong zone and early date unavailable. The amounts are test inputs. |
| Missing data | Compare a stepped tariff with an unrated lot and evaluate a lot without real demand. | Five hours at 1 Utama yielded RM6. The unrated amount stayed null. Absent activity returned insufficient evidence. |
| Concurrent trip creation | Submit six simultaneous requests for the same driver and destination. | One creation and five successful reuses. One active trip and one planning log. |
| Replacement and rollback | Submit strings, a number, null and an object as replacement flags. Simulate failure after cancelling the original trip. | Invalid flags returned HTTP 400. The original trip survived the failed transaction. |
| State and access control | Repeat arrival and cancellation concurrently. Attempt invalid transitions and access to another driver’s trip. | Each final action was recorded once. Unauthorized access and invalid transitions were rejected. |
| Notification deduplication | Mark a planned destination inactive and run two monitors concurrently. Backdate the plan seven hours and try a late alert. | One notification. The stale plan expired and the late alert was suppressed. |
| Recovery | Simulate registered and unknown addresses, failed SMTP delivery, expired tokens, concurrent redemption and password change. | Generic responses matched. Failed delivery invalidated the token. Successful reset revoked earlier sessions and prevented reuse. |
| External API failure | Mock a 503 followed by success, submit concurrent identical requests and repeat after completion. Run browser search without a Google key. | Pending calls shared one retry. A later lookup made a fresh call. KLCC search displayed three catalogue entries. |
| Ranking comparison | Give all three methods the same four synthetic candidates and independently specify candidate 4 as the choice. | The weighted and lowest-demand top three included the choice. Nearest did not. This checks evaluator logic only. |

### 3.2 Browser regression and accessibility

Desktop used 1440 × 900, tablet 820 × 1180, mobile 390 × 844 and small phone 320 × 640. The functional flow ran primarily on desktop. Layout checks ran at all four sizes. Keyboard checks covered dialog focus, Tab containment and Escape. These checks do not constitute a full accessibility audit.

The initial run exposed a missing catalogue fallback when Google was unavailable. The comparison test also tried to open a dialog that the second selection already opened. After the fallback and test changes, a repeat run exposed a focus timing issue. The test now waits for focus on the comparison trigger after closing. The final run passed all scored checks. The register retains seven observations separately.

### 3.3 Performance and recovery

| Request | Local p95 |
|---|---:|
| Authenticated `GET /api/malls/for-you?travelMinutes=30&durationMinutes=120` | 85.3 ms |
| `GET /api/malls/compare?mallIds=1,2&durationMinutes=120` | 46.0 ms |

The 29th sorted observation gave the nearest-rank p95 for each 30-request sample. A single client used a disposable database without provider latency. EXPLAIN selected `idx_interaction_logs_source_created` for the recent interaction query and `idx_events_date_mall` for date-based event lookup. Production concurrency, network conditions and Google latency remain unmeasured.

The disposable SQL dump was 38,860 bytes with SHA-256 `4a0699802fae4c2da343a297be095956b4b48188f4106cb8dfe8ccc70bd16824`. The restore check compared row counts and dropped the temporary database. It did not compare individual field values or test production disaster recovery.

## 4. Reproduction

### Run the application

From the repository root, update the checkout with `git switch main` and `git pull --ff-only origin main`. Follow the [README setup](../README.md) to initialize a fresh database and configure `backend/.env`. Back up an existing database before startup because bootstrap applies schema changes. Run these commands in separate terminals.

```bash
cd backend
npm ci
npm start
```

```bash
cd frontend
npm ci
npm run dev
```

Open the Vite URL, usually http://localhost:5173. Check http://localhost:4000/api/health. Search for Suria KLCC and add two lots to comparison. Change the stay from two to six hours and inspect the cost basis. To reproduce the fixed weekday example, use the actual catalogue IDs and pass `arrivalAt=2026-12-17T02:00:00Z&durationMinutes=120` to the comparison API. KLCC should return RM10 with the standard weekday schedule.

### Repeat the tests

Run from the project root on an isolated test machine after installing dependencies. The integration scripts create and drop disposable databases. Keep the production database and credentials separate. The [workflow](../.github/workflows/parkwise.yml) shows the complete CI configuration.

```bash
TZ=UTC npm --prefix backend test
TZ=UTC npm --prefix backend run test:integration
npm --prefix backend run openapi:check
npm --prefix frontend run build
npm ci --prefix e2e
node backend/scripts/prepare-e2e-db.js
```

For browser testing start the API with `TEST_DB_NAME=parkwise_e2e npm --prefix backend start` and run Vite separately. Use `E2E_OFFLINE=true npm --prefix e2e test` without Google keys. Set `CHROMIUM_PATH` to the installed Chromium executable when Chrome is unavailable. Browser runs write evidence into the working tree. The local evidence run used a temporary copy of the browser suite.

For a restore rehearsal, configure `DB_NAME` for a disposable populated database and run `npm --prefix backend run backup:live`. This command reads the configured database, writes a private dump and creates a temporary database for restore verification. Keep dumps and credentials out of version control.

## 5. Limitations

- Structured coverage was 10/23 (43.5%). Official schedules covered three locations. Thirteen locations still require reliable source data. Selected tariff fixtures passed, but comprehensive pricing accuracy remains unmeasured.
- Google billing, quotas, API keys, a working SMTP mailbox, event provenance, holiday dates and the production backup schedule require deployment configuration. See the [operating guide](decision-support.md).
- The local integration run used MariaDB. A GitHub Actions workflow targets MySQL 8.4. No hosted CI result is included in the recorded local totals.
- The 80% top-three agreement, 95% trip completion and SUS 80 figures are research targets. Collect independent participant choices and usability responses before reporting those metrics. Use `node backend/scripts/evaluate-choices.js scenarios.json` for matched recommendation comparisons.
- PDI forecasts require held-out validation before enabling forecast weighting. No sensor-based parking availability, live production uptime or migration of existing historical timestamps was evaluated.

## 6. Test register

Each identifier below corresponds to one recorded result. Backend names come from the Node runner. Times are per-test runner durations. Browser details are observations captured by the Playwright script. Source links locate the assertions.

### 6.1 Backend service tests

#### [admin.test.js](../backend/src/services/admin.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U001 | rate is a rounded percentage and stays at 0 without a denominator | Pass | 0.977344 |
| U002 | mixFromRows fills every interaction type | Pass | 0.248184 |
| U003 | normalizeRole only accepts driver and admin | Pass | 2.137104 |
| U004 | sqlDate keeps a calendar date without a time shift | Pass | 0.63006 |
| U005 | validates mall and parking bodies | Pass | 0.758905 |
| U006 | validates event dates and trip funnel rates | Pass | 0.328035 |

#### [dataIntegrity.test.js](../backend/src/services/dataIntegrity.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U007 | DB guard: tests never fall back to the live database | Pass | 1.317317 |
| U008 | Data policy: production uses real rows only; demo mode is explicit and labelled | Pass | 1.05417 |
| U009 | PDI: no activity and no trip signal gives "insufficient data", not a fabricated low score | Pass | 0.981961 |
| U010 | PDI: a trip signal alone is evidence; a single real view is a (low-confidence) estimate | Pass | 0.358801 |
| U011 | PDI: time-decay boundaries are 1.0 to 20 min, 0.55 to 40 min, 0.25 to 60 min, then 0 | Pass | 0.528768 |
| U012 | PDI: score stays within 0–100 for extreme inputs | Pass | 0.315827 |
| U013 | Recommendation: unknown crowding is neutral (50), not "quietest" | Pass | 0.531622 |
| U014 | Forecast: weak history + no current signal stays insufficient; history alone is used without blending in a fake 0 | Pass | 0.566815 |

#### [demand.test.js](../backend/src/services/demand.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U015 | classifies no activity as low crowding risk | Pass | 7.044937 |
| U016 | weights navigation activity more heavily than a view | Pass | 0.363719 |
| U017 | matches the proposal PDI example of 76 as high crowding risk | Pass | 0.236817 |
| U018 | attaches a one-hour crowding-risk window | Pass | 38.583202 |
| U019 | caps demand at 100 and recommends another car park | Pass | 1.041631 |
| U020 | counts each signed-in user once per signal even if they click repeatedly | Pass | 5.143048 |
| U021 | older clicks inside the hour count less so silence lowers the score | Pass | 0.552914 |
| U022 | active trips add crowding and a cancel or expired dwell reduces it | Pass | 0.713867 |
| U023 | leave-home decision is go now, wait, or try another car park | Pass | 0.38467 |
| U024 | leave-home decision names a concrete quieter time when forecast falls | Pass | 1.453733 |
| U025 | assigns confidence from unique users and event volume | Pass | 4.54078 |
| U026 | nearer lots get a higher distance score | Pass | 0.307444 |
| U027 | decision score prefers a nearer quiet lot when other inputs match | Pass | 0.717362 |
| U028 | derives funnel intention quality from planners versus viewers | Pass | 0.235345 |
| U029 | forecast blends historical hour pattern with current PDI | Pass | 2.250945 |
| U030 | forecast falls back to current PDI when history is thin | Pass | 1.387923 |
| U031 | decision score prefers a quieter forecasted mall when history exists | Pass | 1.145619 |
| U032 | cold-start ranking ignores personal preference | Pass | 1.242855 |
| U033 | recommendation mentions a rising forecast | Pass | 1.673945 |
| U034 | forecast notifications fire only for a planned trip that is getting busier | Pass | 0.305461 |

#### [evaluation.test.js](../backend/src/services/evaluation.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U035 | default rules refuse to report metrics for short or empty histories, listing each failed rule | Pass | 34.379114 |
| U036 | metrics are reported once the history satisfies every rule | Pass | 9.463466 |
| U037 | precision and recall are null, not 1.0, when no high-risk hours were predicted or observed | Pass | 3.947681 |
| U038 | hourly series zero-fills opening hours and scores counts with the production PDI classification | Pass | 1.771794 |
| U039 | recommendation metrics refuse to run without labels and with too few labelled users | Pass | 0.667304 |

#### [parkingRates.test.js](../backend/src/services/parkingRates.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U040 | summariseRate formats weekday progressive tariffs | Pass | 1.906789 |
| U041 | missing rate stays unavailable | Pass | 0.348039 |
| U042 | validateRateBody rejects negative amounts | Pass | 0.959038 |
| U043 | mapRateRow exposes freshness labels | Pass | 0.720625 |
| U044 | recommended visiting time returns honest sparse-data state | Pass | 0.691141 |
| U045 | recommended visiting time picks a quieter historical hour | Pass | 1.067302 |
| U046 | straight-line distance is labelled separately from ETA | Pass | 0.583037 |
| U047 | rate dates: DATE columns render as Kuala Lumpur calendar dates, not Date.toString() | Pass | 0.505249 |
| U048 | rate dates: validity windows compare calendar dates (a Date valid_from no longer hides a current rate) | Pass | 0.880037 |

#### [pdiAndPopularity.test.js](../backend/src/services/pdiAndPopularity.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U049 | PDI: multiple malls and signals are counted independently (a view of A does not suppress a view of B) | Pass | 2.901601 |
| U050 | PDI: repeated actions by one signed-in user count once per (mall, signal) using the freshest weight | Pass | 0.215257 |
| U051 | PDI limitation: anonymous events cannot be de-duplicated and each counts separately | Pass | 0.348279 |
| U052 | PDI: step decay boundaries at 20 / 40 / 60 minutes | Pass | 0.215828 |
| U053 | PDI: trip status mapping to inbound / occupying / cancelled and the trip-pressure proxy | Pass | 0.390414 |
| U054 | PDI: score is clamped to 0..100 and cancelled-only pressure never produces positive demand | Pass | 0.573733 |
| U055 | PDI: risk thresholds 0-24 / 25-59 / 60-79 / 80-100 | Pass | 0.112611 |
| U056 | PDI: activity-based confidence thresholds (data sufficiency, not prediction accuracy) | Pass | 0.141585 |
| U057 | Popular Parking real-only: synthetic and unidentifiable anonymous rows are excluded | Pass | 0.699524 |
| U058 | Popular Parking: one user doing every kind of action still cannot list a lot alone | Pass | 0.553862 |
| U059 | Popular Parking: 20 repeated views by one user count as one viewer and cannot make a lot popular | Pass | 0.253776 |
| U060 | Popular Parking synthetic-only and combined demo views | Pass | 0.305644 |
| U061 | Popular Parking source resolution: production is always real; demo needs DEMO_MODE and an explicit request | Pass | 0.181726 |

#### [phase2.test.js](../backend/src/services/phase2.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U062 | 2.1 PDI sensitivity analysis reports baseline, deltas, and navigation dominance | Pass | 1.069776 |
| U063 | 2.1 PDI scenario checks: repeated single-user spam, decay, and cancelled trips | Pass | 0.490526 |
| U064 | 2.3 Chronological forecast evaluation enforces minimum-data guard on sparse series | Pass | 0.46725 |
| U065 | 2.3 Chronological forecast evaluation computes MAE, RMSE, and F1 without leaking future data | Pass | 31.117301 |
| U066 | 2.4 Route ETA validates coordinate ranges and never invents ETA when unconfigured | Pass | 1.004127 |
| U067 | 2.5 Recommendation distance score treats unavailable distance neutrally (50) | Pass | 0.335139 |

#### [phase3.test.js](../backend/src/services/phase3.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U068 | 3.2 duration cost handles 59, 60, and 61 minute boundaries | Pass | 2.051218 |
| U069 | 3.2 duration cost applies daily max cap and flat/overnight rates | Pass | 0.171551 |
| U070 | 3.2 duration cost rejects expired, mismatched day/vehicle, and missing subsequent step | Pass | 0.285945 |
| U071 | 3.3 source URL validation and stale-rate review flagging | Pass | 0.241717 |
| U072 | 3.2 stepped tariff: "RM4 first 4 hours, then RM2/hour" (1 Utama) uses the steps, not first+subsequent | Pass | 0.441952 |
| U073 | 3.2 stepped tariff with a one-hour middle step (Mid Valley) and a daily cap (Sunway Square) | Pass | 0.254287 |
| U074 | 3.2 stepped tariff refuses incomplete or ambiguous step data | Pass | 0.324343 |
| U075 | 3.2 day-type rate selection never applies a weekday-only rate on a weekend | Pass | 1.083507 |

#### [phase5.integration.test.js](../backend/src/services/phase5.integration.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U076 | 5.1 HTTP integration: CORS allowlist permits approved origin and rejects unapproved origin | Pass | 113.912248 |
| U077 | 5.1 HTTP integration: rate limiter returns 429 with standard headers over HTTP | Pass | 48.160809 |
| U078 | 5.3 Multi-user: different preference/history contexts produce different rankings; cold start is sensible | Pass | 2.188211 |
| U079 | 5.3 Identical contexts produce identical rankings (no hidden per-user state in the ranker) | Pass | 0.637081 |
| U080 | D2 decision score breakdown: contributions sum to the score and use the documented weights | Pass | 0.308345 |
| U081 | D2 missing distance stays neutral (50, weight kept); a genuine 0 distance score is not replaced by 50 | Pass | 0.294524 |
| U082 | 5.5 Reproducible evaluation suite runs end-to-end without errors | Pass | 1.003374 |
| U083 | C3/D2 functional 3-way ranking comparison (not a quality evaluation): non-personalised vs preference-only vs hybrid | Pass | 0.522398 |
| U084 | C6/D3 recommendedVisitingTime handles missing hours and sparse history honestly | Pass | 0.460856 |

#### [places.test.js](../backend/src/services/places.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U085 | mapGooglePlace keeps the name, address, and coordinates | Pass | 5.968384 |
| U086 | distanceKm is zero for the same point and about one kilometre for Pavilion | Pass | 0.201644 |
| U087 | nearbyParkingAt rejects incomplete coordinates without calling Google | Pass | 0.96712 |
| U088 | matchCatalogRate attaches Suria KLCC tariff near the towers | Pass | 0.688208 |
| U089 | matchCatalogRate ignores generic nearby parking names | Pass | 0.250789 |
| U090 | matchCatalogRate ignores far-away unnamed pins | Pass | 0.188855 |
| U091 | withPrimaryParkingOption lists the clicked mall first and skips near duplicates | Pass | 0.298821 |

#### [rateProvenance.test.js](../backend/src/services/rateProvenance.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U092 | freshness labels describe provenance without overstating it | Pass | 4.471145 |
| U093 | only official/operator statuses map to the legacy "verified" confidence | Pass | 1.355565 |
| U094 | a manually curated rate is priced but not reported as verified | Pass | 0.808379 |
| U095 | needs_review and expired rates are never priced | Pass | 0.399192 |
| U096 | the Suria KLCC discrepancy is recorded, not resolved by guessing | Pass | 0.21212 |
| U097 | rate selection prefers a priceable rate over one flagged for review | Pass | 0.351991 |
| U098 | public holidays are recognised only from configuration and never fall back to weekday rates | Pass | 4.484516 |
| U099 | time-of-day windows select the matching tariff and refuse stays that cross the boundary | Pass | 0.702721 |
| U100 | money is shown in ringgit with two decimals when fractional | Pass | 0.409628 |
| U101 | confirmed statuses require evidence | Pass | 1.492712 |
| U102 | a legacy confidenceStatus alone never produces a confirmed provenance | Pass | 0.255075 |
| U103 | rate validation rejects bad dates, times and incomplete rate types | Pass | 0.41076 |
| U104 | tariff steps are validated with the same structure the calculator enforces | Pass | 0.922902 |
| U105 | step-only tariffs are summarised from their steps instead of "Rate unavailable" | Pass | 0.240412 |
| U106 | rate bundles and affordability expose and respect review status | Pass | 0.226432 |

#### [reliability.test.js](../backend/src/services/reliability.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U107 | KLCC standard car schedule handles Saturday noon, PH, rounding and overnight cap | Pass | 21.44904 |
| U108 | arrival and zone govern grace, validity and midnight windows | Pass | 5.797667 |
| U109 | confidence, missing price, MCDM and midnight history | Pass | 1.15357 |
| U110 | all baselines evaluate the same independent choice | Pass | 1.520233 |
| U111 | Google shares in-flight work, retries once, and discards completed results | Pass | 152.870353 |

#### [securityAndTrips.test.js](../backend/src/services/securityAndTrips.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U112 | password reset tokens are random, hashed with sha256, and single-use/expiring | Pass | 2.140649 |
| U113 | rate limiter allows requests up to max and returns 429 afterwards | Pass | 0.621498 |
| U114 | trip state transitions enforce valid lifecycle | Pass | 0.196176 |

#### [situation.test.js](../backend/src/services/situation.test.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| U115 | situation labels stay out of PDI and stay readable | Pass | 0.798695 |
| U116 | groups the newest notes per car park | Pass | 0.249096 |

### 6.2 Database and API tests

#### [auth.itest.js](../backend/integration/auth.itest.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| I001 | 1. Without SMTP configuration the request is answered honestly and no usable token is created | Pass | 1195.270003 |
| I002 | 2. Known and unknown addresses get an identical response; only the known one receives an email | Pass | 26.369237 |
| I003 | 3. The emailed link carries the token in the URL fragment; only its SHA-256 hash is stored and it is never logged or returned | Pass | 7.739117 |
| I004 | 4. An SMTP failure keeps the generic response, logs only an error code, and voids the undelivered token | Pass | 7.701218 |
| I005 | 5. Resetting with the emailed token works once and revokes every existing session | Pass | 1192.562644 |
| I006 | 6. Changing the password signs out other devices and returns a working token for this one | Pass | 364.468633 |
| I007 | 7. A wrong current password is rejected with 400 and does not end the session | Pass | 672.045156 |
| I008 | 8. Sign out on all devices revokes every token for the account | Pass | 780.190904 |
| I009 | 9. Tokens issued before session versions existed (no sv claim) stay valid until the first revocation | Pass | 7.296418 |
| I010 | 10. Role comes from the database: a demoted administrator loses admin access with the same token | Pass | 37.546691 |
| I011 | 11. A deleted account and a forged signature are both rejected; a revoked token on a public route is treated as anonymous | Pass | 24.536703 |
| I012 | 12. Mail configuration is validated: https is required in production and credentials must come as a pair | Pass | 0.938175 |

#### [db.itest.js](../backend/integration/db.itest.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| I013 | Popular Parking (DB): real-only by default; synthetic seed rows and repeated single-user actions do not rank | Pass | 880.336755 |
| I014 | Popular Parking (HTTP): ?source=synthetic is ignored without DEMO_MODE and labelled when DEMO_MODE=true | Pass | 108.912299 |
| I015 | PDI (DB): production bootstrap seeds no synthetic rows; relabelling touches only seeder-fingerprint rows | Pass | 7.241846 |
| I016 | PDI (DB): recent synthetic interactions and synthetic trips never affect production PDI; DEMO_MODE includes and labels them | Pass | 80.96404 |
| I017 | PDI (HTTP): a car park without real activity reports insufficient data instead of a low score | Pass | 34.27368 |
| I018 | Trips: 6 simultaneous creations by one user for the same mall create exactly one active trip | Pass | 57.75007 |
| I019 | Trips: non-Boolean replacement never cancels the active trip | Pass | 13.660387 |
| I020 | Trips: simultaneous creations by one user for different malls (no replace) -&gt; one 201, others 409 | Pass | 14.411322 |
| I021 | Trips: simultaneous creations by different users do not block or overwrite each other | Pass | 16.150637 |
| I022 | Trips: concurrent replace=true requests leave exactly one active trip and cancel the rest | Pass | 22.307762 |
| I023 | Trips: a failure after cancelling the old trip rolls back, so the user keeps the previous active trip | Pass | 13.858853 |
| I024 | Trips: repeated concurrent arrival is idempotent (one ARRIVED transition, one arrival log) | Pass | 30.635767 |
| I025 | Trips: repeated concurrent cancellation is idempotent (one CANCELLED transition, one cancel log) | Pass | 10.596379 |
| I026 | Trips: invalid state transitions are rejected and another user cannot touch the trip | Pass | 20.201263 |
| I027 | Privacy: favourites, trip history and personalisation are isolated per user | Pass | 121.831966 |
| I028 | Authorisation: admin endpoints require an admin token on the server | Pass | 34.690786 |
| I029 | Password reset: generic response for known/unknown email; without SMTP no undeliverable token is created | Pass | 4.800852 |
| I030 | Password reset: invalid, expired, valid, reused and concurrent tokens; brute force hits 429 | Pass | 1173.568691 |
| I031 | Compare (HTTP): duration cost uses the structured stepped tariff end-to-end; missing rates stay unavailable | Pass | 20.180295 |
| I032 | Rates: KLCC uses the official standard schedule and keeps curated estimates distinct | Pass | 9.058197 |
| I033 | Rates (DB): upgrade reclassifies legacy labels once; re-bootstrap is insert-only and preserves admin edits | Pass | 127.001915 |
| I034 | Rates (HTTP): admin rate workflow validates evidence, steps and downgrades; coverage is measured | Pass | 40.955742 |
| I035 | Concurrent monitor runs deduplicate trip alerts, stop after cancellation and expire stale plans | Pass | 44.673861 |

#### [openapi.itest.js](../backend/integration/openapi.itest.js)

| ID | Test | Result | ms |
|---|---|---|---:|
| I036 | system, auth and error responses match the documented schemas | Pass | 2704.252869 |
| I037 | mall, compare and popularity responses document PDI, cost basis and distinct users | Pass | 209.316029 |
| I038 | parking-rate public and admin responses match, including provenance and coverage | Pass | 68.301778 |
| I039 | trip, saved and notification responses match | Pass | 108.494477 |
| I040 | admin responses match | Pass | 119.370569 |
| I041 | every documented operation except the Google-backed ones was exercised | Pass | 0.408364 |

### 6.3 [Browser checks](../e2e/browser.e2e.mjs)

#### Desktop

| ID | Area | Check | Outcome | Recorded detail |
|---|---|---|---|---|
| B001 | map | Google map loads | Observed | map error shown: Google Maps is not configured. |
| B002 | map | catalogue fallback | Pass | Assertion passed |
| B003 | map | nearby parking list populated | Pass | 3 entries shown; message: Showing nearby Parkwise catalogue results. |
| B004 | map | pin marker rendered for searched place | Pass | title-matched marker elements: 1; marker images: 0 |
| B005 | see-more | nearby list See more / Show less | Observed | not shown — 3 or fewer nearby results |
| B006 | map | nearby detail popup shows rate, PDI, distance, ETA, actions and no second map | Pass | × Suria KLCC Parking Kuala Lumpur City Centre, Jalan Ampang Rate: Mon–Sat before noon: RM5 first hour, RM5 second, then RM4/hour. Mon–Fri 5pm–5am max RM18. Sat after noon / Sun / PH: RM5 first 3 hours, then RM5/RM4. Source: Suria KLCC parking page Distance: Straight-line 0 km ETA: Driving ETA unavai |
| B007 | map | nearby popup closes | Pass | Assertion passed |
| B008 | preferences | preferences modal saves via PATCH /auth/profile and updates summary | Pass | PREFERENCES Your Parking Preferences Manage Preferences MAX PARKING COST RM 15.00 MAX TRAVEL DISTANCE Not set CROWDING PREFERENCE No preference USUAL CAR PARK Not set |
| B009 | recommendations | Your Favourites section visible on dashboard | Pass | SAVED BY YOU Your Favourites Quick access to the car parks you have saved. You haven't saved any car parks yet. Explore nearby parking and a |
| B010 | see-more | directory Show all / Show fewer | Pass | "Show all 23 car parks" 3→23; "Show fewer car parks" →3 |
| B011 | see-more | card View more / View less | Pass | aria-expanded true→false, label "View less", extra panel shown |
| B012 | states | empty search result | Pass | No car parks match “zzqx no such mall”. Try KLCC, Pavilion, Mid Valley, or Pyramid. |
| B013 | compare | one car park: Compare is disabled | Pass | Compare (1/3); button disabled=true |
| B014 | compare | two car parks: two columns | Pass | Sunway Pyramid Indoor Parking: RM3; Sunway Pyramid Outdoor Parking: RM3 |
| B015 | focus | compare modal moves focus into the dialog on open | Pass | focused: Close comparison |
| B016 | focus | Tab stays inside the compare modal | Pass | 25 Tab presses stayed inside |
| B017 | focus | Escape closes the compare modal | Pass | Assertion passed |
| B018 | focus | focus returns to the Compare trigger after closing | Pass | focused after close: Compare |
| B019 | compare | three car parks: three columns | Pass | Sunway Pyramid Indoor Parking: RM3; Sunway Pyramid Outdoor Parking: RM3; Sunway Lagoon Parking: Not available |
| B020 | compare | UI costs equal API costs for 2 h | Pass | all match |
| B021 | compare | changing stay to 6 hrs re-prices every column | Pass | Sunway Pyramid Indoor Parking: RM7 (label 6h, API RM7); Sunway Pyramid Outdoor Parking: RM7 (label 6h, API RM7); Sunway Lagoon Parking: Not available (label 6h, API Not available) |
| B022 | compare | reopening keeps the selected stay and its costs consistent | Pass | select=360; Sunway Pyramid Indoor Parking: RM7 (label 6h, API@6h RM7); Sunway Pyramid Outdoor Parking: RM7 (label 6h, API@6h RM7); Sunway Lagoon Parking: Not available (label 6h, API@6h Not available) |
| B023 | compare | a fourth car park is refused | Pass | Compare (3/3); notice: You can compare up to 3 car parks. |
| B024 | compare | remove from compare inside the modal (tray hidden while open) | Pass | trayHidden=true; 3→2→1; after close: Compare (1/3) disabled=true |
| B025 | states | comparison error state | Pass | Cannot reach the server. |
| B026 | focus | User Guide opens from the keyboard and focuses its close button | Pass | focused: Close user guide |
| B027 | focus | Tab stays inside the User Guide modal | Pass | 25 Tab presses stayed inside |
| B028 | focus | Escape closes the User Guide | Pass | Assertion passed |
| B029 | focus | focus returns to the User Guide trigger | Pass | focused after close: User Guide |
| B030 | keyboard | first 14 Tab stops reach interactive controls | Pass | Parkwise → Explore → Nearby Parking → Popular Parking → Your Favourites → Trips → Alerts → Notifications → User Guide → ED, account menu for E2E driver → mall-search → Search → Suria KLCC → Pavilion |
| B031 | keyboard | every Tab stop shows a visible focus indicator | Pass | outline: 14 |
| B032 | keyboard | Enter expands a card | Pass | Assertion passed |
| B033 | keyboard | Enter opens the mall detail dialog with focus inside it | Pass | focused on open: Close details |
| B034 | keyboard | Escape closes the mall detail dialog | Pass | Assertion passed |
| B035 | keyboard | focus returns to "View Details" after closing | Pass | focused after close: View Details |
| B036 | focus | trip-conflict dialog takes focus when it opens over mall details | Pass | focused: Close |
| B037 | focus | Tab stays inside the topmost (trip-conflict) dialog | Pass | 12 Tab presses stayed inside |
| B038 | focus | Escape closes only the topmost dialog | Pass | conflict closed=true; mall details still open=true |
| B039 | focus | focus returns to "Plan this trip" in mall details | Pass | focused after close: Plan this trip |
| B040 | popular | Popular Parking section | Observed | section hidden (no eligible real-activity malls) |
| B041 | states | loading state while the API is slow | Pass | visible: Updating crowding-risk estimates |
| B042 | states | no placeholder crowding scores while loading | Pass | 0 mall cards rendered before the API answered |
| B043 | location | Use my location (permission granted) | Pass | Using your current location.; 3 nearby entries (Sunway Pyramid coordinates) |
| B044 | location | Use my location (permission denied) | Pass | Location permission denied. Search a place instead.; nearby entries 0 |
| B045 | focus | sign-in dialog moves focus inside on open | Pass | focused: Close sign in |
| B046 | focus | Tab stays inside the sign-in dialog | Pass | 15 Tab presses stayed inside |
| B047 | focus | Escape closes the sign-in dialog and focus returns to "Sign in" | Pass | closed=true; focused after close: Sign in |
| B048 | states | error state when the backend is unreachable | Pass | Cannot reach the server. &#124; Search a place such as Suria KLCC, or click a mall icon on the map. Nearby parking options will appear here. &#124; You haven't saved any car parks yet. Explore nearby parking and add your preferred locations. &#124; Cannot reach the server. Crowding risk is not shown rather than guessed — try again shortly. |
| B049 | states | no fabricated crowding scores or recommendation when offline | Pass | 0 mall cards; recommendation headline: "Find a quieter parking option." |
| B050 | layout | no horizontal overflow | Pass | scrollWidth 1440 vs viewport 1440 |
| B051 | layout | directory and map sections captured | Observed | Screenshots captured during the local run |
| B052 | layout | comparison modal fits the viewport | Pass | panel 190–1250px of 1440px; columns side by side |
| B053 | layout | User Guide reachable and fits the viewport | Pass | panel 430–1010px of 1440px |

#### Tablet

| ID | Area | Check | Outcome | Recorded detail |
|---|---|---|---|---|
| B054 | layout | no horizontal overflow | Pass | scrollWidth 820 vs viewport 820 |
| B055 | layout | directory and map sections captured | Observed | Screenshots captured during the local run |
| B056 | layout | comparison modal fits the viewport | Pass | panel 24–796px of 820px; columns side by side |
| B057 | layout | User Guide reachable and fits the viewport | Pass | panel 120–700px of 820px |

#### Mobile

| ID | Area | Check | Outcome | Recorded detail |
|---|---|---|---|---|
| B058 | layout | no horizontal overflow | Pass | scrollWidth 390 vs viewport 390 |
| B059 | layout | directory and map sections captured | Observed | Screenshots captured during the local run |
| B060 | layout | comparison modal fits the viewport | Pass | panel 24–366px of 390px; columns stacked |
| B061 | layout | User Guide reachable and fits the viewport | Pass | panel 24–366px of 390px |

#### Small-Phone

| ID | Area | Check | Outcome | Recorded detail |
|---|---|---|---|---|
| B062 | layout | no horizontal overflow | Pass | scrollWidth 320 vs viewport 320 |
| B063 | layout | directory and map sections captured | Observed | Screenshots captured during the local run |
| B064 | layout | comparison modal fits the viewport | Pass | panel 24–296px of 320px; columns stacked |
| B065 | layout | User Guide reachable and fits the viewport | Pass | panel 24–296px of 320px |
