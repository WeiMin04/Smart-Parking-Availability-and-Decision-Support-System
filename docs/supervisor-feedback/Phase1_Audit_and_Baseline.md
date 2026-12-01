# Phase 1 – Audit and Baseline

**Project:** Parkwise – Smart Parking Availability and Decision Support System  
**Scope:** System implementation only (poster work excluded)  
**Reference brief:** Supervisor Feedback Modification Requirements (meeting 24 Nov 2026)  
**Audit date:** 1 December 2026  
**Codebase:** `Smart-Parking-Availability-and-Decision-Support-System`

---

## 1. Baseline commands and results

| Check | Command | Result |
|---|---|---|
| Backend unit tests | `cd backend && npm test` | **35/35 pass**, 0 fail |
| Frontend typecheck | `cd frontend && npm run typecheck` | **pass** |
| Frontend production build | `cd frontend && npm run build` | **pass** (Vite build OK) |

No baseline failures. Pre-existing test suite covers demand/PDI, leave-home decision, ranking/distance scores, Places matching helpers, situation notes, and admin validation helpers. There are **no** frontend automated UI tests.

---

## 2. Architecture inventory (as implemented)

### Frontend
| File | Role |
|---|---|
| `frontend/src/main.tsx` (~1603 lines) | Single SPA: guest landing + driver app (views via state, not React Router) |
| `frontend/src/admin.tsx` (~1069 lines) | Admin console (role-gated from same session) |
| `frontend/src/api.ts` | `apiFetch` helper |
| `frontend/src/googleMap.tsx` | Google Maps JS + `TrafficLayer` |
| `frontend/src/maps.ts` | External Google Maps deep links / Waze embed helpers |
| `frontend/src/types.ts` | Shared TS types |
| `frontend/src/styles.css` | Global styling |

Driver views: `home` | `saved` | `trips` | `notifications` | `profile` (+ admin `dashboard` when role is admin).

### Backend
| Area | Modules |
|---|---|
| Entry | `backend/src/server.js` |
| Routes | `auth`, `malls`, `admin`, `notifications`, `saved`, `trips`, `places` |
| Services | `demand`, `trips`, `situation`, `events`, `places`, `admin` |
| Config | `db.js`, `ensureSchema.js`, `mallCatalog.js`, `mallEvents.js` |
| Auth middleware | `middleware/auth.js` (`requireAuth`, `attachOptionalUser`, admin checks in admin routes) |

Mounted API prefixes: `/api/auth`, `/api/malls`, `/api/admin`, `/api/notifications`, `/api/saved`, `/api/trips`, `/api/places`, plus `/api/health`.

### Live MySQL tables (verified)
`users`, `malls`, `parking_facilities`, `interaction_logs`, `notifications`, `saved_malls`, `trip_plans`, `mall_events`, `situation_reports`

**Not present:** `parking_rates`, `parking_rate_sources`, `parking_rate_steps`, or any Routes/Directions persistence tables.

### Schema / migration behaviour
- Versioned SQL under `database/schema/001` … `009`.
- Runtime bootstrap via `ensureAppTables()` + catalog/event/history seeders in `ensureSchema.js` on server start.
- Safe pattern already used: `CREATE TABLE IF NOT EXISTS` and `ALTER … ADD COLUMN … .catch(() => {})` for idempotent upgrades.
- **Convention for Phase 2+:** add a new numbered SQL file **and** mirror the change in `ensureSchema.js` so local/dev stays aligned.

### Environment
`.env.example` documents: `PORT`, DB_*, `JWT_SECRET`, `GOOGLE_MAPS_API_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`.  
Live env has `GOOGLE_MAPS_API_KEY` set (length 39). No Routes/Directions-specific env var yet.

---

## 3. Existing behaviour that must be preserved

| Capability | Where it lives | Notes |
|---|---|---|
| PDI crowding risk | `services/demand.js` | Unique-user + time decay + trip pressure; `isOccupancy: false` |
| Leave-home decision | `leaveHomeDecision()` | Go now / Wait / Try another |
| Forecast | `forecastFromHistory()` | Historical hour blend; sparse → fallback |
| Ranking | `preferenceMap`, `rankMalls`, `computeDecisionScore` | Extend, do not replace |
| Favourites | `saved_malls` + `/api/saved` | Do not duplicate |
| Usual lot | `users.usual_mall_id` | Pinned first in `/malls/for-you` |
| Alternatives | `alternativesFor()` → top 2 nearby (≤8 km) | Used in detail + rising-trip For You |
| Nearby Places | `/api/places/nearby` | Google Places New; catalog rate match by name+proximity |
| Map traffic | `googleMap.tsx` TrafficLayer | Road traffic ≠ parking occupancy |
| Navigate | `maps.ts` → external Google Maps | Keep this behaviour |
| Events | `mall_events` title + date only | No description column |
| Rates today | Free-text `parking_facilities.rate_description` | Seeded/curated prose |
| Admin CRUD | malls, parking, events, users, analytics | Keep working |

---

## 4. Feature gap analysis (A–J)

| ID | Requirement | Current state | Gap |
|---|---|---|---|
| **A** Structured rates | Free-text `rate_description` only | No normalized rate tables, no source/provenance fields, no rate API, admin edits free text only |
| **B** Side-by-side compare | None | No compare shortlist, tray, view, or compare endpoint |
| **C** Hybrid personalisation | Partial | 30-day weighted `search/view/navigation/favourite` + usual pin + distance/PDI in score. Missing: budget/distance prefs, planning/arrival/cancel handling in preferenceMap, stronger “Why this?” UX, closed-lot handling, favourite-vs-high-risk warning |
| **D** Popular Parking | Missing as product concept | Home “Popular:” chips are **static search shortcuts**, not aggregate popularity. No `/malls/popular` |
| **E** Location + ETA | Partial | Straight-line `distanceKm` from search origin or selected mall; Google nearby list; **no** browser geolocation “Use my location”; **no** Routes/Directions ETA; navigate stays external |
| **F** Recommended visiting time | Partial forecast only | Forecast horizons 0/1/2h and leave-home timing hints exist; no dedicated “Best time: HH:MM–HH:MM” window with sparse-data message |
| **G** Crowding prominence + alternatives | Partial | Detail has leave-home card + compact crowding score; `AlternativeList` shows remaining alts after first is used in leave card. Needs stronger visual prominence and explicit **Nearby Alternatives** CTA |
| **H** Concise events | Mostly OK titles | Titles are short; **no description field**; notifications still long sentence-style |
| **I** 2–3 + See more | Partial | `/for-you` already returns **2** (or **3** if usual pinned). Explore has show-all. For You grid / nearby Google list / google parking list lack See more/Show less pattern |
| **J** User Guide modal | Missing | Guest/home have in-page “How it works”; **no** top-nav User Guide control or modal beside profile |

---

## 5. Exact UI insertion points (`main.tsx`)

| Change | Insertion point |
|---|---|
| **J** User Guide button | Header nav ~L1234–1261, beside notifications bell / profile button |
| **J** User Guide modal | Sibling to existing detail `modal` / `AuthDialog` pattern (~L1450+) |
| **B** Compare action | `MallCard` actions (~L176+); detail actions (~L1484+); nearby parking list rows (~L682+) |
| **B** Compare tray / view | New client state + panel on `home` (or dedicated overlay); max 3 |
| **D** Popular Parking section | Home after map / near `#recommendations` (~L1355–1377); keep separate from Saved and For You |
| **C** Preference controls | Profile view (~L378+) and optionally compact controls under map (`NearbyParkingMap` ~L638+) |
| **E** Use my location | Search/map area (~L1316–1355) and/or `NearbyParkingMap` toolbar |
| **E** Distance/ETA labels | `MallCard`, detail header, nearby list, compare columns — label straight-line vs route |
| **E** Nearby detail popup | Nearby list item click (~L682+); compact panel **without** second map |
| **F** Best visiting time | Detail leave-home / estimate area (~L1462–1475) and compare field |
| **G** Crowding + Nearby Alternatives CTA | Detail `estimate-card` (~L1468–1475) and wire to `selected.alternatives` / `AlternativeList` (~L1483) |
| **I** See more | `for-you-grid` (~L1359), Google nearby list, any long recommendation strip |
| **H** Event copy | Detail `event-banner` (~L1459); alerts list (~L1378+); admin events remain title+date unless description column added |
| **A** Rate display | `RateBlock` / `parkingRate()` (~L108, L1458, L1573); later bind structured rates with source + verified date |

Admin insertion for rates (Phase 2): `admin.tsx` parking forms (~rate description fields) + new rates management section; routes under `/api/admin` or `/api/parking-rates`.

---

## 6. Backend extension points (do not replace)

| Need | Extend here |
|---|---|
| Normalized rates | New migration `010_…sql` + `ensureSchema.js`; new service `parkingRates.js`; routes; keep reading `rate_description` as fallback |
| Compare payload | New `GET` aggregator (e.g. `/api/malls/compare?ids=`) reusing demand snapshot + rates + optional route |
| Popular | New `GET /api/malls/popular` aggregating distinct-user signals with caps/window |
| Personalisation | Extend `preferenceMap()` weights (include planning/arrival; exclude cancel as positive); optional preference columns on `users`; keep `rankMalls` / `computeDecisionScore` API |
| Visiting time | New helper beside `forecastFromHistory` / historical hourly rows already loaded in `loadDemandContext` |
| ETA | New server Places/Routes client (verify Google Routes or Directions enablement); keep Places nearby as-is |
| Interaction type `compare` | Only if logging compare; requires safe ENUM migration + analytics decision |

Current `preferenceMap` SQL (30-day):

```sql
SUM(search)*2 + SUM(view)*3 + SUM(navigation)*7 + SUM(favourite)
```

Does **not** currently weight `planning` / `arrival`, and does not treat `trip_cancelled` as negative preference.

Current `computeDecisionScore` weights:
- With history: quiet 0.35, preference 0.25, intent 0.20, trip 0.15, distance 0.05  
- Cold start: quiet 0.70, intent 0.20, distance 0.10  

---

## 7. Data provenance / external services (baseline)

| Source | Used for | Status |
|---|---|---|
| Parkwise MySQL | Catalogue, PDI signals, trips, favourites, events | Live |
| `mallCatalog.js` | Seeded lots + free-text rates | Live; rates not normalized |
| `mallEvents.js` | Daily event titles | Live; title only |
| Google Places API (New) | Nearby parking search | Live server-side |
| Google Maps JS + TrafficLayer | Map + road traffic | Live browser key via `/places/map-config` |
| Google Routes / Directions | Driving ETA | **Not integrated** |
| Parking.com.my | Rate reference | **Not integrated**; brief forbids scraping without permission |

`matchCatalogRate()` already requires name overlap + ≤0.35 km — aligns with brief (do not inherit rates by proximity alone).

---

## 8. Risks and constraints for later phases

1. **Dual schema paths** — SQL files + `ensureSchema.js` must stay in sync.  
2. **Rate transition** — keep `rate_description` forever for this enhancement wave; structured rates are additive.  
3. **ETA gated on Google Cloud** — if Routes/Directions not enabled/billed, ship honest “ETA unavailable” fallback; never invent ETA from straight-line km.  
4. **Historical demand samples** — `ensureHistoricalDemandSamples()` inserts anonymous (`user_id IS NULL`) interactions; Popular Parking must exclude or carefully weight these so seed data does not fake popularity.  
5. **`main.tsx` size** — prefer small extracted components for Compare / UserGuide / Popular to avoid further monolith growth, without redesigning the app shell.  
6. **Terminology** — never label PDI as vacant bays; keep TrafficLayer copy distinct.

---

## 9. Recommended next step

Proceed to **Phase 2 – Parking-rate data foundation** (Feature A):

1. Design normalized tables (`parking_rate_sources`, `parking_rates`, optional `parking_rate_steps`).  
2. Add migration `010` + `ensureSchema` mirror.  
3. Provider/import abstraction + admin CRUD/import.  
4. Populate only verified curated records; keep legacy free-text display working.  
5. Public read endpoints with source + `last_verified_at` + confidence labels.

Poster work remains out of scope.
