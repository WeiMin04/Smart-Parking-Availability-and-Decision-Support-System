# Parkwise — Final Verification Report

Revised 2026-12-04. This revision updates the 2026-12-02 report after the final system-improvement, data-integrity, security, accessibility, OpenAPI, ERD and evaluation-framework pass. Every status below is backed by a command that was run, a file in `docs/evidence/`, or a named test; where no such evidence exists the status says so.

## 0. Status vocabulary

| Status | Meaning in this report |
|---|---|
| `VERIFIED` | Implemented and exercised by an automated test, a browser run, or a live call whose output is recorded here. Scope limits are stated next to the claim. |
| `IMPLEMENTED_NOT_VERIFIED` | Code exists but was not exercised at the level the requirement needs (for example, SMTP delivery against a real mail server). |
| `PARTIAL` | Some of the requirement works and is tested; a named part does not. |
| `MISSING` | Not done, and nothing outside the project prevents doing it. |
| `BLOCKED_EXTERNAL` | Needs something the project cannot provide by itself (SMTP credentials, operator ground-truth data, human participants). |
| `NOT_APPLICABLE` | Deliberately out of scope by a project rule. |

A passing unit test proves the function behaves as specified on its inputs. It does not prove real-world accuracy, and it does not prove the browser UI uses the function correctly.

## 1. Executive summary

The accurate position on 2026-12-04 is:

- **Implemented and verified on disposable databases.**
  - Safe database guard (`TEST_DB_NAME`), verified read-only backup of live `smart_parking` with full restore check (`backups/smart_parking-2026-12-03T13-09-05-507Z.sql`), idempotent SQL migrations `002`–`013` and idempotent runtime bootstrap (`verify:migrations`: 0 schema diffs between SQL chain and bootstrap, 0 orphan FKs).
  - Real-only PDI and Popular Parking in production (`DEMO_MODE` gated and explicitly labelled), insufficient-data state when real activity is absent, and honest wording throughout the UI.
  - Parking-rate provenance (`verification_status` with 6 levels, `source_reference`, Suria KLCC flagged `needs_review` and never priced, public-holiday and time-window handling, step validation, and admin Rates UI + API).
  - Password-reset SMTP delivery (mock-tested via `nodemailer`; honest `deliveryConfigured: false` when unconfigured) and `users.session_version` JWT revocation on password change, password reset, and "Sign out of all devices", plus immediate role-change enforcement.
  - Admin console UI across all 10 pages (including Rates) verified in headless Chrome (`32/32` checks, `0` axe-core violations).
  - Driver browser E2E (`57/57` pass, `0` fail, `6` observed) at desktop (1440×900), tablet (820×1180), mobile (390×844) and small-phone (320×640) widths, plus automated axe-core WCAG 2.x A/AA scans across all driver pages and dialogs (`30/30` pass, `0` violations).
  - Schema-generated ERD (`docs/erd/Parkwise_ERD.md`, 13 tables, 17 foreign keys, legacy fields marked) and OpenAPI 3.0.3 spec (`docs/api/openapi.yaml`, 60/60 implemented operations documented, 0 Redocly errors, and automated HTTP response-conformance tests).
  - Honest evaluation framework (`backend/src/services/evaluation.js`, `scripts/run-evaluation-report.js`, `docs/testing/Evaluation_Framework.md`) that refuses to report forecast or recommendation metrics without sufficient real data or relevance labels.
- **Not yet executed on the live database.** Live `smart_parking` has **not** been upgraded yet; it remains untouched pending explicit confirmation. The verified backup is in place and the upgrade has been rehearsed on a dump copy.
- **Blocked by external configuration or resources.** Real SMTP delivery (needs SMTP credentials), empirical PDI validation against actual occupancy (needs operator/sensor ground truth), real-world forecast accuracy (needs weeks of real activity after live upgrade), recommendation quality evaluation (needs labelled outcomes from a user study), human usability study (needs participants), and manual VoiceOver screen-reader testing (checklist prepared in `docs/testing/VoiceOver_Manual_Checklist.md`, not yet executed).
- **Known remaining gaps.** Parking-rate coverage is still 9 of 23 active car parks with structured rates (0 officially verified; 9 manually curated; 1 Suria KLCC `needs_review`); `.env.example` is currently matched by `.gitignore` (pre-existing); `npm audit` reports 2 moderate `qs` advisories in `backend` and 2 high advisories (`vite`, `source-map-js`) in `frontend`; Firefox, Safari and real mobile devices were not tested.

## 2. Version and environment inspected

- Git commit `59c277b` plus the uncommitted working tree listed in Section 18. Nothing has been committed.
- Node.js `v22.12.0`; MySQL `8.4.5` at `127.0.0.1:3306`; macOS `27.2.1` (`26B131`); Google Chrome headless via `playwright-core`.
- **Databases.**
  - Live `smart_parking` was accessed **read-only** (backup dump, schema diff, evaluation readiness check). It was never modified.
  - Integration tests run against disposable databases (`parkwise_itest`, `parkwise_itest_auth`, `parkwise_itest_openapi`), dropped after each run.
  - Migration verification uses disposable `parkwise_verify_*` databases, dropped after each run.
  - Browser E2E and axe-core suites ran against disposable `parkwise_e2e`, built fresh by `backend/scripts/prepare-e2e-db.js` with `DEMO_MODE=false`. The backend startup log confirmed `API listening on 4000 (database: parkwise_e2e)`.

## 3. Corrections to earlier claims and defects fixed

### 3.1 Additional defects found and fixed in this pass

| # | Defect | Found by | Fix | Regression evidence |
|---|---|---|---|---|
| 11 | Historical SQL migrations `002`, `006`, `007`, `008`, `009` failed on a fresh `001` and were not idempotent | `verify-migrations.js` | Guarded with `information_schema` checks; added `013_rate_provenance_and_session_version.sql`; `001_initial.sql` documented as baseline-only | `docs/evidence/regression/03-migrations.txt` (0 diffs vs bootstrap; rerun schema unchanged) |
| 12 | Seeded rates were labelled `verified` without an official source; Suria KLCC had a conflicting rate priced in compare | Data-integrity audit | Added `verification_status` (6 values) and `source_reference`; seeded rates reclassified to `manually_curated`; Suria KLCC flagged `needs_review` and excluded from pricing | `rateProvenance.test.js` (15 tests); `db.itest.js`; `admin.e2e.mjs` |
| 13 | JWT sessions remained valid after password change, password reset, or role demotion | Security audit | Added `users.session_version` + `sv` JWT claim; `requireAuth` checks DB on every request; added `POST /api/auth/logout-all` and Profile "Sign out of all devices" | `auth.itest.js` (12 tests); `admin.e2e.mjs` session revocation checks |
| 14 | Step-only progressive rates summarised as "Rate unavailable" | `admin.e2e.mjs` | `describeSteps()` in `summariseRate()` | `rateProvenance.test.js`; `admin.e2e.mjs` |
| 15 | `POST /api/admin/malls` and `POST /api/admin/parking` returned 500 when optional fields were omitted (`undefined` bind params) | `openapi.itest.js` | Coalesced optional fields to `null` in `routes/admin.js` | `openapi.itest.js` (6/6 pass) |
| 16 | Accessibility defects: missing accessible name on Admin Users role select; `.detail-panel > .overline` and `--copper` text contrast failures; `.auth-tabs` invalid `role="tablist"` children; `label-content-name-mismatch` on header buttons and compare remove link; target-size on `.alt-card .text-link` | `admin.e2e.mjs` and `a11y.e2e.mjs` (axe-core) | Added `aria-label`, `--copper-text` (`#8a6d0b`), `role="group"` + `aria-pressed`, matching accessible names, and `min-height: 24px` | `admin.e2e.mjs` (0 axe violations); `a11y.e2e.mjs` (30/30 pass, 0 violations) |
| 17 | Signed-out view did not render status notices, hiding the session-ended message | `admin.e2e.mjs` | Added notice banner in signed-out view (`frontend/src/main.tsx`) | `admin.e2e.mjs` (`session-revoked-notice.png`) |
| 18 | Evaluation precision/recall returned `1.0` when there were zero high-risk hours, and default rules allowed a 12-point fixture | Evaluation audit | Return `null` when undefined; enforced `FORECAST_EVALUATION_RULES` and `RECOMMENDATION_EVALUATION_RULES` | `evaluation.test.js` (5 tests) |

*(Defects 1–10 from the 2026-12-02 verification remain fixed and covered by regression tests.)*

## 4. Requirement traceability matrix

| ID | Requirement | Status | Evidence | Remaining action |
|---|---|---|---|---|
| C1a | Structured rate model, provenance (`verification_status`, `source_reference`), staleness, URL & step validation | `VERIFIED` | `parkingRates.test.js`, `rateProvenance.test.js` (15 tests), `db.itest.js`, `admin.e2e.mjs` | — |
| C1b | Rate coverage and official-source verification | `PARTIAL` | 9 of 23 active car parks structured; 0 official-verified; 9 manually curated; Suria KLCC flagged `needs_review` (never priced) | Obtain official sources/URLs; confirm Suria KLCC; add rates for remaining 14 car parks |
| C1c | Scraping parking.com.my | `NOT_APPLICABLE` | Excluded by project rule; no scraper exists | — |
| C2a | Comparison: 1 (disabled), 2, 3, refuse 4th, remove, error state | `VERIFIED` | `browser.e2e.mjs` (57/57); `db.itest.js`; `openapi.itest.js` | — |
| C2b | Duration-based cost estimate, public holidays (`PUBLIC_HOLIDAY_DATES`), time windows | `VERIFIED` (computation) | `rateProvenance.test.js`; `db.itest.js`; `browser.e2e.mjs` | Configure `PUBLIC_HOLIDAY_DATES` in deployment env if holiday pricing is needed |
| C3a | Recommendation scoring and functional ranking behaviour | `VERIFIED` (functional) | `phase5.integration.test.js`; `db.itest.js` | — |
| C3b | Recommendation quality evaluation | `BLOCKED_EXTERNAL` | `evaluation.js` + `Evaluation_Framework.md` ready; refuses to run without labels | Collect labelled outcomes from a documented user evaluation |
| C4a | Nearby parking list, map pin marker, detail popup | `VERIFIED` | `browser.e2e.mjs` (desktop) | — |
| C4b | "Use my location" — granted and denied | `VERIFIED` | `browser.e2e.mjs` (emulated coordinates & denied permission) | Real-device GPS not tested |
| C5a | Popular Parking: real-only in production, synthetic excluded, demo labelled, dedup, ≥2 distinct users | `VERIFIED` | `pdiAndPopularity.test.js`, `dataIntegrity.test.js`, `db.itest.js` | — |
| C5b | Favourites / For You isolation between users | `VERIFIED` | `db.itest.js` | — |
| C6 | Suggested visiting time | `VERIFIED` (functional) | `parkingRates.test.js`, `phase5.integration.test.js`, `browser.e2e.mjs` | Accuracy not evaluated (see D2b) |
| C7a | PDI implementation (real-only default, `DEMO_MODE` labelled, insufficient-data state, honest wording) | `VERIFIED` | `pdiAndPopularity.test.js`, `dataIntegrity.test.js`, `demand.test.js`, `phase2.test.js` | — |
| C7b | PDI empirical validation against real occupancy | `BLOCKED_EXTERNAL` | No sensor/operator occupancy ground truth available | Obtain operator occupancy data |
| C8 | Events (internal dataset, cautious wording) | `VERIFIED` | `admin.test.js`, `admin.e2e.mjs` (Events page), `openapi.itest.js` | — |
| C9 | See More / Show Less | `VERIFIED` | `browser.e2e.mjs` | — |
| C10 | User Guide modal and focus behaviour | `VERIFIED` | `browser.e2e.mjs`, `a11y.e2e.mjs` | — |
| C11a | Route ETA service (validation, cache, timeout, straight-line fallback) | `VERIFIED` | `phase2.test.js` | — |
| C11b | Live Google Routes ETA | `VERIFIED` | `docs/evidence/external-api-status.json`; `browser.e2e.mjs` | Key restrictions/quota/billing managed in Google Cloud console |
| C12a | Admin API: authorisation, 1 h / 2 h KPIs, real/synthetic filter, rate admin endpoints | `VERIFIED` | `admin.test.js`, `db.itest.js`, `openapi.itest.js` | — |
| C12b | Admin console UI (all 10 pages including Rates) | `VERIFIED` | `admin.e2e.mjs` (32/32 pass, 0 axe violations) | — |
| D1a | Trip transactions and concurrency | `VERIFIED` | `db.itest.js` | — |
| D1b | Password-reset token lifecycle & JWT session revocation (`session_version`, `logout-all`) | `VERIFIED` | `auth.itest.js` (12/12 pass); `admin.e2e.mjs` | — |
| D1c | Password-reset SMTP delivery | `PARTIAL` / `BLOCKED_EXTERNAL` | Mock-tested in `auth.itest.js`; honest `deliveryConfigured: false` when unconfigured | Real SMTP delivery unverified until SMTP credentials are configured |
| D1d | CORS allow-list, rate limits, security headers | `VERIFIED` | `securityAndTrips.test.js`; `auth.itest.js` | — |
| D2a | Evaluation framework (chronological split, baselines, minimum-data & label guards) | `VERIFIED` (pipeline) | `evaluation.test.js` (5/5), `run-evaluation-report.js`, `Evaluation_Framework.md` | — |
| D2b | Real-world forecast evaluation | `BLOCKED_EXTERNAL` | `docs/evidence/evaluation-report.json` (`schema_not_upgraded` on live DB; needs weeks of real data post-upgrade) | Upgrade live DB, collect ≥14 days of real activity, rerun script |
| D2c | PDI sensitivity analysis | `VERIFIED` (computed) | `evaluation.js`, `phase2.test.js` | — |
| D3a | Historical SQL migrations `002`–`013` idempotent; `001` baseline-only | `VERIFIED` | `docs/evidence/regression/03-migrations.txt`; `database/README.md` | — |
| D3b | Verified live backup + upgrade rehearsal + ERD from real schema | `VERIFIED` (rehearsal) | `live-backup-manifest.json`; `03-migrations.txt`; `docs/erd/Parkwise_ERD.md` | Live `smart_parking` upgrade awaits explicit confirmation |
| D4 | Browser E2E tests (driver + admin + responsive 320–1440px) | `VERIFIED` (Chrome) | `07-e2e-driver.txt` (57/57), `08-e2e-admin.txt` (32/32) | Firefox, Safari and real devices not tested |
| D5 | Human usability study | `BLOCKED_EXTERNAL` | No participants | Recruit participants |
| D6 | OpenAPI 3.0.3 documentation validated against implementation | `VERIFIED` | `04-openapi-check.txt` (60/60 ops), `11-openapi-lint.txt` (0 errors), `openapi.itest.js` (6/6) | Google-backed `/places/route` and `/places/nearby` not invoked in `openapi.itest.js` |
| D7a | Keyboard navigation, dialog focus & automated axe-core WCAG 2.x A/AA | `VERIFIED` | `browser.e2e.mjs`, `admin.e2e.mjs`, `a11y.e2e.mjs` (30/30, 0 violations) | — |
| D7b | Manual VoiceOver screen-reader verification | `MISSING` | Procedure written in `docs/testing/VoiceOver_Manual_Checklist.md` | Human tester must execute checklist |

## 5. Popular Parking

`GET /api/malls/popular` uses `data_source = 'real'` by default. `?source=synthetic|all` is accepted only when `DEMO_MODE=true`, in which case responses carry `isDemo: true` and the UI displays a demo-mode banner. Each signed-in user is counted once per (car park, signal group) over 30 days, and a car park requires at least 2 distinct users (`popularity.distinctUsers >= 2`) to appear.

## 6. PDI specification (as implemented in `backend/src/services/demand.js`)

PDI is a behaviour-derived crowding-risk estimate (`0–100`) from recent app interactions and active trip plans. It is **not** actual parking occupancy, **not** a count of vacant bays, and **not** a sensor reading (`isOccupancy: false` on every demand object). Google TrafficLayer displays road traffic only and does not feed PDI. When there is no real activity in the window, PDI returns `score: null`, `sufficientData: false`, and an explicit insufficient-data state rather than fabricating a score.

## 7. Forecast pipeline vs forecast evaluation

- **Pipeline (`VERIFIED`).** `forecastFromHistory()` uses real-only hourly history in production (`DEMO_MODE` gated) and blends 0.6 × historical + 0.4 × current, falling back when history is thin.
- **Evaluation (`BLOCKED_EXTERNAL` for real-world accuracy).** `evaluateForecastChronological()` enforces `FORECAST_EVALUATION_RULES` (≥14-day span, ≥48 training hours, ≥24 test hours, ≥30 non-zero hours) and returns `sufficient: false` with the failed rules listed whenever data is insufficient. High-risk precision/recall/F1 return `null` when undefined. `run-evaluation-report.js --database smart_parking` ran read-only and reported `status: "schema_not_upgraded"` because live `smart_parking` has not been upgraded yet.

## 8. Recommendation scoring

Hybrid ranking (`rankMalls()` and `decisionScoreBreakdown()`) is functionally verified by unit and integration tests. No recommendation-accuracy claim is made: `evaluateRecommendationRanking()` returns `status: "no_labels"` until at least 10 labelled users are supplied from a documented user evaluation (`docs/testing/Evaluation_Framework.md`).

## 9. Evaluation script output

- Command: `cd backend && node scripts/run-evaluation-report.js --database smart_parking` (read-only transaction).
- Output (`docs/evidence/evaluation-report.json`, `docs/evidence/regression/12-evaluation-live.txt`): `status: "schema_not_upgraded"` — `interaction_logs` on live `smart_parking` does not yet have `data_source`, so real activity cannot be separated from seeded rows until the live upgrade is confirmed and run.

## 10. Trip concurrency

Verified by `backend/integration/db.itest.js` (concurrent same-mall creation, concurrent different-mall creation without `replace`, multi-user isolation, concurrent `replace=true`, rollback on failure, idempotent arrival/cancellation, and invalid state transitions).

## 11. Parking rates: coverage, provenance and cost estimation

- **Verification statuses:** `official_verified`, `operator_confirmed`, `manually_curated`, `user_reported`, `needs_review`, `expired`. Only the first two count as confirmed (`verified: true`). `needs_review` and `expired` rates are never priced.
- **Coverage (on `parkwise_e2e` / rehearsed upgrade):** 23 active car parks; 9 with structured rates; 14 without structured rates; 0 `official_verified`; 0 `operator_confirmed`; 9 `manually_curated`; 0 `user_reported`; 1 `needs_review` (Suria KLCC, flagged with an explanatory review note and unpriced in compare); 0 `expired`.
- **Holidays & time windows:** `PUBLIC_HOLIDAY_DATES` configures public-holiday dates; when unset, `pricingContext.holidayNote` warns drivers that holiday tariffs may differ. Time windows (including midnight-wrapping windows) are checked before pricing.
- **Admin workflow:** `GET /api/parking-rates/admin`, `GET /api/parking-rates/coverage`, `GET/POST /api/parking-rates/sources`, `POST /api/parking-rates`, `PATCH /api/parking-rates/:id` (409 on downgrade without `force=true`), `POST /api/parking-rates/:id/deactivate`, plus the Admin Rates screen verified in `admin.e2e.mjs`.

## 12. Database migrations and backup

- **Verified live backup:** `backups/smart_parking-2026-12-03T13-09-05-507Z.sql` (613,973 bytes, SHA-256 `e7ed5088e588486028a6b7acdbc5c198d428543db92c6b747391b77476de5413`), restored to a disposable database with 0 table-count mismatches (`docs/evidence/live-backup-manifest.json`).
- **Migration verification (`npm run verify:migrations`):**
  - SQL chain `001`–`013` applied cleanly; `002`–`013` are idempotent (`001` is baseline-only and changes nothing on rerun).
  - SQL chain vs runtime bootstrap: 0 column diffs, 0 index diffs, 0 foreign-key diffs.
  - Upgrade rehearsal on a copy of live `smart_parking`: idempotent (`[true, true]`), 0 orphan FKs; only legacy objects differ from a fresh install (`users.reset_token_hash`, `users.reset_token_expires`, `interaction_logs.fk_log_user`), preserved intentionally.
- **ERD:** `docs/erd/Parkwise_ERD.md` generated from `information_schema` (`13` tables, `17` foreign keys, legacy columns marked).
- **Live `smart_parking` status:** **Not yet upgraded.** Awaiting explicit user confirmation.

## 13. Frontend type-check and production build

`cd frontend && npm run build` (`tsc --noEmit && vite build`) passed with 0 errors (`docs/evidence/regression/06-frontend-build.txt`, 31 modules, built in 417 ms).

## 14. Browser end-to-end and accessibility results

All browser suites ran in headless Google Chrome via `playwright-core` against `parkwise_e2e` (with `DEMO_MODE=false`):

- **Driver E2E (`e2e/browser.e2e.mjs`):** `57 pass, 0 fail, 6 observed` across desktop (1440×900), tablet (820×1180), mobile (390×844) and small-phone (320×640). Output: `docs/evidence/regression/07-e2e-driver.txt` and `docs/evidence/browser/browser-e2e-results.json`.
- **Admin E2E (`e2e/admin.e2e.mjs`):** `32 pass, 0 fail, 0 observed` — all 10 admin pages with axe-core, Rates CRUD / step validation / evidence & downgrade guard / deactivation, driver 403s, session revocation, "Sign out of all devices", and `#reset=` dialog with axe-core. Output: `docs/evidence/regression/08-e2e-admin.txt` and `docs/evidence/browser/admin-e2e-results.json`.
- **Driver Accessibility (`e2e/a11y.e2e.mjs`):** `30 pass, 0 fail, 0 observed` — axe-core WCAG 2.x A/AA scans across landing, signed-in home, expanded card, account menu, Profile, Saved, Trips, Alerts, and all 5 dialogs at desktop and mobile widths. Output: `docs/evidence/regression/09-e2e-a11y.txt` and `docs/evidence/browser/a11y-results.json`.
- **Limitations:** Headless Chrome only (no Firefox, Safari or real devices); automated axe-core does not replace manual VoiceOver testing (`docs/testing/VoiceOver_Manual_Checklist.md` is not yet executed).

## 15. External API configuration status

Google Maps / Places / Routes remain configured via `GOOGLE_MAPS_API_KEY` in `backend/.env` (previously verified in `docs/evidence/external-api-status.json`). SMTP is not configured in `backend/.env`; real email delivery is unverified.

## 16. Security, password reset and dependency audit

- **Password reset:** `POST /api/auth/forgot-password` returns `{ deliveryConfigured: false }` and creates no token when SMTP is unconfigured. When SMTP is configured (mock-tested in `auth.itest.js`), it returns a neutral response for known and unknown emails, stores only the SHA-256 token hash, sends `APP_BASE_URL/#reset=<token>` asynchronously, voids the token on send failure, and never logs the raw token. (Note: a small timing difference remains from the DB insert for known accounts.)
- **Session revocation:** `users.session_version` is embedded as `sv` in JWTs and checked against the database on every authenticated request. Password change, password reset, and `POST /api/auth/logout-all` increment `session_version`, immediately invalidating older tokens; role demotion also takes effect immediately.
- **Dependency audits (`docs/evidence/regression/10-audit-*.txt`):**
  - `e2e`: 0 vulnerabilities.
  - `backend`: 2 moderate `qs` advisories via `express` (`4.22.2`).
  - `frontend`: 2 high advisories (`vite` `<=6.4.3`, `source-map-js` `1.0.0 - 1.2.1`).

## 17. Exact commands and outputs (2026-12-03 / 2026-12-04 regression)

| Suite | Command | Date (UTC) | Environment | Result | Output file | Limitations |
|---|---|---|---|---|---|---|
| Backend unit | `cd backend && npm test` | 2026-12-03 | Node 22.12.0 | 111 pass, 0 fail, 0 skipped | `docs/evidence/regression/01-backend-unit.txt` | Unit fixtures only |
| Backend integration | `cd backend && npm run test:integration` | 2026-12-03 | Node 22.12.0, MySQL 8.4.5 (disposable DBs) | 39 pass, 0 fail, 0 skipped | `docs/evidence/regression/02-backend-integration.txt` | Mock SMTP; no live Google calls |
| Migrations | `cd backend && npm run verify:migrations` | 2026-12-03 | Node 22.12.0, MySQL 8.4.5 (`parkwise_verify_*`) | Pass (0 diffs vs bootstrap, 0 orphans) | `docs/evidence/regression/03-migrations.txt` | Rehearsal on copy; live DB untouched |
| OpenAPI coverage | `cd backend && npm run openapi:check` | 2026-12-03 | Node 22.12.0 | Pass (60/60 operations match) | `docs/evidence/regression/04-openapi-check.txt` | Route-level coverage |
| OpenAPI lint | `npx -y @redocly/cli@latest lint docs/api/openapi.yaml --format=summary` | 2026-12-04 | Node 22.12.0 | Pass (0 errors, 6 warnings) | `docs/evidence/regression/11-openapi-lint.txt` | Static spec lint |
| ERD check | `cd backend && node scripts/generate-erd.js --database parkwise_e2e --compare smart_parking --check` | 2026-12-03 | Node 22.12.0, MySQL 8.4.5 | Pass (matches `parkwise_e2e`) | `docs/evidence/regression/05-erd-check.txt` | Compares against un-upgraded live DB |
| Frontend build | `cd frontend && npm run build` | 2026-12-03 | Node 22.12.0, Vite 6.4.3 | Pass (`tsc --noEmit` + build, 0 errors) | `docs/evidence/regression/06-frontend-build.txt` | — |
| Driver E2E | `cd e2e && node browser.e2e.mjs` | 2026-12-04 | Headless Chrome, `parkwise_e2e` | 57 pass, 0 fail, 6 observed | `docs/evidence/regression/07-e2e-driver.txt` | Chrome only; emulated viewports |
| Admin E2E | `cd e2e && node admin.e2e.mjs` | 2026-12-04 | Headless Chrome, `parkwise_e2e` | 32 pass, 0 fail, 0 observed | `docs/evidence/regression/08-e2e-admin.txt` | Chrome only |
| Driver a11y | `cd e2e && node a11y.e2e.mjs` | 2026-12-04 | Headless Chrome, axe-core 4.14.1, `parkwise_e2e` | 30 pass, 0 fail, 0 observed | `docs/evidence/regression/09-e2e-a11y.txt` | Automated WCAG only; no VoiceOver |
| Evaluation (live RO) | `cd backend && node scripts/run-evaluation-report.js --database smart_parking` | 2026-12-04 | Node 22.12.0, MySQL 8.4.5 (read-only) | Pass (`schema_not_upgraded`) | `docs/evidence/regression/12-evaluation-live.txt` | Live DB not yet upgraded |
| Dependency audits | `npm audit` in `backend`, `frontend`, `e2e` | 2026-12-04 | npm | `e2e`: 0; `backend`: 2 mod; `frontend`: 2 high | `docs/evidence/regression/10-audit-*.txt` | Advisories remain open |

## 18. Evidence index and changed files

- Regression logs: `docs/evidence/regression/` (`01`–`12`, `started-at.txt`, `e2e-started-at.txt`, `environment.txt`).
- Browser JSON & screenshots: `docs/evidence/browser/` (`browser-e2e-results.json`, `admin-e2e-results.json`, `a11y-results.json`, screenshots).
- Backup manifest: `docs/evidence/live-backup-manifest.json` (backup file in git-ignored `backups/`).
- Evaluation report & framework: `docs/evidence/evaluation-report.json`, `docs/testing/Evaluation_Framework.md`, `docs/testing/recommendation-labels.example.json`.
- Manual accessibility checklist: `docs/testing/VoiceOver_Manual_Checklist.md`.
- Schema & API docs: `database/README.md`, `docs/erd/Parkwise_ERD.md`, `docs/api/openapi.yaml`.

## 19. Requirements that remain incomplete or blocked

1. **Live `smart_parking` upgrade (awaiting confirmation).** Verified backup exists and rehearsal passed; not applied to `smart_parking` until explicitly confirmed.
2. **Real SMTP delivery (`BLOCKED_EXTERNAL`).** Mock-tested; requires real SMTP credentials to verify end-to-end delivery.
3. **Parking-rate coverage & official verification (`PARTIAL`).** 9/23 car parks structured, 0 officially verified, Suria KLCC `needs_review`.
4. **Empirical PDI validation (`BLOCKED_EXTERNAL`).** Requires operator/sensor occupancy ground truth.
5. **Real-world forecast & recommendation evaluation (`BLOCKED_EXTERNAL`).** Requires ≥14 days of real post-upgrade activity and ≥10 labelled users.
6. **Human usability study (`BLOCKED_EXTERNAL`) & manual VoiceOver testing (`MISSING`).**
7. **Cross-browser & real-device testing (`PARTIAL`).** Only headless Chrome was tested.
8. **Dependency advisories & `.gitignore`.** 2 moderate `qs` advisories (`backend`), 2 high advisories (`frontend`), and `.env.example` is matched by `.gitignore`.

## 20. Viva demonstration instructions

1. **Prepare a disposable database (never touch `smart_parking` during a demo):**
   ```bash
   cd backend && node scripts/prepare-e2e-db.js
   ```
2. **Start backend and frontend:**
   ```bash
   cd backend && TEST_DB_NAME=parkwise_e2e node src/server.js
   cd frontend && npm run dev
   ```
   Confirm the backend logs `API listening on 4000 (database: parkwise_e2e)`.
3. **Demonstrate:**
   - Honest PDI wording and insufficient-data handling (no invented scores).
   - Compare 2–3 car parks (structured rate pricing, `pricingContext.holidayNote`, Suria KLCC `needs_review` unpriced).
   - Admin console (`e2e-admin@parkwise.test` from `e2e/.e2e-accounts.json`): Rates coverage, step validation, evidence requirement, downgrade guard (`force=true`).
   - Security: Profile → "Sign out of all devices" and `#reset=` dialog.
   - Automated evidence: `cd backend && npm test && npm run test:integration && npm run verify:migrations && npm run openapi:check`.
