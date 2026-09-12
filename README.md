# Smart Parking Availability and Decision Support System

A Computer Science capstone prototype that helps drivers choose when and where to park at Klang Valley shopping malls.

The app does **not** use sensors, cameras, or live bay occupancy. It estimates **parking interest (PDI)** from what people do in the app today, then uses that estimate for recommendations, alternatives, and demand-change alerts.

## What it does

Drivers can:

- Register, sign in, update their profile, and change their password
- Search 28 Klang Valley malls and view parking information
- See today’s estimated demand score and an explainable breakdown
- Save favourite malls
- Plan a trip, start navigation, confirm arrival, or cancel (one active trip at a time)
- Get personalised “for you” suggestions and demand-change notifications

Demand is an **interest estimate**, not a claim that a bay is free. Arrival is user-confirmed and is **not** counted as occupancy.

## Parking Demand Index (PDI)

Each mall’s score is calculated from **today’s** logged interactions in Malaysia time (`Asia/Kuala_Lumpur`). The count **starts from zero at midnight**. Yesterday’s searches and views do not carry over.

| Signal | Weight |
| --- | --- |
| Search | × 2 |
| View | × 3 |
| Navigation | × 7 |
| Favourite | × 1 |

`PDI = min(100, round(weighted total))`

| Score | Band |
| --- | --- |
| 0–24 | Low |
| 25–59 | Moderate |
| 60–79 | High |
| 80–100 | Very high |

Planning, arrival, and trip cancellation are stored as behaviour records. They are **not** part of the PDI formula. Personal ranking can still use a longer history of the four PDI signals so recommendations stay useful after a daily reset.

## Out of scope

These items are not part of the current driver prototype (even if they appeared in earlier plans):

- Administrator dashboards or mall/parking/user CRUD screens
- Promotion management
- Machine-learning training, notebooks, or a separate `ml/` pipeline
- GPS-verified arrival or physical occupancy

A protected `GET /api/admin/analytics` endpoint exists for a seven-day interaction summary. There is no admin UI for it yet.

## Architecture

```text
React (Vite)  -->  Express API  -->  MySQL (smart_parking)
                      |
                      +-- interaction logs (today) --> PDI
                      +-- saved malls, trip plans, notifications
```

## Repository layout

```text
├── frontend/                 # React + Vite driver app
├── backend/                  # Express API
├── database/
│   ├── schema/               # MySQL schema scripts
│   └── seed/                 # Mall and parking seed data
├── docs/                     # Design and enhancement notes
├── .env.example
└── README.md
```

## Setup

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

Copy `.env.example` to `.env` at the **repository root** and set `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and `JWT_SECRET`. Use `DB_HOST=127.0.0.1` if `localhost` fails on macOS (socket vs TCP).

On startup the API also:

- Creates `saved_malls` and `trip_plans` if they are missing
- Inserts any malls from the catalog that are not already in the database

### Backend

```bash
cd backend
npm install
npm start
```

API: `http://localhost:4000`  
Health check: `GET /api/health`

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Vite prints the local URL (usually `http://localhost:5173`). Set `VITE_API_URL` only if the API is not at `http://localhost:4000/api`.

Do not commit `.env` files or credentials.

## Typical driver flow

1. Register or sign in.
2. Search a mall or city (search is logged as interest).
3. Open parking information (view is logged; demand breakdown is shown).
4. Save a mall, plan a trip, start navigation, or confirm arrival.
5. Use recommendations and alerts as guidance; the final parking decision stays with the driver.

## Tests

```bash
cd backend
npm test
```

This checks PDI weighting and classification (including the proposal example of score 76 as high demand).

## Documentation

| File | Contents |
| --- | --- |
| `docs/Smart_Parking_Implementation_Blueprint.md` | Broader product/design blueprint |
| `docs/Smart_Parking_Behaviour_Data_Accuracy_Enhancement.md` | Behaviour-data and trip-plan notes |
| `docs/system-design/mvp.md` | Early MVP API notes |

Where a design document disagrees with this README, **the running app is the source of truth** (daily PDI window, driver UI, no admin screens).

## Academic information

| Item | Details |
| --- | --- |
| Project title | Smart Parking Availability and Decision Support System |
| Programme | Computer Science Capstone Project 2 |
| Type | University academic prototype |
| Repository | Source code, database scripts, and project notes |

## License

Intended for academic use. No open-source licence has been selected.
