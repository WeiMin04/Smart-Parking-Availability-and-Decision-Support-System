# Improving Behavioural Data Accuracy
## Smart Parking Availability and Decision Support System — Capstone Project 2

> **Purpose:** This document translates the approved proposal into a practical enhancement plan for collecting more meaningful behavioural data.

## 1. Core Problem

The proposal collects searches, page/parking views, navigation requests, favourite selections, and historical usage patterns. The key limitation is that a click does not necessarily mean a user intends to visit a mall.

A stronger behavioural pipeline should distinguish:

```text
Information Interest → Trip Intention → Travel Intention → User-Confirmed Arrival
```

The system still estimates demand from **user interaction data**, not physical parking occupancy.

---

## 2. Recommended Interaction Hierarchy

| Interaction | Meaning | Relative evidence |
|---|---|---|
| `search` | General interest | Low |
| `view` | Wants more information | Low–Medium |
| `favourite` | Persistent interest | Medium |
| `planning` | Explicitly considers this mall for the current trip | High |
| `navigation` | Stronger travel intention | Very High |
| `arrival` | User-confirmed arrival | Very High for behavioural validation |

Keep the proposal's original events and add `planning` and `arrival` rather than replacing the original events.

---

# 3. Function 1 — Search

Record:

```text
interaction_type = search
user_id
mall_id
timestamp
session_id
```

Interpretation:

> The user is interested in the mall.

Do not interpret a search as proof that the user will visit.

---

# 4. Function 2 — View Mall/Parking Details

When the user opens details:

```text
interaction_type = view
```

Record the user, mall, timestamp, and session where available.

Interpretation:

> The user wants more information.

This is stronger than a search but still does not prove trip intention.

---

# 5. Function 3 — Favourite

UI:

```text
♡ Favourite
```

After selection:

```text
♥ Favourited
```

Record:

```text
interaction_type = favourite
```

Interpretation:

> Persistent interest in this mall.

A favourite should be treated as a preference signal, not a current-trip signal.

---

# 6. Function 4 — Plan This Trip

## New high-priority function

Add to the mall card/detail page:

```text
[ Plan This Trip ]
```

After clicking:

```text
✓ Planned for This Trip
```

Meaning:

> The user explicitly indicates that this mall is being considered for the current trip.

When clicked:

1. Create a trip-plan record.
2. Record a `planning` interaction.
3. Link the trip to the user and mall.
4. Store the timestamp.
5. Set status to `PLANNING`.

Example:

```text
trip_id = 1024
user_id = 25
mall_id = 3
status = PLANNING
planned_at = current timestamp
```

This is the most important proposed enhancement.

---

# 7. Trip Planning Must Be Temporary

A favourite is persistent:

```text
"I like this mall."
```

A trip plan is temporary:

```text
"I am considering this mall for my current trip."
```

Recommended lifecycle:

```text
PLANNING
   ↓
NAVIGATING
   ↓
ARRIVED
```

Alternative:

```text
PLANNING → CANCELLED
```

Optional:

```text
ARRIVED → COMPLETED
PLANNING → EXPIRED
```

Do not permanently treat `planning` as a user preference.

---

# 8. Function 5 — Start Navigation

Keep the proposal's existing navigation interaction.

After planning:

```text
✓ Planned for This Trip

[ Start Navigation ]
[ Cancel Trip ]
```

When navigation starts:

```text
interaction_type = navigation
trip.status = NAVIGATING
trip.navigation_at = current timestamp
```

Navigation is stronger evidence of travel intention, but it does not prove arrival.

---

# 9. Function 6 — I've Arrived

Add after navigation:

```text
[ I've Arrived ]
```

After clicking:

```text
✓ Arrival Confirmed
```

Record:

```text
interaction_type = arrival
trip.status = ARRIVED
trip.arrived_at = current timestamp
```

Use the term:

> **User-confirmed arrival**

Do not call it verified arrival unless a real verification mechanism is implemented.

It also must **not** be interpreted as a parking bay being occupied.

---

# 10. Function 7 — Cancel Trip

Strongly recommended.

Provide:

```text
[ Cancel Trip ]
```

Possible transitions:

```text
PLANNING → CANCELLED
NAVIGATING → CANCELLED
```

Record:

```text
interaction_type = trip_cancelled
```

This prevents every planned trip from being incorrectly treated as completed.

---

# 11. Function 8 — One Active Trip per User

For clean data, allow one active trip per user.

If the user tries to plan another mall:

```text
You already have an active trip to Mall A.

[ Continue with Mall A ]
[ Cancel and Plan Mall B ]
```

This avoids ambiguous records such as:

```text
Mall A → PLANNING
Mall B → PLANNING
Mall C → PLANNING
```

simultaneously.

---

# 12. Function 9 — Trip Expiration

Optional enhancement.

If a trip remains inactive:

```text
PLANNING
   ↓
No activity for chosen validity period
   ↓
EXPIRED
```

This prevents old plans from being mistaken for current intentions.

Document the selected validity period as a design decision rather than claiming it is a proven real-world value.

---

# 13. Database Addition — `trip_plans`

Keep the existing proposal tables:

```text
users
malls
parking_facilities
interaction_logs
notifications
```

Add:

```text
trip_plans
```

Recommended fields:

```text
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

Minimum statuses:

```text
PLANNING
NAVIGATING
ARRIVED
CANCELLED
```

Optional:

```text
COMPLETED
EXPIRED
```

---

# 14. Keep `interaction_logs`

Do not replace interaction logs with `trip_plans`.

Use both:

```text
trip_plans
    ↓
Trip lifecycle

interaction_logs
    ↓
Behavioural evidence
```

Example:

```text
19:10 search Mall A
19:11 view Mall A
19:13 favourite Mall A
19:15 planning Mall A
19:17 navigation Mall A
19:42 arrival Mall A
```

And:

```text
Trip 1001
User 25
Mall A
Status = ARRIVED
```

This provides much better behavioural analysis.

---

# 15. New Interaction Types

Recommended:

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

Only collect events that have a clear analytical purpose.

---

# 16. Behaviour Analytics Enhancement

The analytics layer can now distinguish:

### Interest

```text
search
view
favourite
```

### Trip intention

```text
planning
navigation
```

### Confirmed user behaviour

```text
arrival
```

### Abandonment

```text
planning → cancelled
```

This produces a richer behavioural profile.

---

# 17. Trip Conversion Metrics

Add useful admin metrics.

## Planning-to-Navigation Rate

```text
Navigation Count
---------------- × 100
Planning Count
```

Example:

```text
40 planned
30 navigated

30 / 40 × 100 = 75%
```

## Planning-to-Arrival Rate

```text
Arrival Count
---------------- × 100
Planning Count
```

Example:

```text
40 planned
24 arrived

24 / 40 × 100 = 60%
```

## Navigation-to-Arrival Rate

```text
Arrival Count
---------------- × 100
Navigation Count
```

Example:

```text
30 navigated
24 arrived

24 / 30 × 100 = 80%
```

Use precise wording:

> 80% of recorded navigation interactions were followed by a user-confirmed arrival.

Do not claim that 80% of vehicles arrived.

---

# 18. Behaviour Funnel

A strong admin visualisation:

```text
USER BEHAVIOUR FUNNEL

Search
  1,000
    ↓
View
   720
    ↓
Favourite
   300
    ↓
Plan Trip
   180
    ↓
Navigation
   125
    ↓
Confirmed Arrival
    92
```

This makes the difference between general interest and explicit trip intention immediately visible.

---

# 19. PDI: Keep the Approved Baseline

The proposal currently specifies:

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

with a rolling two-hour window.

Recommended approach:

> **Do not casually replace this approved formula.**

Instead, use the new trip events as additional behavioural information first.

The proposal's baseline remains your primary, transparent PDI model.

---

# 20. Optional Enhanced PDI Experiment

If you have enough time, create an experimental comparison:

```text
Baseline PDI
↓
Existing proposal formula
```

versus:

```text
Enhanced Behaviour Model
↓
Includes explicit trip-intention signals
```

However, do not claim the enhanced model is objectively more accurate unless you have an appropriate ground-truth evaluation.

Because the project does not have real occupancy labels, you cannot honestly claim:

> "The PDI predicts actual parking occupancy with 95% accuracy."

---

# 21. What You Can Evaluate Instead

Evaluate:

### Behavioural validity

Do stronger trip-intention actions correspond to stronger observed engagement?

### Consistency

Does the model behave consistently for similar interaction patterns?

### Explainability

Can you explain why the demand score changed?

### Recommendation relevance

Do users find recommendations useful?

### Trip conversion

How often do planned trips lead to navigation or user-confirmed arrival?

These are much more defensible for your project.

---

# 22. Recommendation Enhancement

Use the active trip as DSS context.

Example:

```text
User plans Mall A
        ↓
Mall A = Very High Demand
        ↓
DSS evaluates alternatives
        ↓
Mall B = Moderate Demand
        +
User has previous interest in Mall B
        ↓
Recommend Mall B
```

Show:

```text
Why Mall B?

✓ Lower estimated demand
✓ Matches your previous interests
✓ Suitable alternative for your planned trip
```

This makes the recommendation explainable.

---

# 23. Notification Enhancement

If the user has an active trip:

```text
User planned Mall A
        ↓
Demand changes
Moderate → Very High
        ↓
Notification
```

Example:

```text
Your planned trip may be affected.

Mall A's estimated parking demand
has increased to VERY HIGH
based on recent application activity.

Consider Mall B instead.
```

This is much more useful than a generic notification sent to everyone.

---

# 24. User Interface Flow

## Before planning

```text
Mall A
Estimated Demand: HIGH
PDI: 76/100

[ View Details ]
[ Plan This Trip ]
```

## After planning

```text
Mall A

✓ Planned for This Trip

[ Start Navigation ]
[ Cancel Trip ]
```

## During navigation

```text
Mall A

🚗 Navigation Started

[ I've Arrived ]
[ Cancel Trip ]
```

## After arrival

```text
Mall A

✓ Arrival Confirmed
Arrived at 7:42 PM
```

---

# 25. User Dashboard

Add:

```text
CURRENT TRIP

Mall A
Estimated Demand: High

Status:
✓ Trip Planned
✓ Navigation Started
○ Arrival Not Confirmed

[ View Mall ]
[ I've Arrived ]
```

After arrival:

```text
CURRENT TRIP

Mall A

✓ Arrived at 7:42 PM
```

---

# 26. Admin Dashboard Enhancement

Show:

```text
TRIP INTENTION ANALYTICS

Planned Trips       120
Navigation           86
Confirmed Arrivals   67
Cancelled Trips      18
```

Also show:

- Planning-to-navigation rate
- Planning-to-arrival rate
- Navigation-to-arrival rate
- Trips by mall
- Trip status distribution

This gives the administrator meaningful behavioural insight.

---

# 27. Data Quality Controls

Implement these controls:

- Require login for trip planning.
- Associate a trip with exactly one user and mall.
- Allow only one active trip per user.
- Prevent repeated arrival confirmation for the same trip.
- Prevent navigation after cancellation.
- Prevent arrival before navigation if your chosen workflow requires navigation first.
- Record timestamps for every state change.
- Preserve the original interaction log.
- Never interpret arrival as physical parking occupancy.

---

# 28. Testing Scenarios

## A — Normal trip

```text
Search
→ View
→ Plan
→ Navigation
→ Arrival
```

Expected:

```text
Trip = ARRIVED
```

## B — User changes mind

```text
Plan
→ Cancel
```

Expected:

```text
Trip = CANCELLED
```

## C — Plans but never navigates

```text
Plan
→ no navigation
```

Expected:

```text
Trip = PLANNING
```

or `EXPIRED` if the expiration rule is implemented.

## D — Navigates but does not confirm arrival

```text
Plan
→ Navigation
```

Expected:

```text
Trip = NAVIGATING
```

Do not assume arrival.

## E — New user

No history:

```text
Show demand-based recommendation.
```

After enough activity:

```text
Enable stronger personalised recommendation.
```

---

# 29. Recommended Priority

## MUST IMPLEMENT

- Search logging
- View logging
- Favourite logging
- Navigation logging
- **Plan This Trip**
- **I've Arrived**
- Trip status
- Behaviour analytics
- PDI
- Personalised recommendation
- Notifications
- Admin analytics

## SHOULD IMPLEMENT

- Trip cancellation
- One-active-trip restriction
- Behaviour funnel
- Recommendation explanation
- Demand explanation

## NICE TO HAVE

- Trip expiration
- Trip completion
- Recommendation interaction tracking
- Notification engagement analytics

---

# 30. Recommended Implementation Sequence

```text
1. Add trip_plans database table
        ↓
2. Create trip-plan API
        ↓
3. Add planning interaction logging
        ↓
4. Integrate navigation
        ↓
5. Add arrival confirmation
        ↓
6. Add cancellation
        ↓
7. Add active-trip validation
        ↓
8. Update user dashboard
        ↓
9. Update behaviour analytics
        ↓
10. Add admin trip analytics
        ↓
11. Integrate active-trip context into DSS
        ↓
12. Integrate trip-aware notifications
```

---

# 31. Recommended Final Architecture

```text
                  USER
                   │
        ┌──────────┴──────────┐
        ↓                     ↓
 INTERACTION LOGS          TRIP PLANS
        │                     │
        ↓                     ↓
 BEHAVIOUR ANALYTICS    Trip Intention
        │                     │
        │              Navigation
        │                     │
        │                 Arrival
        │                     │
        └──────────┬──────────┘
                   ↓
          DECISION SUPPORT
                   │
          ┌────────┴────────┐
          ↓                 ↓
    Demand Estimation   User Preference
          │                 │
          └────────┬────────┘
                   ↓
            Recommendation
                   ↓
              Notification
```

---

# 32. Final Capstone Value

The original system can say:

> "Users interacted with Mall A."

The enhanced system can distinguish:

> "Users showed interest in Mall A."

> "Users explicitly planned a trip to Mall A."

> "Users requested navigation to Mall A."

> "Users subsequently confirmed arrival at Mall A."

That is a much richer behavioural dataset and gives you stronger evidence for your Behaviour-Driven Decision Support Framework.

## Final recommended interaction lifecycle

```text
SEARCH
  ↓
VIEW
  ↓
FAVOURITE ───────────────→ Persistent preference
  ↓
PLAN THIS TRIP ──────────→ Current trip intention
  ↓
NAVIGATION ──────────────→ Strong travel intention
  ↓
I'VE ARRIVED ────────────→ User-confirmed arrival
```

The key academic claim should be:

> **These functions improve the semantic quality and interpretability of behavioural data; they do not provide ground-truth parking occupancy.**

That distinction keeps the enhancement consistent with the approved proposal while making the system more robust and more impressive to demonstrate.
