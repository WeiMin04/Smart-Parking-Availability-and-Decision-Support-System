# Parkwise — Smart Parking Availability and Decision Support System

Parkwise helps drivers choose a car park in Malaysia’s Klang Valley before they leave for a destination. It brings together estimated parking costs, distance, recent activity and historical demand for 23 car parks. The project is a Computer Science Capstone Project 2 web application.

**Availability is an estimate.** Parkwise has no physical bay sensors. Its Parking Demand Index (PDI) describes crowding risk based on activity in the application. A low score cannot guarantee a vacant bay, and planning a trip does not reserve a space.

## How drivers use Parkwise

A driver can search for a destination, inspect nearby car parks and compare the cost of a planned stay. For example, a driver visiting a shopping centre for three hours can compare the nearest car park with a quieter alternative, check whether a tariff is available and see how demand might change by arrival time.

Drivers can save locations, choose a usual car park and set preferences for cost, travel distance and crowding. An account keeps these preferences, trip history and in-app notifications together.

Planning a trip records the driver’s intention. Starting navigation moves the trip into the navigating state. The driver can then confirm arrival or cancel. Each driver can have one active trip. Replacing it requires confirmation, and the database transaction preserves the previous trip if the replacement fails.

A background task checks active trips every five minutes. It can warn drivers about changing crowding risk, an inactive destination or a better alternative. The system suppresses duplicate alerts and stops active-trip monitoring after arrival or cancellation.

## How the estimates work

### Crowding risk

Parkwise considers searches, detail views, navigation requests and favourites over a rolling hour. Navigation carries more weight than a search or view. Repeated actions by the same signed-in driver at the same location count once per activity type, and older activity contributes less. Trip status provides additional evidence of likely arrivals and departures.

When there is enough evidence, Parkwise displays a score from 0 to 100.

| PDI | Estimated crowding risk |
| --- | --- |
| 0–24 | Low |
| 25–59 | Moderate |
| 60–79 | High |
| 80–100 | Very high |

With insufficient activity, the driver sees that no estimate is available. Confidence reflects the strength of the available evidence. It does not measure the accuracy of a prediction.

### Forecasts and recommendations

The forecast combines recent demand with historical activity for the relevant local hour. When history is sparse, the system relies more on current evidence. It can withhold a forecast when neither source supports an estimate.

Parkwise converts five factors into comparable scores. Higher values favour the driver’s needs.

| Factor | Weight |
| --- | ---: |
| Lower current crowding risk | 30% |
| Affordability for the planned stay | 25% |
| Proximity to the destination | 20% |
| Lower forecast crowding risk | 15% |
| Match with driver preferences | 10% |

These weights are design choices. Drivers without a personal history start with a neutral preference score. A missing tariff never counts as free parking. Independent driver choices and a longer activity history are still needed to evaluate recommendation quality and forecast accuracy.

### Parking costs

The tariff engine uses the intended arrival time and stay duration. Depending on the available rules, it accounts for day type, time bands, stepped hourly charges, flat rates, grace periods and daily caps. Local schedules use Malaysia time. When a reliable estimate cannot be calculated, the interface leaves the price unavailable. Drivers should confirm current rates with the operator.

## Administration

Administrators review activity trends, trip outcomes and demand estimates. They manage locations, facilities, tariff rules, verification sources, mall events and user roles. They can also hide or restore unexpired situation reports. These community notes expire after 45 minutes and do not change the PDI.

The backend accepts authenticated situation reports, but the driver submission form is not currently connected to the interface. Tariff revisions are retained in the database without a dedicated history screen.

## Architecture

- **Frontend** — React, TypeScript and Vite provide responsive driver and administrator screens.
- **Backend** — Node.js and Express handle authentication, role checks, search, recommendations, pricing, trips and scheduled monitoring.
- **Database** — MySQL stores the catalogue, tariffs, activity, account preferences, trips and notifications. The application configures its database sessions for Malaysia time, UTC+08:00.
- **Optional integrations** — Google Maps, Places and Routes support map display, place discovery and driving estimates. The local catalogue remains available without Google services. SMTP delivers single-use password recovery links.

The repository has separate npm packages in `frontend`, `backend` and `e2e`. The `database` directory contains schema and seed scripts. The `docs` and `report-evidence` directories preserve design decisions, implementation records and evaluation evidence.

## Run locally

Use Node.js 22 or later, npm and MySQL 8.4. Run the following commands from the repository root.

### 1. Install dependencies

```sh
npm ci --prefix backend
npm ci --prefix frontend
```

### 2. Initialise a fresh database

The initial schema creates and selects `smart_parking`. Use these commands only for a fresh local installation. Existing installations should follow the upgrade procedure in `database/README.md`.

```sh
mysql -u root -p < database/schema/001_initial.sql
mysql -u root -p smart_parking < database/seed/001_malls.sql
```

Give the application a dedicated MySQL account with permission to read and write data and apply schema updates within this database. On startup, the backend applies its schema updates and initialises the catalogue.

### 3. Configure the backend

Create `backend/.env` locally. Replace the example values with your own settings. Keep credentials out of version control.

```dotenv
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=smart_parking
DB_USER=parkwise
DB_PASSWORD=replace_with_your_database_password
JWT_SECRET=replace_with_a_randomly_generated_secret
PORT=4000
CORS_ORIGINS=http://localhost:5173
DEMO_MODE=false
```

Generate a unique JWT secret with at least 32 random characters. To initialise an administrator, set `ADMIN_EMAIL` to an address you control and `ADMIN_PASSWORD` to a strong password before the first startup. An existing account with the configured administrator email can be promoted during startup.

For an isolated demonstration, enable `DEMO_MODE` on a separate database. This allows synthetic history to contribute to displayed estimates. Keep it disabled for real activity analysis.

### 4. Start the application

Start the API in one terminal.

```sh
npm --prefix backend run dev
```

Start the web application in a second terminal.

```sh
npm --prefix frontend run dev
```

Open `http://localhost:5173` and register a driver account. The API health endpoint is `http://localhost:4000/api/health`. If the API runs elsewhere, set `VITE_API_URL` in `frontend/.env` to the API base address including `/api` and allow the frontend origin in the backend configuration.

### Optional services

For Google services, configure `GOOGLE_MAPS_API_KEY`, `GOOGLE_PLACES_API_KEY` and `GOOGLE_ROUTES_API_KEY` as needed. Restrict the browser key to approved web origins and keep server credentials private.

For recovery emails, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` and `APP_BASE_URL`. Supply `SMTP_USER` and `SMTP_PASS` together when the provider requires authentication. Successful password resets invalidate the reset token and revoke existing sessions.

## Testing and evaluation

Run the unit tests, API contract check and frontend production build from the repository root.

```sh
npm --prefix backend test
npm --prefix backend run openapi:check
npm --prefix frontend run build
```

Run database integration tests only on an isolated MySQL instance with permission to create and drop disposable test databases.

```sh
npm --prefix backend run test:integration
```

The browser regression suite uses Playwright with Chrome or Chromium. It requires the separate `e2e` dependencies, a running test application and disposable accounts. The GitHub Actions workflow demonstrates the offline test setup.

Functional tests check that the application follows its rules. Local response times describe the tested environment. Neither establishes real-world parking availability, forecasting accuracy or usability.
