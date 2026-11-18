# Parkwise System Architecture

Complete CP2 architecture aligned to the implemented prototype (React + Express + MySQL + Google Maps/Places).  
Replaces the previous six-layer draft with accurate modules, data entities, and integrations.

## FigJam boards

| View | Purpose | Link |
| --- | --- | --- |
| Logical layered architecture | Report-style Figure matching the previous layered diagram | [Open in FigJam](https://www.figma.com/board/3GOenMR71Jit9CKvjrnVEe) |
| Deployment architecture | Runtime components (client → API → MySQL + Google) | [Open in FigJam](https://www.figma.com/board/vH2NQF5F4KhrjiNdDQlnWT) |

---

## 1. Presentation Layer

| Item | Detail |
| --- | --- |
| Stack | React 18 + TypeScript + Vite |
| Users | Driver, Administrator |
| Driver UI | Explore (map + search), Saved, Trips, Alerts, Profile |
| Admin UI | Dashboard KPIs, Demand / PDI, Malls, Parking facilities, Events, Users |
| Client → Google | Google Maps JavaScript API (map, traffic layer) via browser; map key from `/api/places/map-config` |

---

## 2. Application Layer (Backend)

| Item | Detail |
| --- | --- |
| Stack | Node.js + Express REST API (`:4000`) |
| Auth | JWT Bearer + RBAC (`driver` / `admin`) |
| Modules | Auth, parking catalogue & admin CRUD, trip management, saved lots, places proxy, interaction logging |
| Protocol | HTTPS/JSON request–response with the SPA |

---

## 3. User Behaviour Analytics

| Input | Searches, views, favourites, navigation, trip events |
| --- | --- |
| Output | Preference / behaviour signals used by ranking and leave-home decision |
| Persistence | `interaction_logs`, `saved_malls`, user profile fields |

---

## 4. Parking Demand Estimation

| Step | Detail |
| --- | --- |
| Aggregate | 1-hour unique interaction signals + trip pressure + time decay |
| Score | Rule-based **PDI 0–100** → Low / Moderate / High / Very High |
| Forecast | Historical same-hour blend (not ML) |
| Note | Situation notes are **decision context only** — they do **not** enter PDI |

---

## 5. Intelligent Decision Support

| Component | Role |
| --- | --- |
| Leave-home decision engine | Timing hint, confidence, primary recommendation |
| Personalised ranking | Distance score + preference + demand; alternatives within ~8 km |
| In-app notification manager | Alerts stored in DB and shown in Alerts UI (no push/email/SMS) |
| Situation notes | Short TTL + cooldown; shown as context on decisions |

---

## 6. Data Management Layer

**Database:** MySQL `smart_parking` (InnoDB)

| Entity group | Tables |
| --- | --- |
| Identity & prefs | `users`, `saved_malls` |
| Catalogue | `malls`, `parking_facilities`, `mall_events` |
| Behaviour & trips | `interaction_logs`, `trip_plans`, `situation_reports` |
| Decision delivery | `notifications` (+ demand/PDI derived at read time / history as needed) |

---

## External services

- **Google Maps JavaScript API** — map display + traffic layer (browser)
- **Google Places API (New)** — nearby parking search (server proxy)

---

## Explicit exclusions (not in this architecture)

- ML / model training pipeline  
- Promotions module  
- Browser push, email, or SMS  
- HERE / Grab  
- Live bay-occupancy sensors  

---

## Mermaid — logical layered (report figure)

```mermaid
flowchart TB
    subgraph presentation ["1. Presentation Layer"]
        users["Driver and Administrator"]
        spa["Parkwise Web SPA\nReact + TypeScript + Vite"]
        driverUi["Driver: Explore Saved Trips Alerts Profile"]
        adminUi["Admin: Dashboard Demand Malls Parking Events Users"]
        users --> spa
        spa --> driverUi
        spa --> adminUi
    end

    subgraph application ["2. Application Layer"]
        api["Node.js + Express REST API"]
        authMod["Authentication JWT and RBAC"]
        catalogMod["Parking Catalogue and Admin Management"]
        tripMod["Trip Management"]
        placesProxy["Places Map-Config Proxy"]
        api --- authMod
        api --- catalogMod
        api --- tripMod
        api --- placesProxy
    end

    subgraph behaviour ["3. User Behaviour Analytics"]
        events["Searches Views Favourites Navigation Trip Events"]
        profile["User Preference and Behaviour Profile"]
        events --> profile
    end

    subgraph demand ["4. Parking Demand Estimation"]
        aggregate["Aggregate 1-hour Interactions and Trip Pressure"]
        pdi["Rule-Based PDI Weighted Events and Time Decay"]
        bands["PDI Score 0-100 Low Moderate High Very High"]
        forecast["Historical-Hour Forecast Blend"]
        aggregate --> pdi --> bands
        pdi --> forecast
    end

    subgraph decision ["5. Intelligent Decision Support"]
        engine["Leave-Home Decision Engine"]
        recommend["Personalised Ranking and Alternatives"]
        notify["In-App Notification Manager"]
        situation["Situation Notes TTL Cooldown"]
        engine --- recommend
        engine --- notify
        engine --- situation
    end

    subgraph data ["6. Data Management Layer"]
        mysql["MySQL smart_parking InnoDB"]
        tables["users malls parking_facilities\ninteraction_logs trip_plans saved_malls\nnotifications mall_events situation_reports"]
        mysql --- tables
    end

    subgraph google ["External Services"]
        maps["Google Maps JavaScript API\nTraffic Layer"]
        places["Google Places API New\nNearby Parking"]
    end

    spa <-->|"HTTPS JSON Bearer JWT"| api
    spa -.->|"Map Display"| maps
    placesProxy -.->|"Places Requests"| places
    places -.->|"Location Parking Data"| placesProxy
    maps -.->|"Location Map Data"| spa

    api --> events
    profile --> engine
    bands --> engine
    forecast --> engine
    engine -->|"Decisions Recommendations Alerts"| spa

    api <-->|"Store Retrieve"| mysql
    profile <-->|"Preferences Logs"| mysql
    pdi <-->|"Interaction Trip Data"| mysql
    notify <-->|"Notification Rows"| mysql
    situation <-->|"Situation Reports"| mysql
```

## Mermaid — deployment view

```mermaid
flowchart LR
    subgraph client ["Client Apps"]
        parkwiseWeb["Parkwise Web SPA"]
    end
    subgraph gateway ["API Layer"]
        expressHttp["Express REST Host"]
    end
    subgraph service ["Backend"]
        parkwiseApi["Parkwise Node Express App"]
    end
    subgraph datastore ["Data Stores"]
        mysqlDb["MySQL smart_parking"]
    end
    subgraph external ["External"]
        googleMaps["Google Maps JavaScript API"]
        googlePlaces["Google Places API New"]
    end

    parkwiseWeb -->|"HTTPS JWT"| expressHttp
    expressHttp -->|"Routes API"| parkwiseApi
    parkwiseApi -->|"Read Write"| mysqlDb
    parkwiseApi -.->|"Places nearby search"| googlePlaces
    parkwiseApi -.->|"Map config key"| googleMaps
```
