# Parkwise CP2 · Supplementary implementation and testing evidence

**52 of 54 figures are available.** A.17 and A.20 have no implemented interface. Select a caption below for the full-resolution PNG. Every row in the [manifest](evidence-manifest.csv) identifies its source, date, revision and limitations. The [extended register](appendix-b/extended-test-register.csv) records individual checks, including observations and the initial tooling failure.

[Appendix A](appendix-a/) · [Appendix B](appendix-b/) · [Appendix C](appendix-c/) · [Raw evidence](raw-evidence/)

## Scope and provenance

The 20 December 2026 run used [486e398](https://github.com/WeiMin04/Smart-Parking-Availability-and-Decision-Support-System/commit/486e3986cbe15dd5ec08b34f217b09c950527adb) from main. The [implementation report](../docs/Parkwise_Implementation_and_Testing_Report.md) describes 54b6c19 on 16 December. The later implementation includes administrator report moderation. This collection leaves the application, report, surveys and Chapter 4 images unchanged. It replaces both old appendix image folders, updates their catalogues and relocates the five prior [19 December outputs](raw-evidence/test-logs/dec19/) without editing their contents.

- **Environment.** [Recorded versions and lock hashes](raw-evidence/environment.txt) include Debian 13, three visible x86-64 CPUs on AMD EPYC 9V74, approximately 9.7 GiB visible memory, Node 24.22.3, npm 11.19.1, MySQL 8.4.5 and Chromium 156. UTC run dates are separate from displayed Malaysia times. Browser captures use Playwright with a scale factor of 2. Some show a component or table region within the listed viewport.
- **Isolation.** A working copy used the tracked code and installed dependencies. The supported [preparation script](../backend/scripts/prepare-e2e-db.js) created disposable accounts and the local parkwise_e2e_cpfinal schema. Empirical checks, backup and timing preceded demo seeding. The offline driver suite used parkwise_e2e_cpdriver on ports 5192 and 4022. Integration suites manage their own disposable schemas. No production records were accessed.
- **Capture method.** The React single-page app supports capture states through parkwiseCapture and authenticated in-app navigation. Registration, login and recovery use the actual dialogs. Driver actions used saved locations, Suria KLCC search, planning, replacement, navigation, arrival and cancellation. Admin screens use the built-in management views. Solid masks cover email fields or the account email. No mail was sent externally. A.4 is a rendered database extract because the interaction dashboard aggregates records. No user identifiers were selected.
- **Controlled evidence.** The demo API ran on port 4023 with DEMO_MODE enabled. The [source census](raw-evidence/database/sources.json) recorded 11,679 synthetic interactions and 15 scripted actions classified as real by the schema. Neither represents participant activity. A.25 shows the first five rows of the one-hour forecast and confidence columns. A.18 preserves the unavailable estimate. A low-level classifier test maps empty counts to zero, while the HTTP evidence gate returns insufficient activity. Use the latter for driver-facing claims.
- **Technical figures.** B and C are rendered log excerpts, query results or comparisons derived from linked outputs. Headers and cautions supply editorial context. They are not terminal screenshots. B.7–B.11 and C.8–C.11 reuse specific assertions across suites. Cross-reference them rather than counting additional tests. The original machine logs retain warnings and observations.

## Reconcile the report before submission

Measure | Previously cited | Evidence to report
---|---|---
Unit and service | 116 passed | 116 passed on 20 December
Database and API | 41 passed | 42 passed, including the additional report moderation access check
Driver browser | 58 passed, 7 observations | 58 passed, 0 failed, 7 observations. The [earlier driver log](raw-evidence/test-logs/07-e2e-driver.txt) records 57 passed and 6 observations
Admin browser | 32 passed | 32 in the December archive only
Automated accessibility | 30 passed | 30 archived scans, with items requiring manual review
API contract | 60 operations | 62 matched including GET /api/admin/reports and PATCH /api/admin/reports/{id}
Recommendation p95 | 85.3 ms | 65.933 ms locally
Comparison p95 | 46.0 ms | 9.060 ms locally
Event query | Date index selected | PRIMARY selected, date index listed as a candidate
Restore | 14 matching tables | All 14 counts matched, including empty tables

B.4 and B.5 use the original December regression transcripts in [the archive](../docs/evidence/regression/). The recorded regression start is [4 December UTC](raw-evidence/test-logs/e2e-started-at.txt). The files entered Git in 9d8a37e on 5 December. The precise execution SHA is unavailable. Separate [admin JSON](raw-evidence/test-logs/admin-e2e-results.json) and [accessibility JSON](raw-evidence/test-logs/a11y-results.json) also carry 4 December timestamps and the same totals, but the admin dashboard wording differs. The register uses the transcripts only. No fresh admin or axe suite is claimed. Archived admin coverage predates A.15. Manual checks such as keyboard navigation and screen-reader review remain necessary.

Run commands were npm test, npm run test:integration and npm run openapi:check from backend, npm run build from frontend, and node e2e/browser.e2e.mjs with E2E_OFFLINE=true and the Chromium executable. The first [contract check](raw-evidence/test-logs/api-incomplete-copy.txt) failed because the working copy omitted docs/api/openapi.yaml. Copying the tracked YAML unchanged allowed the check to pass. Both attempts are retained. SMTP warnings reflect intentionally unconfigured delivery. Recovery tests use controlled transport. The driver observations include unavailable Google Maps, conditional controls and layout captures. The offline fallback and retry assertions do not establish live Google availability.

## Evaluation methods and limitations

**Timing.** Following the [documented procedure](../docs/Parkwise_Implementation_and_Testing_Report.md), one Node client issued GET /api/malls/for-you?travelMinutes=30&durationMinutes=120 with a disposable driver session and GET /api/malls/compare?mallIds=1,2&durationMinutes=120 without a session. Each endpoint received one discarded warm-up followed by 30 sequential requests using fetch and performance.now through completion of JSON parsing. Login and external services were excluded. Both raw arrays include all timings in milliseconds. The 29th sorted measurement gives the nearest-rank p95. The starting database had 23 malls, 15 rates, two accounts and no interactions or trips. Other local testing shared the host. Both values fall below the local 500 ms target. Different datasets and host conditions prevent attributing the differences to improvements in the code.

**Query plans.** The SQL stored with C.3 and C.4 follows [demand context retrieval](../backend/src/services/demand.js) using a one-hour window and the real-only predicate on the post-capture dataset. MySQL chose idx_interaction_logs_source_created for the interaction range. With 11 event rows estimated, it scanned PRIMARY in ID order. idx_events_date_mall was available. Do not claim it was selected in this run.

**Recovery.** The [backup script](../backend/scripts/backup-live-db.js) targeted only the disposable schema. It dumped a consistent snapshot, restored into a temporary schema and dropped that schema after verification. The SHA-256 from sha256sum matched the manifest. The SQL dump and credentials are excluded for privacy. Count equality alone cannot establish record-level integrity.

**Security.** The 20 December npm 11.19.1 audits used npm audit --json and the same command with --omit=dev. Both lockfiles last changed in 9d8a37e. Both scopes returned four moderate backend findings and ten frontend findings, including one critical (Vite), two high (PostCSS and source-map-js) and seven moderate. Vite is declared in dependencies. Inclusion in the production dependency graph does not establish browser exploitability. Review the advisories and test upgrades separately. No packages were upgraded. Access-control checks do not prove complete security.

**Empirical eligibility.** The [archived evaluation](raw-evidence/database/archived-evaluation.json) reported schema_not_upgraded. The new read-only [evaluation](raw-evidence/database/evaluation.json) ran on the prepared schema before any scripted activity. It found zero eligible car parks and no independently labelled users. The 56-day window requires 14 days of span, 48 training and 24 test samples and 30 nonzero observations. Ranking requires at least ten labelled users. The demo forecast demonstrates presentation only. Leave MAE, RMSE, classification accuracy, Precision@3, Recall@3 and Hit Rate@3 unreported. PDI estimates activity-related risk and cannot verify bay occupancy.

**Missing interfaces.** Omit A.17 as a UI claim. SituationReportForm exists in the driver source but has no mounted instance. A.15 displays an API-submitted note. A.20 has no history UI. A notes-only PATCH to /api/parking-rates/1 in the disposable environment exercised snapshot retention after UI capture. See the [snapshot fields](raw-evidence/database/history.json) and [previous rate details](raw-evidence/database/history-detail.json). No tariff price was invented.

## Appendix A · Supplementary system interfaces

Figure | Caption and PNG | Evidence | Finding or limitation
---|---|---|---
A.1 | [User registration interface](appendix-a/A01_user_registration.png) | [main.tsx](../frontend/src/main.tsx) | Email area masked.
A.2 | [User login interface](appendix-a/A02_user_login.png) | [main.tsx](../frontend/src/main.tsx) | Email area masked.
A.3 | [Password recovery request interface](appendix-a/A03_password_recovery.png) | [main.tsx](../frontend/src/main.tsx) | Email area masked. No mail sent.
A.4 | [Recorded parking interactions by destination, time and database source](appendix-a/A04_interaction_records.png) | [interactions.json](raw-evidence/database/interactions.json) | Seven anonymised records from disposable driver actions. The database labels UI/API actions real. All shown actions were scripted. Times use MYT.
A.5 | [Active trip replacement confirmation dialog](appendix-a/A05_trip_replacement.png) | [main.tsx](../frontend/src/main.tsx) | Captured
A.6 | [Arrival confirmed for a planned trip](appendix-a/A06_trip_arrival.png) | [main.tsx](../frontend/src/main.tsx) | Captured
A.7 | [Cancelled trip in driver history](appendix-a/A07_trip_cancellation.png) | [main.tsx](../frontend/src/main.tsx) | Captured
A.8 | [User profile interface](appendix-a/A08_user_profile.png) | [main.tsx](../frontend/src/main.tsx) | Email area masked.
A.9 | [Actual configurable parking preferences](appendix-a/A09_parking_preferences.png) | [main.tsx](../frontend/src/main.tsx) | Captured
A.10 | [Saved parking locations interface](appendix-a/A10_saved_locations.png) | [main.tsx](../frontend/src/main.tsx) | Captured
A.11 | [Administrator parking location management](appendix-a/A11_parking_management.png) | [admin.tsx](../frontend/src/admin.tsx) | Email area masked.
A.12 | [Administrator parking facility management](appendix-a/A12_facility_management.png) | [admin.tsx](../frontend/src/admin.tsx) | Email area masked.
A.13 | [Administrator tariff management](appendix-a/A13_tariff_management.png) | [admin.tsx](../frontend/src/admin.tsx) | Email area masked.
A.14 | [Administrator mall event management](appendix-a/A14_event_management.png) | [admin.tsx](../frontend/src/admin.tsx) | Email area masked.
A.15 | [Administrator situation report management](appendix-a/A15_situation_management.png) | [admin.tsx](../frontend/src/admin.tsx) | Report submitted via authenticated API.
A.16 | [Nearby parking discovery interface](appendix-a/A16_nearby_discovery.png) | [main.tsx](../frontend/src/main.tsx) | Local catalogue search for Suria KLCC. No Google service.
A.17 | Driver situation reporting | [main.tsx](../frontend/src/main.tsx) | The driver form is defined but never mounted. A.15 covers administration only.
A.18 | [Insufficient activity and unavailable crowding estimate](appendix-a/A18_insufficient_demand.png) | [main.tsx](../frontend/src/main.tsx) | Captured
A.19 | [Desktop Interface (1440 × 900)](appendix-a/A19_desktop_interface.png) | [main.tsx](../frontend/src/main.tsx) | Driver home on 00448f1. Exported at CSS pixel size. Google Maps was unconfigured.
A.20 | Previous tariff configurations | [main.tsx](../frontend/src/main.tsx) · [history-detail.json](raw-evidence/database/history-detail.json) | There is no tariff history screen. A notes-only edit created a database snapshot.
A.21 | [Driver interface at 820 × 1180](appendix-a/A21_tablet_interface.png) | [main.tsx](../frontend/src/main.tsx) | Captured
A.22 | [Driver interface at 390 × 844](appendix-a/A22_mobile_interface.png) | [main.tsx](../frontend/src/main.tsx) | Captured
A.23 | [Driver interface at 320 × 640](appendix-a/A23_small_mobile_interface.png) | [main.tsx](../frontend/src/main.tsx) | Captured
A.24 | [Responsive parking comparison interface at mobile viewport](appendix-a/A24_mobile_comparison.png) | [main.tsx](../frontend/src/main.tsx) | Visible mobile comparison panel. Further columns require scrolling.
A.25 | [One-hour demand forecast and confidence in a controlled scenario](appendix-a/A25_historical_forecast.png) | [admin.tsx](../frontend/src/admin.tsx) | First five rows, forecast columns. Synthetic history, no occupancy measurement.

The trip tests formerly listed as B.12 and B.13 are now [C.10](appendix-c/C10_concurrent_trip_tests.png) and [C.11](appendix-c/C11_transaction_rollback.png). Password recovery and external API reliability moved to C.15 and C.16.

## Appendix B · Extended functional testing

Figure | Caption and PNG | Evidence | Finding or limitation
---|---|---|---
B.1 | [Backend unit and service test execution summary](appendix-b/B01_backend_tests.png) | [unit.txt](raw-evidence/test-logs/unit.txt) | 116 passed, 0 failed.
B.2 | [Database and API integration test execution summary](appendix-b/B02_integration_tests.png) | [integration.txt](raw-evidence/test-logs/integration.txt) | 42 passed, 0 failed. SMTP was unconfigured for the no-delivery cases.
B.3 | [Driver browser regression testing summary](appendix-b/B03_driver_browser_tests.png) | [driver.txt](raw-evidence/test-logs/driver.txt) | 58 passed, 0 failed, 7 observations. Offline Chromium. Observations do not count as passes.
B.4 | [Administrator browser regression testing summary](appendix-b/B04_admin_browser_tests.png) | [08-e2e-admin.txt](raw-evidence/test-logs/08-e2e-admin.txt) | 32 passed, 0 failed. Archived. Does not cover the new Situation Reports page.
B.5 | [Automated accessibility testing summary](appendix-b/B05_accessibility_tests.png) | [09-e2e-a11y.txt](raw-evidence/test-logs/09-e2e-a11y.txt) | 30 automated scans passed. Archived axe scans. Manual review remains necessary.
B.6 | [TypeScript checking and production frontend build results](appendix-b/B06_frontend_build.png) | [build.txt](raw-evidence/test-logs/build.txt) | TypeScript and Vite build completed.
B.7 | [Interaction consolidation, weighting and decay test results](appendix-b/B07_interaction_processing.png) | [unit.txt](raw-evidence/test-logs/unit.txt) | Consolidation, weighting and decay assertions passed.
B.8 | [PDI calculation, score boundaries and classification test results](appendix-b/B08_pdi_classification.png) | [unit.txt](raw-evidence/test-logs/unit.txt) | Classification, limits and missing-signal assertions passed.
B.9 | [Historical forecasting and fallback test results](appendix-b/B09_forecast_tests.png) | [unit.txt](raw-evidence/test-logs/unit.txt) | Historical blending and fallback assertions passed. Functional behaviour only.
B.10 | [Recommendation scoring and ranking test results](appendix-b/B10_recommendation_tests.png) | [unit.txt](raw-evidence/test-logs/unit.txt) | Weighted scoring and ordering assertions passed. No independent relevance labels.
B.11 | [Notification eligibility, duplicate prevention and suppression tests](appendix-b/B11_notification_tests.png) | [unit.txt](raw-evidence/test-logs/unit.txt) · [integration.txt](raw-evidence/test-logs/integration.txt) | Eligibility, deduplication and post-cancellation suppression passed.
B.14 | [Implemented and documented REST API contract verification](appendix-b/B14_api_contract.png) | [api.txt](raw-evidence/test-logs/api.txt) | 62 implemented and documented operations matched. First attempt omitted the YAML in the working copy. Rerun used the committed YAML.
B.15 | [External service failure and catalogue fallback evidence](appendix-b/B15_external_service_fallback.png) | [driver.txt](raw-evidence/test-logs/driver.txt) | Catalogue fallback passed with Google unconfigured. No live provider outage was simulated.

## Appendix C · Performance and security evaluation

Figure | Caption and PNG | Evidence | Finding or limitation
---|---|---|---

C.1 | [Personalised recommendation API response time measurements](appendix-c/C01_recommendation_performance.png) | [recommendation.json](raw-evidence/performance/recommendation.json) | Nearest-rank p95 65.933 ms, below 500 ms. One warm-up and 30 sequential local calls including JSON parsing. No provider latency.
C.2 | [Parking comparison API response time measurements](appendix-c/C02_comparison_performance.png) | [comparison.json](raw-evidence/performance/comparison.json) | Nearest-rank p95 9.060 ms, below 500 ms. One warm-up and 30 sequential local calls including JSON parsing. No provider latency.
C.3 | [SQL EXPLAIN output for recent interaction retrieval](appendix-c/C03_interaction_query_plan.png) | [recent.json](raw-evidence/database/recent.json) | Selected idx_interaction_logs_source_created with range access. Plan estimates for the demonstration dataset only.
C.4 | [SQL EXPLAIN output for scheduled event retrieval](appendix-c/C04_event_query_plan.png) | [events.json](raw-evidence/database/events.json) | Selected PRIMARY with index access. Plan estimates for the demonstration dataset only.
C.5 | [Database backup and checksum verification](appendix-c/C05_database_backup.png) | [backup.txt](raw-evidence/database/backup.txt) · [checksum.txt](raw-evidence/database/checksum.txt) | Dump SHA-256 matched an independent calculation. The SQL dump contains account data and is excluded.
C.6 | [Database restoration output](appendix-c/C06_database_restore.png) | [restore.json](raw-evidence/database/restore.json) | Disposable restore succeeded and the check database was dropped.
C.7 | [Original and restored database table row count comparison](appendix-c/C07_restored_row_counts.png) | [restore.json](raw-evidence/database/restore.json) · [counts.txt](raw-evidence/database/counts.txt) | All 14 table counts matched. Row counts cannot establish content or schema equivalence.
C.8 | [Authentication and session revocation test evidence](appendix-c/C08_authentication_security.png) | [integration.txt](raw-evidence/test-logs/integration.txt) | Authentication and session revocation assertions passed.
C.9 | [Role-based authorisation and resource ownership test evidence](appendix-c/C09_authorisation_security.png) | [integration.txt](raw-evidence/test-logs/integration.txt) | Role restrictions and trip ownership checks passed.
C.10 | [Concurrent Trip Creation Testing Results](appendix-c/C10_concurrent_trip_tests.png) | [integration.txt](raw-evidence/test-logs/integration.txt) | Concurrency assertions preserved a single active trip per driver.
C.11 | [Transaction Rollback Verification Results](appendix-c/C11_transaction_rollback.png) | [integration.txt](raw-evidence/test-logs/integration.txt) | Invalid replacements and forced rollback preserved the previous trip.
C.12 | [Backend dependency vulnerability audit](appendix-c/C12_backend_security_audit.png) | [backend-all.json](raw-evidence/security/backend-all.json) · [backend-prod.json](raw-evidence/security/backend-prod.json) | 4 findings in each scope. 0 critical, 0 high, 4 moderate. Same findings across scopes. Runtime exposure has not been established.
C.13 | [Frontend dependency vulnerability audit](appendix-c/C13_frontend_security_audit.png) | [frontend-all.json](raw-evidence/security/frontend-all.json) · [frontend-prod.json](raw-evidence/security/frontend-prod.json) | 10 findings in each scope. 1 critical, 2 high, 7 moderate. Same findings across scopes. Runtime exposure has not been established.
C.14 | [Eligibility for empirical forecasting and recommendation evaluation](appendix-c/C14_empirical_evaluation_status.png) | [evaluation.json](raw-evidence/database/evaluation.json) | No eligible history or independent labels. Read-only check before scripted activity. No performance metrics for predictive quality.
C.15 | [Password reset token validation and invalidation evidence](appendix-c/C15_password_recovery_security.png) | [integration.txt](raw-evidence/test-logs/integration.txt) | Recovery, expiration, replay and invalidation checks passed. Controlled mail transport. No real email sent.
C.16 | [External API failure handling and reliability evidence](appendix-c/C16_external_api_reliability.png) | [unit.txt](raw-evidence/test-logs/unit.txt) | Input checks, request sharing, limited retry and mapping passed. Controlled tests. See B.15 for offline catalogue behaviour.

## Figure totals

Appendix | Requested | Available | Unavailable | Duplicate
---|---:|---:|---:|---:
A | 25 | 23 | 2 | 0
B | 13 | 13 | 0 | 0
C | 16 | 16 | 0 | 0
**Total** | **54** | **52** | **2** | **0**

The available total includes 50 current figures and two retrieved archival figures. Both unavailable entries are classified as Not implemented.
