# Smart Parking Availability and Decision Support System

> Computer Science Capstone Project 2 · academic web prototype · Klang Valley car parks

Parkwise is a **decision-support** web application for drivers in the **Klang Valley**, with a detailed Sunway City cluster plus major lots in Kuala Lumpur, Petaling Jaya, Puchong, and Shah Alam. It helps you decide *whether now is a sensible time to leave for a car park*, based on how much interest other app users are showing **today**. The catalog is not malls only: it includes shopping malls, a theme park, a hospital, university campuses, an office tower, a hotel, and BRT park-and-ride.

It is **not** a live parking-lot occupancy system. There are no sensors, cameras, RFID readers, or barrier feeds. The number you see is a **crowding-risk score** (Parking Demand Index, or PDI), not a count of empty bays.

---

## Table of contents

1. [Why this project exists](#why-this-project-exists)
2. [What the system is (and is not)](#what-the-system-is-and-is-not)
3. [How the whole system works](#how-the-whole-system-works)
4. [Parking Demand Index (PDI)](#parking-demand-index-pdi)
5. [Decision support: recommendations and alternatives](#decision-support-recommendations-and-alternatives)
6. [Trip planning](#trip-planning)
7. [Notifications](#notifications)
8. [What drivers can do in the app](#what-drivers-can-do-in-the-app)
9. [Architecture and data](#architecture-and-data)
10. [Technology stack](#technology-stack)
11. [API overview](#api-overview)
12. [Scope and limitations](#scope-and-limitations)
13. [Setup and run](#setup-and-run)
14. [Using the prototype](#using-the-prototype)
15. [Tests and further documentation](#tests-and-further-documentation)

---

## Why this project exists

Finding parking in **Sunway City** is often uncertain: malls, campuses, offices, the hospital, and park-and-ride all compete for the same short drive. Many “smart parking” products try to solve this with hardware: bay sensors, cameras, or IoT counters. Those approaches are expensive to install and maintain, and they are outside the realistic scope of a capstone prototype.

This project takes a different route that is still useful for **decision support**:

- Publish car-park *information* (address, hours, layout, bay counts, published rates).
- Record *behaviour* in the application (search, view, save, navigate).
- Convert today’s collective behaviour into a simple crowding-risk band (low → very high).
- Recommend quieter **nearby Sunway City lots** and warn you if estimated demand jumps while you still have a planned trip.

The goal is not to promise an empty space. The goal is to give drivers a **transparent, explainable estimate of interest** so they can choose a better time or **another nearby Sunway City car park**.

---

## What the system is (and is not)

| It is | It is not |
| --- | --- |
| A driver-facing web app (Parkwise) | A hardware occupancy product |
| An interest / demand **estimate** from app activity | A live “X bays free” display |
| Explainable rules (unique users, 1-hour window, time decay, trip pressure) | A trained machine-learning black box |
| Trip planning with user-confirmed arrival | GPS proof that you parked |
| Decision support (you still decide) | Automatic booking or payment |

If two people open the same car park at the same moment, they see the **same lot-level crowding-risk score**. Personalisation only changes *which nearby lots are suggested to you*, not the shared score.

---

## How the whole system works

End-to-end, the prototype is a loop of **observe → estimate → advise → (optional) trip**.

```text
  Driver (browser: React + TypeScript + Vite)
           |  search / view / save / plan / navigate / arrive
           v
  Express API
           |  writes interaction_logs, trip_plans, saved_malls, notifications
           v
  MySQL  smart_parking
           |
           +-- today's searches, views, navigation, favourites
           |         |
           |         v
           |      PDI score 0–100  +  band (low / moderate / high / very high)
           |
           +-- last 30 days of *your* PDI signals  -->  personal ranking
           +-- active trip (if any)                 -->  trip-aware alerts & alternatives
           |
           v
  UI: demand chip, breakdown, "for you", alternatives, CURRENT TRIP, alerts
```

### 1. Information layer

The database stores **facts about car parks** that do not come from sensors: name, address, hours, description, approximate bay count, a **parking rate** copied from official operator pages (September 2026), and a short **layout** line. The catalog covers the **Klang Valley**. The detailed Sunway City cluster still has **11 lots**: Pyramid indoor/outdoor, Lagoon, Geo Avenue, Sunway Square Mall, Sunway Medical Centre, Sunway University, Monash University, BRT Park & Ride (SunU–Monash), Resort Hotel, and Menara Sunway. Bay counts are still approximate. Rates may change on site. If indoor Pyramid looks busy, the app suggests a nearby lot in the same district (Square, Lagoon, Geo, a campus lot, or BRT), not a car park on the other side of the valley. Searching KLCC, Pavilion, Mid Valley, 1 Utama, Puchong, or Shah Alam uses those clusters the same way. Klang Valley rates outside Sunway City are not copied yet: the card says to confirm the board on site.

Sources used for rates: [Sunway Pyramid FAQ](https://www.sunwaypyramid.com/faq) and [Getting Here](https://www.sunwaypyramid.com/getting-here); [Sunway Square FAQ](https://www.sunwaysquare.com/mall/faq); [Parking in Sunway City KL](https://www.sunway.city/kualalumpur/parking-in-sunway-city-kl/) (Geo, Menara, Resort, SunMed, University, BRT); [Sunway University getting here](https://sunwayuniversity.edu.my/SAFE2026/getting-sunway-city); [Sunway Lagoon FAQ](https://sunwaylagoon.com/frequently-asked-questions/) (no own tariff; directs to Pyramid and Resort). Monash Malaysia does not publish a public campus visitor tariff.

### 2. Behaviour layer

When you use the app, selected actions are written to `interaction_logs`. Those rows are the raw material for PDI and for personal recommendations.

### 3. Estimation layer

For each car park, the API counts **unique users** in the last hour, applies time decay, adds trip pressure, caps the result at 100, and maps it to a crowding-risk band. The lot dialog shows the breakdown so the score is inspectable.

### 4. Decision-support layer

- **Recommendation text** matches the band (for example, high demand suggests waiting or trying another nearby lot).
- **Alternatives** are other Sunway City car parks ranked by your preference and their current PDI.
- **For you** on the home page uses the same ranking, and can switch to *trip alternatives* if your planned lot is already high / very high.
- **Usual car park** (Profile) pins one lot so it shows first for that driver. The pin is ranking only; it does **not** change PDI.
- **Situation notes** (“What is it like there now?”) are optional driver reports (traffic, entrance queue, closed area, or a short other note). They last about 45 minutes, have a 15-minute cooldown per lot, and are shown beside crowding risk — they never enter the PDI formula.
- **Notifications** fire when an interaction causes that car park’s band to rise into high or very high.

You remain responsible for the final parking decision.

---

## Parking Demand Index (PDI)

PDI is **crowding risk for the leave-home decision**, not car-park occupancy. It does not count cars in or cars out.

### One-hour rolling window

Parking pressure for “should I leave now?” should not accumulate all day.

- Time zone: Malaysia (`+08:00` / `Asia/Kuala_Lumpur`)
- Window: **the last 1 hour**
- Logs older than one hour **drop out**, so the score can fall when interest goes quiet
- Inside the hour, older clicks count less (0–20 min = 1.0, 20–40 min = 0.55, 40–60 min = 0.25)

### Unique people, not raw clicks

Each signed-in user contributes **at most once per signal** (search, view, navigation, favourite) in the window. Repeat taps from the same person do not keep increasing PDI.

### Formula

Interest uses the same weights as before, but the inputs are **decayed unique users**:

| Signal | Weight | Why |
| --- | --- | --- |
| Unique search | × 2 | Early interest |
| Unique view | × 3 | Stronger intent than a search |
| Unique navigation | × 7 | Strongest “I am going” signal |
| Unique favourite | × 1 | Preference, weaker than going there |

Trip pressure can raise **or lower** the score:

| Trip state | Effect | Why |
| --- | --- | --- |
| PLANNING or NAVIGATING | +8 each | Someone is heading there now |
| ARRIVED within 2 hours | +5 each | Likely still at the destination (dwell heuristic) |
| CANCELLED in the last hour | −4 each | They are not going; crowding proxy falls |
| ARRIVED more than 2 hours ago | 0 | Assumed visit pressure has faded; no car-out sensor |

```text
interest = uniqueSearch×2 + uniqueView×3 + uniqueNav×7 + uniqueFav×1
tripPressure = inbound×8 + occupying×5 − cancelled×4
PDI = min(100, max(0, round(interest + tripPressure)))
```

### Bands and leave-home decision

| Score | Level | Typical decision |
| --- | --- | --- |
| 0–24 | Low crowding risk | **Go now** |
| 25–59 | Moderate crowding risk | **Go now**, allow a little extra time |
| 60–79 | High crowding risk | **Wait** if later is usually quieter; otherwise **try another nearby car park** |
| 80–100 | Very high crowding risk | **Try another nearby car park** |

The UI never claims “X lots free.” The product output is **Go now / Wait / Try another car park**.

### Worked example (from the project tests)

If **eight unique people searched, ten viewed, four started navigation, and two favourited** (all recent enough for full weight, no trip pressure):

```text
8×2 + 10×3 + 4×7 + 2×1 = 16 + 30 + 28 + 2 = 76  →  High crowding risk
```

### What arrival is not

**Arrival is never occupancy.** “I’ve arrived” is a user-confirmed trip record. It adds a short dwell-based crowding proxy for two hours, then drops off. It does not mean a parking bay is taken.

---

## Decision support: recommendations and alternatives

PDI is **shared** (car-park level, last hour). Ranking is **personal**.

### Preference score (you, last 30 days)

For signed-in users, the API sums the same four PDI weights on *your* logs from the last 30 days, grouped by car park. That preference is **not** reset at midnight, so “lots you actually use” still influence suggestions after a quiet morning.

### Ranking rule

```text
DecisionScore prefers quieter crowding risk, then your preference, trip match, and funnel quality
```

Higher preference pulls a car park up; higher demand today pushes it down. The home page and alternative cards usually show the **top two** after this sort. If you pin a **usual car park** in Profile, that lot is placed first (the list can then show up to three). Crowding risk is unchanged.

### Cold start

If you have no recent PDI signals, suggestions are explained as demand-only (“not enough personal history yet”). Searching, viewing, saving, and navigating are how the system learns your interest.

### Explainable reasons

Alternative cards can include phrases such as:

- Lower estimated demand than this car park
- Matches your previous parking interest
- A quieter nearby car park based on recent application activity
- Suitable alternative for your planned trip (when you already have a trip and that lot is high / very high)

---

## Trip planning

A trip is a **user-stated plan**, stored in `trip_plans`. At most **one active trip** (status `PLANNING` or `NAVIGATING`) is allowed per driver.

```text
PLANNING  --Start navigation-->  NAVIGATING  --I've arrived-->  ARRIVED
    |                                |
    +-------- Cancel trip -----------+
                     |
                     v
                CANCELLED
```

| Action in the UI | Effect |
| --- | --- |
| Plan this trip | Creates `PLANNING`; inbound trip pressure (+8) |
| Start navigation | Moves to `NAVIGATING`, logs unique `navigation` (**in PDI**, + inbound) |
| I’ve arrived | Allowed only from `NAVIGATING`; dwell proxy (+5) for 2 hours, then 0 |
| Cancel trip | Ends the plan; cancelled relief (−4) in the last hour |
| Plan a different car park while one trip is active | Conflict dialog; you may replace the old trip |

The home page **CURRENT TRIP** panel follows this lifecycle. If demand at the planned car park rises into high / very high, alerts and alternatives can refer to that trip.

---

## Notifications

Demand-change alerts are created when a **new PDI-eligible interaction** makes that car park’s **band** move up into **high** or **very high** (not for small score changes inside the same band).

If you have an active trip to that car park, the message is stronger: your planned trip may be affected and you may want an alternative.

The Alerts page and the header bell list these messages. You can mark them read. They are decision support, not a live occupancy alarm.

---

## What drivers can do in the app

After sign-in, the UI is organised around Explore, Saved, and Alerts.

**Account**

- Register (name, email, password at least 8 characters) or log in
- Forgot password on the sign-in dialog (in-app reset by email; this prototype does not send mail)
- JWT session (7 days)
- Update display name; pin a usual car park; change password (current password required)

**Explore**

- Search by car-park name or city (this **logs a search** on every matching lot)
- Popular chips (Pyramid, Square, Lagoon, Geo, Monash, BRT, University, Menara)
- Car-park cards with today’s demand chip, crowding-risk score, and parking rate
- Lot dialog: hours, layout, **rate**, parking facilities, PDI breakdown, nearby alternatives, trip actions
- Bookmark / unbookmark (favourite is logged when saving)

**Saved**

- List of bookmarked Sunway City car parks with current crowding risk

**Alerts**

- Demand-change notifications for car parks you interact with

Unauthenticated visitors see a landing explanation and are asked to sign in before using the planner.

Signed-in **administrators** (`role: admin`) open the Parkwise Admin dashboard instead of the driver planner. That UI is the same TypeScript frontend (`frontend/src/admin.tsx`).

---

## Architecture and data

```text
+---------------------------+
|  Presentation             |
|  React 18 + TypeScript    |
|  + Vite                   |
|  frontend/src/main.tsx    |
|  frontend/src/admin.tsx   |
+-------------+-------------+
              |  HTTP JSON + Bearer token
+-------------v-------------+
|  Application              |
|  Node.js + Express        |
|  /api/auth  /api/malls    |
|  /api/saved /api/trips    |
|  /api/notifications       |
|  /api/admin               |
+-------------+-------------+
              |
+-------------v-------------+
|  MySQL  smart_parking     |
|  users, malls,            |
|  parking_facilities,      |
|  interaction_logs,        |
|  saved_malls, trip_plans, |
|  notifications            |
+---------------------------+
```

| Table | Role |
| --- | --- |
| `users` | Driver and administrator accounts; bcrypt password hashes |
| `malls` | Car-park directory (table name is historical; rows are Sunway City lots, not malls only) |
| `parking_facilities` | Parking notes attached to a lot: bay count, published rates, hours, and layout (levels / indoor vs outdoor) |
| `interaction_logs` | Behaviour used for PDI and preference |
| `saved_malls` | Favourites |
| `trip_plans` | Plan / navigate / arrive / cancel |
| `notifications` | Demand-change messages |

On API startup the server also ensures `saved_malls` and `trip_plans` exist, extends interaction types for trip events, and inserts any missing car parks from `backend/src/config/mallCatalog.js`.

---

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, TypeScript, Vite |
| Backend | Node.js, Express |
| Database | MySQL |
| Auth | JWT (`jsonwebtoken`), bcrypt |
| Demand logic | Deterministic weighted index in `backend/src/services/demand.js` |
| Version control | Git and GitHub |

There is **no** separate machine-learning service and **no** `ml/` training pipeline in this repository.

---

## API overview

Base URL (local): `http://localhost:4000/api`

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Process is up |
| POST | `/auth/register`, `/auth/login` | Create session |
| POST | `/auth/reset-password` | Forgot-password reset by email (no mailbox) |
| GET | `/auth/me` | Current user |
| PATCH | `/auth/profile`, `/auth/password` | Account updates (profile can set `usualMallId`) |
| GET | `/malls` | List / filter Sunway City car parks with last-hour crowding risk |
| POST | `/malls/search` | Search **and** log search interest |
| GET | `/malls/for-you` | Personalised (or trip-aware) suggestions |
| GET | `/malls/:id` | Details, parking, PDI, nearby alternatives, recent situation notes |
| POST | `/malls/:id/reports` | Optional driver situation note (not used in PDI) |
| POST | `/malls/:id/interactions` | Log view / favourite / etc.; may create an alert |
| GET | `/saved` | Saved car parks |
| POST/DELETE | `/saved/:mallId` | Add or remove a favourite |
| GET | `/trips/active` | Current PLANNING / NAVIGATING trip |
| POST | `/trips` | Plan a trip (`replace` if one is already active) |
| POST | `/trips/:id/navigate` | Start navigation (PDI navigation weight) |
| POST | `/trips/:id/arrive` | Confirm arrival |
| POST | `/trips/:id/cancel` | Cancel |
| GET | `/notifications` | Alert inbox |
| PATCH | `/notifications/:id/read`, `/notifications/read-all` | Mark alerts read |
| GET | `/admin/summary`, `/admin/analytics`, `/admin/interactions`, `/admin/trips` | Operator overview (admin JWT) |
| GET/POST/PATCH | `/admin/malls`, `/admin/parking`, `/admin/events` | Directory, parking facts, lot events |
| GET/PATCH | `/admin/users` | Account list and role changes |

The frontend defaults to `http://localhost:4000/api`. Override with `VITE_API_URL` if needed.

---

## Scope and limitations

**In scope for this prototype**

- Driver web UI (React + TypeScript) and the APIs above
- Administrator dashboard for signed-in `admin` accounts (demand, interactions, trips, car parks, parking, events, users)
- Sunway City car-park directory and parking information (seeded / catalog)
- Interaction logging, 1-hour unique PDI with decay and trip pressure, explainable breakdown
- Personalised ranking, usual-lot pin, situation notes (not in PDI), alternatives, trip flow, demand-change alerts
- Unit tests for the PDI formula

**Out of scope (not built as product features)**

- Live occupancy, cameras, sensors, or payment gates
- GPS-verified arrival
- Machine-learning models or notebooks
- Guaranteeing a parking space

**Inherent limits of the method**

- Quality of PDI depends on how many people use the app in the last hour
- Early in the day, scores tend to stay low until activity accumulates
- Approximate bay counts; published rates may still differ from the board on site
- Recommendations can be wrong relative to the real car park; treat them as guidance

---

## Setup and run

### Prerequisites

- Node.js and npm
- MySQL Server
- Git

### Clone

```bash
git clone https://github.com/WeiMin04/Smart-Parking-Availability-and-Decision-Support-System.git
cd Smart-Parking-Availability-and-Decision-Support-System
```

### Database

```bash
mysql -u root -p < database/schema/001_initial.sql
mysql -u root -p < database/seed/001_malls.sql
```

Copy `.env.example` to `.env` in the **repository root**. Set `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and a long `JWT_SECRET`. On macOS, prefer `DB_HOST=127.0.0.1` if `localhost` cannot connect (Unix socket vs TCP).

Do not commit `.env` files or passwords.

### Backend

```bash
cd backend
npm install
npm start
```

- API: `http://localhost:4000`
- Health: `GET http://localhost:4000/api/health`

### Frontend

The driver and administrator UIs are a **React 18 + TypeScript** Vite app. Source files use `.tsx` / `.ts` (`frontend/src/main.tsx`, `admin.tsx`, `api.ts`, `types.ts`).

```bash
cd frontend
npm install
npm run dev
```

Vite prints the local URL (usually `http://localhost:5173`). Keep both processes running while you use the app.

Optional checks:

```bash
npm run typecheck   # tsc --noEmit
npm run build       # typecheck, then production bundle
```

---

## Using the prototype

1. Open the frontend URL and create an account (or sign in).
2. On Explore, search a car park or city (for example Pyramid, Monash, BRT, Menara). Matching lots receive a **search** log and crowding risk can move.
3. Open **View parking info** to see hours, layout, published rate, the score, and **Why this crowding-risk score?** (`counts × weights`). This logs a **view**.
4. Optionally save the lot (favourite), **Plan this trip**, then **Start navigation** (this is the PDI navigation signal), then **I’ve arrived**.
5. Compare nearby Sunway City alternatives on the dialog and the “for you” / decision-support section.
6. In **Profile**, pin a **Usual car park** (for example Sunway University) so it shows first. Open a lot and optionally send **What is it like there now?** — that note is shown to other drivers for about 45 minutes and does not change crowding risk.
7. Check Alerts if demand at a car park you use crosses into high or very high.

If the API is down, the UI may show a small sample list only. Start the backend for the Sunway City car-park catalog and live scores.

---

## Tests and further documentation

```bash
cd backend
npm test
```

These tests check classification, unique-user capping, time decay, trip cancel/dwell pressure, leave-home decisions, the score-76 high-risk example, the 1-hour window, and the 100 cap.

Frontend TypeScript:

```bash
cd frontend
npm run typecheck
```

| Document | What it is |
| --- | --- |
| `docs/Smart_Parking_Implementation_Blueprint.md` | Broader design blueprint (may describe ideas beyond the running app) |
| `docs/Smart_Parking_Behaviour_Data_Accuracy_Enhancement.md` | Behaviour-data and trip-plan discussion |
| `docs/system-design/mvp.md` | Early MVP notes (keep README as the source of truth for the 1-hour unique-user PDI) |

When a design file disagrees with the running software, **this README and the code are the source of truth**.

### Repository layout

```text
├── frontend/                 # Driver + admin UI (React 18 + TypeScript + Vite)
│   ├── src/main.tsx          # Driver app entry
│   ├── src/admin.tsx         # Administrator dashboard
│   ├── src/api.ts            # API helpers
│   ├── src/types.ts          # Shared TypeScript types
│   └── tsconfig.json
├── backend/                  # Express API, PDI, trips, auth (JavaScript)
│   └── src/services/demand.js
├── database/schema/          # SQL table definitions
├── database/seed/            # Sunway City car-park seed
├── docs/
├── .env.example
└── README.md
```

---

## Academic information

| Item | Details |
| --- | --- |
| Project title | Smart Parking Availability and Decision Support System |
| Programme | Computer Science Capstone Project 2 |
| Type | University academic prototype |
| Public UI language | English |
| Repository | Source code, database scripts, and project notes |

## License

Intended for academic use. No open-source licence has been selected.
