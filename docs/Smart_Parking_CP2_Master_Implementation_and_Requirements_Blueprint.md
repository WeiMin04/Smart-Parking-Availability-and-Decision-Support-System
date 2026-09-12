# Smart Parking Availability and Decision Support System
## Capstone Project 2 — Master Implementation & Requirements Blueprint

**Basis:** Capstone Project 1 proposal plus the CP2 design enhancements discussed so far.

> This document is the implementation master plan: what the application should contain, functional requirements, what each function/method should do, frontend/backend responsibilities, database design, APIs, intelligence logic, testing, and development order.

---

# 1. Project Definition

## Main objective

Build a web-based Smart Parking Availability and Decision Support System that:

1. collects user interaction data;
2. analyses user behaviour;
3. estimates parking demand from collective interaction activity;
4. identifies individual parking preferences;
5. generates personalised parking recommendations;
6. provides proactive notifications;
7. allows administrators to manage parking information and monitor system activity.

The CP1 proposal defines the system as a **Behaviour-Driven Decision Support System**.

The core pipeline is:

```text
User Interaction
      ↓
Behaviour Data Collection
      ↓
User Behaviour Analytics
      ↓
Parking Demand Estimation
      ↓
Intelligent Decision Support
      ↓
Recommendation / Notification
```

The proposal specifically states that the system uses user interaction data rather than physical parking occupancy data.

---

# 2. Critical Scope Boundary

The system must **not claim to know actual live parking occupancy**.

The project does not use:

- IoT parking sensors;
- parking cameras;
- parking barriers;
- external parking-management systems;
- third-party live occupancy feeds.

Therefore, use terminology such as:

- Estimated Parking Demand
- Estimated Demand Level
- Behaviour-Based Demand
- Expected Parking Situation
- Demand Indicator

Avoid claims such as:

- "120 bays are available now"
- "Live occupancy"
- "Exactly 120 spaces available"
- "Guaranteed parking availability"

The proposal explicitly identifies actual occupancy data as a limitation.

---

# 3. User Roles

## 3.1 Driver/User

The user should be able to:

- register;
- login;
- logout;
- manage profile;
- search malls;
- view parking information;
- view estimated parking demand;
- favourite malls;
- plan a trip;
- start navigation;
- confirm arrival;
- cancel a trip;
- view recommendations;
- view alternative malls;
- receive notifications;
- mark notifications as read;
- view relevant history.

## 3.2 Administrator

The administrator should be able to:

- login;
- view dashboard;
- manage users;
- manage shopping malls;
- manage parking information;
- manage promotions if implemented;
- view interaction analytics;
- view estimated parking demand;
- monitor behaviour;
- monitor recommendation/DSS output;
- monitor trip funnel data;
- maintain system information.

---

# 4. Application Sitemap

## Public

```text
Landing
├── Login
├── Register
└── Forgot Password (optional)
```

## User

```text
User Dashboard
├── Parking Search
├── Search Results
├── Mall/Parking Details
├── Recommendations
├── Notifications
├── Favourites
├── My Trips
└── Profile
```

## Admin

```text
Admin Dashboard
├── User Management
├── Mall Management
├── Parking Information Management
├── Promotion Management (optional)
├── Interaction Analytics
├── Parking Demand Analytics
├── Trip/Behaviour Analytics
└── Profile/Settings
```

---

# 5. Functional Requirements

## FR-01 — User Registration

The system shall allow a driver to create an account.

### Frontend

Registration form:

- name;
- email;
- password;
- confirm password.

Validation:

- required fields;
- valid email;
- password requirements;
- matching passwords;
- duplicate email handling.

### Backend

```text
POST /api/auth/register
```

Process:

```text
Receive request
↓
Validate input
↓
Check email uniqueness
↓
Hash password with bcrypt
↓
Create user
↓
Return success
```

### Database

```text
users
- id
- name
- email
- password_hash
- role
- created_at
- updated_at
```

Never store plaintext passwords.

---

# 6. Authentication

## FR-02 — Login

### Frontend

Login:

- email;
- password.

Flow:

```text
Login
 ↓
Receive JWT
 ↓
Store authentication state
 ↓
Check role
 ├── user → User Dashboard
 └── admin → Admin Dashboard
```

### Backend

```text
POST /api/auth/login
```

Process:

```text
Find user
↓
Compare password using bcrypt
↓
Generate JWT
↓
Return token + user information
```

## FR-03 — Authentication Middleware

Implement middleware such as:

```text
authenticateToken
requireRole("admin")
```

Responsibilities:

- verify JWT;
- identify user;
- reject invalid/expired tokens;
- enforce role permissions.

Admin authorization must be enforced in the backend, not only in React.

---

# 7. User Profile

## FR-04 — Manage Profile

User can:

- view profile;
- edit basic information;
- change password if included.

Suggested APIs:

```text
GET   /api/profile
PATCH /api/profile
PATCH /api/profile/password
```

Do not confuse explicit profile information with behaviour-derived preference.

The recommendation system should primarily infer preferences from interaction history.

---

# 8. Mall and Parking Information

## FR-05 — Mall Management

Admin can:

- create mall;
- view mall;
- edit mall;
- deactivate mall.

Suggested:

```text
malls
- id
- name
- address
- description
- latitude
- longitude
- operating_hours
- status
- created_at
- updated_at
```

## FR-06 — Parking Information

Store static parking information such as:

- facility name;
- parking area;
- level;
- operating information;
- parking rate;
- accessibility information;
- other static information.

Suggested:

```text
parking_facilities
- id
- mall_id
- name
- level
- description
- capacity_information
- operating_hours
- parking_rate
- status
- created_at
- updated_at
```

Do not turn this into fake live occupancy.

---

# 9. Parking Search

## FR-07 — Search Mall/Parking

The user can search selected malls.

Example:

```text
[ Search for a mall ]
```

Flow:

```text
User searches
↓
React → POST /api/malls/search
↓
Backend searches database
↓
Search interaction recorded
↓
Demand retrieved/calculated
↓
Results returned
↓
React displays mall cards
```

Example response:

```json
{
  "id": 1,
  "name": "Example Mall",
  "estimatedDemandScore": 45,
  "demandBand": "Moderate"
}
```

---

# 10. Mall Details

## FR-08 — View Mall Details

Display:

- mall name;
- address;
- operating hours;
- parking information;
- parking rates if applicable;
- estimated demand;
- demand band;
- recommendation;
- favourite action;
- Plan This Trip;
- navigation;
- alternative malls.

Opening the page should record a `view` interaction.

```text
GET /api/malls/:id
```

Response can combine:

```text
Mall data
+
Parking data
+
Demand
+
Recommendation
+
Alternatives
```

---

# 11. Behaviour / Interaction Logging

## FR-09 — Record User Behaviour

Baseline interaction types from CP1:

```text
search
view
navigation
favourite
```

Recommended CP2 enhancement:

```text
search
view
favourite
planning
navigation
arrival
trip_cancelled
```

Optional:

```text
recommendation_view
notification_view
trip_completed
```

Recommended semantic hierarchy:

```text
SEARCH
  ↓
VIEW
  ↓
FAVOURITE
  ↓
PLAN THIS TRIP
  ↓
NAVIGATION
  ↓
I'VE ARRIVED
```

This makes the meaning of behavioural data clearer.

Important:

> `I’ve Arrived` means user-confirmed arrival. It does not mean verified parking occupancy.

---

# 12. Interaction Log Database

Recommended:

```text
interaction_logs

id
user_id
mall_id
interaction_type
session_id
metadata
created_at
```

Important fields:

- `user_id`: signed-in user;
- `mall_id`: target mall;
- `interaction_type`: behaviour;
- `session_id`: groups a session;
- `metadata`: optional contextual information;
- `created_at`: required for time-window analysis.

---

# 13. Interaction API

```text
POST /api/malls/:id/interactions
```

Example:

```json
{
  "type": "view"
}
```

Allowed values should be validated server-side.

Backend:

```text
Receive request
↓
Validate mall
↓
Validate interaction type
↓
Identify user/session
↓
Insert interaction log
↓
Optionally recalculate demand
↓
Optionally run DSS
↓
Return result
```

Do not let the frontend write directly to MySQL.

---

# 14. Favourite Function

## FR-10 — Favourite Mall

UI:

```text
♡ Favourite
```

After selection:

```text
♥ Favourite
```

Favourite represents persistent interest.

It can contribute to:

- user preference modelling;
- demand estimation;
- alternative recommendation.

For persistent favourite state, preferably create:

```text
user_favourites
- id
- user_id
- mall_id
- created_at
```

Interaction logs can still record the favourite action.

---

# 15. Plan This Trip

## FR-11 — Plan a Trip

Mall card/detail:

```text
[ View Details ] [ Plan This Trip ]
```

When clicked:

```text
Create trip
↓
Record planning interaction
↓
Trip status = PLANNING
```

Meaning:

> The user explicitly intends to consider this mall for the current trip.

It is a **current-trip intention**, not a permanent preference.

---

# 16. Trip Database

Create:

```text
trip_plans

id
user_id
mall_id
status
planned_at
navigation_at
arrived_at
completed_at
cancelled_at
created_at
updated_at
```

Statuses:

```text
PLANNING
NAVIGATING
ARRIVED
CANCELLED
COMPLETED
EXPIRED
```

Minimum useful lifecycle:

```text
PLANNING → NAVIGATING → ARRIVED
```

Cancellation:

```text
PLANNING → CANCELLED
NAVIGATING → CANCELLED
```

Recommend allowing one active trip per user.

---

# 17. Trip APIs

Recommended:

```text
POST   /api/trips
GET    /api/trips
GET    /api/trips/:id
PATCH  /api/trips/:id/start
PATCH  /api/trips/:id/arrive
PATCH  /api/trips/:id/cancel
PATCH  /api/trips/:id/complete
```

## Create Trip

```text
POST /api/trips
```

Request:

```json
{
  "mallId": 1
}
```

Backend:

```text
Authenticate user
↓
Validate mall
↓
Check active trip
↓
Create trip
↓
Record planning interaction
↓
Return trip
```

---

# 18. Start Navigation

## FR-12 — Navigation

When user selects:

```text
Start Navigation
```

Backend should:

1. validate current trip;
2. change status to `NAVIGATING`;
3. store `navigation_at`;
4. record `navigation` interaction.

The frontend may then open an external navigation service.

Starting navigation does not prove arrival.

---

# 19. I’ve Arrived

## FR-13 — Confirm Arrival

Button:

```text
✓ I've Arrived
```

Backend:

```text
Validate trip
↓
Change status to ARRIVED
↓
Store arrived_at
↓
Record arrival interaction
```

Meaning:

> User explicitly confirmed arrival through the app.

Do not describe this as GPS-verified arrival unless GPS verification is actually implemented.

---

# 20. Cancel Trip

## FR-14 — Cancel Trip

Button:

```text
Cancel Trip
```

Purpose:

- prevents stale trip plans;
- improves behavioural data quality.

Example:

```text
PLANNING → CANCELLED
```

---

# 21. User Trip UI

### Before planning

```text
[ Plan This Trip ]
```

### Planned

```text
✓ Planned for This Trip
[ Start Navigation ]
[ Cancel Trip ]
```

### Navigating

```text
🚗 Navigation Started
[ I've Arrived ]
[ Cancel Trip ]
```

### Arrived

```text
✓ Arrival Confirmed
```

---

# 22. User Behaviour Analytics

## FR-15 — Analyse Behaviour

Analyse:

- frequently searched malls;
- frequently viewed malls;
- frequently navigated malls;
- favourite malls;
- interaction frequency;
- recent behaviour;
- historical usage;
- user preference scores.

The CP1 proposal describes this layer as identifying behavioural cues and parking preferences from interaction history.

---

# 23. User Preference Score

Baseline transparent weights:

```text
search       = 2
view         = 3
navigation   = 7
favourite    = 1
```

Preference:

```text
Preference(mall)
=
search × 2
+
view × 3
+
navigation × 7
+
favourite × 1
```

Use a historical window such as the proposal's 30-day period.

Do not call this machine learning.

It is an explainable behavioural scoring method.

---

# 24. Parking Demand Estimation

## FR-16 — Calculate Demand

CP1 baseline:

**Rolling two-hour window**

```text
Score =
min(
  100,
  round(
    search × 2
    + view × 3
    + navigation × 7
    + favourite × 1
  )
)
```

Demand bands:

| Score | Demand |
|---:|---|
| 0–24 | Low |
| 25–59 | Moderate |
| 60–79 | High |
| 80–100 | Very High |

Example:

```text
Search = 5
View = 6
Navigation = 3
Favourite = 2

Score
= 5×2 + 6×3 + 3×7 + 2×1
= 51

Demand = Moderate
```

The value represents **behaviour-based estimated demand**, not actual occupancy.

---

# 25. Demand Service

Create:

```text
demandService.js
```

Functions:

```text
getRecentInteractions(mallId)
calculateDemandScore(mallId)
getDemandBand(score)
getMallDemand(mallId)
getAllMallDemand()
```

Flow:

```text
Get interactions from last 2 hours
↓
Count types
↓
Apply weights
↓
Cap at 100
↓
Classify band
↓
Return score + band
```

Example:

```json
{
  "score": 51,
  "band": "Moderate",
  "window": "2 hours",
  "isOccupancy": false
}
```

---

# 26. Important PDI Decision

Do **not** casually replace the CP1 PDI formula.

Use it as the baseline.

The new:

```text
planning
arrival
```

signals should initially improve behavioural semantics and analytics.

If enough data becomes available, you may experimentally evaluate whether they improve the demand model.

Do not claim improved occupancy accuracy without ground-truth occupancy data.

---

# 27. Intelligent Decision Support

## FR-17 — Recommendation

The DSS combines:

```text
Estimated Demand
+
User Behaviour / Preference
+
Parking Information
```

Baseline rules:

| Demand | Recommendation |
|---|---|
| Low | Good time to visit |
| Moderate | Consider arriving slightly earlier |
| High | Consider another time or mall |
| Very High | Strongly consider another time or mall |

Example:

```text
Estimated demand is High based on recent
application activity. Consider another mall
or another time.
```

The reason should be visible to the user.

---

# 28. Alternative Mall Recommendation

For signed-in users:

```text
Alternative Score
=
Preference × 5 − Current Demand Score
```

Process:

```text
Get other malls
↓
Get user preference
↓
Get current demand
↓
Calculate alternative score
↓
Exclude current mall
↓
Sort descending
↓
Return top 2
```

The goal is to find malls that are:

- relevant to the user's behaviour;
- relatively lower in estimated demand.

---

# 29. Cold-Start Recommendation

New users may have insufficient history.

Use:

```text
No history
↓
Demand-based recommendation
```

Then:

```text
Enough history
↓
Personalised recommendation
```

Do not require a large history before the application becomes useful.

---

# 30. Recommendation API

```text
GET /api/malls/:id/recommendation
```

Example response:

```json
{
  "mallId": 1,
  "demandScore": 72,
  "demandBand": "High",
  "message": "Estimated demand is high. Consider another mall or another time.",
  "alternatives": [
    {
      "mallId": 2,
      "name": "Alternative Mall",
      "demandScore": 32,
      "reason": "Lower estimated demand and matches your previous interaction pattern."
    }
  ]
}
```

---

# 31. Notifications

## FR-18 — Proactive Demand Notification

CP1 baseline:

Create a notification when:

1. an interaction causes demand to rise;
2. the demand band changes;
3. the new band is High or Very High;
4. the user is signed in.

Example:

```text
Mall A demand changed from Moderate to High
based on recent application activity.
```

This is decision support, not a guarantee of parking availability.

---

# 32. Notification Database

```text
notifications

id
user_id
mall_id
type
title
message
is_read
created_at
```

Types:

```text
DEMAND_CHANGE
RECOMMENDATION
PROMOTION
```

Promotion notifications can remain optional.

---

# 33. Notification APIs

```text
GET   /api/notifications
PATCH /api/notifications/:id/read
```

Frontend:

```text
Notification Bell
↓
Unread count
↓
Notification list
↓
Open notification
↓
Mark as read
```

Avoid creating duplicate notifications repeatedly for the same demand event.

---

# 34. Admin Dashboard

The admin dashboard should answer:

> What is happening in the parking decision-support system?

Recommended summary cards:

```text
Total Users
Total Malls
Interactions Today
Active Trips
Planned Trips
Navigation Started
Confirmed Arrivals
High-Demand Malls
```

The dashboard should show intelligence, not only CRUD.

---

# 35. Interaction Analytics

Admin should see:

- interactions by type;
- interactions over time;
- most searched malls;
- most viewed malls;
- most navigated malls;
- favourite counts;
- planning counts;
- arrival counts.

Recommended funnel:

```text
Search
  ↓
View
  ↓
Favourite
  ↓
Plan
  ↓
Navigation
  ↓
Confirmed Arrival
```

---

# 36. Behaviour Funnel Metrics

```text
Planning-to-Navigation Rate
=
Navigation / Planning × 100
```

```text
Planning-to-Arrival Rate
=
Arrival / Planning × 100
```

```text
Navigation-to-Arrival Rate
=
Arrival / Navigation × 100
```

These can demonstrate that explicit trip actions provide more semantically meaningful behavioural data.

---

# 37. Demand Analytics

Admin should see:

| Mall | Score | Demand |
|---|---:|---|
| Mall A | 18 | Low |
| Mall B | 47 | Moderate |
| Mall C | 68 | High |
| Mall D | 87 | Very High |

Also show:

```text
Search count
View count
Favourite count
Planning count
Navigation count
Arrival count
```

for each mall.

---

# 38. Admin Mall Drill-Down

When an admin selects a mall:

```text
Mall Details
├── Estimated demand
├── Demand band
├── Interaction breakdown
├── Recent 2-hour activity
├── Historical trend
├── Recommendation output
└── Trip activity
```

This is stronger than a normal CRUD screen.

---

# 39. Admin User Management

Admin can:

- list users;
- search users;
- view basic account details;
- activate/deactivate if implemented;
- view activity summary.

Never display passwords or password hashes.

---

# 40. Admin Parking Management

Admin can:

```text
Create
View
Edit
Deactivate
```

Static parking information is maintained here.

Demand is generated by the analytical layer.

---

# 41. Promotion Management

Optional but within CP1 scope.

Suggested:

```text
promotions

id
mall_id
title
description
start_date
end_date
status
created_at
updated_at
```

Admin:

```text
Create
Edit
Deactivate
```

User:

```text
View relevant promotion
```

Prioritise the behaviour/DSS modules before promotions.

---

# 42. REST API

Core:

```text
GET  /api/health

POST /api/auth/register
POST /api/auth/login

GET   /api/profile
PATCH /api/profile
PATCH /api/profile/password

GET  /api/malls?q=
POST /api/malls/search
GET  /api/malls/:id

POST /api/malls/:id/interactions

GET /api/malls/:id/recommendation

GET   /api/notifications
PATCH /api/notifications/:id/read

POST  /api/trips
GET   /api/trips
GET   /api/trips/:id
PATCH /api/trips/:id/start
PATCH /api/trips/:id/arrive
PATCH /api/trips/:id/cancel
PATCH /api/trips/:id/complete

GET /api/admin/analytics
```

Additional admin CRUD APIs:

```text
GET/POST/PATCH/DELETE /api/admin/malls
GET/POST/PATCH/DELETE /api/admin/parking
GET/PATCH             /api/admin/users
GET                   /api/admin/interactions
GET                   /api/admin/demand
```

---

# 43. Backend Architecture

Recommended:

```text
backend/
└── src/
    ├── app.js
    ├── server.js
    ├── config/
    │   └── database.js
    ├── middleware/
    │   ├── auth.js
    │   ├── admin.js
    │   ├── validation.js
    │   └── errorHandler.js
    ├── routes/
    │   ├── auth.routes.js
    │   ├── profile.routes.js
    │   ├── mall.routes.js
    │   ├── interaction.routes.js
    │   ├── recommendation.routes.js
    │   ├── notification.routes.js
    │   ├── trip.routes.js
    │   └── admin.routes.js
    ├── controllers/
    │   └── ...
    ├── services/
    │   ├── behaviour.service.js
    │   ├── demand.service.js
    │   ├── recommendation.service.js
    │   ├── notification.service.js
    │   └── trip.service.js
    ├── models/
    │   └── ...
    └── utils/
        └── constants.js
```

Use:

```text
Route
 ↓
Controller
 ↓
Service
 ↓
Database
```

Keep business logic out of route files.

---

# 44. Frontend Architecture

Recommended:

```text
frontend/
└── src/
    ├── main.jsx
    ├── App.jsx
    ├── components/
    │   ├── Navbar.jsx
    │   ├── Sidebar.jsx
    │   ├── MallCard.jsx
    │   ├── DemandBadge.jsx
    │   ├── RecommendationCard.jsx
    │   ├── NotificationItem.jsx
    │   └── TripStatus.jsx
    ├── pages/
    │   ├── Landing.jsx
    │   ├── Login.jsx
    │   ├── Register.jsx
    │   ├── UserDashboard.jsx
    │   ├── ParkingSearch.jsx
    │   ├── MallDetails.jsx
    │   ├── Recommendations.jsx
    │   ├── Notifications.jsx
    │   ├── Favourites.jsx
    │   ├── Trips.jsx
    │   ├── Profile.jsx
    │   ├── AdminDashboard.jsx
    │   ├── UserManagement.jsx
    │   ├── MallManagement.jsx
    │   ├── ParkingManagement.jsx
    │   ├── InteractionAnalytics.jsx
    │   └── DemandAnalytics.jsx
    ├── services/
    │   ├── api.js
    │   ├── authApi.js
    │   ├── mallApi.js
    │   ├── interactionApi.js
    │   ├── recommendationApi.js
    │   ├── notificationApi.js
    │   └── tripApi.js
    └── context/
        └── AuthContext.jsx
```

---

# 45. Frontend API Pattern

Create one central API client.

Avoid putting raw `fetch()` calls in every page.

Use:

```text
api.js
   ↓
authApi
mallApi
tripApi
notificationApi
recommendationApi
```

Pages should call functions such as:

```text
mallApi.getMall(id)
tripApi.createTrip(mallId)
notificationApi.getNotifications()
```

---

# 46. Frontend State

At minimum manage:

```text
authenticated user
JWT/session
loading
error
mall data
search results
recommendations
notifications
active trip
```

Auth context:

```text
AuthContext
├── user
├── token
├── login()
├── logout()
└── isAuthenticated
```

---

# 47. UI Design

## Mall Card

```text
---------------------------------
Mall Name
Address

Estimated Parking Demand
████████░░ 68
HIGH

[View Details]
[Plan This Trip]
---------------------------------
```

After planning:

```text
---------------------------------
Mall Name
Estimated Demand: HIGH

✓ Planned for This Trip

[Start Navigation]
[Cancel Trip]
---------------------------------
```

---

# 48. Recommendation UI

Do not show only:

```text
Recommended: Mall B
```

Show why:

```text
Why this recommendation?

Mall B has lower estimated demand
and matches your previous interaction
pattern.

Estimated Demand: Moderate

[View Mall]
[Plan This Trip]
```

Explainability is important for the DSS.

---

# 49. Demand UI

Use:

```text
LOW
MODERATE
HIGH
VERY HIGH
```

Example:

```text
Estimated Parking Demand

68 / 100
HIGH
```

Include:

```text
Demand is estimated from recent
application interaction activity.
It is not live parking occupancy.
```

---

# 50. User Dashboard

Recommended:

```text
Welcome

Quick Search
[ Search for a mall ]

Estimated Demand Overview
[ Mall cards ]

My Planned Trip
[ Current trip ]

Recommended for You
[ Recommendation cards ]

Notifications
[ Recent notifications ]

Favourites
[ Favourite malls ]
```

---

# 51. Mall Details Page

```text
Mall Header
├── Name
├── Address
└── Operating information

Estimated Demand
├── Score
├── Band
└── Explanation

Parking Information
├── Facility
├── Levels
├── Rates
└── Other information

Decision Support
├── Recommendation
├── Reason
└── Alternatives

Actions
├── Favourite
├── Plan Trip
└── Start Navigation
```

---

# 52. Database

Minimum CP1:

```text
users
malls
parking_facilities
interaction_logs
notifications
```

Recommended CP2:

```text
users
malls
parking_facilities
interaction_logs
notifications
trip_plans
user_favourites
promotions
```

Optional tables should not delay the core system.

---

# 53. Relationships

```text
users
  │
  ├── interaction_logs ─── malls
  │                           │
  │                           └── parking_facilities
  │
  ├── trip_plans ─────────── malls
  │
  ├── user_favourites ───── malls
  │
  └── notifications ─────── malls

malls
  │
  └── promotions
```

---

# 54. Database Rules

Use:

- primary keys;
- foreign keys;
- indexes;
- unique email;
- timestamps;
- appropriate constraints.

Important indexes:

```text
interaction_logs(user_id)
interaction_logs(mall_id)
interaction_logs(interaction_type)
interaction_logs(created_at)

trip_plans(user_id)
trip_plans(mall_id)
trip_plans(status)

notifications(user_id)
notifications(is_read)
```

Demand calculations particularly depend on:

```text
mall_id
created_at
interaction_type
```

---

# 55. Validation

Every backend method must validate input.

Examples:

```text
Register
→ email valid

Login
→ email/password required

Mall
→ mall exists

Interaction
→ type must be allowed

Trip
→ mall exists
→ state transition valid

Admin update
→ required fields valid
```

Frontend validation improves UX, but backend validation is mandatory.

---

# 56. Error Handling

Use consistent responses:

```json
{
  "success": false,
  "message": "Mall not found"
}
```

Typical status codes:

```text
200 OK
201 Created
400 Bad Request
401 Unauthorized
403 Forbidden
404 Not Found
409 Conflict
500 Internal Server Error
```

---

# 57. Security

Minimum:

- bcrypt password hashing;
- JWT authentication;
- protected backend routes;
- role authorization;
- input validation;
- parameterized SQL queries;
- no secrets in Git;
- `.env`;
- `.env.example`.

Never commit:

```text
.env
database passwords
JWT secrets
API keys
node_modules
private data
```

---

# 58. Privacy

Document:

- what behaviour is collected;
- why it is collected;
- how it supports demand/recommendation;
- what personal information is necessary.

Do not collect unnecessary precise location data.

---

# 59. Demand Service Reuse

Do not implement the PDI formula independently in every route.

Use one service:

```text
demandService.getDemandForMall(mallId)
```

Reuse it for:

```text
Search
Mall Details
Dashboard
Recommendations
Notifications
Admin Analytics
```

This ensures consistent scores.

---

# 60. Recommendation Service

Create:

```text
recommendationService
```

Functions:

```text
getDemandRecommendation()
getUserPreference()
getAlternativeMalls()
generateRecommendation()
```

Main flow:

```text
Get demand
↓
Get demand band
↓
Get user history
↓
Calculate preference
↓
Evaluate decision rules
↓
Rank alternatives
↓
Return recommendation
```

---

# 61. Notification Service

Create:

```text
notificationService
```

Functions:

```text
checkDemandChange()
createDemandNotification()
getUserNotifications()
markAsRead()
```

Flow:

```text
Old demand
↓
New demand
↓
Compare score/band
↓
Evaluate notification rule
↓
Create notification if needed
```

---

# 62. Trip Service

Create:

```text
tripService
```

Functions:

```text
createTrip()
startTrip()
arriveTrip()
cancelTrip()
completeTrip()
getActiveTrip()
getTripHistory()
```

Validate state transitions.

Example:

```text
PLANNING
   ↓ start
NAVIGATING
   ↓ arrive
ARRIVED
```

Do not allow invalid transitions such as:

```text
CANCELLED → ARRIVED
```

---

# 63. Behaviour Service

Create:

```text
behaviourService
```

Functions:

```text
getUserInteractionSummary()
getUserPreferenceScores()
getMallInteractionSummary()
getBehaviourFunnel()
```

This converts raw interaction logs into behavioural knowledge.

---

# 64. Admin Analytics API

Rather than sending thousands of raw logs to React:

```text
GET /api/admin/analytics
```

Backend aggregates the data.

Example:

```json
{
  "summary": {
    "users": 120,
    "malls": 8,
    "interactionsToday": 432,
    "plannedTrips": 31,
    "arrivals": 18
  },
  "interactionBreakdown": {
    "search": 120,
    "view": 160,
    "favourite": 42,
    "planning": 35,
    "navigation": 48,
    "arrival": 27
  }
}
```

React visualises the response.

---

# 65. Six-Layer Architecture

Implementation should match CP1.

## Layer 1 — Presentation Layer

React.

```text
Dashboard
Search
Mall Details
Recommendation
Notification
Profile
Admin UI
Trip UI
```

## Layer 2 — Smart Parking Service Layer

Node.js + Express.

```text
API
Authentication
Validation
Business coordination
Parking services
```

## Layer 3 — User Behaviour Analytics Layer

```text
Interaction aggregation
Preference analysis
Historical behaviour
Behaviour summaries
```

## Layer 4 — Parking Demand Estimation Layer

```text
Interaction counts
PDI
Demand bands
```

## Layer 5 — Intelligent Decision Support Layer

```text
Preference + Demand
Recommendation
Alternative ranking
Notification
```

## Layer 6 — Data Management Layer

MySQL:

```text
Users
Malls
Parking
Interactions
Trips
Notifications
Promotions
```

---

# 66. Complete User Flow

```text
Landing
  ↓
Login/Register
  ↓
User Dashboard
  ↓
Search Mall
  ↓
Search interaction recorded
  ↓
View Mall
  ↓
View interaction recorded
  ↓
Demand calculated
  ↓
Recommendation generated
  ↓
Favourite / Plan Trip
  ↓
Planning interaction recorded
  ↓
Start Navigation
  ↓
Navigation interaction recorded
  ↓
Demand/DSS may update
  ↓
Notification if rule satisfied
  ↓
I've Arrived
  ↓
Arrival interaction recorded
  ↓
Trip/behaviour analytics updated
```

---

# 67. Complete Admin Flow

```text
Admin Login
  ↓
Admin Dashboard
  ↓
View system summary
  ↓
Interaction Analytics
  ↓
Demand Analytics
  ↓
Select Mall
  ↓
Inspect interaction factors
  ↓
Inspect DSS output
  ↓
Manage Mall/Parking
  ↓
Manage Users
```

---

# 68. Development Order

## Phase 1 — Documentation

Complete first:

```text
SRS
Use Cases
Module Specification
System Workflow
ERD
Database Design
API Specification
UI Wireframes
Architecture
Behaviour Analytics Design
Demand Estimation Design
Recommendation Design
Notification Design
Trip Design
```

## Phase 2 — Setup

Create:

```text
GitHub
frontend
backend
database
docs
tests
```

Use the proposal technologies:

```text
React + Vite
Node.js + Express
MySQL
JWT
bcrypt
Git/GitHub
```

## Phase 3 — Database

Implement:

```text
users
malls
parking_facilities
interaction_logs
notifications
trip_plans
```

Seed realistic data.

## Phase 4 — Authentication

Implement:

```text
Register
Login
JWT
Role authorization
Logout
```

## Phase 5 — Basic Parking

Implement:

```text
Mall CRUD
Parking CRUD
Search
Details
```

## Phase 6 — Interaction

Implement:

```text
search
view
favourite
```

Verify database records.

## Phase 7 — Demand

Implement:

```text
2-hour PDI
Demand bands
Demand API/service
```

Test with controlled counts.

## Phase 8 — Behaviour

Implement:

```text
Preference scores
Interaction summaries
Behaviour analytics
```

## Phase 9 — DSS

Implement:

```text
Recommendation
Alternative ranking
Cold-start handling
```

## Phase 10 — Trips

Implement:

```text
Plan
Start Navigation
Arrive
Cancel
History
```

## Phase 11 — Notifications

Implement:

```text
Demand change detection
Notification creation
Notification list
Mark read
```

## Phase 12 — Frontend Integration

Connect:

```text
Dashboard
Search
Details
Recommendation
Notifications
Trips
Admin analytics
```

## Phase 13 — Testing

Perform:

```text
Functional testing
API testing
Integration testing
Usability testing
Security checks
```

## Phase 14 — Evaluation

Evaluate:

```text
Interaction logging
Demand calculation
Behaviour analysis
Recommendation
Notification
Trip data quality
Usability
```

---

# 69. Testing Requirements

## Authentication

Test:

```text
Valid registration
Duplicate email
Invalid email
Weak password
Valid login
Wrong password
Unknown user
Expired token
User accessing admin endpoint
Admin accessing admin endpoint
```

## Parking

```text
Create mall
Edit mall
Deactivate mall
Search mall
View mall
Invalid mall
Parking CRUD
```

## Interaction

```text
Search → search log
View → view log
Favourite → favourite log
Plan → planning log
Navigation → navigation log
Arrival → arrival log
Cancel → cancellation log
```

## PDI

Test:

```text
0 → Low
24 → Low
25 → Moderate
59 → Moderate
60 → High
79 → High
80 → Very High
100 → Very High
```

Also verify score never exceeds 100.

Example:

```text
5 search
6 view
3 navigation
2 favourite

Expected PDI = 51
Expected band = Moderate
```

---

# 70. Recommendation Testing

Test:

```text
Low demand
Moderate demand
High demand
Very high demand
Signed-in user with history
New user
No alternatives
High-demand alternatives
Strong preference alternative
```

Verify:

- correct ranking;
- correct demand information;
- explainable reason;
- no current mall in alternatives.

---

# 71. Notification Testing

Test:

```text
No demand change → no notification
Low → Moderate → no high-demand alert
Moderate → High → notification
High → Very High → notification
Repeated activity → duplicate handling
Signed-in user → stored notification
Mark read → is_read updated
```

---

# 72. Trip Testing

Test:

```text
Create trip
Duplicate active trip
Start trip
Arrive
Cancel
Invalid transition
Trip history
Expired trip if implemented
```

---

# 73. Usability Evaluation

Ask users to:

1. register;
2. search a mall;
3. view parking information;
4. understand estimated demand;
5. view recommendation;
6. plan a trip;
7. start navigation;
8. confirm arrival;
9. view notification;
10. find an alternative.

Measure:

- task completion;
- time;
- errors;
- ease of use;
- clarity;
- usefulness;
- satisfaction.

---

# 74. Research Evaluation

Connect evaluation directly to the three CP1 objectives.

## Objective 1 — Collect behaviour

Evidence:

```text
interaction_logs
```

Show:

```text
search
view
favourite
navigation
planning
arrival
```

## Objective 2 — Estimate demand

Evidence:

```text
PDI
Demand bands
Demand dashboard
```

## Objective 3 — Recommendations and notifications

Evidence:

```text
Preference scores
Alternative ranking
Recommendation UI
Notification UI
```

---

# 75. Evaluation Limitation

Without actual occupancy ground truth, do not claim:

```text
PDI accuracy = actual empty bays
```

Instead evaluate:

- calculation correctness;
- consistency;
- explainability;
- behavioural validity;
- recommendation relevance;
- notification usefulness;
- usability;
- decision-support value.

This limitation should also be discussed in the final report.

---

# 76. What Makes the Project a Capstone

The examiner should see:

## Input

```text
User interaction
```

## Processing

```text
Behaviour analytics
+
Demand estimation
+
Preference modelling
```

## Intelligence

```text
Decision rules
+
Recommendation
+
Notification
```

## Output

```text
Personalised parking decision support
```

CRUD is supporting infrastructure.

The **behaviour-driven DSS pipeline is the core contribution**.

---

# 77. Minimum Viable Version

## Must Have

```text
✓ Registration/login
✓ Mall management
✓ Parking information
✓ Mall search
✓ Mall details
✓ Interaction logging
✓ PDI
✓ Demand bands
✓ Behaviour analysis
✓ Personalised recommendation
✓ Alternative malls
✓ Notifications
✓ Admin analytics
```

## Strongly Recommended

```text
✓ Plan This Trip
✓ Start Navigation
✓ I've Arrived
✓ Cancel Trip
✓ Behaviour funnel
✓ Trip analytics
```

## Optional

```text
Promotion management
Promotion alerts
Advanced recommendation model
Experimental ML
GPS verification
External live data
```

Do not sacrifice the core intelligence for optional features.

---

# 78. Avoid Scope Creep

Do not add these unless there is a strong reason:

```text
Payment gateway
Parking payment
Full reservation system
IoT sensors
Camera recognition
Automatic barrier control
Live occupancy
City-wide navigation
Complex mobile app
Large-scale ML
```

These are not necessary to demonstrate the CP1 research contribution.

---

# 79. Machine Learning

CP1 does not specify a fixed ML algorithm.

Therefore:

- do not invent a mandatory ML algorithm;
- do not call the weighted PDI machine learning;
- do not claim AI prediction if the implementation is rule-based.

The current transparent rule-based DSS is valid for the prototype.

If enough data becomes available, an experimental predictive model can be added and evaluated separately.

---

# 80. GitHub Structure

```text
smart-parking-decision-support-system/

├── frontend/
├── backend/
├── database/
│   ├── schema/
│   ├── seed/
│   └── scripts/
├── ml/
│   ├── data/
│   ├── notebooks/
│   ├── models/
│   └── scripts/
├── docs/
│   ├── requirements/
│   ├── use-cases/
│   ├── system-design/
│   ├── database/
│   ├── ui-design/
│   └── dss/
├── tests/
├── .gitignore
├── .env.example
└── README.md
```

Do not commit:

```text
node_modules
.env
passwords
API keys
private data
```

---

# 81. Documentation Files to Create

```text
docs/
├── requirements/
│   └── SRS.md
├── use-cases/
│   └── use-cases.md
├── system-design/
│   ├── architecture.md
│   ├── module-specification.md
│   └── workflow.md
├── database/
│   ├── database-design.md
│   └── erd.md
├── ui-design/
│   ├── sitemap.md
│   ├── wireframes.md
│   └── ui-specification.md
└── dss/
    ├── behaviour-analytics.md
    ├── demand-estimation.md
    ├── recommendation.md
    ├── notification.md
    └── trip-planning.md
```

---

# 82. Final Architecture

```text
                 ┌───────────────────────┐
                 │    React Frontend     │
                 │                       │
                 │ User + Admin UI       │
                 └───────────┬───────────┘
                             │ REST API
                             ▼
                 ┌───────────────────────┐
                 │  Express Backend      │
                 │                       │
                 │ Auth                  │
                 │ Mall/Parking Service  │
                 │ Trip Service          │
                 └───────────┬───────────┘
                             │
          ┌──────────────────┼──────────────────┐
          ▼                  ▼                  ▼
 ┌────────────────┐ ┌────────────────┐ ┌────────────────┐
 │ Behaviour      │ │ Demand         │ │ Decision       │
 │ Analytics      │ │ Estimation     │ │ Support        │
 │                │ │                │ │                │
 │ Preferences    │ │ PDI            │ │ Recommendation │
 │ Patterns       │ │ Demand Bands   │ │ Notification   │
 └───────┬────────┘ └───────┬────────┘ └───────┬────────┘
         │                  │                  │
         └──────────────────┼──────────────────┘
                            ▼
                 ┌───────────────────────┐
                 │        MySQL          │
                 │                       │
                 │ Users                 │
                 │ Malls                 │
                 │ Parking               │
                 │ Interactions          │
                 │ Trips                 │
                 │ Notifications         │
                 │ Promotions            │
                 └───────────────────────┘
```

---

# 83. Most Important Implementation Principle

Whenever adding a feature, ask:

> **Does this feature help demonstrate the behaviour-driven decision-support pipeline?**

Examples:

```text
Search
→ behaviour signal

View
→ stronger interest signal

Favourite
→ persistent interest

Plan
→ explicit current-trip intention

Navigation
→ strong travel intention

Arrival
→ user-confirmed outcome

Preference + Demand
→ Decision Support

Demand Change + User Context
→ Proactive Notification
```

This keeps the application aligned with the research contribution.

---

# 84. Final System Definition

The finished system should be describable as:

> **A web-based behaviour-driven Smart Parking Availability and Decision Support System that analyses user interaction behaviour to estimate parking demand, infer user preferences, and provide personalised parking recommendations and proactive notifications.**

The trip enhancement strengthens the behavioural model:

```text
Search
 → View
 → Favourite
 → Plan
 → Navigation
 → Confirmed Arrival
```

These functions improve the **semantic quality and interpretability of behavioural data**. They do not provide ground-truth parking occupancy.

---

# 85. Immediate Work Order

Before coding:

```text
1. SRS / Requirements Specification
        ↓
2. Use Case Specification
        ↓
3. Module Specification
        ↓
4. System Workflow
        ↓
5. ERD + Database Design
        ↓
6. API Specification
        ↓
7. UI Sitemap + Wireframes
        ↓
8. System Architecture
        ↓
9. Behaviour Analytics Design
        ↓
10. Demand Estimation Design
        ↓
11. Recommendation/DSS Design
        ↓
12. Notification Design
        ↓
13. Trip Planning Design
        ↓
14. Database implementation
        ↓
15. Backend implementation
        ↓
16. Frontend implementation
        ↓
17. Integration
        ↓
18. Testing
        ↓
19. Evaluation
        ↓
20. Final documentation
```

**Do not begin by building random React pages.** Define the data model, behaviour events, API contracts, PDI, DSS rules, and UI flow first. Then implement frontend and backend against the same specification.

---

# 86. CP1 Alignment

This blueprint preserves the CP1 proposal's core scope:

- web-based Smart Parking Availability and Decision Support System;
- selected shopping malls and parking locations;
- user account management;
- parking information management;
- parking search;
- interaction logging;
- user behaviour analytics;
- parking demand estimation;
- personalised recommendation;
- proactive notification;
- administrator module;
- six-layer architecture;
- Behaviour-Driven Decision Support Framework.

The CP1 proposal explicitly states that the system estimates demand from collective user interaction data rather than physical occupancy data and that recommendation/notification outputs are decision-support aids rather than guarantees.

The current CP1 PDI baseline is the two-hour weighted interaction formula documented above.

The trip features are **CP2 implementation enhancements** intended to make behavioural data more semantically meaningful.

---

# 87. Source Note

This document is grounded in the uploaded Capstone Project 1 proposal. In particular, the proposal defines the objectives, scope, six-layer architecture, Behaviour-Driven Decision Support Framework, interaction-based demand estimation, API direction, recommendation rules, notification rules, and project limitations. The implementation additions for trip planning/arrival/cancellation are explicitly treated here as enhancements rather than retroactively changing the approved CP1 proposal.
