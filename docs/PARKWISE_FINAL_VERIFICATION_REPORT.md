# Parkwise — Final Verification Report

Revised 2026-12-02. This revision replaces the earlier version of this file. Every status below is backed by a command that was run, a file in `docs/evidence/`, or a named test; where no such evidence exists the status says so.

## 0. Status vocabulary

| Status | Meaning in this report |
|---|---|
| `VERIFIED` | Implemented and exercised by an automated test, a browser run, or a live call whose output is recorded here. Scope limits are stated next to the claim. |
| `IMPLEMENTED_NOT_VERIFIED` | Code exists but was not exercised at the level the requirement needs (for example, never run in a browser). |
| `PARTIAL` | Some of the requirement works and is tested; a named part does not. |
| `MISSING` | Not done, and nothing outside the project prevents doing it. |
| `BLOCKED_EXTERNAL` | Needs something the project cannot provide by itself (SMTP credentials, operator ground-truth data, human participants). |
| `NOT_APPLICABLE` | Deliberately out of scope by a project rule. |

A passing unit test proves the function behaves as specified on its inputs. It does not prove real-world accuracy, and it does not prove the browser UI uses the function correctly — two defects in Section 3 were exactly that gap.

## 1. Executive summary

Parkwise is not "fully verified". The accurate position on 2026-12-02 is:

- **Implemented and tested.** The PDI calculation, Popular Parking source separation, trip concurrency, password-reset token handling on the server, structured-rate cost estimation, comparison (1, 2 and 3 car parks), the map / nearby popup / "Use my location" flow, See More / Show Less, loading / empty / error states, keyboard and dialog focus behaviour, and fresh-install / upgrade migrations. Evidence: 83/83 unit tests, 15/15 database integration tests (run 3 times), 54/54 browser checks in headless Chrome at desktop, tablet and mobile widths (run twice), a migration verification run, and live Google API calls.
- **Awaiting browser verification.** The admin console UI. Its API (authorisation, 1 h / 2 h KPIs, real/synthetic filter) is tested; the screens were not opened in a browser.
- **Partial.** Password reset (no way to deliver the token to a user — no SMTP and no admin-assisted reset), parking-rate coverage and provenance quality (9 of 23 car parks have structured rates; one source with no URL; one known inconsistent rate), the historical SQL migration files (five of twelve fail on a fresh database; only the runtime bootstrap path is verified), and accessibility beyond keyboard/focus.
- **Blocked by external configuration or resources.** SMTP delivery for password reset, empirical PDI validation against real occupancy (needs operator data), and a human usability study (needs participants).
- **Not evaluated with real-world data.** Forecast accuracy and recommendation quality. The forecast "evaluation" runs on a 20-point deterministic synthetic fixture in which a simple seasonal average beats the Parkwise forecast (MAE 0 vs 10.27). The live database holds only 44 signed-in interactions, too few for a real evaluation. No recommendation relevance labels exist, so no recommendation-quality claim is made.

Verification also found and fixed ten defects that the earlier report had marked as verified or had not noticed (Section 3). The most serious: duration-based parking cost never worked in the real comparison screen, five of ten stored tariffs were priced wrongly, and the directory showed invented crowding scores while loading or offline.

## 2. Version and environment inspected

- Git commit `ea5191d` (2026-12-02) plus the uncommitted working tree listed in Section 18. Nothing has been committed by this verification.
- MySQL 8.4.5 at `127.0.0.1:3306`; Node.js 22 (ESM); Google Chrome 158 headless via `playwright-core`.
- **Databases.** Tests never touched the live `smart_parking` database except for read-only queries. Integration tests use a disposable `parkwise_itest` (dropped afterwards). Migration checks use `parkwise_verify_*`. Browser tests ran against `parkwise_e2e`, a `mysqldump` clone of `smart_parking`. The backend reads `TEST_DB_NAME` to select these databases.
- **Live `smart_parking` has not yet been upgraded.** It still lacks `password_reset_tokens` and the `data_source` columns, because the backend has not been restarted against it since those changes. The upgrade was verified on a dump copy (Section 12). Take a backup before the first restart.

## 3. Corrections to the previous report and defects fixed during verification

### 3.1 Claims in the previous report that were wrong

| Previous claim | What was actually true |
|---|---|
| "61/61 tests" verifying hybrid personalisation | Several Phase 5 tests passed `demandScore`, `distanceKm` and `coldStart`, which `computeDecisionScore()` ignores, so they passed by coincidence. They were replaced with `rankMalls()`-based tests (Section 8). |
| C2 comparison + duration cost `VERIFIED` | The `/compare` route read `structuredRate.primary`, a field that is never set, so **every duration estimate in the real app returned "No structured rate available"**. Unit tests only exercised `estimateParkingCost()` in isolation. |
| Duration cost verified on 59/60/61/600 minutes | True only for that fixture. The five stored progressive tariffs were priced as "first hour + subsequent hours" and their step rules were ignored (for example 1 Utama, 4 h: RM10 instead of RM4). |
| D2–D3 migrations `VERIFIED` | No migration test existed. When one was written, five historical SQL files failed on a fresh `001` and `012` used MariaDB-only syntax (Section 12). |
| C10 User Guide "focus-in and focus-restore" | Focus-in and restore worked, but Tab escaped the dialog. The compare modal had no focus handling at all, and the mall-details dialog did not close on Escape. |
| C11 live Routes ETA `BLOCKED_EXTERNAL` | The configured `GOOGLE_MAPS_API_KEY` works for Routes. A live call returned a traffic-aware ETA (Section 15). |
| D4 browser E2E `BLOCKED_EXTERNAL` | Nothing external blocked it. It has now been run (Section 14). |
| "Accessibility controls verified in code" | Source attributes do not prove behaviour. The browser run found five focus failures (Section 14). |
| Forecast results presented without comment on the baselines | The seasonal-average baseline is perfect on the fixture and beats Parkwise. Section 9 now says this plainly. |
| Viva: `node backend/scripts/run-evaluation-report.js` after `cd backend` | That path does not exist from inside `backend/`. Corrected in Section 20. |

### 3.2 Defects found and fixed in this revision

| # | Defect | Found by | Fix | Regression evidence |
|---|---|---|---|---|
| 1 | Comparison never priced a stay (`structuredRate.primary` undefined) | Source inspection | `routes/malls.js` uses the rate bundle's own rates | Integration test 15; browser "UI costs equal API costs" |
| 2 | Stepped tariffs ignored (5 of 10 stored rates mispriced) | Querying the stored rates against `estimateParkingCost()` | `costFromSteps()` in `parkingRates.js` | 4 new unit tests; integration test 15 (1 Utama 5 h = RM6, 90 min = RM4) |
| 3 | Weekday-only rate applied on weekends | Source inspection | `dayTypeFor()` (Asia/Kuala_Lumpur) and `selectRateForDay()` | Unit test "never applies a weekday-only rate on a weekend" |
| 4 | Rate label showed `Verified Sun Nov 01 2026 00:00:00 GMT+0800 (Malaysia Time)`; validity dates compared as `"Sun Nov 01" > "2026-12-02"` | Browser screenshot | `dateOnly()` normalises DATE columns; label now `Verified 2026-11-01` | 2 new unit tests |
| 5 | Money shown as `RM6.5` | Live API | Two decimals when not a whole number | Live `/compare` output `RM6.50` |
| 6 | Reopening the comparison after choosing "6 hrs" showed "(6h)" with 2-hour prices (RM3 instead of RM7) | Browser E2E (first run failed) | Tray button no longer passes the click event as the duration | Browser check "reopening keeps the selected stay…" |
| 7 | Dialog focus: no trap (compare, User Guide), no focus-in or restore (compare), no Escape (mall details, sign-in, trip conflict) | Browser E2E | Shared `ModalFrame` in `driverExtras.tsx` used by all five dialogs; only the topmost of stacked dialogs handles keys | 17 browser focus/keyboard checks |
| 8 | Compare tray (`z-index: 40`) drawn over modals (`z-index: 10`); on mobile it hid a third of the comparison | Browser screenshot | Tray `z-index: 9` | `mobile-04-compare.png` before/after |
| 9 | Directory showed 9 hard-coded "sample" car parks with **invented crowding scores** while loading and when the API failed, and used them for the "better choice" headline | Browser E2E error-state run | Sample data removed; explicit "Crowding risk is not shown rather than guessed" error | Browser checks "no placeholder crowding scores while loading" and "no fabricated crowding scores or recommendation when offline" |
| 10 | Popular Parking: one user doing several different actions could list a car park alone, which also exposes that person's activity | Source review against requirement 3 | Minimum of 2 distinct users per listed car park (`POPULARITY_MIN_DISTINCT_USERS`) | New unit test; integration test 1 extended |

Fixed earlier in this session and still in place: the `|| 50` bug that turned a genuine distance or affordability score of 0 into 50; `012_data_source_separation.sql` rewritten for MySQL; the index `idx_interaction_user_time` added to the bootstrap so upgraded databases match fresh ones; and Popular Parking synthetic/real separation.

## 4. Requirement traceability matrix

| ID | Requirement | Status | Evidence | Remaining action |
|---|---|---|---|---|
| C1a | Structured rate model and provenance fields; staleness and URL validation | `VERIFIED` | `parkingRates.test.js`, `phase3.test.js`; schema in `evidence/migration-verification.json` | — |
| C1b | Rate coverage and provenance quality | `PARTIAL` | Section 11: 9 of 23 car parks structured; 1 manual source with no URL; Suria KLCC structured rate contradicts its own source text | Add sources with URLs/documents; correct Suria KLCC; cover the 14 legacy-only car parks |
| C1c | Scraping parking.com.my | `NOT_APPLICABLE` | Excluded by project rule; no scraper exists | — |
| C2a | Comparison: 1 (disabled), 2, 3, refuse a 4th, remove, error state | `VERIFIED` | Browser checks (Section 14); integration test 15 | — |
| C2b | Duration-based cost estimate in the comparison | `VERIFIED` (computation) | Unit tests for hourly, stepped, cap, missing and ambiguous steps; integration test 15; browser UI = API at 2 h and 6 h | Public holidays and time-of-day tariffs not modelled (Section 11) |
| C3a | Recommendation scoring and functional ranking behaviour | `VERIFIED` (functional only) | `phase5.integration.test.js`; integration test 11 (cold start) | — |
| C3b | Recommendation quality evaluation | `MISSING` | No relevance labels or user study exist; no accuracy claim is made | Collect labelled outcomes or run a study |
| C4a | Nearby parking list, map pin marker, detail popup | `VERIFIED` | Browser checks with live Google Maps/Places (desktop) | — |
| C4b | "Use my location" — permission granted and denied | `VERIFIED` | Browser checks with emulated Sunway Pyramid coordinates and a denied permission | Real-device GPS not tested |
| C5a | Popular Parking: real-only in production, synthetic excluded, demo labelled, dedup, ≥2 distinct users | `VERIFIED` | `pdiAndPopularity.test.js`; integration tests 1–2 | — |
| C5b | Favourites / For You isolation between users | `VERIFIED` (API) | Integration test 11 | — |
| C6 | Suggested visiting time | `VERIFIED` (functional) | `parkingRates.test.js`, `phase5.integration.test.js`; browser shows "Not enough data to recommend a time" when history is thin | Accuracy not evaluated (see D2b) |
| C7a | PDI implementation as specified in Section 6 | `VERIFIED` | `pdiAndPopularity.test.js` (13 tests), `demand.test.js`, `phase2.test.js` | — |
| C7b | PDI empirical validation against real occupancy | `BLOCKED_EXTERNAL` | No occupancy ground truth (sensors or operator counts) is available | Obtain operator occupancy data |
| C8 | Events (internal dataset, cautious wording) | `VERIFIED` (backend) | `admin.test.js`; alert cards seen in the browser snapshot | No dedicated browser check |
| C9 | See More / Show Less | `VERIFIED` | Browser: nearby list 3→13→3, directory 3→23→3, card View more/less with `aria-expanded` | — |
| C10 | User Guide modal and focus behaviour | `VERIFIED` | Browser: keyboard open, focus on close button, Tab trapped, Escape, focus restored | — |
| C11a | Route ETA service (validation, cache, timeout, straight-line fallback) | `VERIFIED` | `phase2.test.js` | — |
| C11b | Live Google Routes ETA | `VERIFIED` | `evidence/external-api-status.json`: HTTP 200, `method: google_routes`, "About 25 min drive (traffic-aware)"; browser popup ETA | Key restriction, quota and billing were not inspected (Google Cloud console) |
| C12a | Admin API: authorisation, 1 h / 2 h KPIs, real/synthetic filter | `VERIFIED` | `admin.test.js`; integration test 12 (401 / 403 / 200) | — |
| C12b | Admin console screens | `IMPLEMENTED_NOT_VERIFIED` | Not opened in the browser run | Add admin journeys to `e2e/browser.e2e.mjs` |
| D1a | Trip transactions and concurrency | `VERIFIED` | Integration tests 3–10 (Section 10) | — |
| D1b | Password-reset token lifecycle on the server | `VERIFIED` | Integration tests 13–14 | — |
| D1c | Password reset usable end-to-end by a driver | `PARTIAL` | No delivery channel: no SMTP, no admin-assisted reset | Configure SMTP (`BLOCKED_EXTERNAL` until credentials exist) or build an admin-assisted reset |
| D1d | CORS allow-list, rate limits, security headers | `VERIFIED` | `securityAndTrips.test.js`; manual browser session: calls from the non-allow-listed `http://127.0.0.1:5173` failed | — |
| D2a | Forecast pipeline (chronological split, baselines, metrics) | `VERIFIED` (pipeline) | `evaluation.js`, `phase2.test.js`, `run-evaluation-report.js` | — |
| D2b | Real-world forecast evaluation | `MISSING` | Only a synthetic fixture exists; 44 real signed-in interactions in the live database | Collect several weeks of real data, then evaluate |
| D2c | PDI sensitivity analysis | `VERIFIED` (computed) | `run-evaluation-report.js` | Baseline 79 sits next to the 80 threshold, so "level changed" is true for every factor (Section 6) |
| D3a | Historical SQL migration files 001–012 applied in order | `PARTIAL` | 002, 006, 007, 008 and 009 fail on a fresh 001 (Section 12) | Consolidate or make idempotent |
| D3b | Migration verification: fresh install, upgrade, idempotency, FKs, indexes, uniques, data preservation | `VERIFIED` (bootstrap path) | `evidence/migration-verification.json` | Live `smart_parking` not yet upgraded; stale ERD |
| D4 | Browser end-to-end tests | `VERIFIED` (scope in Section 14) | `evidence/browser/browser-e2e-results.json`: 54 pass, 0 fail | Firefox, Safari and real devices not tested; admin UI not covered |
| D5 | Human usability study | `BLOCKED_EXTERNAL` | No participants | Recruit participants |
| D6 | OpenAPI documentation matches responses | `IMPLEMENTED_NOT_VERIFIED` | `docs/api/openapi.yaml` exists; not validated against live responses | Validate the spec, add `popularity.distinctUsers` and `estimatedCost.basis` |
| D7a | Keyboard navigation and dialog focus | `VERIFIED` | 17 browser checks across five dialogs | — |
| D7b | Screen-reader, contrast and zoom accessibility | `MISSING` | No audit performed | Run an axe/Lighthouse audit plus a VoiceOver pass |

## 5. Popular Parking

**Production rule.** `GET /api/malls/popular` always uses `data_source = 'real'`. `resolvePopularSource()` accepts `?source=synthetic|all` only when `DEMO_MODE=true`. In that case the response carries `isDemo: true` and the label "Popular Parking (includes demo data)", and the UI shows "Demo mode: includes synthetic demonstration activity, not only real drivers."

**What counts.** Signals are view, search, navigation, planning/arrival (trips) and favourite over the last 30 days. Each user is counted once per (car park, signal group). Real anonymous rows cannot be de-duplicated and are skipped; synthetic anonymous rows count as one pseudo-user each, in demo mode only.

**Ranking.**

| | Viewers | Searchers | Navigators | Trips | Favourites |
|---|---|---|---|---|---|
| Rank weight | 1 | 1.5 | 3 | 4 | 2.5 |
| Eligibility weight | 1 | 1 | 2 | 3 | 2 |

A car park is listed only if its eligibility is at least 2 **and** at least 2 distinct users contributed.

**Evidence.**

| Case | Test | Result |
|---|---|---|
| Real-only | unit "real-only"; integration 1 | Only the car park with 2 real users is listed; synthetic seed rows (>1,000 in the test database) are ignored |
| Repeated actions | unit "20 repeated views"; integration 1 | 20 views by one user = 1 viewer, not listed |
| One user, every action type | new unit test; integration 1 | Eligibility 9 but 1 distinct user, so not listed; adding a second user lists it |
| Synthetic-only and combined | unit "synthetic-only and combined" | Synthetic → [30]; combined → [10, 30] |
| HTTP without demo mode | integration 2 | `?source=synthetic` is ignored: `dataSource: real`, `isDemo: false` |
| HTTP in demo mode | integration 2 | `dataSource: synthetic`, `isDemo: true`, label mentions demo |
| Browser | E2E (observed) | Section reads "Aggregate signed-in activity over 30 days — not your personal favourites"; on the clone it listed Sunway Pyramid Indoor Parking |

## 6. PDI specification (as implemented in `backend/src/services/demand.js`)

PDI is a behaviour-derived **crowding-risk estimate**. It is not occupancy and not a vacant-bay count.

| Element | Value |
|---|---|
| Window | Last 1 hour (`PDI_WINDOW_HOURS = 1`) |
| Signal weights | search 2, view 3, navigation 7, favourite 1 |
| Time decay (step) | age ≤ 20 min → 1.0; ≤ 40 → 0.55; ≤ 60 → 0.25; > 60 → 0 |
| De-duplication key | `${mallId}\|${signal}\|u:${userId}`, keeping the freshest (highest) decay weight. Anonymous events are keyed `anon:${eventId}`, so each counts separately (a known limitation, tested) |
| Interest score | Σ weight × decay over de-duplicated keys |
| Trip status mapping | PLANNING or NAVIGATING → inbound; ARRIVED within 2 h (`DWELL_HOURS`) → occupying; CANCELLED within 1 h → cancelled; older ARRIVED/CANCELLED → ignored |
| Trip pressure | 8 × inbound + 5 × occupying − 4 × cancelled |
| Normalisation | `score = clamp(0, 100, round(interest + tripPressure))`; cancelled-only pressure never yields a positive score |
| Thresholds | 0–24 low, 25–59 moderate, 60–79 high, 80–100 very high |
| Confidence | high if unique users ≥ 15 or de-duplicated events ≥ 40; medium if ≥ 5 or ≥ 12; otherwise low. This measures data sufficiency, not prediction accuracy |
| Data source | The 1-hour PDI query does not filter `data_source`. Synthetic rows are dated more than 2 days ago, so in practice they fall outside the window |

Tests (`pdiAndPopularity.test.js`) cover multiple car parks and signals, repeated actions by one user, anonymous events, decay boundaries at 20 / 20.01 / 40 / 40.01 / 60 / 60.01 minutes, all trip statuses (proxy = 2×8 + 5 − 4 = 17), clamping, thresholds and confidence.

**Sensitivity** (±25% on each weight, from `run-evaluation-report.js`). Maximum score change: navigation ±11, inbound ±4, views ±3, searches ±2, favourites / occupying / cancelled ±1. The baseline score of 79 is one point below the very-high threshold, so every factor flips the level — the "level changed" flags reflect where the baseline sits, not how influential each weight is.

**Empirical validation:** `BLOCKED_EXTERNAL`. Without occupancy ground truth, nothing here shows that PDI tracks how full a car park actually is.

## 7. Forecast pipeline vs forecast evaluation

**Pipeline (`VERIFIED`).** `forecastFromHistory()` averages the same weekday and the two neighbouring hours over 28 days of history. It blends 0.6 × historical + 0.4 × current, and falls back to the current value (`method: fallback_current`, confidence low) when fewer than 2 sample days exist. `evaluateForecastChronological()` uses a strict 70/30 chronological split and compares against persistence and seasonal-average baselines.

**Evaluation (`MISSING` for real-world data).** The only dataset is the fixture in `run-evaluation-report.js`: 4 fixed values (18, 44, 74, 62) repeated weekly for 5 weeks with no noise — 20 points, 14 train and 6 test.

| Model | MAE | RMSE | Category accuracy | High-risk F1 |
|---|---|---|---|---|
| Parkwise blended | 10.27 | 11.20 | 0.83 | 1.00 |
| Persistence | 25.67 | 27.99 | 0.33 | 0.57 |
| Seasonal average | 0.00 | 0.00 | 1.00 | 1.00 |

Because the fixture repeats exactly, a seasonal average reproduces it by construction, and **it beats the Parkwise forecast**. These numbers show that the evaluation code runs and computes metrics correctly. They are not evidence that Parkwise forecasts well.

Additional limitations: the 28-day history query includes synthetic rows, and weekday/hour buckets use the server's local time zone.

## 8. Recommendation scoring

`decisionScoreBreakdown()` returns each input (0–100), its weight, its contribution (input × weight, rounded to 2 decimals) and the total (rounded sum of the unrounded products). Each `/api/malls/for-you` item now includes `scoreBreakdown`.

| Factor | Personalised weight | Cold-start weight | Input |
|---|---|---|---|
| quiet | 0.28 | 0.55 | 100 − forecast PDI |
| preference | 0.22 | 0 | Saved / usual / behaviour affinity |
| intent | 0.16 | 0.15 | Search intent match |
| trip | 0.12 | 0 | Matches the active trip |
| distance | 0.10 | 0.15 | 100 − (km / 8) × 100, floored at 0 |
| affordability | 0.07 | 0.10 | From the structured rate |
| crowdingBoost | 0.05 | 0.05 | `quiet` if the user prefers low crowding, else 50 |

**Missing distance or affordability.** The input stays neutral at 50 with its original weight; weights are not redistributed. A genuine score of 0 (for example a car park 8 km or more away) is kept as 0. The earlier `|| 50` bug turned it into 50.

**Functional tests (`phase5.integration.test.js`, `VERIFIED`).**
- A new user gets cold-start ranking.
- A user with a favourite and a planned trip gets a different first choice from the same candidates.
- PDI is shared across users.
- Identical contexts produce identical rankings.
- Contributions sum to the total (quiet = 19.6, preference = 17.6 in the test case).
- Missing distance is neutral at weight 0.15 in cold start, while a real distance score of 0 lowers the result.
- A three-way functional comparison: non-personalised [1, 2, 3], preference-only [2, 3, 1], and hybrid ranks 3 last and differs from preference-only.

**Quality evaluation (`MISSING`).** These tests show the ranking reacts to inputs as designed. They say nothing about whether recommendations are good for drivers. No accuracy, precision or satisfaction figure is claimed.

## 9. Evaluation script output

`cd backend && node scripts/run-evaluation-report.js` exits 0. It prints the sensitivity table (Section 6), the forecast fixture results (Section 7), and duration-cost boundary checks on its own fixture rate: 59 min RM4, 60 min RM4, 61 min RM6, 600 min RM12 (capped). Full output is in `evidence/test-runs.txt`.

## 10. Trip concurrency

All four trip mutations — `POST /api/trips`, `/:id/navigate`, `/:id/arrive` and `/:id/cancel` — run inside `withUserTripTransaction()`. It opens a transaction and takes `SELECT id FROM users WHERE id = ? FOR UPDATE` before reading or changing trips, so every operation for one user is serialised by the same lock. "One active trip per user" is enforced by this lock, not by a database unique constraint.

Integration results (`npm run test:integration`, 3 consecutive runs, all passing):

| # | Scenario | Exact result asserted |
|---|---|---|
| 3 | 6 simultaneous creations, same user, same car park | Statuses `[200, 200, 200, 200, 200, 201]`; 1 active trip; 1 planning log |
| 4 | Same user, 3 different car parks, no replace | `[201, 409, 409]`; 1 active trip |
| 5 | Two different users at the same moment | Both 201, different trip IDs, each owned by its user |
| 6 | 3 concurrent `replace=true` | All 201; exactly 1 active; 3 cancelled |
| 7 | Failure after cancelling the old trip | Rolled back: the previous PLANNING trip survives; 0 cancel logs |
| 8 | 4 concurrent arrivals | All 200 ARRIVED; exactly 1 arrival log |
| 9 | 4 concurrent cancellations | All 200 CANCELLED; exactly 1 cancel log |
| 10 | Invalid transitions | PLANNING→ARRIVED 400; another user 404; CANCELLED→NAVIGATING 400; ARRIVED→CANCELLED 400 |

In the browser, a second "Plan this trip" correctly opened the "You already have an active trip" dialog (Section 14).

## 11. Parking rates: coverage, provenance and cost estimation

**Coverage (read-only query on live `smart_parking`, 2026-12-02).**
- 23 active car parks (facilities). 9 have at least one active structured rate; 14 have only the legacy free-text description, and the comparison shows "Not available" for their cost.
- 10 structured rates: 9 `verified`, 1 `reported`. All have first-hour, subsequent-hour and vehicle type; 7 have a daily maximum; 5 have stepped tariffs (11 steps in total); none uses time-of-day windows or validity dates.
- All were last verified on 2026-11-01, so none is older than the 90-day review threshold.
- Provenance: a single source, "Parkwise curated operator notes", type `manual`, **with no URL or document**. "Verified" is therefore an editorial label that cannot be traced to a source document.

**Known data defect (not changed, because the true tariff cannot be confirmed here).** Suria KLCC's structured rate is "RM5 first hour, then RM4/hour", which gives RM9 for 2 hours. Its own free-text source says "Mon–Sat before noon: RM5 first hour, RM5 second, then RM4/hour … Sat after noon / Sun / PH: RM5 first 3 hours", which gives RM10, and the real tariff varies by time of day. Until an administrator corrects it, the comparison shows a precise but probably wrong figure for this car park.

**Cost estimation (`estimateParkingCost()`).**
- Billable hours = ⌈minutes / 60⌉.
- Flat, entry and overnight rates use the flat amount.
- Stepped rates use `costFromSteps()`: a bounded first step is a block charge for that period, a one-hour later step is charged once, and an open-ended step is charged per started hour.
- Otherwise: first hour + (hours − 1) × subsequent.
- The daily maximum is applied last.
- The result is unavailable — never assumed free — when: the duration is outside 1–1440 minutes; there is no rate; the rate has expired; the vehicle type or day type doesn't match; the subsequent rate is missing; steps don't start at 0, have gaps, use part-hour boundaries, or a later multi-hour step is ambiguous; or the stay goes past the last bounded step.
- The route picks today's rate by Kuala Lumpur weekday/weekend and refuses a weekday-only rate at the weekend. **Public holidays are not known to the system** and are treated as their weekday.

Checked against the stored tariffs: 1 Utama 1 min / 90 min / 4 h = RM4, 4 h 1 min = RM6, 6 h = RM8; Mid Valley 3 h RM3, 4 h RM4, 5 h RM6.50; Sunway Square 2 h RM2, 15 h capped at RM10. In the browser at 2 h and 6 h, the UI matched the API for Sunway Pyramid Indoor (RM3 / RM7), Outdoor (RM3 / RM7) and Lagoon ("Not available").

## 12. Database migrations

`node scripts/verify-migrations.js` builds throwaway `parkwise_verify_*` databases and writes `docs/evidence/migration-verification.json` (MySQL 8.4.5). It refuses to recreate any database without that prefix.

**SQL files applied in order to a fresh `001_initial.sql` (`PARTIAL`).** 001, 003, 004, 005, 010, 011 and 012 succeed. These fail:
- 002: duplicate key `idx_interaction_user_time`.
- 006: duplicate column `layout_description`.
- 007: duplicate column `usual_mall_id` and duplicate FK `fk_users_usual_mall`.
- 008: duplicate column `status` (×2).
- 009: 6 duplicate foreign keys.

These are historical patches whose changes `001` already contains. In practice the authoritative path is `001_initial.sql` + `database/seed/001_malls.sql` + the runtime bootstrap (`runBootstrap()` in `ensureSchema.js`).

**Fresh install (`VERIFIED`).** The bootstrap was run twice; both runs succeeded with identical counts:
- 23 malls, 23 facilities.
- 12,047 interactions, all `synthetic`.
- 11 events, 1 rate source, 10 rates, 11 rate steps, 0 users.

**Upgrade (`VERIFIED` on a dump of live `smart_parking`).** The bootstrap was run twice; both runs succeeded with identical counts.

| Table | Before | After |
|---|---|---|
| users | 7 | 7 |
| malls | 23 | 23 |
| interaction_logs | 11,963 | 11,963 (44 `real` signed-in, 11,919 `synthetic` anonymous) |
| notifications | 28 | 28 |
| trip_plans | 1 | 1 |
| situation_reports | 1 | 1 |
| parking_rates / steps | 10 / 11 | 10 / 11 |
| mall_events | 141 | 152 (today's events seeded) |

The upgrade added the two `data_source` columns, the `password_reset_tokens` table with its foreign key, and two indexes.

**Integrity.**
- 17 foreign keys; 0 orphans across all 17 relations in both databases.
- Unique constraints present: `users.email`, `saved_malls (user_id, mall_id)`, `password_reset_tokens.token_hash`, `parking_rate_sources.name`, `mall_events (mall_id, title, event_date)`.
- Presence was checked via `information_schema`. No test inserts duplicate rows to prove each constraint is enforced.

**Remaining fresh-vs-upgrade difference.**
- Upgraded databases keep the unused legacy columns `users.reset_token_hash` and `users.reset_token_expires`, plus a redundant automatic index `fk_log_user`.
- `docs/erd/Parkwise_ERD.md` still lists the legacy columns and is therefore stale.

**Backfill caveat.** The bootstrap labels every anonymous interaction older than 2 days as `synthetic`. The driver app requires sign-in, so anonymous rows come from seeding, but this is an assumption about the live data, not a proof.

## 13. Frontend type-check and production build

This section covers build checks only. Browser behaviour is in Section 14.

- `cd frontend && npm run typecheck` (`tsc --noEmit`): exit 0.
- `cd frontend && npm run build`: `index-D26pN44F.js` 265.92 kB (77.36 kB gzip), `index-zPzqqoL5.css` 48.46 kB; built in 409 ms.

## 14. Browser end-to-end results

**Set-up.**
- `e2e/browser.e2e.mjs` (`playwright-core`, the installed Google Chrome 158, headless).
- Frontend on the Vite dev server at `http://localhost:5173`; backend with `TEST_DB_NAME=parkwise_e2e`.
- A test driver account created only in the clone.
- UI costs are compared with the backend's own `/compare` response, not with hand-typed values.
- Viewports: desktop 1440×900, tablet 820×1180, mobile 390×844 (touch, DPR 2).

**Totals.** First run, before the fixes: 35 pass, **7 fail** (`evidence/browser/before-fixes/`). After the fixes, with checks added for the remaining dialogs and location: **54 pass, 0 fail, 5 observed**, identical on two consecutive runs (`evidence/browser/browser-e2e-results.json`).

| Area | Checks (all PASS in the final run) |
|---|---|
| Map and markers | Google Maps rendered with the traffic layer; "Suria KLCC" listed nearby parking; pin marker present; popup shows Rate, Crowding risk / PDI, Distance and ETA ("About 3 min drive (traffic-aware)"); popup closes |
| Use my location | Granted (Sunway Pyramid coordinates): "Using your current location.", 3 entries. Denied: "Location permission denied. Search a place instead.", 0 entries |
| Comparison | 1 selected → Compare disabled; 2 → 2 columns; 3 → 3 columns; UI = API at 2 h and 6 h; reopen keeps 6 h prices; 4th refused with "You can compare up to 3 car parks."; remove in modal → 2 columns |
| See More / Show Less | Nearby 3→13→3; directory 3→23→3; card View more / View less with `aria-expanded` |
| Loading / empty / error | "Updating crowding-risk estimates…" with 0 placeholder cards; "No car parks match “zzqx no such mall”"; comparison error "Cannot reach the server."; backend down → "Cannot reach the server. Crowding risk is not shown rather than guessed", 0 cards, no "better choice" headline |
| Dialog focus | Compare, User Guide, mall details, sign-in and the stacked trip-conflict dialog: focus moves in on open, Tab stays inside, Escape closes (only the topmost one when stacked), focus returns to the trigger |
| Keyboard | First 14 Tab stops all land on interactive controls (header nav → User Guide → notifications → account → search → shortcuts), each with a visible indicator (13 outline; the search box via its `:focus-within` border); Enter expands a card and opens mall details |
| Responsive | No horizontal overflow at 1440, 820 or 390 px; comparison and User Guide fit inside each viewport; comparison columns stack on mobile |

**Observed, not pass/fail.**
- Removing car parks inside an open comparison can leave a single column while the tray's Compare button is disabled.
- Popular Parking content on the clone.
- Screenshot captures of the directory and map at each width.
- The empty-search query is sometimes replaced by a Google place name: in an earlier run, "zzqx no such mall" became "KLGCC Mall" because the nearby-parking search overwrites the text box with Google's best match. This is not fixed.

Screenshots: `docs/evidence/browser/` (24 files), for example:

![Comparison on mobile after the stacking fix](evidence/browser/mobile-04-compare.png)
![Backend unreachable: no invented scores](evidence/browser/desktop-12-backend-unreachable.png)
![Nearby popup with live ETA](evidence/browser/desktop-07-nearby-popup.png)

**Not covered:** Firefox, Safari and real phones; the admin console; screen readers; colour contrast; browser zoom. Each mobile layout check is a single emulated width.

## 15. External API configuration status

Recorded in `docs/evidence/external-api-status.json` (key values are not recorded; no key material appears in `docs/evidence/`).

| Item | Status | Observation (2026-12-02) |
|---|---|---|
| `GOOGLE_MAPS_API_KEY` | Set | Maps JS config 200; map rendered in Chrome |
| Google Places (searchText / searchNearby) | Working | "Mid Valley Megamall" → 13 parking results |
| `GOOGLE_ROUTES_API_KEY` | Not set | Routes falls back to the Maps key |
| Google Routes `computeRoutes` (TRAFFIC_AWARE) | Working | Sunway Pyramid → Suria KLCC: 23.3 km, 27 min static, "About 25 min drive (traffic-aware)", `method: google_routes` |
| Key restriction, quota, billing | Not inspected | The Maps key is necessarily sent to browsers; confirm HTTP-referrer and API restrictions in Google Cloud |
| SMTP (`SMTP_*`) | Not configured | Password reset has no delivery channel (`BLOCKED_EXTERNAL`) |
| `ADMIN_PASSWORD` | Not set | Bootstrap never changes an existing admin's password. On a fresh install without this variable (or with fewer than 8 characters), no admin account is created |
| Env files | `backend/.env` only | — |

## 16. Security and password reset

- **Passwords:** bcrypt with cost 12.
- **Reset tokens:**
  - 32 random bytes; only the SHA-256 hash is stored, in `password_reset_tokens` with `uniq_reset_token_hash`.
  - The TTL is `PASSWORD_RESET_TTL_MINUTES` (default 20, clamped to 5–60).
  - `forgot-password` returns the same body for known and unknown emails.
  - `reset-password` locks the token row `FOR UPDATE`, checks expiry and single use, and on success marks every outstanding token for that user as used.
- **Exposure.** The raw token is never returned by the API (integration test 13 checks the response) and is never logged: there is no logging call in `routes/auth.js` or `services/passwordReset.js`.
- **Brute force.** The reset limiter allows 10 requests per 15 minutes per IP, shared by `forgot-password` and `reset-password`. Integration test 14 observed HTTP 429.
- **Reset outcomes tested:** invalid → 400, expired → 400, valid → 200, reused → 400, two concurrent uses of one token → `[200, 400]`.

**Why D1c stays `PARTIAL`.** Nothing delivers the token to the user. The sign-in dialog asks drivers to "paste your reset token", but no supported way exists to receive one. Also, existing 7-day JWTs are not revoked after a password change.

**Secure workflow to complete it.** Either route works.
1. **SMTP, the self-service route.**
   - Configure an SMTP provider: host, port, user, password and a from-address in `backend/.env`.
   - Email a link containing the raw token, over HTTPS, to the account address only.
   - Never log the token; keep the generic response and the rate limit.
2. **Admin-assisted.**
   - An authenticated admin endpoint generates a token for a verified user and shows it once to the admin.
   - The action is audit-logged, the token is never stored in plain text, and the existing single-use and expiry rules still apply.

In both cases, add a `password_changed_at` check in the JWT middleware to revoke older sessions.

Other controls, verified in `securityAndTrips.test.js`:
- A CORS allow-list from `CORS_ORIGINS` / `CLIENT_ORIGIN`. In a manual browser session with `CLIENT_ORIGIN=http://localhost:5173`, API calls from `http://127.0.0.1:5173` failed while the same page on `localhost:5173` worked.
- A 100 kB JSON limit.
- `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy` and `Permissions-Policy` headers.
- Route-specific rate limiters with `Retry-After`.
- Admin endpoints return 401 without a token and 403 for drivers.

## 17. Exact commands and outputs

Full output: `docs/evidence/test-runs.txt`.

| Command (from repository root unless stated) | Result |
|---|---|
| `cd backend && npm test` | 83 tests, 83 pass, 0 fail |
| `cd backend && npm run test:integration` | 15 tests, 15 pass, 0 fail (3 consecutive runs) |
| `cd backend && npm run verify:migrations` | Writes `docs/evidence/migration-verification.json` (Section 12) |
| `cd backend && node scripts/run-evaluation-report.js` | Exit 0 (Sections 6, 7, 9) |
| `cd frontend && npm run typecheck` | Exit 0 |
| `cd frontend && npm run build` | Exit 0, built in 409 ms |
| `cd e2e && npm install && E2E_EMAIL=… E2E_PASSWORD=… node browser.e2e.mjs` | 54 pass, 0 fail, 5 observed (2 consecutive runs) |

To repeat the browser run against a disposable clone:

```bash
mysql -uroot -p -e "CREATE DATABASE parkwise_e2e"
mysqldump -uroot -p --single-transaction smart_parking | mysql -uroot -p parkwise_e2e
cd backend && TEST_DB_NAME=parkwise_e2e node src/server.js      # terminal 1
cd frontend && npm run dev                                         # terminal 2 (open http://localhost:5173)
# register a driver against the clone, then:
cd e2e && E2E_EMAIL=<driver email> E2E_PASSWORD=<password> node browser.e2e.mjs
```

## 18. Evidence index and changed files

**Evidence.**
- `docs/evidence/test-runs.txt`
- `docs/evidence/migration-verification.json`
- `docs/evidence/external-api-status.json`
- `docs/evidence/browser/browser-e2e-results.json` and screenshots
- `docs/evidence/browser/before-fixes/` (first run, 7 failures)

**Changed in the working tree (uncommitted).**

| Area | Files |
|---|---|
| Backend | `config/db.js`, `config/ensureSchema.js`, `server.js`, `routes/malls.js`, `services/demand.js`, `services/parkingRates.js`, `package.json` |
| Backend tests and tools | `services/parkingRates.test.js`, `services/phase3.test.js`, `services/phase5.integration.test.js`, `services/pdiAndPopularity.test.js` (new), `integration/db.itest.js` (new), `scripts/run-bootstrap.js` (new), `scripts/verify-migrations.js` (new) |
| Database | `database/schema/012_data_source_separation.sql` |
| Frontend | `src/main.tsx`, `src/driverExtras.tsx`, `src/styles.css` |
| Browser tests | `e2e/package.json`, `e2e/browser.e2e.mjs` (new) |

## 19. Requirements that remain incomplete

1. **Password reset delivery (D1c, `PARTIAL`).** Needs SMTP credentials or an admin-assisted reset, plus JWT revocation after a password change (Section 16).
2. **Rate coverage and provenance (C1b, `PARTIAL`).**
   - 14 of 23 car parks have no structured rate.
   - The only source has no URL.
   - Suria KLCC's structured rate contradicts its own text and needs an administrator correction.
   - Public holidays and time-of-day tariffs are not modelled.
3. **Historical SQL files (D3a, `PARTIAL`).** Files 002 and 006–009 fail on a fresh database. Live `smart_parking` still needs its first bootstrap run (take a backup first). The ERD is stale.
4. **Real-world forecast evaluation (D2b, `MISSING`).** Only a deterministic fixture exists, and on it a seasonal average beats Parkwise. Needs weeks of real data. The forecast history also includes synthetic rows.
5. **Recommendation quality (C3b, `MISSING`).** No labelled outcomes and no study.
6. **PDI empirical validation (C7b, `BLOCKED_EXTERNAL`).** Needs occupancy ground truth from operators.
7. **Usability study (D5, `BLOCKED_EXTERNAL`).** Needs participants.
8. **Admin console in a browser (C12b, `IMPLEMENTED_NOT_VERIFIED`).** Not covered by `browser.e2e.mjs`.
9. **Accessibility beyond keyboard/focus (D7b, `MISSING`).** No screen-reader, contrast or zoom audit.
10. **Cross-browser and real devices (part of D4).** Only headless Chrome with emulated viewports.
11. **OpenAPI accuracy (D6, `IMPLEMENTED_NOT_VERIFIED`).** Not validated against live responses.
12. **Google key restrictions and billing (part of C11b).** Not inspected.
13. **Minor UX.** Search text can be overwritten by Google's place match. Removing items inside an open comparison can leave a single-column view.

## 20. Viva demonstration instructions

1. Back up `smart_parking`, then start MySQL, the backend (`cd backend && npm run dev`) and the frontend (`cd frontend && npm run dev`, then open `http://localhost:5173` — the CORS allow-list rejects `127.0.0.1`). The first backend start applies the bootstrap upgrade. On a fresh database, set `ADMIN_PASSWORD` (8+ characters) first, or no admin account exists.
2. Search a destination, open the nearby popup (rate, crowding risk, distance, live ETA), and demonstrate See More / Show Less.
3. Select 2–3 car parks and open **Compare**. Change **Intended stay** and point out the stepped tariff (1 Utama), the daily cap, "Not available" for car parks without a structured rate, and the provenance line.
4. Plan a trip, then plan a second one to show the active-trip dialog. Navigate, then arrive.
5. Sign in as admin and switch **Data source** between real, synthetic and all.
6. Evidence commands, run from the repository root:
   - `cd backend && npm test`
   - `cd backend && npm run test:integration`
   - `cd backend && node scripts/run-evaluation-report.js` — or, from the root without `cd`: `node backend/scripts/run-evaluation-report.js`
   - Browser run as in Section 17.
7. When showing the forecast numbers, state that they come from a synthetic fixture, that the seasonal baseline wins on it, and that no real-world accuracy is claimed.
