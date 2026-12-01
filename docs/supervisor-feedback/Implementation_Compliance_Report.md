# Supervisor Feedback Implementation – Compliance Report

**Brief:** `Parkwise_Supervisor_Feedback_Implementation_Requirements.md`  
**Poster work:** excluded  
**Date:** 1 December 2026

---

## 1. Feature status

| ID | Requirement | Status | Notes |
|---|---|---|---|
| A | Structured parking rates | **Completed** | Tables `parking_rate_sources`, `parking_rates`, `parking_rate_steps`; curated verified/reported seeds; legacy `rate_description` retained; `GET /api/parking-rates`, compare, admin CRUD |
| B | Side-by-side compare (max 3) | **Completed** | Client shortlist + tray; `GET /api/malls/compare`; missing values labelled unavailable |
| C | Hybrid personalisation | **Completed** | Extended preference weights (favourite/arrival/navigation/planning + recency); optional cost/distance/low-crowding prefs; favourite high-risk warning; For You kept separate |
| D | Popular Parking | **Completed** | `GET /api/malls/popular` aggregate signed-in users, 30-day window, multi-signal; UI section separate from Favourites / For You |
| E | Nearby + location + ETA | **Completed** | Use my location; nearby detail popup; `POST /api/places/route` (Google Routes when enabled); straight-line labelled; external Navigate preserved; ETA never invented |
| F | Recommended visiting time | **Completed** | Historical hour window + opening-hours check; honest “Not enough data” state |
| G | Crowding prominence + alternatives | **Completed** | Prominent crowding/PDI card + Nearby alternatives CTA |
| H | Concise events | **Completed** | Shorter titles + optional descriptions; clearer alert wording; no new event API |
| I | 2–3 + See more | **Completed** | For You, Popular, Nearby list use preview 3 + See more / Show less |
| J | User Guide modal | **Completed** | Top-nav control beside profile; Escape/close/focus return |

---

## 2. Baseline verification

| Check | Result |
|---|---|
| `backend npm test` | **42/42 pass** |
| `frontend npm run typecheck` | **pass** |
| `frontend npm run build` | **pass** |
| API health | `http://127.0.0.1:4000/api/health` OK |
| App URL | `http://127.0.0.1:5173/` |

---

## 3. Database changes

- Migration file: `database/schema/010_parking_rates_and_preferences.sql`
- Also applied via `ensureSchema.js` / `ensureCuratedParkingRates()` on startup (idempotent)
- New tables: `parking_rate_sources`, `parking_rates`, `parking_rate_steps`
- New columns: `users.preferred_max_cost`, `users.preferred_max_distance_km`, `users.prefer_low_crowding`, `mall_events.description`
- **Not dropped:** `rate_description`, favourites, interaction logs, trips, etc.

---

## 4. API changes

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /api/parking-rates?mallId=` / `?facilityId=` | public | Structured rate + provenance |
| `GET /api/parking-rates/compare?mallIds=` | public | Rate bundle for up to 3 malls |
| `GET/POST/PATCH /api/parking-rates…` admin mutations | admin | Maintain rates |
| `GET /api/malls/popular` | optional auth | Aggregate Popular Parking |
| `GET /api/malls/compare?mallIds=&originLat=&originLng=` | optional auth | Comparison payload |
| `POST /api/places/route` | public | Route distance / ETA |
| `PATCH /api/auth/profile` | auth | Extended optional preferences |

---

## 5. External services

- Google Places (existing) + Maps JS TrafficLayer (existing)
- Google Routes API via `GOOGLE_ROUTES_API_KEY` or fallback `GOOGLE_MAPS_API_KEY`
- If Routes is disabled/quota-fails: UI shows ETA unavailable; straight-line distance still labelled correctly
- Parking.com.my: **not scraped**; rates are manually curated with source metadata

---

## 6. Known limitations

1. Not all catalogue lots have structured rates yet — legacy free-text still displays where present.
2. ETA depends on Google Routes enablement/billing on the project key.
3. Popular Parking ignores anonymous seed interaction rows (`user_id IS NULL`) by design.
4. No live vacant-bay occupancy feed — PDI remains crowding-risk only.
5. Admin rate UI still primarily via API/parking free-text forms; structured admin CRUD endpoints exist for rates.

---

## 7. Manual check list

1. Sign in as driver → Explore shows For You, Popular Parking, Use my location.
2. Open User Guide from top nav → Escape closes → focus returns.
3. Add 2–3 lots to Compare → open tray → values show Not available where missing.
4. Open a lot detail → crowding card prominent → Nearby alternatives → visiting time / rate provenance.
5. Profile → set optional max cost / distance / low crowding → For You updates after reload.
6. Confirm Navigate still opens external Google Maps.
7. Admin login still reaches dashboard/malls/parking/events.

---

## 8. Next recommended tasks

1. Expand curated structured rates for remaining lots with verified operator sources.
2. Optional admin screen dedicated to structured rate CRUD (endpoints already present).
3. Confirm Google Cloud Routes API is enabled on the live key for traffic-aware ETA.
