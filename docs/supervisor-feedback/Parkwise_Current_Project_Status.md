# Parkwise – Current Project Status

**Project:** Smart Parking Availability and Decision Support System (Parkwise)  
**Document date:** 1 December 2026  
**Scope of this update:** System implementation only (poster design excluded)  
**Reference brief:** Supervisor Feedback Modification Requirements (meeting 24 November 2026)

---

## 1. Executive summary

Parkwise is a running web application (React + Express + MySQL) that helps drivers decide when and where to park using a **behaviour-derived crowding-risk estimate (PDI)**, trip planning, favourites, events/alerts, Google Maps traffic, and nearby parking discovery.

Following supervisor feedback, the system was audited and then extended so that Features **A–J** from the implementation brief are in place, while preserving the existing architecture, PDI method, favourites, trips, notifications, map, and admin console.

**Current verdict:** Core supervisor system requirements are implemented and verified by automated tests/build. Parking-rate **API** integration with parking.com.my is **not** available (no public API found); next step is supervisor confirmation on data sourcing.

---

## 2. How to run the system

| Service | URL |
|---|---|
| Frontend (driver + admin) | http://127.0.0.1:5173/ |
| Backend API | http://127.0.0.1:4000/ |
| Health check | http://127.0.0.1:4000/api/health |

**Default admin (local):** `admin@parkwise.local` / `ParkwiseAdmin1` (from env / bootstrap)

---

## 3. What already existed (preserved)

These capabilities were kept and must not be described as vacant-bay occupancy:

| Area | Implementation |
|---|---|
| Crowding risk / PDI | Unique user signals + time decay + trip pressure (`demand.js`) |
| Leave-home decision | Go now / Wait / Try another car park |
| Forecast | Historical hour blend with sparse-data fallback |
| Favourites | `saved_malls` (Your Favourites) |
| Usual car park | `users.usual_mall_id` |
| Trip lifecycle | Plan → Navigate → Arrive / Cancel |
| Notifications / alerts | Event and demand-change alerts |
| Google Maps + TrafficLayer | Road traffic (separate from PDI) |
| Google Places nearby | Server-side Places API (New) |
| Admin console | Dashboard, demand, interactions, trips, malls, parking, events, users |
| Free-text rates | `parking_facilities.rate_description` (still retained) |

---

## 4. What was implemented for supervisor feedback (A–J)

### Feature A – Structured parking rates
- New tables: `parking_rate_sources`, `parking_rates`, `parking_rate_steps`
- Migration: `database/schema/010_parking_rates_and_preferences.sql` + runtime `ensureSchema` / curated seed
- Public APIs: `GET /api/parking-rates`, `GET /api/parking-rates/compare`
- Admin-protected create/update/deactivate endpoints
- Curated verified/reported sample rates with source + last-verified metadata
- Legacy free-text rate display still works when structured data is missing
- UI shows rate summary and provenance (source / verification / unavailable)

### Feature B – Side-by-side comparison
- Add up to **3** car parks from cards/detail
- Sticky comparison tray + comparison modal
- `GET /api/malls/compare` aggregates crowding risk, rates, hours, distance, ETA (when available), visiting time
- Missing values shown as **Not available** (not zero)

### Feature C – Hybrid personalisation
- Extended behavioural preference scoring (favourites, arrival, navigation, planning, search/view with recency)
- Cancelled trips not treated as positive preference
- Optional profile prefs: max cost, max distance, prefer low crowding
- For You ranking extended via existing `rankMalls` / `computeDecisionScore`
- Favourite with high crowding risk is explained; alternatives remain available
- Concepts kept separate: **Your Favourites**, **Popular Parking**, **For You**

### Feature D – Popular Parking
- `GET /api/malls/popular` (rolling 30 days, aggregate signed-in users only)
- Multi-signal ranking (not “most viewed” alone)
- Home section with See more

### Feature E – Nearby parking, location, distance, ETA
- **Use my location** (browser geolocation on user action)
- Nearby list with compact detail popup
- Straight-line distance clearly labelled
- `POST /api/places/route` for driving distance/ETA via Google Routes when configured
- ETA never invented from straight-line distance
- External Google Maps **Navigate** preserved

### Feature F – Recommended visiting time
- Historical demand windows respecting opening hours where possible
- Honest fallback: “Not enough data to recommend a time”
- Shown on detail (and available in compare payload)

### Feature G – Crowding-risk prominence + alternatives
- Stronger crowding / PDI block on car-park detail
- Explicit **Nearby alternatives** action
- Alternatives still based on existing ranking logic (extended, not replaced)

### Feature H – Concise events
- Shorter event titles + optional descriptions in catalog/schema
- Clearer “possible tighter parking (estimate)” wording
- No new external event API added

### Feature I – 2–3 items + See more
- Applied to For You, Popular Parking, and nearby parking list
- See more / Show less with `aria-expanded`

### Feature J – User Guide modal
- Guide button in top navigation beside profile
- Modal content covers search, nearby, PDI, compare, favourites, For You, rates/time, trips, alerts
- Close button + Escape; focus returns to trigger

---

## 5. Database status (high level)

**Core tables:** users, malls, parking_facilities, interaction_logs, notifications, saved_malls, trip_plans, mall_events, situation_reports  

**Added for this update:**
- `parking_rate_sources`, `parking_rates`, `parking_rate_steps`
- `users.preferred_max_cost`, `users.preferred_max_distance_km`, `users.prefer_low_crowding`
- `mall_events.description`

Foreign keys and existing records were preserved (backward-compatible approach).

---

## 6. Testing status

| Check | Result (1 Dec 2026) |
|---|---|
| Backend `npm test` | Pass (42 tests) |
| Frontend `npm run typecheck` | Pass |
| Frontend `npm run build` | Pass |

Related docs:
- `docs/supervisor-feedback/Phase1_Audit_and_Baseline.md`
- `docs/supervisor-feedback/Implementation_Compliance_Report.md`

---

## 7. Parking rates data source – current position

Supervisor noted that [https://parking.com.my/](https://parking.com.my/) has rich Malaysia parking-rate coverage.

**Investigation result:**
- parking.com.my is a **website directory** (rates, boards, driver reports).
- **No public developer API / licensed machine export** was found.
- Site disclaimer treats content as general information; operators remain the authority.
- Supervisor brief forbids scraping without permission.

**Current Parkwise approach (option C from the brief):**
1. Normalized rates stored in MySQL with source + verification metadata  
2. Curated / manually verified records seeded for selected lots  
3. Legacy free-text rates still shown where structured data is incomplete  
4. parking.com.my treated as a **reference** for future curated imports — not live scraping  

**Awaiting supervisor decision on next step**, for example:
- Request permission / partnership / export from parking.com.my  
- Continue manual curation from parking.com.my + official operator pages  
- Or another approved data source  

*(Student will confirm this with the supervisor before further rate-ingestion work.)*

---

## 8. Known limitations

1. **No real-time vacant-bay availability** nationwide — PDI is crowding risk from app behaviour, not empty-bay count.  
2. Google TrafficLayer = **road traffic**, not parking occupancy.  
3. Structured rates do not yet cover every catalogue lot.  
4. Driving ETA depends on Google Routes API enablement/billing on the project key.  
5. Popular Parking uses signed-in aggregate activity; sparse usage can yield a short list.  
6. Dedicated admin UI for structured-rate CRUD is endpoint-ready; day-to-day admin may still edit free-text facility rates in the existing Parking screens.

---

## 9. Terminology used in the product

| Term | Meaning in Parkwise |
|---|---|
| Crowding risk / PDI | Behaviour-derived demand pressure estimate |
| Parking rate | Operator tariff (structured and/or free-text) |
| Your Favourites | User’s saved malls |
| Popular Parking | Aggregate popularity across users |
| For You | Personalised recommendations |
| Recommended visiting time | Suggested quieter historical window |
| Distance | Straight-line unless route distance is returned |
| ETA | Route-based travel duration only when Routes API succeeds |

---

## 10. Recommended next actions

1. **Confirm with supervisor** how to use parking.com.my (permission, manual curation, or alternative).  
2. Expand structured rates for remaining Klang Valley lots after source approval.  
3. Confirm Google Routes API is enabled if traffic-aware ETA is required for demo/viva.  
4. Optional: admin screen dedicated to structured rate import/CRUD.  
5. Prepare viva talking points: PDI ≠ empty bays; rates have provenance; comparison/personalisation/popular are distinct.

---

## 11. File / area map (implementation touchpoints)

| Area | Main locations |
|---|---|
| Driver UI | `frontend/src/main.tsx`, `frontend/src/driverExtras.tsx`, `frontend/src/styles.css` |
| Types | `frontend/src/types.ts` |
| Demand / ranking / visiting time / popular | `backend/src/services/demand.js` |
| Rates | `backend/src/services/parkingRates.js`, `backend/src/routes/parkingRates.js` |
| ETA | `backend/src/services/routeEta.js`, `backend/src/routes/places.js` |
| Malls APIs | `backend/src/routes/malls.js` (`/for-you`, `/popular`, `/compare`, detail) |
| Schema bootstrap | `backend/src/config/ensureSchema.js`, `database/schema/010_*.sql` |
| Events copy | `backend/src/config/mallEvents.js`, `backend/src/services/events.js` |
| Profile prefs | `backend/src/routes/auth.js` |

---

**End of status document.**
