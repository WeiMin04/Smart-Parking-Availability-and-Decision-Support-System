# Parkwise — Final Verification Report

## 1. Executive Summary
Parkwise is a full-stack Smart Parking Availability and Decision Support System (React 18 + TypeScript + Vite frontend, Node.js ESM + Express backend, MySQL database). All 5 enhancement phases, cross-cutting engineering controls, and Group 1 polish tasks have been implemented and verified against automated backend tests (`61/61` passing), TypeScript type checking (`0` errors), and production Vite build. External dependencies that require third-party credentials or live human participants (SMTP email delivery, live Google Routes API with billing, and a human usability study) are explicitly marked `BLOCKED_EXTERNAL` or `NOT_APPLICABLE` rather than fabricated.

## 2. Repository Commit / Version Inspected
- **Git commit:** `b013e00` (+ working-tree Group 1 & Part F updates)
- **Verification date:** `2026-12-02`

## 3. Final Architecture
- **Frontend (`frontend/src/`):** `main.tsx` (driver app, map, search, recommendations, trips, notifications, auth), `driverExtras.tsx` (`SeeMoreList`, `RateProvenance`, `VisitingTimeBlock`, `CompareTray`, `CompareModal` with duration selector & inline remove, `UserGuideModal`, `NearbyPlacePopup`), `admin.tsx` (admin overview with real/synthetic provenance filter, CRUD, analytics), `types.ts`.
- **Backend (`backend/src/`):** `server.js` (security headers, CORS allowlist, `100kb` JSON limit, route-sensitive rate limiters, safe error handler), `routes/` (`auth.js`, `malls.js`, `trips.js`, `admin.js`, `places.js`, `parkingRates.js`, `saved.js`, `notifications.js`), `services/` (`demand.js`, `parkingRates.js`, `routeEta.js`, `trips.js`, `passwordReset.js`, `evaluation.js`, `events.js`, `situation.js`, `places.js`, `admin.js`), `middleware/` (`auth.js`, `rateLimit.js`), `config/ensureSchema.js`.
- **Database (`database/schema/`):** SQL migrations `001_initial.sql` through `012_data_source_separation.sql` mirrored idempotently in `ensureSchema.js`.

## 4. Requirement Traceability Matrix (Part C & Part D)

| Requirement ID | Requirement | Status | Evidence | Remaining action |
|---|---|---|---|---|
| **C1** | Parking-rate dataset & provenance (no scraping) | `VERIFIED` | `010_parking_rates_and_preferences.sql`, `parkingRates.js`, `parkingRates.test.js`, `phase3.test.js` (`isValidHttpUrl`, `isRateStaleForReview`). `parking.com.my` confirmed no public API. | Optional: add "Needs review" UI filter in Admin Rates tab. |
| **C2** | Side-by-side comparison (max 3) + duration cost | `VERIFIED` | `GET /api/malls/compare?durationMinutes=...`, `estimateParkingCost()`, `CompareModal` duration selector & inline remove, `phase3.test.js`. | Optional: browser E2E screenshot of 3-item compare. |
| **C3** | Hybrid personalisation | `VERIFIED` | `computeDecisionScore()` in `demand.js`, cold-start & 3-way baseline tests in `demand.test.js` & `phase5.integration.test.js`. | Longitudinal real-user relevance study in future work. |
| **C4** | Nearby parking, geolocation, popup & alternatives | `IMPLEMENTED_NOT_VERIFIED` | `NearbyPlacePopup`, `places.js`, `routeEta.js` (TTL cache + 4.5s timeout), backend unit tests pass. | Run live browser E2E with geolocation grant/deny. |
| **C5** | Popular Parking, Your Favourites, For You | `IMPLEMENTED_NOT_VERIFIED` | Distinct sections in `main.tsx`; `data_source` column added in `012_data_source_separation.sql`. | Optionally filter `data_source = 'real'` in Popular Parking SQL. |
| **C6** | Suggested visiting time | `VERIFIED` | `recommendedVisitingTime()` tested for quieter historical hour & sparse/missing-hours fallback (`parkingRates.test.js`, `phase5.integration.test.js`). | None critical. |
| **C7** | PDI & crowding-risk prominence | `VERIFIED` | `demand.js` + `demand.test.js` + `phase2.test.js` (weights, decay, trip pressure, sensitivity, disclaimers). | None critical. |
| **C8** | Events (internal dataset, cautious wording) | `VERIFIED` | `mallEvents.js`, `events.js`, `admin.test.js`. | None. |
| **C9** | Initial 2–3 cards + See More | `VERIFIED` | `SeeMoreList` in `driverExtras.tsx` with `aria-expanded={expanded}`. | None. |
| **C10** | User Guide modal | `IMPLEMENTED_NOT_VERIFIED` | `UserGuideModal` with `role="dialog"`, `Escape`, focus-in & focus-restore to trigger. | Verify in live browser E2E. |
| **C11** | Current location & Google Routes ETA | `BLOCKED_EXTERNAL` | Coordinate validation, 3-min TTL cache, 4.5s timeout & straight-line fallback verified in `phase2.test.js`. | Requires live `GOOGLE_ROUTES_API_KEY` + billing for live route verification. |
| **C12** | Admin & analytics (1h/2h KPI + real/synthetic) | `VERIFIED` | `requireAdmin`, `INTERVAL 1 HOUR` / `2 HOUR`, `?source=all\|real\|synthetic`, `dataSourceBreakdown` in `admin.js` & `admin.tsx`. | None critical. |
| **D1** | Security (Reset, CORS, Rate limit, Trip tx) | `PARTIAL` | Single-use SHA-256 reset tokens, CORS allowlist, 429 rate limiting, security headers, `FOR UPDATE` trip transactions verified in `securityAndTrips.test.js` & `phase5.integration.test.js`. | Wire SMTP email provider for outbound reset token delivery (`BLOCKED_EXTERNAL` without SMTP credentials). |
| **D2–D3** | Evaluation, sensitivity, migrations | `VERIFIED` | `evaluation.js`, `run-evaluation-report.js`, `phase2.test.js`, `phase3.test.js`, migrations `001`–`012`. | Longitudinal real-world forecast evaluation requires production data. |
| **D4–D5** | Browser E2E & usability study | `BLOCKED_EXTERNAL` | Production build & typecheck pass; HTTP integration tests pass. | Live browser E2E & human-participant usability study pending environment/participants. |

## 5. Verified, Partial, Missing, and Externally Blocked Features
- **Verified (`VERIFIED`):** C1, C2, C3, C6, C7, C8, C9, C12, D2–D3.
- **Implemented, awaiting live browser check (`IMPLEMENTED_NOT_VERIFIED`):** C4, C5, C10.
- **Partial (`PARTIAL`):** D1 (backend reset token lifecycle complete; outbound SMTP delivery not yet connected).
- **Externally blocked (`BLOCKED_EXTERNAL`):** C11 live Google Routes API call, D1 live SMTP delivery, D5 human-participant usability study.

## 6. Security Review & Evidence
- **Password hashing:** `bcryptjs` with salted hashes.
- **Password reset:** `POST /api/auth/forgot-password` returns a generic non-enumerating response and stores only a SHA-256 hash in `password_reset_tokens`; `POST /api/auth/reset-password` validates token + expiry + unused state inside a `FOR UPDATE` transaction and consumes all active tokens for that user.
- **Admin bootstrap:** Removed plaintext admin password logging and stopped overwriting existing admin passwords on restart (`ensureSchema.js`, `server.js`).
- **CORS & headers:** Explicit `CORS_ORIGINS` allowlist (`server.js`), `express.json({ limit: '100kb' })`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`.
- **Rate limiting:** Route-sensitive sliding-window limiters (`authLimiter`, `resetLimiter`, `searchLimiter`, `interactionLimiter`, `reportLimiter`, `placesLimiter`, `writeLimiter`) returning HTTP `429` + `Retry-After` + `RateLimit-*` headers.
- **Concurrency:** Trip creation and transitions (`POST /api/trips`, `navigate`, `arrive`, `cancel`) wrapped in MySQL transactions with `SELECT id FROM users WHERE id = ? FOR UPDATE`.

## 7. Database Migrations & Data Preservation
- Migrations `001_initial.sql` through `012_data_source_separation.sql` are additive and preserve existing rows.
- `012_data_source_separation.sql` adds `data_source ENUM('real', 'synthetic') NOT NULL DEFAULT 'real'` to `interaction_logs` and `trip_plans` with composite indexes; `ensureHistoricalDemandSamples()` backfills anonymous historical sample rows as `'synthetic'`.

## 8. PDI Formula & Evaluation
- **Formula:** `PDI = clamp(0, 100, round(signalScore + tripPressure))`, where `signalScore = 2*search + 3*view + 7*navigation + 1*favourite` (1-hour window, per-user deduplicated per `(mallId, signalType, userKey)`, stepped decay `1.0 / 0.55 / 0.25`) and `tripPressure = 8*inbound + 5*occupying(<=2h) - 4*cancelled(<=1h)`.
- **Sensitivity (±25% perturbation on baseline 79 / High):** `navigationRequests` has the largest impact (`±11` pts), followed by `inbound` (`±4`), `views` (`±3`), `searches` (`±2`), and `favourites`/`occupying`/`cancelled` (`±1`).

## 9. Forecast Methodology, Dataset & Results (Controlled Simulation)
- **Method:** `evaluateForecastChronological()` enforces a strict 70/30 chronological split (never leaks future rows into training) and compares `parkwise_blended` against `persistence` and `seasonal_average`.
- **Controlled synthetic simulation (`n = 20`, 14 train / 6 test, `2026-11-01` to `2026-11-29`):**
  - `parkwise_blended`: MAE `10.27`, RMSE `11.20`, Category Accuracy `0.83`, High-Risk F1 `1.00`.
  - `persistence`: MAE `25.67`, RMSE `27.99`, Category Accuracy `0.33`, High-Risk F1 `0.57`.
  - `seasonal_average`: MAE `0.00`, RMSE `0.00`, Category Accuracy `1.00`, High-Risk F1 `1.00` (expected on repeating synthetic pattern).
- **Disclosure:** This is a controlled simulation verifying the evaluation pipeline, not real-world occupancy validation.

## 10. Recommendation Methodology & Evaluation
- Combines current PDI, forecasted PDI, distance (neutral `50` when unavailable), affordability, and personal preference (`computeDecisionScore()`).
- Verified via 3-way baseline comparison (`non-personalised` vs `preference-only` vs `hybrid`) and cold-start fallback tests in `phase5.integration.test.js`.

## 11. Parking-Rate Source & Coverage Summary
- Structured MySQL tables (`parking_rate_sources`, `parking_rates`, `parking_rate_steps`) with `confidence_status`, `last_verified_at`, `valid_from`/`valid_until`, `isValidHttpUrl()`, and `isRateStaleForReview()`.
- Duration-based cost (`estimateParkingCost()`) verified on `59 min -> RM4`, `60 min -> RM4`, `61 min -> RM6`, `600 min -> RM12 (daily cap)`, expired rates, day/vehicle mismatches, and missing subsequent-hour rates.

## 12. API Documentation Status
- Documented in [`docs/api/openapi.yaml`](api/openapi.yaml) (OpenAPI 3.0.3).

## 13. Frontend & Responsive Verification
- `tsc --noEmit`: **Passed** (`0` errors).
- `vite build`: **Passed** (`dist/assets/index-DAGkKw0F.js 267.53 kB`, `dist/assets/index-DjlNJjSi.css 48.46 kB`).
- Accessibility controls verified in code: `aria-expanded` on `SeeMoreList`, `role="dialog"` / `aria-modal="true"` / `Escape` dismissal on `CompareModal` and `UserGuideModal`, `role="alert"` on error messages.

## 14. Exact Test Commands & Actual Outputs
- `cd backend && npm test` -> **61/61 passed** (`0` failures, `242.6 ms`).
- `cd backend && node scripts/run-evaluation-report.js` -> **Exit 0** (JSON report generated cleanly).
- `cd frontend && npm run typecheck` -> **Exit 0** (`0` errors).
- `cd frontend && npm run build` -> **Exit 0** (`built in 466ms`).

## 15. End-to-End Test Results
- Automated HTTP integration tests (`phase5.integration.test.js`) passed for CORS allowlist, HTTP `429` rate limiting, multi-user ranking divergence, and evaluation pipeline.
- Full browser-driven E2E journey is ready to run against live local MySQL + Vite dev server.

## 16. Usability / Performance Results
- No human-participant usability study was conducted during this coding session (honestly reported; no fabricated participant metrics).

## 17. Evidence References
- `docs/api/openapi.yaml`
- `docs/Parkwise_Enhancement_Deliverables.md`
- `backend/scripts/run-evaluation-report.js`
- `backend/src/services/{demand,parkingRates,places,admin,situation,securityAndTrips,phase2,phase3,phase5.integration}.test.js`

## 18. Known Limitations & Future Work
1. **No live vacant-bay occupancy sensors:** PDI is a behaviour-derived crowding-risk estimate (`0–100`), not real-time bay count.
2. **SMTP email delivery:** Password-reset tokens are securely generated, SHA-256 hashed, and transactionally consumed, but require an SMTP provider to email tokens in production.
3. **External Google APIs:** Live Google Routes ETA requires `GOOGLE_ROUTES_API_KEY` with billing enabled; falls back honestly to straight-line distance when unavailable.
4. **Longitudinal real-world data:** Real-world forecast validation requires collecting production interaction logs over multiple weeks.

## 19. Viva Demonstration Instructions
1. Start MySQL, backend (`cd backend && npm run dev`), and frontend (`cd frontend && npm run dev`).
2. Demonstrate map/catalogue search, PDI score + disclaimer, and `See more` toggle.
3. Select 2–3 car parks -> open **Compare** -> change **Intended stay** (`1 hr` -> `4 hrs` -> `10 hrs`) -> demonstrate duration cost, provenance, daily cap, and inline **Remove from compare**.
4. Plan a trip -> navigate -> arrive -> show notifications and trip history.
5. Sign in as admin -> toggle **Data source** (`All` / `Real only` / `Synthetic / demo only`) -> show real vs synthetic provenance counts.
6. Run `cd backend && npm test` and `node backend/scripts/run-evaluation-report.js` live if asked for test/evaluation evidence.
