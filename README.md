# Smart Parking Availability and Decision Support System

> Computer Science Capstone Project 2 · academic web prototype · Klang Valley shopping malls

Parkwise is a **decision-support** web application for drivers. It helps you decide *whether now is a sensible time to visit a mall for parking*, based on how much interest other app users are showing **today**.

It is **not** a live parking-lot occupancy system. There are no sensors, cameras, RFID readers, or barrier feeds. The number you see is an **interest score** (Parking Demand Index, or PDI), not a count of empty bays.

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

Finding parking at busy Malaysian shopping malls is often uncertain. Many “smart parking” products try to solve this with hardware: bay sensors, cameras, or IoT counters. Those approaches are expensive to install and maintain, and they are outside the realistic scope of a capstone prototype.

This project takes a different route that is still useful for **decision support**:

- Publish mall and parking *information* (address, hours, bay counts, typical rates).
- Record *behaviour* in the application (search, view, save, navigate).
- Convert today’s collective behaviour into a simple demand band (low → very high).
- Recommend quieter alternatives and warn you if estimated demand jumps while you still have a planned trip.

The goal is not to promise an empty space. The goal is to give drivers a **transparent, explainable estimate of interest** so they can choose a better time or another mall.

---

## What the system is (and is not)

| It is | It is not |
| --- | --- |
| A driver-facing web app (Parkwise) | A hardware occupancy product |
| An interest / demand **estimate** from app activity | A live “X bays free” display |
| Explainable rules (weights + daily window) | A trained machine-learning black box |
| Trip planning with user-confirmed arrival | GPS proof that you parked |
| Decision support (you still decide) | Automatic booking or payment |

If two people open the same mall at the same moment, they see the **same mall-level PDI** (everyone’s activity that day). Personalisation only changes *which malls are suggested to you*, not the shared demand score.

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

The database stores **facts about malls** that do not come from sensors: name, address, city, opening hours, description, parking facility name, approximate bay count, and a rate description. The catalog currently covers **28 Klang Valley malls** (Kuala Lumpur, Petaling Jaya, Shah Alam, Subang Jaya, Puchong, Putrajaya, Sepang, and similar). Bay counts and rates are **illustrative** for the prototype.

### 2. Behaviour layer

When you use the app, selected actions are written to `interaction_logs`. Those rows are the raw material for PDI and for personal recommendations.

### 3. Estimation layer

For each mall, the API counts today’s PDI-eligible logs, applies fixed weights, caps the result at 100, and maps it to a demand band. The mall dialog shows the **counts × weights** so the score is inspectable.

### 4. Decision-support layer

- **Recommendation text** matches the band (for example, high demand suggests another time or mall).
- **Alternatives** are other malls ranked by your preference and their current PDI.
- **For you** on the home page uses the same ranking, and can switch to *trip alternatives* if your planned mall is already high / very high.
- **Notifications** fire when an interaction causes that mall’s band to rise into high or very high.

You remain responsible for the final parking decision.

---

## Parking Demand Index (PDI)

### Daily window

Parking conditions change by day of week and by events. The prototype therefore **does not keep a rolling multi-day score**.

- Time zone: Malaysia (`+08:00` / `Asia/Kuala_Lumpur`)
- Window: **from midnight today until now**
- At midnight, every mall’s PDI **starts again at 0**
- Older logs stay in the database for history and personal ranking; they simply **do not enter today’s PDI**

### Formula (approved weighting)

Only these four interaction types count toward PDI:

| Signal logged in the app | Weight | Why it is weighted this way |
| --- | --- | --- |
| Search (mall or city matches this mall) | × 2 | Early interest |
| View (open parking information) | × 3 | Stronger intent than a search |
| Navigation (start navigation on a trip) | × 7 | Strongest “I am going” signal in the formula |
| Favourite (save / bookmark a mall) | × 1 | Preference, but weaker than going there |

```text
PDI = min(100, round( searches×2 + views×3 + navigation×7 + favourites×1 ))
```

### Bands

| Score | Level | Typical guidance in the UI |
| --- | --- | --- |
| 0–24 | Low | A quieter time to arrive |
| 25–59 | Moderate | Plan for a little extra time |
| 60–79 | High | Consider arriving earlier, or another mall |
| 80–100 | Very high | Try another time or mall |

### Worked example (from the project tests)

If **today** a mall has 8 searches, 10 views, 4 navigation requests, and 2 favourites:

```text
8×2 + 10×3 + 4×7 + 2×1 = 16 + 30 + 28 + 2 = 76  →  High demand
```

### What does *not* enter PDI

Trip-related logs still exist so the project can study a fuller journey, but they are **excluded from the official PDI formula**:

| Logged type | Stored? | In PDI? |
| --- | --- | --- |
| planning | yes | no |
| arrival | yes | no |
| trip_cancelled | yes | no |

**Arrival is never treated as occupancy.** “I’ve arrived” means the driver confirmed their trip record. It does not mean a parking bay is taken, and it does not add points to PDI.

---

## Decision support: recommendations and alternatives

PDI is **shared** (mall-level, today). Ranking is **personal**.

### Preference score (you, last 30 days)

For signed-in users, the API sums the same four PDI weights on *your* logs from the last 30 days, grouped by mall. That preference is **not** reset at midnight, so “malls you actually use” still influence suggestions after a quiet morning.

### Ranking rule

```text
recommendationScore = (your preference for that mall × 5) − (that mall’s PDI today)
```

Higher preference pulls a mall up; higher demand today pushes it down. The home page and alternative cards usually show the **top two** after this sort.

### Cold start

If you have no recent PDI signals, suggestions are explained as demand-only (“not enough personal history yet”). Searching, viewing, saving, and navigating are how the system learns your interest.

### Explainable reasons

Alternative cards can include phrases such as:

- Lower estimated demand than this mall
- Matches your previous parking interest
- A quieter alternative based on recent application activity
- Suitable alternative for your planned trip (when you already have a trip and that mall is high / very high)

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
| Plan this trip | Creates `PLANNING`, logs `planning` (not in PDI) |
| Start navigation | Moves to `NAVIGATING`, logs `navigation` (**this is in PDI**) |
| I’ve arrived | Allowed only from `NAVIGATING`; logs `arrival` (not in PDI, not occupancy) |
| Cancel trip | Ends the plan; logs `trip_cancelled` |
| Plan a different mall while one trip is active | Conflict dialog; you may replace the old trip |

The home page **CURRENT TRIP** panel follows this lifecycle. If demand at the planned mall rises into high / very high, alerts and alternatives can refer to that trip.

---

## Notifications

Demand-change alerts are created when a **new PDI-eligible interaction** makes that mall’s **band** move up into **high** or **very high** (not for small score changes inside the same band).

If you have an active trip to that mall, the message is stronger: your planned trip may be affected and you may want an alternative.

The Alerts page and the header bell list these messages. You can mark them read. They are decision support, not a live occupancy alarm.

---

## What drivers can do in the app

After sign-in, the UI is organised around Explore, Saved, and Alerts.

**Account**

- Register (name, email, password at least 8 characters) or log in
- JWT session (7 days)
- Update display name; change password (current password required)

**Explore**

- Search by mall name or city (this **logs a search** on every matching mall)
- Popular chips (for example Mid Valley, Pavilion, Suria KLCC, Shah Alam)
- Mall cards with today’s demand chip and interest score
- Mall dialog: hours, parking facilities, PDI breakdown, alternatives, trip actions
- Bookmark / unbookmark (favourite is logged when saving)

**Saved**

- List of bookmarked malls with current demand

**Alerts**

- Demand-change notifications for malls you interact with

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
| `malls` | Mall directory |
| `parking_facilities` | Parking notes attached to a mall |
| `interaction_logs` | Behaviour used for PDI and preference |
| `saved_malls` | Favourites |
| `trip_plans` | Plan / navigate / arrive / cancel |
| `notifications` | Demand-change messages |

On API startup the server also ensures `saved_malls` and `trip_plans` exist, extends interaction types for trip events, and inserts any missing malls from `backend/src/config/mallCatalog.js`.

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
| GET | `/auth/me` | Current user |
| PATCH | `/auth/profile`, `/auth/password` | Account updates |
| GET | `/malls` | List / filter malls with today’s PDI |
| POST | `/malls/search` | Search **and** log search interest |
| GET | `/malls/for-you` | Personalised (or trip-aware) suggestions |
| GET | `/malls/:id` | Details, parking, PDI, alternatives |
| POST | `/malls/:id/interactions` | Log view / favourite / etc.; may create an alert |
| GET | `/saved` | Saved malls |
| POST/DELETE | `/saved/:mallId` | Add or remove a favourite |
| GET | `/trips/active` | Current PLANNING / NAVIGATING trip |
| POST | `/trips` | Plan a trip (`replace` if one is already active) |
| POST | `/trips/:id/navigate` | Start navigation (PDI navigation weight) |
| POST | `/trips/:id/arrive` | Confirm arrival |
| POST | `/trips/:id/cancel` | Cancel |
| GET | `/notifications` | Alert inbox |
| PATCH | `/notifications/:id/read`, `/notifications/read-all` | Mark alerts read |
| GET | `/admin/summary`, `/admin/analytics`, `/admin/interactions`, `/admin/trips` | Operator overview (admin JWT) |
| GET/POST/PATCH | `/admin/malls`, `/admin/parking`, `/admin/events` | Directory, parking facts, mall events |
| GET/PATCH | `/admin/users` | Account list and role changes |

The frontend defaults to `http://localhost:4000/api`. Override with `VITE_API_URL` if needed.

---

## Scope and limitations

**In scope for this prototype**

- Driver web UI (React + TypeScript) and the APIs above
- Administrator dashboard for signed-in `admin` accounts (demand, interactions, trips, malls, parking, events, users)
- Mall directory and parking information (seeded / catalog)
- Interaction logging, daily PDI, explainable breakdown
- Personalised ranking, alternatives, trip flow, demand-change alerts
- Unit tests for the PDI formula

**Out of scope (not built as product features)**

- Live occupancy, cameras, sensors, or payment gates
- GPS-verified arrival
- Machine-learning models or notebooks
- Guaranteeing a parking space

**Inherent limits of the method**

- Quality of PDI depends on how many people use the app that day
- Early in the day, scores tend to stay low until activity accumulates
- Illustrative bay counts and rates may not match a mall’s current tariff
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
2. On Explore, search a mall or city. Matching malls receive a **search** log and today’s PDI can move.
3. Open **View parking info** to see hours, parking notes, the score, and **Why this demand score?** (`counts × weights`). This logs a **view**.
4. Optionally save the mall (favourite), **Plan this trip**, then **Start navigation** (this is the PDI navigation signal), then **I’ve arrived**.
5. Compare alternatives on the dialog and the “for you” / decision-support section.
6. Check Alerts if demand at a mall you use crosses into high or very high.

If the API is down, the UI may show a small sample list only. Start the backend for the full 28-mall catalog and live scores.

---

## Tests and further documentation

```bash
cd backend
npm test
```

These tests check classification, weights (navigation heavier than a view), the score-76 high-demand example, the daily-window metadata, and the 100 cap.

Frontend TypeScript:

```bash
cd frontend
npm run typecheck
```

| Document | What it is |
| --- | --- |
| `docs/Smart_Parking_Implementation_Blueprint.md` | Broader design blueprint (may describe ideas beyond the running app) |
| `docs/Smart_Parking_Behaviour_Data_Accuracy_Enhancement.md` | Behaviour-data and trip-plan discussion |
| `docs/system-design/mvp.md` | Early MVP notes (the 2-hour window described there is **obsolete**; PDI is daily) |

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
├── database/seed/            # Mall seed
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
