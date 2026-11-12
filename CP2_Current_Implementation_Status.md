# Parkwise – CP2 Current Implementation Status Audit

**Project:** Smart Parking Availability and Decision Support System (Parkwise)  
**Audit date:** 3 November 2026  
**Workspace inspected:** `/Applications/GitHub/Smart-Parking-Availability-and-Decision-Support-System`  
**Method:** Source-code inspection of frontend, backend routes/services, schema SQL, and config. Documentation (`README.md`, blueprints) was used only as secondary context. Features are marked implemented only when verified in code.  
**Constraint:** This report does not invent credentials. Secrets found in local env files are not reproduced here.

**Status legend**

| Status | Meaning |
| --- | --- |
| Fully implemented | End-to-end path exists in frontend + backend (and schema where needed) |
| Partially implemented | Core logic or UI exists but is incomplete, unused, misleading, or weakly wired |
| Planned / documented only | Mentioned in docs or types but not built in application code |
| Not implemented | No meaningful source implementation found |

---

## Part 1: Project Architecture

### 1. Frontend technology and structure

| Item | Evidence |
| --- | --- |
| Stack | React 18 + TypeScript + Vite (`frontend/package.json`) |
| Entry / driver UI | Single SPA: `frontend/src/main.tsx` (view state, not React Router) |
| Admin UI | Same SPA branch: `frontend/src/admin.tsx` when `user.role === 'admin'` |
| Styles | Global CSS: `frontend/src/styles.css` |
| Maps helpers | `frontend/src/googleMap.tsx`, `frontend/src/maps.ts` |
| API client | `frontend/src/api.ts` (`apiFetch`, Bearer token) |
| Types | `frontend/src/types.ts` |

**Driver views (state machine):** `home`, `saved`, `trips`, `notifications`, `profile` (`AppView` in `types.ts`). Guests see a marketing landing only (`if (!user)` block in `main.tsx`); signed-in drivers get the planner.

**Admin views:** `dashboard`, `demand`, `interactions`, `trips`, `malls`, `parking`, `events`, `users`, `profile`, mall drill-down (`AdminView` in `admin.tsx`).

There is **no** `react-router` dependency. Navigation is button-driven `goTo(view)`.

### 2. Backend technology and structure

| Item | Evidence |
| --- | --- |
| Stack | Node.js (ESM) + Express (`backend/package.json`, `"type": "module"`) |
| Entry | `backend/src/server.js` |
| Routes | `backend/src/routes/{auth,malls,admin,notifications,saved,trips,places}.js` |
| Services | `backend/src/services/{demand,trips,situation,events,places,admin}.js` |
| Middleware | `backend/src/middleware/auth.js` (`requireAuth`, `attachOptionalUser`, `requireAdmin`) |
| Config / bootstrap | `backend/src/config/{db,ensureSchema,mallCatalog,mallEvents}.js` |

On startup, `server.js` runs: `ensureAppTables` → `ensureMallCatalog` → `ensureTodayEvents` → `ensureHistoricalDemandSamples` → `ensureAdminUser`, then listens on `PORT` (default **4000**).

### 3. Database technology, tables and relationships

- **DBMS:** MySQL (`mysql2` in `backend/src/config/db.js`).
- **Database name:** `smart_parking` (`database/schema/001_initial.sql`).
- **Schema sources:** versioned SQL under `database/schema/`, plus runtime `CREATE TABLE IF NOT EXISTS` / `ALTER` in `ensureSchema.js` (authoritative for running apps that boot via `npm start`).

**Core tables (verified in schema + ensureSchema):**

| Table | Role |
| --- | --- |
| `users` | Drivers and admins; optional `usual_mall_id` |
| `malls` | Catalog lots (name historical); `latitude`/`longitude`/`status` |
| `parking_facilities` | Per-lot parking facts; `layout_description`, `status` |
| `interaction_logs` | Behaviour for PDI / preference |
| `notifications` | Demand / forecast / event messages |
| `saved_malls` | Favourites |
| `trip_plans` | Plan → navigate → arrive / cancel |
| `mall_events` | Operator “busy today” events |
| `situation_reports` | Short-lived community notes |

Relationships (logical): users 1—N logs/trips/notifications/reports; malls 1—N parking_facilities, logs, trips, events, reports; users N—M malls via `saved_malls`.

### 4. Frontend–backend communication

- Base URL: Vite proxy / direct `http://localhost:4000/api` (see `frontend/src/api.ts` and Vite config).
- JSON REST over HTTP; `Authorization: Bearer <jwt>` for protected routes.
- CORS: `cors({ origin: true })` in `server.js` (any origin with credentials-style flexibility).

### 5. External APIs and third-party integrations

| Integration | Status | Code |
| --- | --- | --- |
| Google Maps JavaScript API + TrafficLayer | Implemented | `googleMap.tsx`; key via `GET /api/places/map-config` |
| Google Places API (New) text / nearby / details | Implemented | `backend/src/services/places.js` |
| Google Maps directions / place deep links | Implemented | `frontend/src/maps.ts` (`mapsDirectionsUrl`, `mapsPlaceUrl`) |
| HERE | **Not implemented** | No HERE SDK/API usage in source |
| Grab | **Not implemented** | No Grab SDK/API usage in source |
| Email / SMS push | **Not implemented** | Password reset is in-app only (`POST /api/auth/reset-password`) |
| Waze embed helpers | Present but unused by live map path | `mapsTrafficEmbedSrc` in `maps.ts`; UI uses Google JS API |

### 6. Authentication and authorisation

| Mechanism | Implementation |
| --- | --- |
| Registration / login | `POST /api/auth/register`, `POST /api/auth/login` → JWT + user payload |
| Password hashing | `bcryptjs` |
| JWT verification | `jwt.verify(..., process.env.JWT_SECRET)` in `middleware/auth.js` |
| Optional auth | `attachOptionalUser` on some mall routes |
| Admin gate | `router.use(requireAuth, requireAdmin)` on **all** `/api/admin/*` |
| Roles | `users.role` ENUM `driver` \| `admin` |
| Session storage (client) | `localStorage` via `SESSION_KEY` in `main.tsx` |

**Security notes (no secrets printed):** admin password is re-hashed from env (or a code default) on every boot in `ensureAdminUser()`; startup logs the admin email and plaintext password to the console (`server.js`). That is a demo convenience and a risk if logs are shared.

### 7. Main data flow (interactions → PDI → recommendations → notifications)

```text
Driver action (search / view / favourite / plan / navigate / arrive / cancel)
        │
        ▼
interaction_logs  (+ trip_plans for trip pressure)
        │
        ▼
loadDemandContext() + uniqueDecayedCounts() + tripPressureFromRows()
        │
        ▼
PDI 0–100 + band + leaveHomeDecision()   [demand.js]
        │
        ├── UI: demand chip, meter, breakdown, decision card
        │
        ├── rankMalls() / for-you + alternatives (preference + forecast quietness)
        │
        └── shouldNotify* → INSERT notifications (malls.js / trips.js / events.js)
```

**Important conceptual boundary (enforced in copy + `isOccupancy: false`):**

- **PDI** = behavioural crowding-risk estimate from app use (not empty bays).
- **Google TrafficLayer** = live road congestion colours (not PDI, not occupancy).
- **Historical hour forecast** = rule blend of past same weekday/hour interest with current PDI (not ML, not traffic prediction).
- **Situation notes** = community status; excluded from PDI (`situation.js`).

---

## Part 2: Feature Implementation Audit

| Module | Feature | Implementation Status | Relevant Files | Current Functionality | Missing Work |
| --- | --- | --- | --- | --- | --- |
| Driver | User registration and login | Fully implemented | `routes/auth.js`, `AuthDialog` in `main.tsx` | Register, login, JWT session, forgot-password reset by email (no mailbox) | Email delivery / verification not present |
| Driver | User profile management | Fully implemented | `PATCH /auth/profile`, `PATCH /auth/password`, `ProfilePage` | Name, usual car park, change password | — |
| Driver | Parking catalogue | Fully implemented | `mallCatalog.js` (23 lots), `GET /malls`, Explore UI | Active lots listed with demand; inactive hidden from drivers | Static seed SQL has fewer lots than runtime catalog (see DB audit) |
| Driver | Parking search and filtering | Fully implemented | `POST /malls/search`, search box in `main.tsx` | Text logs interest; chips; explore preview + show all | Guest cannot search (sign-in wall) |
| Driver | Parking details | Fully implemented | `GET /malls/:id`, detail modal in `main.tsx` | Address, rate block, map, decision, alternatives, parking rows under “more” | Forecast/breakdown intentionally collapsed |
| Driver | Parking Demand Index (PDI) | Fully implemented | `services/demand.js` | 1-hour unique users + decay + trip pressure; bands low→very_high | — |
| Driver | PDI calculation and demand breakdown | Fully implemented | `DemandBreakdown`, `DemandMeter`, `snapshotForMall` | Scores and weighted signals shown | Buried under “Show score breakdown and forecast” |
| Driver | User interaction tracking | Fully implemented | `POST /malls/:id/interactions`, trip routes, `interaction_logs` | search/view/favourite/planning/navigation/arrival/trip_cancelled | No `session_id` / `metadata` columns |
| Driver | Personalised parking recommendations | Fully implemented | `GET /malls/for-you`, `rankMalls`, `computeDecisionScore` | Preference from 30d signals; cold-start quiet ranking | Distance term defaults to 50 (unused effectively) |
| Driver | Alternative parking suggestions | Fully implemented | mall detail alternatives (~8 km preference), `decisionReasons` | Ranked nearby alternatives with reasons | Dedicated `GET /malls/:id/recommendation` unused by frontend |
| Driver | Usual parking preference | Fully implemented | `users.usual_mall_id`, profile + ranking pin | Pins lot first; does not change PDI | — |
| Driver | Driver situation notes | Fully implemented | `situation_reports`, `POST /malls/:id/reports`, form in detail modal | Kinds + optional detail; ~45 min TTL; not in PDI | Free-form comment thread not built (by design) |
| Driver | Trip planning and navigation | Fully implemented | `routes/trips.js`, `services/trips.js`, trip UI | PLANNING→NAVIGATING→ARRIVED/CANCELLED; Maps deep link on navigate | No GPS-verified arrival |
| Driver | Saved parking locations | Fully implemented | `routes/saved.js`, Saved view | Bookmark toggle | — |
| Driver | Notifications | Fully implemented | `routes/notifications.js`, alert creation in malls/trips/events | Inbox, mark read / read-all, bell preview | No admin CRUD of notifications; no push/email |
| Map | Google Maps integration | Fully implemented | `googleMap.tsx`, `places` routes | JS map + key from server | Requires valid Maps JS key |
| Map | Google Maps Traffic Layer | Fully implemented | `TrafficLayer` in `googleMap.tsx` | Live road colours | Not traffic *prediction* |
| Map | Google Places API | Fully implemented | `places.js` text/nearby/details | Nearby parking type search | Fee not from Google; catalog match when possible |
| Map | Nearby parking discovery | Fully implemented | `POST /places/nearby`, `NearbyParkingMap` | Primary place first + nearby list + Navigate | Relies on Google quota/key |
| Map | Parking location markers | Partially implemented | Marker on selected pin; POI click uses Google place icons | Single marker for chosen place | No custom multi-marker catalog layer of all 23 lots |
| Map | Parking entrance photographs | Not implemented | — | — | Media storage + UI |
| Map | HERE Maps/API | Not implemented | — | — | Full alternate map stack |
| Map | Grab integration | Not implemented | — | — | Partner API / deep links |
| Map | Traffic information | Fully implemented (live colours) | TrafficLayer | Live congestion display | — |
| Map | Traffic-rate / traffic prediction | Not implemented | — | — | Would need traffic history model; out of PDI scope |
| Admin | Admin authentication and permissions | Fully implemented | `requireAdmin`, role-based UI switch | Admin SPA separate from driver | Role change only (no account deactivate) |
| Admin | Dashboard analytics | Fully implemented | `GET /admin/summary`, `admin.tsx` dashboard | KPIs, mix, funnel, demand ranking | `interactions2h` KPI copies 1h count (misleading) |
| Admin | Parking / mall management | Fully implemented | admin malls/parking CRUD + status | Create/edit/activate/deactivate | Admin mall form has **no lat/lng** fields |
| Admin | User management | Partially implemented | `GET/PATCH /admin/users` | List users; change role | No deactivate/ban; no password reset by admin |
| Admin | Interaction logs | Fully implemented | `GET /admin/interactions`, Interactions view | Filterable activity | — |
| Admin | Trip monitoring | Fully implemented | `GET /admin/trips`, Trips view | Funnel / status counts | — |
| Admin | Notification management | Not implemented | Driver-only notification APIs | System creates notifications | No admin list/send/delete UI |
| Admin | Events management | Fully implemented | `/admin/events` + Events tab | CRUD mall events | — |
| Data | PDI data processing | Fully implemented | `demand.js` | Rule-based index | — |
| Data | Interaction data storage | Fully implemented | `interaction_logs` | Persisted with timestamps | Anonymous historical seed rows (`user_id` NULL) |
| Data | Time-decay mechanism | Fully implemented | `decayWeight()` | 0–20 / 20–40 / 40–60 min weights | — |
| Data | Personalisation logic | Fully implemented | preference map in malls routes + DecisionScore | 30-day weighted interest | Distance unused |
| Data | Recommendation algorithm | Fully implemented | `computeDecisionScore`, `rankMalls` | Explainable weighted score | Not ML |
| Data | Predictive analytics / ML | Partially implemented (rules only) | `forecastFromHistory` | 0/1/2h historical blend | Empty `ml/` folder; no trained model |
| Optional | Promotions | Not implemented | Blueprint optional | — | Table/API/UI absent |
| Ops | Formal SRS / ERD pack | Partially / planned | `docs/` blueprints + testing sheets | Blueprint docs exist | No filled Chapter evidence pack |

---

## Part 3: Database Audit

### Tables, purpose, keys

| Table | PK | Important columns | FKs / relationships |
| --- | --- | --- | --- |
| `users` | `id` | `email` UNIQUE, `password_hash`, `role`, `usual_mall_id` | `usual_mall_id` → malls (logical; FK not always enforced in ensureSchema) |
| `malls` | `id` | `name`, address/city, hours, description, `latitude`, `longitude`, `status` | Parent of parking, logs, trips, events |
| `parking_facilities` | `id` | `mall_id`, bays, `rate_description`, hours, `layout_description`, `status` | FK → `malls(id)` in `001_initial.sql` |
| `interaction_logs` | `id` | `user_id` NULLABLE, `mall_id`, `interaction_type` ENUM (extended for trips), `created_at` | FK user/mall in initial SQL |
| `notifications` | `id` | `user_id`, `mall_id`, `message`, `is_read` | FK user/mall |
| `saved_malls` | `(user_id, mall_id)` | `created_at` | FKs in `003_saved_malls.sql`; **ensureSchema create omits FKs** |
| `trip_plans` | `id` | statuses + timestamps | Indexed `(user_id, status)`; **ensureSchema create omits FKs** |
| `mall_events` | `id` | `mall_id`, `title`, `event_date` UNIQUE triple | Unique `(mall_id, title, event_date)` |
| `situation_reports` | `id` | `kind`, `detail`, timestamps | Indexes on mall/user time; FKs not declared in ensureSchema |

### Does schema support implemented features?

**Yes** for core CP2 features (PDI signals, trips, saves, notifications, events, situation notes, active/inactive lots).

### Gaps / design issues

1. **`rate_description VARCHAR(255)`** (`001_initial.sql`) may truncate long catalog tariffs (e.g. Mid Valley text in `mallCatalog.js`). Runtime updates still write into this column — truncation risk at MySQL level.
2. **Seed vs catalog mismatch:** `database/seed/001_malls.sql` is a short static seed; runtime `ensureMallCatalog()` upserts **23** lots from `mallCatalog.js`. Fresh DB via seed alone ≠ bootstrapped API catalog.
3. **FK inconsistency:** `ensureAppTables()` creates `saved_malls` / `trip_plans` / `situation_reports` without the FK constraints present in some SQL migration files.
4. **Notifications** store only `message` + `is_read` — no `type` / `title` fields some blueprints describe.
5. **No promotions table**; no photo/media tables; no occupancy feed tables (correct for declared scope).
6. **Historical sample generator** inserts many `user_id IS NULL` interaction rows for forecast demos (`ensureHistoricalDemandSamples`) — useful for demos, not real multi-user behaviour.

---

## Part 4: Backend Audit

### Endpoint summary (grouped)

**Health**

| Method | Route |
| --- | --- |
| GET | `/api/health` |

**Auth** (`/api/auth`)

| Method | Route |
| --- | --- |
| POST | `/register` |
| POST | `/login` |
| POST | `/reset-password` |
| GET | `/me` |
| PATCH | `/profile` |
| PATCH | `/password` |

**Malls / DSS** (`/api/malls`)

| Method | Route | Auth |
| --- | --- | --- |
| GET | `/` | Optional |
| POST | `/search` | Optional |
| GET | `/for-you` | Required |
| GET | `/:id` | Optional |
| POST | `/:id/reports` | Required |
| POST | `/:id/interactions` | Optional |
| GET | `/:id/recommendation` | Required (**API only; UI unused**) |

**Saved** (`/api/saved`) — auth required via route file

| Method | Route |
| --- | --- |
| GET | `/` |
| POST | `/:mallId` |
| DELETE | `/:mallId` |

**Trips** (`/api/trips`)

| Method | Route |
| --- | --- |
| GET | `/` |
| GET | `/active` |
| GET | `/:id` |
| POST | `/` |
| POST | `/:id/navigate` |
| POST | `/:id/arrive` |
| POST | `/:id/cancel` |

**Notifications** (`/api/notifications`)

| Method | Route |
| --- | --- |
| GET | `/` |
| PATCH | `/read-all` |
| PATCH | `/:id/read` |

**Places** (`/api/places`)

| Method | Route |
| --- | --- |
| GET | `/map-config` |
| POST | `/nearby` |

**Admin** (`/api/admin`) — all require auth + admin

| Method | Route |
| --- | --- |
| GET | `/summary` |
| GET | `/analytics` |
| GET | `/analytics/:id` |
| GET | `/interactions` |
| GET | `/trips` |
| GET | `/users` |
| PATCH | `/users/:id` |
| GET/POST/PATCH | `/malls`, `/malls/:id` |
| GET/POST/PATCH | `/parking`, `/parking/:id` |
| GET/POST/PATCH/DELETE | `/events`, `/events/:id` |

### Business logic highlights

- **PDI:** `uniqueDecayedCounts`, `tripPressureFromRows`, `demandFromCounts`, `leaveHomeDecision` — `backend/src/services/demand.js`.
- **Forecast:** `forecastFromHistory` blends historical same weekday/hour with current score (methods `historical_hour` / `fallback_current`).
- **Ranking:** `computeDecisionScore` + `rankMalls`; `distanceScore` accepted but **not passed** from `scoreCandidate` (defaults to 50).
- **Places:** `nearbyParkingAt` + `withPrimaryParkingOption` prepends clicked place; `matchCatalogRate` attaches catalog tariffs carefully.
- **Situation:** TTL/cooldown in `situation.js` + route validation.

### Validation / errors

- Route-level checks for missing fields, roles, trip conflicts, event duplicates (`ER_DUP_ENTRY`).
- Global 500 handler returns generic message (`server.js`).
- Places failures map to 502/503 when Google key/API fails.

### Security / performance concerns

| Concern | Evidence |
| --- | --- |
| Admin password reset every boot | `ensureAdminUser()` always updates hash from env/default |
| Console prints admin credentials | `server.js` listen callback |
| CORS open | `origin: true` |
| Map key exposed to browser | By design for Maps JS; restricted key recommended (cannot verify GCP console from repo) |
| No rate limiting | Not present in Express stack |
| Heavy historical seed on first boot | `ensureHistoricalDemandSamples` can insert large batches |
| Misleading KPI | `interactions2h: Number(recent.interactions1h)` in `admin.js` summary |

### Missing / incomplete backend items

- Promotions APIs.
- Admin notification management.
- Real distance scoring input to DecisionScore.
- Guest-accessible “browse catalog” product choice (API allows optional auth on list/search; UI blocks guests).

---

## Part 5: Frontend Audit

### Pages / components (not separate route files)

| Area | Components / locations |
| --- | --- |
| Landing (guest) | Hero + sign-in CTAs in `main.tsx` |
| Home / Explore | Search, for-you strip, `NearbyParkingMap`, mall cards, alerts preview |
| Saved / Trips / Alerts / Profile | Dedicated page blocks in `main.tsx` |
| Lot dialog | Compact decision UI + situation form + collapsible forecast |
| Admin | `AdminApp` and section components in `admin.tsx` |
| Map | `GoogleTrafficMap` |

### Routing

- Hash/query helpers for capture screens exist; primary nav is in-memory view state.
- `AppView` includes `'analytics'` / `'dashboard'` leftovers for admin/capture; driver nav does not expose a separate analytics page.

### API integration

- `apiFetch` attaches Bearer token.
- Silent `.catch(() => {})` on several refresh paths (for-you, notifications) — failures can look like empty data.

### Forms and validation

- Auth: client checks (password length, confirm); server validates too.
- Situation: requires sign-in; “other” needs min length.
- Admin forms: required fields with error banners.

### Loading / error / empty states

- Present for map parking list, saved empty, admin empty bars, page loader animation.
- Offline fallback: `sampleMalls` Sunway-oriented sample data in `main.tsx` if `/malls` fails.

### Map UX (current)

- POI click → Places nearby; first row = “This place”; Navigate opens Google directions.
- Rate text split into lines via `formatRateLines` / `RateBlock`.

### Responsive design

- CSS media queries exist in `styles.css` (verified by presence of responsive rules in prior work). Full device matrix **not executed** in this audit beyond code inspection.

### Incomplete / placeholder UI

- Forecast tabs intentionally secondary.
- No entrance photo UI.
- No HERE/Grab UI.
- Capture-screen query params suggest Figma/screenshot scaffolding still present in `main.tsx` admin initialView mapping.

---

## Part 6: Testing and Reliability

### Executed in this audit (3 Nov 2026)

| Check | Result |
| --- | --- |
| Backend unit tests `cd backend && npm test` | **32 passed, 0 failed** (demand, admin helpers, places matching, situation) |
| Frontend `npx tsc --noEmit` | **Exit 0** (no type errors observed) |

### Existing automated tests

| File | Focus |
| --- | --- |
| `backend/src/services/demand.test.js` | PDI, decay, forecast, decision score, notifications rules |
| `backend/src/services/places.test.js` | mapping, distance, catalog rate match, primary parking option |
| `backend/src/services/situation.test.js` | labels, grouping |
| `backend/src/services/admin.test.js` | admin helper pure functions |

### Missing tests

- **No frontend unit/E2E tests** (`frontend/package.json` has no test script).
- **No HTTP/integration tests** against Express routes.
- Root `tests/` and `ml/` directories are **empty**.
- Manual sheets exist but are templates: `docs/testing/functional-test-checklist.md`, `docs/testing/usability-evaluation.md` (Pass/Fail not filled in-repo as completed evidence).

### Tooling

| Tool | Status |
| --- | --- |
| Typecheck | `frontend` script `typecheck` / `build` runs `tsc --noEmit` |
| ESLint | **Not configured** in frontend (no eslint config found) |
| Backend lint | Not configured |
| Coverage tooling | Not configured (coverage % **not measurable** from repo) |

### Runnability (from configuration)

- Backend needs MySQL + `backend/.env` (DB + `JWT_SECRET`; Google key optional but required for map/places).
- Frontend: `npm run dev` (Vite).
- **Cannot claim** a full live demo session was exercised end-to-end in this audit beyond unit tests/typecheck; map features need a valid Google key in the running environment.

### Potential bugs / edge cases

1. `interactions2h` KPI equals 1h count (`admin.js`).
2. Admin-created malls without coordinates → weak map/alternative distance behaviour.
3. Long rates vs `VARCHAR(255)`.
4. Guest UX vs public `attachOptionalUser` APIs (product inconsistency).
5. Historical NULL-user logs can inflate forecast patterns vs real unique-user PDI.
6. DecisionScore distance weight never fed real km.

---

## Part 7: Supervisor's Suggested Features

> Distinguish carefully: **traffic colours ≠ traffic prediction ≠ PDI demand ≠ live occupancy.**

### 1. Google Maps integration

| Aspect | Assessment |
| --- | --- |
| Status | **Already implemented** |
| Files | `googleMap.tsx`, `maps.ts`, `routes/places.js`, `services/places.js` |
| Extra work | Key restriction, demo script, screenshots |
| Feasibility | High |
| Priority for CP2 | **Keep / polish** — do not rebuild |

### 2. HERE API integration

| Aspect | Assessment |
| --- | --- |
| Status | **Not implemented** |
| Extra work | New SDK, key, rewrite or dual-map UI |
| Feasibility | Medium–high technically; **low value** if Google already covers traffic + places |
| Priority | **P3 / out of primary CP2 scope** unless supervisor insists on multi-provider comparison |

### 3. Traffic information and traffic-rate prediction

| Aspect | Assessment |
| --- | --- |
| Live traffic information | **Implemented** (TrafficLayer colours) |
| Traffic-rate **prediction** | **Not implemented** |
| Extra work for prediction | Historical traffic APIs, model, storage — different problem from PDI |
| Priority | Live traffic: done. Prediction: **P3 / research extension**, not required for behaviour-DSS thesis claim |

### 4. Parking entrance photographs

| Aspect | Assessment |
| --- | --- |
| Status | **Not implemented** |
| Extra work | Image hosting, admin upload, gallery on detail |
| Feasibility | Medium |
| Priority | **P3 optional** — does not strengthen PDI pipeline |

### 5. Map markers and location points

| Aspect | Assessment |
| --- | --- |
| Status | **Partially implemented** (selected pin + Google POI click) |
| Extra work | Optional catalog multi-markers for 23 lots |
| Priority | **P2** nice-to-have for demo clarity |

### 6. Grab integration

| Aspect | Assessment |
| --- | --- |
| Status | **Not implemented** |
| Extra work | Partner APIs / deep links; often restricted |
| Priority | **Out of realistic CP2 scope** |

### 7. Live parking information

| Aspect | Assessment |
| --- | --- |
| If meaning live **occupancy** | **Not implemented** (correctly excluded) |
| If meaning live **traffic + community notes + Google parking list** | Partially covered |
| Priority | Do **not** claim sensor occupancy; document limitation clearly |

### 8. Predictive model

| Aspect | Assessment |
| --- | --- |
| Status | **Rule-based short-horizon forecast only** (`forecastFromHistory`) |
| ML folder | Empty `ml/` |
| Extra work for real ML | Dataset, training, evaluation, serving — large |
| Priority | Explainable rules are aligned with README. True ML = **P3 / future work** |

### 9. General parking coverage beyond catalogue

| Aspect | Assessment |
| --- | --- |
| Catalog | 23 curated Klang Valley lots |
| Broader discovery | Google nearby parking within 1.5 km (not stored as Parkwise lots) |
| Extra work | Expand catalog carefully with verified rates; or keep Google as discovery-only |
| Priority | **P2** expand catalog only with cited tariffs; avoid inventing fees |

---

## Part 8: Current Workload and Remaining Tasks

### Prioritised task list

| Priority | Task | Reason | Required Changes | Estimated Complexity | Dependencies |
| --- | --- | --- | --- | --- | --- |
| P0 | Ensure demo env: MySQL + JWT + Google Maps/Places keys | Map/DSS story fails without them | Ops config only (no feature code) | Low | Google Cloud APIs enabled |
| P0 | Fill functional + usability evidence sheets | Chapter 5 needs observed results | Complete `docs/testing/*` with Pass/Fail, screenshots | Medium | Running system + testers |
| P1 | Fix misleading `interactions2h` KPI | Incorrect admin analytics claim | `admin.js` summary field | Low | None |
| P1 | Document seed vs `ensureMallCatalog` (23 lots) in thesis/README consistency | Examiner confusion risk | Docs only (or align seed) | Low | None |
| P1 | Capture Chapter 4 screenshots: PDI breakdown, for-you, trip funnel, admin charts, map+navigate | Implementation evidence | Demo script | Medium | Demo accounts |
| P2 | Feed real distance into `computeDecisionScore` | Ranking claims distance but defaults 50 | `scoreCandidate` + haversine vs planned/search origin | Medium | Coordinates on lots |
| P2 | Admin lat/lng fields for created malls | Admin lots otherwise map-weak | Admin form + POST/PATCH malls | Medium | None |
| P2 | Widen `rate_description` or store long rates safely | Truncation risk | Schema migrate + ensureSchema | Low–medium | DB migrate |
| P2 | Optional multi-marker catalog overlay | Clearer map story | Frontend markers from `/malls` | Medium | Map key |
| P2 | Surface forecast slightly more (without bloating modal) | Forecast is built but easy to miss | UX copy/toggle default | Low | None |
| P3 | Guest browse catalog | Product polish | Relax `if (!user)` gate carefully | Medium | Auth product decision |
| P3 | Promotions module | Blueprint optional | Full vertical slice | High | Scope control |
| P3 | HERE / Grab / entrance photos / traffic prediction / ML | Supervisor extras | Large new subsystems | High | External APIs/data |
| P3 | ESLint + route integration tests | Quality | Tooling + test harness | Medium | Time |

### Already sufficiently complete (do not rebuild)

- Auth + roles + admin gate  
- 1-hour PDI with decay + trip pressure + leave-home decision  
- For-you + alternatives + trips lifecycle  
- Situation notes (non-PDI)  
- Google traffic + nearby parking + Navigate  
- Admin dashboard / demand / interactions / trips / malls / parking / events  

### Needs further testing (manual)

- Multi-user PDI movement and notification triggers  
- Trip conflict replace flow  
- Map POI click on real devices  
- Inactive mall hidden from drivers  
- Catalog rate match false-positive cases  

### Needs implementation (only if in scope)

- True ML; HERE; Grab; entrance photos; live occupancy; traffic prediction; promotions  

### Outside realistic CP2 scope

- Sensor/IoT occupancy, payment/booking, GPS-proof arrival, city-wide Grab product, trained ML pipeline

---

## Part 9: CP2 Completion Assessment

### 1. Current implementation maturity

**High for a behaviour-driven decision-support prototype.** CP2 Must Have and Strongly Recommended items from the master blueprint (auth, catalog, interactions, PDI, recommendations, alternatives, notifications, trip funnel, admin analytics) are present in **running code**, not only documentation.

### 2. Strongest completed areas

- Explainable PDI pipeline (`demand.js`) with tests  
- Trip semantics feeding pressure and analytics  
- Driver decision UX (go now / wait / try another)  
- Admin intelligence views (not CRUD-only)  
- Google map/places integration with honest non-occupancy labelling  

### 3. Weakest or incomplete areas

- Formal evaluation evidence not filled  
- Distance factor in ranking unused  
- Admin coordinate entry gap  
- Doc/seed drift (`mvp.md` older wording; seed vs 23-lot catalog)  
- Empty `ml/` / `tests/` scaffolding  
- Supervisor “nice” integrations (HERE, Grab, photos, traffic prediction) absent  

### 4. Main technical risks

- Google API key/quota/billing for demo day  
- Cold-start / sparse real users → synthetic history may dominate forecasts  
- Examiners conflating PDI with occupancy or traffic prediction  
- Credential logging on API boot  

### 5. Recommended development sequence

1. Stabilise demo environment and walkthrough script.  
2. Fix small accuracy bugs (`interactions2h`, document catalog seeding).  
3. Collect testing/usability evidence.  
4. Optional P2 polish (distance score, admin lat/lng, rate column width).  
5. Only then consider P3 supervisor extras if time remains.

### 6. Before final demonstration

- Working API + frontend + Google map  
- Scripted path: search → PDI → for-you → plan/navigate/arrive → alert → admin charts  
- Situation note demo (clear “not in PDI”)  
- Navigate-to-Google from nearby list  
- Explicit verbal disclaimer: crowding risk ≠ empty bays ≠ traffic prediction  

### 7. Evidence for Chapter 4 & Chapter 5

**Chapter 4 (Implementation)**

- Architecture diagram matching Part 1  
- Screenshots of key screens with file/API references  
- PDI formula + worked example from `demand.test.js`  
- Sequence: interaction → DB → score → recommendation → notification  

**Chapter 5 (Testing and Evaluation)**

- Filled functional checklist  
- Usability scores / task times  
- Unit test summary (32 backend tests observed passing on audit date)  
- Limitations: no sensors, no ML, Google dependency, catalogue size  

---

## Appendix A — Source map (quick verification)

| Concern | Look here |
| --- | --- |
| PDI math | `backend/src/services/demand.js` |
| Catalog (23) | `backend/src/config/mallCatalog.js` |
| Schema bootstrap | `backend/src/config/ensureSchema.js` |
| Driver UI | `frontend/src/main.tsx` |
| Admin UI | `frontend/src/admin.tsx` |
| Maps | `frontend/src/googleMap.tsx`, `backend/src/services/places.js` |
| Auth middleware | `backend/src/middleware/auth.js` |
| Route mount | `backend/src/server.js` |

## Appendix B — Audit limitations

- Live Google Places/Maps responses were not exhaustively re-hit for every lot during this report write-up.  
- Production GCP key restrictions cannot be verified from the repository.  
- MySQL live table `SHOW CREATE TABLE` was not queried; schema conclusions come from SQL files + `ensureSchema.js` (runtime path used by `npm start`).  
- No passwords, API keys, or JWT secrets are included in this document.

---

*End of report.*
