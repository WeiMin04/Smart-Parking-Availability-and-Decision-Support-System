# Smart Parking Availability and Decision Support System
## Capstone Project 2 — Implementation Blueprint

> **Source of truth:** the approved Capstone Project 1 proposal.  
> This document translates the proposal into an implementation checklist and a practical build plan for Capstone Project 2.

---

# 1. Project Implementation Goal

The system should be implemented as a **web-based Smart Parking Availability and Decision Support System** for two main roles:

- **Driver/User**
- **Administrator**

The central research contribution must remain visible throughout the implementation:

```text
User Interaction Data
        ↓
Behaviour Data Collection
        ↓
User Behaviour Analytics
        ↓
Parking Demand Estimation
        ↓
Intelligent Decision Support
        ↓
Personalised Recommendation
        ↓
Proactive Notification
```

## Critical project rule

The project **does NOT use physical parking sensors, IoT occupancy sensors, surveillance cameras, parking barriers, or external real-time parking systems**.

The system estimates parking demand from **collective user interaction data**.

Therefore, the UI, database, API, report, presentation, and demo should consistently use wording such as:

- Estimated Parking Demand
- Parking Demand Index (PDI)
- Estimated Demand Level
- Recent Application Activity
- Behaviour-Based Demand Estimate

Avoid claiming:

- Real-time parking occupancy
- Guaranteed available parking bays
- Live sensor data
- Exact number of empty parking spaces

The proposal explicitly states that the estimate may not represent actual parking conditions.

---

# 2. Overall System Scope

The implementation should contain these major functional modules:

1. User Account Management
2. Parking Information Management
3. Parking Search
4. User Behaviour Analytics
5. Parking Demand Estimation
6. Intelligent Decision Support
7. Personalised Recommendation
8. Notification Services
9. Administrator Management
10. Analytics and Monitoring
11. Security and Access Control
12. System Testing and Evaluation

The first six are directly identified as major system modules in the proposal. The remaining items implement the behaviour, decision-support, administrative, and evaluation requirements described throughout the proposal.

---

# 3. Recommended System Architecture

Use the six-layer architecture proposed in Chapter 3.

```text
┌──────────────────────────────────────────────┐
│              Presentation Layer              │
│ User UI | Admin UI | Dashboard | Alerts      │
└──────────────────────────────────────────────┘
                      ↓
┌──────────────────────────────────────────────┐
│        Smart Parking Service Layer           │
│ Authentication | Parking | User | API        │
└──────────────────────────────────────────────┘
                      ↓
┌──────────────────────────────────────────────┐
│        User Behaviour Analytics Layer        │
│ Collection | Storage | Pattern Analysis      │
└──────────────────────────────────────────────┘
                      ↓
┌──────────────────────────────────────────────┐
│       Parking Demand Estimation Layer        │
│ PDI Calculation | Classification | Trends    │
└──────────────────────────────────────────────┘
                      ↓
┌──────────────────────────────────────────────┐
│       Intelligent Decision Support Layer     │
│ Preferences | Rules | Recommendations        │
│ Notifications                                │
└──────────────────────────────────────────────┘
                      ↓
┌──────────────────────────────────────────────┐
│             Data Management Layer            │
│ MySQL: Users | Malls | Parking | Logs        │
│ Demand | Notifications | Recommendations     │
└──────────────────────────────────────────────┘
```

---

# 4. Functional Module 1 — User Account Management

## Purpose

Allow drivers and administrators to create accounts, authenticate, maintain their profile, and access role-specific functions.

## Functions

### 4.1 Registration

The registration page should contain:

- Full name
- Email
- Password
- Confirm password
- Register button
- Link to Login

Validation:

- Required fields
- Valid email format
- Password confirmation
- Prevent duplicate email
- Minimum password strength
- Clear error messages

Backend:

```text
POST /api/auth/register
```

Processing:

1. Validate input.
2. Check whether email already exists.
3. Hash password using bcrypt.
4. Create user.
5. Assign default role = `driver`.
6. Never store plaintext passwords.
7. Return successful registration response.

---

### 4.2 Login

Login should contain:

- Email
- Password
- Login button
- Register link
- Optional forgot-password link

Backend:

```text
POST /api/auth/login
```

Processing:

1. Find account.
2. Compare password hash.
3. Generate JWT.
4. Return authenticated user information.
5. Determine role.
6. Redirect:
   - Driver → User Dashboard
   - Admin → Admin Dashboard

Important:

The login interface can be shared by both roles.

---

### 4.3 Role-Based Access Control

Roles:

```text
driver
admin
```

Rules:

- Driver cannot access admin APIs.
- Admin can access administrative functions.
- Unauthenticated users cannot access protected pages.
- Backend must enforce authorization; frontend route hiding alone is insufficient.

---

### 4.4 Profile Management

User profile should allow:

- View name
- View email
- Edit profile information
- Change password
- View preference/history summary where appropriate

If implemented, profile preferences can include parking-related preferences, but behavioural preference inference should remain an important part of the research contribution.

---

# 5. Functional Module 2 — Parking Information Management

## Purpose

Provide centralised information about selected shopping malls and their parking facilities.

## Mall data

Each mall should contain:

- Mall name
- Address
- City
- Description
- Opening hours
- Status
- Optional image
- Optional coordinates

## Parking facility data

Each parking facility should contain:

- Parking name
- Mall ID
- Total bays
- Rate description
- Operating hours
- Description
- Status

### Important distinction

`total_bays` describes the parking facility.

It does **not** mean the system knows how many bays are currently empty.

---

## Driver view

Users should be able to see:

- Mall name
- Location
- Parking facilities
- Parking rates
- Operating hours
- Estimated demand
- Demand band
- PDI score
- Recommendation
- Alternative malls

---

## Administrator view

Admins should be able to:

- Add mall
- Edit mall
- Delete/deactivate mall
- Add parking facility
- Edit parking facility
- Delete/deactivate parking facility
- Update parking information
- Review data consistency

---

# 6. Functional Module 3 — Parking Search

## Purpose

Allow users to discover shopping malls and parking information.

## Search interface

Include:

- Search input
- Search button
- Search-as-you-type or normal search
- Filters if useful
- Results list/cards
- Demand indicator

Possible search criteria:

- Mall name
- Location/city
- Parking availability information stored in the system

Do not add unnecessary search complexity unless it improves the project.

---

## Search event logging

Every meaningful search should generate an interaction record.

Example:

```text
interaction_type = search
user_id = authenticated user or NULL
mall_id = matching mall
timestamp = current time
```

The proposal specifically identifies searches as behavioural data.

---

# 7. Functional Module 4 — Parking Details

## Purpose

Give the user enough information to make a parking decision.

A mall detail page/dialog should contain:

### Basic information

- Mall name
- Address
- Opening hours
- Description

### Parking information

- Parking facility name
- Total bays
- Rate
- Operating hours

### Intelligence

- PDI score
- Demand band
- Explanation of estimate
- Recommendation
- Alternative malls

### Actions

- Navigation
- Favourite
- Back to search/results
- View recommendation

---

## Interaction logging

Opening the detail page should log:

```text
interaction_type = view
mall_id = selected mall
timestamp = current time
```

Navigation should log:

```text
interaction_type = navigation
mall_id = selected mall
timestamp = current time
```

Favourite should log:

```text
interaction_type = favourite
mall_id = selected mall
timestamp = current time
```

These are not merely UI actions. They are part of the research data pipeline.

---

# 8. Functional Module 5 — User Behaviour Data Collection

This is one of the most important parts of the project.

## Events to collect

At minimum:

| Event | Meaning |
|---|---|
| `search` | User searched for a mall |
| `view` | User viewed mall/parking details |
| `navigation` | User requested navigation |
| `favourite` | User selected a mall as favourite |

The proposal also refers to:

- Interaction frequency
- Historical usage patterns
- Session information
- Page navigation

---

## Interaction log structure

Recommended fields:

```text
id
user_id
mall_id
interaction_type
timestamp
session_id (optional)
metadata (optional)
```

### Example

```text
User A
09:10 → search → Mall X
09:11 → view → Mall X
09:12 → navigation → Mall X
```

This creates a behavioural sequence.

---

# 9. Functional Module 6 — User Behaviour Analytics

## Purpose

Convert raw interaction logs into meaningful behavioural information.

The system should not merely collect logs and stop there.

It should calculate indicators such as:

### Individual preference

For each user and mall:

- Search frequency
- View frequency
- Navigation frequency
- Favourite activity
- Recent activity
- 30-day activity

Example:

```text
User A

Mall X:
Search = 8
View = 12
Navigation = 5
Favourite = 1

Mall Y:
Search = 3
View = 4
Navigation = 1
Favourite = 0
```

The system can infer that Mall X is more strongly associated with User A's historical behaviour.

---

## Behaviour profile

The system can generate a profile such as:

```text
Preferred Mall: Mall X
Secondary Interest: Mall Y
Navigation Interest: High
Recent Activity: High
Favourite Activity: Mall X
```

Do not claim that this is a medically, psychologically, or demographic profile.

It is simply a **parking interaction behaviour profile**.

---

# 10. Functional Module 7 — Parking Demand Estimation

This is the core research component.

## Current prototype method

The proposal defines a transparent Parking Demand Index:

```text
PDI =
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

The current prototype uses a **rolling two-hour window**.

---

## Why the weights?

The proposal specifies:

- Search = 2
- View = 3
- Navigation = 7
- Favourite = 1

Navigation has the highest weight because it is treated as the strongest available indication of travel intention.

Views have more weight than searches.

Favourite contributes a smaller persistent interest signal.

---

## Demand classification

| PDI | Demand |
|---:|---|
| 0–24 | Low |
| 25–59 | Moderate |
| 60–79 | High |
| 80–100 | Very High |

---

## Example

Suppose Mall X has:

```text
Search = 8
View = 10
Navigation = 4
Favourite = 2
```

Then:

```text
PDI =
8×2 + 10×3 + 4×7 + 2×1

= 16 + 30 + 28 + 2
= 76
```

Therefore:

```text
PDI = 76
Demand = High
```

---

## UI

Show:

```text
Estimated Parking Demand

76 / 100
HIGH

Based on recent application activity
```

This wording is important.

Never display:

```text
76% parking occupancy
```

because that would falsely imply physical occupancy data.

---

# 11. Functional Module 8 — Demand Trends

To make the project stronger, implement historical demand visualisation.

Possible charts:

- PDI by hour
- PDI by day
- Interaction volume by day
- Demand band distribution
- Most interacted malls

Example:

```text
Monday
08:00 → 12
10:00 → 18
12:00 → 35
14:00 → 42
16:00 → 68
18:00 → 82
```

This makes the demand-estimation component much more visible during demonstration.

---

# 12. Functional Module 9 — Intelligent Decision Support

The DSS should transform analytical results into actionable decisions.

Inputs:

```text
User Behaviour Profile
        +
Parking Demand Index
        +
Mall/Parking Information
        ↓
Decision Rule Engine
```

---

## Current prototype decision rules

### Low demand

Example message:

> Estimated demand is low. This may be a suitable time to visit.

### Moderate demand

Example:

> Estimated demand is moderate. Consider arriving slightly earlier.

### High demand

Example:

> Estimated demand is high. Consider another time or an alternative mall.

### Very high demand

Example:

> Estimated demand is very high. Consider an alternative mall or visit time.

The exact wording can be improved, but the logic should remain understandable.

---

# 13. Functional Module 10 — Personalised Recommendation

This is another major project differentiator.

## Recommendation inputs

Use:

1. User's historical interaction behaviour
2. Mall preference score
3. Current PDI
4. Demand band
5. Mall information

---

## Current prototype ranking

For signed-in users, alternatives can be ranked using:

```text
Recommendation Score =
Preference Score × 5 − Current Demand Score
```

Return the highest-ranked alternative malls.

The current proposal describes returning the top two other malls.

---

## Example

```text
Mall A
Preference = 15
Demand = 75

Score = 15×5 − 75
      = 0
```

```text
Mall B
Preference = 12
Demand = 30

Score = 12×5 − 30
      = 30
```

Mall B becomes more attractive as an alternative.

---

## Recommendation page

Show:

```text
Recommended for You

Mall B
Moderate estimated demand

Why this is recommended:
✓ Matches your previous parking interests
✓ Lower estimated demand than your current choice
✓ Suitable alternative based on recent activity
```

This explanation is extremely important.

A recommendation without explanation looks like a random result.

---

# 14. Functional Module 11 — Proactive Notifications

## Purpose

Notify users when meaningful demand changes occur.

Current prototype rule:

A notification is created when:

1. A signed-in user's interaction causes the demand score to rise.
2. The demand band changes.
3. The new band is High or Very High.

Example:

```text
Mall X demand changed

Estimated demand has increased to HIGH
based on recent application activity.
```

---

## Notification centre

Users should be able to:

- View notifications
- See unread/read state
- Open related mall
- Mark notification as read
- See timestamp

API:

```text
GET /api/notifications

PATCH /api/notifications/:id/read
```

---

## Future enhancement

If time allows, consider:

- Alerts for favourited malls
- Scheduled demand alerts
- More personalised notification rules
- Promotion notifications

These should be clearly labelled as enhancements rather than pretending they were part of the initial prototype.

---

# 15. Functional Module 12 — Administrator Module

The administrator is responsible for system management and monitoring.

## Admin Dashboard

Show high-level KPIs:

```text
Total Users
Total Malls
Total Parking Facilities
Interactions Today
High-Demand Malls
Unread/System Alerts
```

---

## Mall Management

Admin should be able to:

```text
View malls
Add mall
Edit mall
Deactivate mall
View details
```

---

## Parking Management

Admin should be able to:

```text
View parking facilities
Add facility
Edit facility
Deactivate facility
Update rates
Update operating information
```

---

## User Management

Admin should be able to:

- View users
- Search users
- View role
- View account status
- Activate/deactivate account if implemented
- Avoid exposing password information

---

# 16. Functional Module 13 — Admin Interaction Analytics

This page is important because it proves that interaction data is actually being used.

Show:

### Interaction volume

```text
Searches
Views
Navigation requests
Favourites
```

### Time trend

```text
Today
7 days
30 days
```

### Mall popularity

```text
Mall A → 320 interactions
Mall B → 241 interactions
Mall C → 179 interactions
```

### Interaction breakdown

Use charts:

- Bar chart
- Line chart
- Doughnut/pie chart if useful

---

# 17. Functional Module 14 — Admin Parking Demand Analytics

This should demonstrate the research component clearly.

Show:

- Current PDI by mall
- Demand band
- Historical PDI
- Interaction volume
- Highest-demand mall
- Lowest-demand mall
- Demand trend

Example:

```text
Mall              PDI      Band
--------------------------------
Mall A             82      Very High
Mall B             64      High
Mall C             47      Moderate
Mall D             18      Low
```

---

# 18. Recommended Database

The proposal prototype currently uses:

```text
users
malls
parking_facilities
interaction_logs
notifications
```

Recommended relationships:

```text
users
  │
  └──── interaction_logs ──── malls
                                  │
                                  └── parking_facilities

users ──── notifications ──── malls
```

---

## Suggested table details

### users

```text
id
name
email
password_hash
role
created_at
updated_at
```

### malls

```text
id
name
address
city
description
opening_hours
status
created_at
updated_at
```

### parking_facilities

```text
id
mall_id
name
total_bays
rate_description
operating_hours
status
created_at
updated_at
```

### interaction_logs

```text
id
user_id
mall_id
interaction_type
timestamp
session_id
metadata
```

### notifications

```text
id
user_id
mall_id
title
message
is_read
created_at
```

---

# 19. API Implementation

The current prototype API includes:

| Method | Endpoint | Function |
|---|---|---|
| GET | `/api/health` | Server health check |
| POST | `/api/auth/register` | Register driver |
| POST | `/api/auth/login` | Login |
| GET | `/api/malls?q=` | List/search malls |
| POST | `/api/malls/search` | Search + record interaction |
| GET | `/api/malls/:id` | Mall details |
| POST | `/api/malls/:id/interactions` | Record behaviour |
| GET | `/api/malls/:id/recommendation` | Personalised recommendation |
| GET | `/api/notifications` | User notifications |
| PATCH | `/api/notifications/:id/read` | Mark notification read |
| GET | `/api/admin/analytics` | Admin analytics |

---

# 20. API Design Rules

Every API should have:

- Input validation
- Authentication where required
- Authorization where required
- Consistent response format
- Proper HTTP status codes
- Error handling
- Database error handling
- No password exposure
- No secret values in responses

Example response structure:

```json
{
  "success": true,
  "data": {}
}
```

Error:

```json
{
  "success": false,
  "message": "Mall not found"
}
```

---

# 21. Frontend Pages

## Shared/Public

1. Landing Page
2. Login
3. Register
4. Forgot Password — optional

## Driver

5. User Dashboard
6. Parking Search
7. Search Results
8. Mall/Parking Details
9. Navigation
10. Recommendations
11. Notifications
12. Favourites
13. Profile

## Administrator

14. Admin Dashboard
15. User Management
16. Mall Management
17. Add/Edit Mall
18. Parking Information Management
19. Promotion Management — optional
20. Interaction Analytics
21. Parking Demand Analytics
22. DSS/Recommendation Monitoring — optional
23. Admin Profile/Settings

---

# 22. Recommended User Navigation

```text
Landing
   │
   ├── Login ──────────────┐
   │                       │
   └── Register            │
                           ↓
                     Role Checking
                      /          \
                   Driver        Admin
                     ↓             ↓
              User Dashboard  Admin Dashboard
                     │             │
        ┌────────────┼───────┐     ├── Users
        ↓            ↓       ↓     ├── Malls
      Search      Recommend  Alerts├── Parking
        │            │       │     ├── Interactions
        ↓            ↓       ↓     └── Demand
     Results      Details  Notifications
        │
        ↓
   Mall Details
      │    │
      │    ├── Favourite
      │    └── Navigation
      │
      └── Alternative Recommendation
```

---

# 23. Event Logging Map

Every interaction that contributes to the research should be explicitly mapped.

| UI action | Logged event | Used for |
|---|---|---|
| Search mall | `search` | Demand + preference |
| Open mall | `view` | Demand + preference |
| Request navigation | `navigation` | Demand + preference |
| Favourite mall | `favourite` | Demand + preference |
| Recommendation viewed | optional | Behaviour analysis |
| Notification opened | optional | Engagement analysis |

Do not randomly log every mouse movement. Collect meaningful events relevant to the proposal.

---

# 24. Security Requirements

At minimum:

### Authentication

- bcrypt password hashing
- JWT authentication
- Protected routes
- Token validation

### Authorization

```text
driver → user functions
admin → admin functions
```

### Input security

- Validate all API inputs
- Prevent SQL injection through parameterised queries
- Validate IDs
- Validate enum values
- Limit request payloads

### Secrets

Never commit:

```text
.env
database passwords
JWT secrets
API keys
```

Use:

```text
.env.example
```

---

# 25. Non-Functional Requirements

## Performance

The system should:

- Load normal pages quickly
- Avoid unnecessary API calls
- Use indexed database fields
- Avoid repeated demand calculations where caching is reasonable

## Usability

The system should:

- Have clear navigation
- Use consistent terminology
- Provide understandable demand indicators
- Explain recommendations
- Work on desktop and smaller screens
- Provide useful error messages

## Reliability

The system should:

- Handle invalid input
- Handle unavailable records
- Handle database failures gracefully
- Avoid application crashes from ordinary user errors

## Maintainability

Use:

```text
components/
pages/
services/
middleware/
controllers/
routes/
models/
utils/
```

Keep business logic out of React components where practical.

---

# 26. Testing Plan

A strong capstone should have evidence, not just a working website.

## 26.1 Unit/Component Testing

Test:

- PDI calculation
- Demand classification
- Preference calculation
- Recommendation ranking
- Notification condition

Example:

```text
Input:
search=8
view=10
navigation=4
favourite=2

Expected:
PDI=76
Demand=High
```

---

## 26.2 Functional Testing

Test every major function:

| Function | Expected |
|---|---|
| Register | Account created |
| Duplicate register | Rejected |
| Login | JWT issued |
| Wrong password | Rejected |
| Search | Results returned + interaction logged |
| View details | Details returned + view logged |
| Navigation | Interaction logged |
| Favourite | Interaction logged |
| PDI | Correct score |
| Demand band | Correct classification |
| Recommendation | Correct ranking |
| Notification | Correct condition |
| Admin access | Allowed for admin |
| Driver accessing admin | Rejected |

---

# 27. Integration Testing

Test the complete chain:

```text
User Search
 ↓
Interaction Log
 ↓
Database
 ↓
Behaviour Analysis
 ↓
PDI Calculation
 ↓
Demand Classification
 ↓
DSS
 ↓
Recommendation
 ↓
Notification
 ↓
Frontend
```

This is one of the best demonstrations for your capstone.

---

# 28. Usability Evaluation

Your proposal explicitly includes usability evaluation.

Evaluate:

- Ease of navigation
- Ease of understanding demand
- Ease of finding parking information
- Recommendation usefulness
- Notification usefulness
- Interface clarity
- Overall satisfaction

Use a questionnaire and report:

- Participant count
- Questions
- Rating scale
- Mean/average score
- Findings
- Improvement actions

Do not claim statistical significance unless the study design supports it.

---

# 29. Decision-Support Evaluation

This is especially important because the project is not just a CRUD parking website.

Evaluate whether:

1. Behaviour data is successfully collected.
2. PDI is correctly calculated.
3. Demand bands are correctly classified.
4. User preferences can be derived from interactions.
5. Recommendations change when behaviour changes.
6. Recommendations respond to different demand conditions.
7. Notifications are triggered under the defined conditions.

---

# 30. Demonstration Scenario

Prepare one controlled scenario for your final presentation.

## Scenario

Start with:

```text
Mall A
PDI = 20
Demand = Low
```

User interacts:

```text
Search Mall A × 5
View Mall A × 5
Navigation Mall A × 5
```

Recalculate:

```text
5×2 + 5×3 + 5×7
= 60
```

Demand becomes:

```text
High
```

Then show:

```text
Notification generated
        ↓
DSS evaluates alternatives
        ↓
Mall B recommended
        ↓
User sees explanation
```

This gives the examiner a visible cause-and-effect chain.

---

# 31. How to Make the Capstone Impressive

A “perfect” capstone is not necessarily the one with the most features.

It is the one where the **research idea is obvious, technically sound, demonstrable, and evaluated properly**.

Prioritise these areas.

---

## 31.1 Make the Research Contribution Visible

The strongest story is:

```text
I don't have sensor occupancy data.
        ↓
I collect user interaction data.
        ↓
I analyse behaviour.
        ↓
I estimate parking demand.
        ↓
I combine demand + user preference.
        ↓
I recommend alternatives.
        ↓
I notify users when meaningful changes occur.
```

This should appear in:

- UI
- Architecture diagram
- Dashboard
- Demo
- Report
- Presentation

---

# 32. Build an Excellent User Dashboard

Instead of a generic dashboard, show:

```text
Good afternoon

Where would you like to park?

[ Search shopping malls... ]

Recommended for You
─────────────────────
Mall B
Moderate demand
Because you frequently interact with this mall

Estimated Demand
─────────────────────
Mall A     82  Very High
Mall B     42  Moderate
Mall C     18  Low

Recent Alerts
─────────────────────
Mall A demand increased to Very High
```

This makes the intelligence immediately visible.

---

# 33. Build an Excellent Admin Dashboard

Use the admin dashboard to tell the story of the collected data.

Example:

```text
SYSTEM OVERVIEW

1,248 Total Interactions
     ↓
 ┌──────────────┐
 │ Search  520  │
 │ View    401  │
 │ Navigation 247
 │ Favourite 80 │
 └──────────────┘

CURRENT DEMAND

Mall A  ████████████████  82
Mall B  ███████████       61
Mall C  █████             24

TOP INTERACTED MALLS

1. Mall A
2. Mall B
3. Mall C
```

The examiner can immediately see that your system is doing analytics.

---

# 34. Explainable Recommendations

Do not only show:

```text
Recommended: Mall B
```

Show:

```text
Why Mall B?

✓ Lower estimated demand
✓ Strong historical interest from you
✓ Frequently viewed previously
✓ Suitable alternative to your current choice
```

Explainability makes the DSS feel much more intelligent.

---

# 35. Add Data Visualisation

High-value visualisations:

### User behaviour

- Searches by mall
- Views by mall
- Navigation requests
- Favourite selections

### Demand

- PDI trend
- Demand by mall
- Demand by hour
- Demand distribution

### Recommendation

- Recommended mall
- Alternative ranking
- Preference score vs demand score

Avoid adding charts that do not support a project question.

---

# 36. Add a “Why This Demand?” Explanation

When users see:

```text
PDI = 76
High Demand
```

allow them to see:

```text
Demand explanation

Recent interactions:
Searches       8
Views          10
Navigation      4
Favourites      2

Weighted PDI:
16 + 30 + 28 + 2 = 76
```

This is extremely useful for your viva because you can prove the score is not arbitrary.

---

# 37. Add Data Freshness Information

Show:

```text
Estimated from interaction activity
Last calculated: 7:42 PM
Analysis window: Recent 2 hours
```

This improves transparency.

---

# 38. Add an Intelligence Flow Page for Admin

If time permits, add:

```text
BEHAVIOUR-DRIVEN DECISION SUPPORT

User Interactions
       ↓
Behaviour Profile
       ↓
PDI
       ↓
Demand Classification
       ↓
Decision Rules
       ↓
Recommendation
       ↓
Notification
```

This could be especially useful during demonstration.

---

# 39. Add System Auditability

For important decisions, keep enough information to explain what happened.

Example:

```text
Recommendation generated
User: U102
Time: 19:42
Preferred mall: Mall A
Current PDI: 82
Alternative PDI: 35
Recommendation: Mall B
Reason: Lower estimated demand + preference match
```

This makes debugging and demonstration easier.

---

# 40. Seed Data for Demonstration

A major practical issue is that a new system has almost no behaviour data.

Create controlled **synthetic/demo interaction data** for development and testing.

Example:

```text
Mall A → high activity
Mall B → moderate activity
Mall C → low activity
```

Clearly label it as:

```text
Demo / Synthetic Data
```

Do not present synthetic data as real-world measurements.

This allows your dashboards and recommendations to demonstrate meaningful behaviour.

---

# 41. Cold-Start Handling

A good enhancement is to handle a new user who has no history.

For a new user:

```text
No personal history available.
Showing demand-based recommendations.
```

After the user interacts:

```text
Behaviour history available.
Personalised recommendations enabled.
```

This is technically useful and directly related to the proposal's limitation that recommendation quality depends on sufficient interaction data.

---

# 42. Empty-State Design

Implement proper empty states.

Examples:

```text
No notifications yet.
```

```text
No favourite malls yet.
```

```text
Not enough interaction data for a personalised recommendation.
```

```text
No malls found.
```

This makes the application feel complete.

---

# 43. Error-State Design

Examples:

```text
Unable to load parking information.
Please try again.
```

```text
Your session has expired.
Please log in again.
```

```text
Recommendation is temporarily unavailable.
```

Avoid exposing raw database or server errors to users.

---

# 44. Accessibility

For a stronger UI:

- Keyboard navigation
- Visible focus states
- Proper labels
- Good contrast
- Semantic buttons
- Accessible dialogs
- Responsive layout
- Do not rely only on colour to communicate demand

For example:

```text
HIGH
Estimated demand: 76/100
```

rather than using only a red indicator.

---

# 45. Responsible Data Handling

Because the system collects behavioural data:

- Explain what interaction data is collected.
- Collect only what is necessary.
- Do not expose private user behaviour to other users.
- Do not store passwords in plaintext.
- Avoid unnecessary personal information.
- Consider anonymised/aggregated analytics for admin displays.
- State the academic/prototype nature of the system.

---

# 46. Recommended Development Order

Do NOT build everything randomly.

Use this order:

## Phase 1 — Foundation

- Project repository
- React/Vite setup
- Express setup
- MySQL setup
- Environment configuration
- Folder structure
- Basic API
- Database connection

## Phase 2 — Authentication

- Register
- Login
- JWT
- bcrypt
- Role checking
- Protected routes

## Phase 3 — Parking Data

- Mall CRUD
- Parking facility CRUD
- Seed data
- Mall API
- Parking API

## Phase 4 — Driver Parking Experience

- Dashboard
- Search
- Search results
- Mall details
- Navigation action
- Favourite action

## Phase 5 — Behaviour Analytics

- Interaction logging
- Interaction queries
- Frequency calculations
- User preference calculation
- Behaviour profile

## Phase 6 — PDI

- Two-hour rolling window
- Weighted interaction calculation
- 0–100 bounding
- Demand classification
- Demand API

## Phase 7 — DSS

- Preference analysis
- Decision rules
- Alternative ranking
- Explainable recommendation

## Phase 8 — Notifications

- Demand-change detection
- Notification creation
- Notification list
- Read/unread state

## Phase 9 — Admin Analytics

- KPI dashboard
- Interaction analytics
- Demand analytics
- Mall popularity
- Historical trends

## Phase 10 — Testing

- Unit tests
- Functional tests
- Integration tests
- Usability evaluation
- Bug fixing

## Phase 11 — Polish

- Responsive UI
- Accessibility
- Loading states
- Error states
- Empty states
- Documentation
- Demo data
- Final presentation

---

# 47. What NOT to Waste Time On

Do not sacrifice the core research contribution for unnecessary features.

Low priority:

- Complex payment system
- Real parking reservation
- Full e-commerce promotion platform
- Chatbot
- Social media integration
- Complex map navigation engine
- IoT hardware
- Computer vision parking detection
- Overly complex machine learning without suitable labels

These can distract from the approved research scope.

---

# 48. Important Scope Boundaries

The following are outside the current prototype unless explicitly added later:

- Real sensor occupancy
- IoT hardware
- CCTV-based occupancy detection
- External parking APIs
- Real-world occupancy guarantees
- Trained occupancy prediction model requiring unavailable labels

The proposal intentionally positions the project around **interaction-derived parking demand**.

---

# 49. Evidence You Should Collect During Development

Do not wait until the end.

Save screenshots/evidence of:

- Requirement documents
- Architecture
- ERD
- UI designs
- Database schema
- API testing
- Login
- Search
- Interaction logs
- PDI calculation
- Demand dashboard
- Recommendation
- Notification
- Admin dashboard
- Test results
- Usability survey
- Bug fixes
- Git commits

These become valuable evidence for the final report and presentation.

---

# 50. Final Capstone Quality Checklist

## Core functionality

- [ ] Registration works
- [ ] Login works
- [ ] JWT authentication works
- [ ] Role-based access works
- [ ] Mall management works
- [ ] Parking information management works
- [ ] Search works
- [ ] Details work
- [ ] Navigation interaction works
- [ ] Favourite interaction works

## Research pipeline

- [ ] Interaction logging works
- [ ] Behaviour analytics works
- [ ] User preference profile works
- [ ] PDI calculation works
- [ ] Demand classification works
- [ ] DSS works
- [ ] Recommendation works
- [ ] Recommendation explanation works
- [ ] Notification logic works

## Admin

- [ ] Admin dashboard
- [ ] User management
- [ ] Mall management
- [ ] Parking management
- [ ] Interaction analytics
- [ ] Demand analytics

## Quality

- [ ] Validation
- [ ] Error handling
- [ ] Security
- [ ] Responsive UI
- [ ] Accessibility
- [ ] Loading states
- [ ] Empty states
- [ ] Testing evidence

## Research presentation

- [ ] Research problem is clear
- [ ] Research gap is clear
- [ ] Proposed solution is clear
- [ ] Behaviour-driven framework is implemented
- [ ] PDI formula is explained
- [ ] Recommendation logic is explainable
- [ ] Limitations are honestly stated
- [ ] Evaluation results are reported

---

# 51. What Would Make This Project Stand Out

If you have limited time, prioritise these five:

### 1. Excellent behaviour → PDI pipeline

Make the entire transformation demonstrable:

```text
Interaction
→ Log
→ Analyse
→ PDI
→ Demand
```

### 2. Explainable DSS

Show exactly why a recommendation was produced.

### 3. Excellent analytics dashboard

Make the collected interaction data visually meaningful.

### 4. Controlled end-to-end demonstration

Demonstrate a user action causing an analytical change and then a recommendation/notification.

### 5. Strong evaluation

Do not finish with:

> “The system works.”

Instead show evidence:

- Functional test results
- Integration test results
- Usability results
- PDI calculation verification
- Recommendation scenarios
- Known limitations

That is much more convincing academically.

---

# 52. Recommended Final Demo Story

Your final demonstration should tell one coherent story:

```text
1. Driver logs in
       ↓
2. Searches for a mall
       ↓
3. Opens parking details
       ↓
4. Requests navigation
       ↓
5. System records behaviour
       ↓
6. Behaviour data contributes to PDI
       ↓
7. PDI changes
       ↓
8. Demand becomes High
       ↓
9. DSS evaluates alternatives
       ↓
10. Alternative mall is recommended
       ↓
11. User receives notification
       ↓
12. Admin sees interaction + demand analytics
```

This single flow demonstrates nearly the entire research contribution.

---

# 53. Final Principle

Do not aim to impress the examiner by saying:

> “My system has many features.”

Aim to make them think:

> “I can clearly see the research problem, the proposed method, the implementation, the data flow, the intelligence, and the evidence that it works.”

The strongest version of this capstone is therefore:

```text
Well-designed Web Application
          +
Secure Backend
          +
Structured Database
          +
Meaningful Interaction Logging
          +
Behaviour Analytics
          +
Transparent PDI
          +
Explainable DSS
          +
Personalised Recommendation
          +
Proactive Notification
          +
Admin Analytics
          +
Strong Testing & Evaluation
          =
Strong Capstone Project
```

This blueprint should be used together with the approved proposal. Where the proposal describes a feature as future work or not yet exposed as a complete API, implement it only after the core prototype is stable and clearly distinguish it from the current prototype.
