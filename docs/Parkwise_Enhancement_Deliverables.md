# Parkwise — Final Enhancement Deliverables (Phases 1–5 & Cross-Cutting)

## 1. Architecture Overview

```mermaid
flowchart LR
  subgraph Client["Frontend (React 18 + TypeScript + Vite)"]
    UI["Driver UI (main.tsx, driverExtras.tsx)"]
    AdminUI["Admin Dashboard (admin.tsx)"]
  end

  subgraph API["Backend (Node.js ESM + Express)"]
    MW["Security Headers + CORS Allowlist + JSON 100kb + Rate Limiters"]
    Auth["/api/auth (JWT + Single-Use Reset Tokens)"]
    Malls["/api/malls & /api/malls/compare (Duration Cost + PDI)"]
    Trips["/api/trips (MySQL Row-Locked Transactions)"]
    Admin["/api/admin (Real vs Synthetic Provenance)"]
    Places["/api/places & Route ETA (TTL Cache + 4.5s Timeout)"]
  end

  subgraph Services["Domain Services"]
    Demand["demand.js (PDI, Decay, Forecast, Decision Score)"]
    Rates["parkingRates.js (Structured Rates, Duration Cost, Freshness)"]
    Eval["evaluation.js (Sensitivity + Chronological Forecast Eval)"]
  end

  subgraph Data["MySQL Database"]
    DB[("malls, parking_facilities, parking_rates,\nusers, password_reset_tokens,\ninteraction_logs (data_source),\ntrip_plans (data_source), notifications,\nsituation_reports, mall_events, saved_malls")]
  end

  UI --> MW
  AdminUI --> MW
  MW --> Auth & Malls & Trips & Admin & Places
  Malls --> Demand & Rates
  Admin --> Demand
  Auth & Malls & Trips & Admin --> DB
```

---

## 2. Database & Migration Summary (ERD Updates)

Migrations `database/schema/001_initial.sql` through `012_data_source_separation.sql` (mirrored idempotently in `backend/src/config/ensureSchema.js`):

- **`011_password_reset_tokens.sql`**: Added `password_reset_tokens (id, user_id FK -> users, token_hash UNIQUE, expires_at, used_at, created_at)` for single-use expiring password resets.
- **`012_data_source_separation.sql`**: Added `data_source ENUM('real', 'synthetic') NOT NULL DEFAULT 'real'` and composite indexes (`idx_interaction_logs_source_created`, `idx_trip_plans_source_status`) to `interaction_logs` and `trip_plans`. Historical demo samples seeded by `ensureHistoricalDemandSamples()` are tagged `'synthetic'`.

---

## 3. API Documentation

Full OpenAPI 3.0.3 specification: [`docs/api/openapi.yaml`](api/openapi.yaml).

Key endpoints added/updated:
- `POST /api/auth/forgot-password` — non-enumerating reset request, stores SHA-256 token hash.
- `POST /api/auth/reset-password` — atomic transactional token validation + password update.
- `GET /api/malls/compare?mallIds=1,2,3&durationMinutes=120` — side-by-side comparison with duration-based `estimatedCost`.
- `GET /api/admin/summary?source=all|real|synthetic` — admin KPIs + `dataSourceBreakdown` (`real1h`, `synthetic1h`, `realTotal`, `syntheticTotal`).
- `POST /api/trips`, `POST /api/trips/:id/{navigate,arrive,cancel}` — atomic row-locked transactions with state transition enforcement.

---

## 4. Algorithm & Formula Documentation

### 4.1 Parking Demand Index (PDI)
- **Nature**: Behaviour-derived crowding-risk estimate (`0–100`), **not** vacant-bay occupancy.
- **Signal weights** (1-hour window, per-user deduplicated per signal type):
  - `search = 2`, `view = 3`, `navigation = 7`, `favourite = 1`.
- **Time decay**: `<= 20 min: 1.0`, `<= 40 min: 0.55`, `<= 60 min: 0.25`, `> 60 min: 0`.
- **Trip pressure**: `PLANNING / NAVIGATING (+8)`, `ARRIVED within 2h (+5)`, `CANCELLED within 1h (-4)`.
- **Risk thresholds**: `0–24 Low`, `25–59 Moderate`, `60–79 High`, `80–100 Very high`.

### 4.2 Duration-Based Parking Cost Estimation
- Billable hours: `ceil(durationMinutes / 60)` (59 min = 1h, 60 min = 1h, 61 min = 2h).
- Enforces active status, `validFrom`/`validUntil`, `dayType`, and `vehicleType`.
- Applies `flatAmount`, progressive `firstHourAmount + (h - 1) * subsequentHourAmount`, and `dailyMaxAmount` cap.
- Never assumes missing subsequent-hour rates are free (returns `available: false`).

---

## 5. Test Evidence

- **Backend unit & HTTP integration tests**: `cd backend && npm test` -> **59/59 passed** (`0` failures).
  - Covers PDI, decay, trip pressure, forecast, structured rates, duration cost boundaries, password reset tokens, rate limiter 429, trip transitions, CORS allowlist, multi-user ranking divergence, and route ETA validation/fallbacks.
- **Frontend typecheck**: `cd frontend && npm run typecheck` -> **Passed** (`0` errors).
- **Frontend production build**: `cd frontend && npm run build` -> **Passed**.

---

## 6. Reproducible Evaluation Results

Generated via `node backend/scripts/run-evaluation-report.js`:

- **PDI Sensitivity (±25% perturbation on baseline score 79 / High)**:
  - Largest sensitivity: `navigationRequests` (`±11` pts), followed by `inbound` trips (`±4`), `views` (`±3`), `searches` (`±2`), `favourites` / `occupying` / `cancelled` (`±1`).
- **Chronological Forecast Evaluation (70/30 chronological split, `n = 20`, 14 train / 6 test, `2026-11-01` to `2026-11-29`)**:
  - `parkwise_blended`: MAE `10.27`, RMSE `11.20`, Category Accuracy `0.83`, High-Risk F1 `1.00`.
  - `persistence` baseline: MAE `25.67`, RMSE `27.99`, Category Accuracy `0.33`, High-Risk F1 `0.57`.
  - `seasonal_average` baseline (on repeating synthetic pattern): MAE `0.00`, RMSE `0.00`, Category Accuracy `1.00`, High-Risk F1 `1.00`.
- **Duration Cost Boundary Checks** (`RM4` first hr, `RM2` subsequent hr, `RM12` daily max):
  - `59 min -> RM4`, `60 min -> RM4`, `61 min -> RM6`, `600 min -> RM12 (capped)`.

---

## 7. Deployment & Setup Guide

1. Copy `.env.example` to `.env` and configure `DB_*`, `JWT_SECRET`, `CORS_ORIGINS`, `PASSWORD_RESET_TTL_MINUTES`, and optional `GOOGLE_MAPS_API_KEY` / `GOOGLE_ROUTES_API_KEY`.
2. Start MySQL and run `cd backend && npm install && npm run dev` (auto-runs idempotent schema bootstrap and seeds catalog/rates/historical synthetic samples).
3. Start frontend: `cd frontend && npm install && npm run dev`.
4. Verify: `cd backend && npm test` and `cd frontend && npm run typecheck && npm run build`.

---

## 8. Viva Demonstration Script

1. **Problem & Objective**: Explain why Parkwise provides behaviour-derived crowding-risk estimates (PDI) instead of requiring costly bay sensors.
2. **Map & Catalogue**: Search a mall, show catalogue car parks, PDI badge, confidence, and disclaimer.
3. **PDI & Activity**: Trigger interactions/trip planning and show how PDI updates with per-user deduplication and time decay.
4. **Comparison & Duration Cost**: Select 2–3 car parks, open Compare, change **Intended stay** (`1 hr` -> `4 hrs` -> `10 hrs`), and highlight verified/unverified provenance and daily cap.
5. **Trip Lifecycle**: Plan a trip, navigate, arrive, and show trip history & notifications.
6. **Admin Provenance**: Log in as admin, show `All` vs `Real only` vs `Synthetic / demo only` filter and activity provenance counts.
7. **Limitations & Future Work**: Discuss no live bay sensors, SMTP email wiring for password reset, and real-world longitudinal evaluation.

---

## 9. Final Known Limitations

- **No live vacant-bay sensor feed**: PDI is strictly an activity-derived crowding-risk estimate.
- **Email delivery for password reset**: Tokens are generated, SHA-256 hashed, and stored with expiry/single-use enforcement, but outbound SMTP delivery is not yet wired.
- **External Google APIs**: Require valid API keys in `.env`; straight-line distance fallback is used when Google Routes is unconfigured or times out.
- **Synthetic evaluation series**: The CLI evaluation script demonstrates the chronological evaluation pipeline on a controlled synthetic series; real-world forecast accuracy requires longitudinal production logs.
