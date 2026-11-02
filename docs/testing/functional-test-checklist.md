# Parkwise functional test checklist

Use this sheet during Week 12 evidence gathering. Mark Pass / Fail / N/A and attach a short note or screenshot ID.

Date: _______________ Tester: _______________ Build / commit: _______________

## Auth

| # | Case | Expected | Result | Notes |
| --- | --- | --- | --- | --- |
| A1 | Register with name, email, password ≥ 8 | Account created, JWT session |  |  |
| A2 | Register with weak password | Rejected |  |  |
| A3 | Login with valid email/password | Driver planner opens |  |  |
| A4 | Login with wrong password | Error, no session |  |  |
| A5 | Forgot-password reset by email (in-app) | Password updated; no email sent |  |  |
| A6 | Driver opens an admin API | 403 |  |  |
| A7 | Admin login | Admin dashboard opens |  |  |

## Catalog and search

| # | Case | Expected | Result | Notes |
| --- | --- | --- | --- | --- |
| C1 | List active malls | Only `status=active` lots |  |  |
| C2 | Search Suria KLCC | Catalog matches + search logs |  |  |
| C3 | Popular chip Suria KLCC | Google map near Petronas / KLCC |  |  |
| C4 | Google nearby list | Name, address, distance; fee says Google does not publish this fee |  |  |
| C5 | Explore preview | 3 cards until Show all |  |  |
| C6 | Inactive mall | Hidden from driver Explore / search / detail |  |  |

## PDI and recommendation

| # | Case | Expected | Result | Notes |
| --- | --- | --- | --- | --- |
| P1 | Score 0–24 | Low / Go now |  |  |
| P2 | Score 25–59 | Moderate |  |  |
| P3 | Score 60–79 | High / Wait or try another |  |  |
| P4 | Score 80–100 | Very high / try another |  |  |
| P5 | Score never exceeds 100 | Cap holds |  |  |
| P6 | Lot dialog breakdown | counts × weights visible |  |  |
| P7 | Situation note | Shown ~45 min; PDI unchanged |  |  |
| P8 | Usual car park pin | Shows first; PDI unchanged |  |  |

## Trips

| # | Case | Expected | Result | Notes |
| --- | --- | --- | --- | --- |
| T1 | Plan trip | PLANNING; inbound pressure |  |  |
| T2 | Second active trip without replace | 409 conflict |  |  |
| T3 | Start navigation | NAVIGATING + navigation log |  |  |
| T4 | Arrive | ARRIVED only from NAVIGATING |  |  |
| T5 | Cancel | CANCELLED; cancelled relief |  |  |
| T6 | Invalid CANCELLED → ARRIVED | Rejected |  |  |
| T7 | GET /api/trips | History list for signed-in user |  |  |
| T8 | Trips page filter | Arrived / Cancelled filters work |  |  |

## Notifications

| # | Case | Expected | Result | Notes |
| --- | --- | --- | --- | --- |
| N1 | Band rises into high / very high | Notification stored |  |  |
| N2 | Small score change same band | No new high-demand alert |  |  |
| N3 | Mark read / read all | `is_read` updates |  |  |

## Admin

| # | Case | Expected | Result | Notes |
| --- | --- | --- | --- | --- |
| M1 | Create mall | Appears in admin; survives API restart |  |  |
| M2 | Edit mall | Fields update |  |  |
| M3 | Deactivate mall | Drivers no longer see it |  |  |
| M4 | Activate mall | Drivers see it again |  |  |
| M5 | Deactivate parking facility | Hidden from driver lot facts |  |  |
| M6 | Demand page | PDI 24h / 7d charts + table |  |  |
| M7 | Mall drill-down | Per-lot 24h PDI trend |  |  |

## Automated unit tests (backend)

```bash
cd backend && npm test
```

Record exit code: _______________
