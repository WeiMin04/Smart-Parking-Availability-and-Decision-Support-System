# Parkwise CP2 Report — Actual Application Screenshots

[Chapter 4 and Appendix screenshots with test evidence · 19 December 2026](../../report-screenshots/)

All images were captured from the running Parkwise web application at `http://127.0.0.1:5173/` on 19 November 2026. No UI was redesigned or fabricated; screenshots show live rendered pages with existing database data.

**Location:** `docs/ui-previews/cp2-report/`

---

## 1. Driver Interface

| Filename | Interface / page | Main functionality demonstrated | Suggested figure caption |
|---|---|---|---|
| `01-driver-explore-home.png` | Explore (home) | Signed-in driver browse of Klang Valley car parks with crowding-risk badges, search/filters, and leave-home decision cues | **Figure 4.1.** Driver Explore interface showing car-park cards with crowding-risk estimates and leave-home decision guidance. |
| `02-driver-parking-detail-leave-home-decision.png` | Parking detail — leave-home decision | Car-park detail modal with leave-home recommendation (Go now / Wait / Try nearby), crowding risk, and trip actions | **Figure 4.2.** Leave-home decision panel on a car-park detail view, presenting the recommended action based on crowding risk. |
| `03-driver-pdi-score-breakdown.png` | PDI / crowding-risk score breakdown | Transparent breakdown of interest, trip pressure, and time-decay factors that produce the crowding-risk score | **Figure 4.3.** Crowding-risk (PDI) score breakdown showing unique interest, trip pressure, and decision factors. |
| `04-driver-map-traffic.png` | Map with live traffic | Google Maps view with traffic layer and car-park location context for route awareness | **Figure 4.4.** Driver map interface with live traffic overlay for spatial context around selected car parks. |
| `05-driver-decision-support-recommendations.png` | Decision support recommendations | Alternative nearby car-park recommendations when the primary lot has elevated crowding risk | **Figure 4.5.** Decision-support recommendations listing nearby alternative car parks for the driver. |
| `06-driver-saved.png` | Saved malls | Bookmark list for car parks the driver wants to revisit (empty state with guidance) | **Figure 4.6.** Saved Malls interface for revisiting bookmarked car parks. |
| `10-guest-landing.png` | Guest landing / marketing home | Public landing page explaining leave-home guidance and how crowding risk works before sign-in | **Figure 4.7.** Parkwise guest landing page introducing leave-home crowding-risk guidance. |

---

## 2. Parking Demand and Decision Support

| Filename | Interface / page | Main functionality demonstrated | Suggested figure caption |
|---|---|---|---|
| `02-driver-parking-detail-leave-home-decision.png` | Leave-home decision | Driver-facing decision output derived from the 1-hour PDI method | **Figure 4.8.** Leave-home decision output linking crowding risk to Go now / Wait / Try nearby. |
| `03-driver-pdi-score-breakdown.png` | PDI breakdown | Driver-visible explanation of how crowding risk is computed | **Figure 4.9.** Driver-facing PDI factor breakdown for a selected car park. |
| `05-driver-decision-support-recommendations.png` | Nearby alternatives | Comparative recommendations across nearby lots | **Figure 4.10.** Comparative decision-support recommendations across nearby car parks. |
| `12-admin-demand.png` | Admin — Crowding-risk analytics (Demand) | Operator view of the same 1-hour method: PDI trend charts, highest-risk ranking, and per-lot interest / trip-pressure / decision table | **Figure 4.11.** Administrator Demand analytics showing PDI interest trends, crowding-risk ranking, and per-lot decision metrics. |

---

## 3. Trip and Notification Management

| Filename | Interface / page | Main functionality demonstrated | Suggested figure caption |
|---|---|---|---|
| `07-driver-trips.png` | Trip history | Driver trip records with status filter (Planning / Navigating / Arrived / Cancelled) and car-park revisit | **Figure 4.12.** Driver Trip History showing confirmed trip status and arrival records. |
| `08-driver-alerts.png` | Alerts | Event-based parking-risk alerts with mark-all-as-read | **Figure 4.13.** Driver Alerts interface listing event-driven parking-risk notifications. |
| `09-driver-notifications-dropdown.png` | In-app notifications dropdown | Header notification centre with unread count and quick jump to all alerts | **Figure 4.14.** In-app notifications dropdown showing unread parking-risk alerts. |
| `13-admin-interactions.png` | Admin — Interaction analytics | Behaviour logs by type, trend, and most viewed / navigated / favourited lots | **Figure 4.15.** Administrator Interaction Analytics confirming behaviour logs used by the decision-support model. |
| `14-admin-trips.png` | Admin — Trip behaviour | Trip funnel conversion rates and per-mall planning / navigating / arrived / cancelled counts | **Figure 4.16.** Administrator Trip Behaviour dashboard showing intention quality and conversion metrics. |

---

## 4. Administrator Interface

| Filename | Interface / page | Main functionality demonstrated | Suggested figure caption |
|---|---|---|---|
| `11-admin-dashboard.png` | Operator overview (Dashboard) | System KPIs, crowding-risk ranking, today’s interaction mix, trip funnel, and mall events summary | **Figure 4.17.** Administrator Dashboard (Operator Overview) summarising crowding risk, interactions, and trips. |
| `12-admin-demand.png` | Demand / crowding-risk analytics | Charts and filterable lot table for the same PDI method drivers see | **Figure 4.18.** Administrator Demand page with crowding-risk analytics and lot-level PDI metrics. |
| `13-admin-interactions.png` | Interaction analytics | Volume-by-type and popularity charts over a selectable time window | **Figure 4.19.** Administrator Interaction Analytics for behaviour-log oversight. |
| `14-admin-trips.png` | Trip behaviour | Active trips, conversion rates, cancel rate, and trip status distribution | **Figure 4.20.** Administrator Trip Behaviour page for intention-quality monitoring. |
| `15-admin-malls.png` | Car park directory (Malls) | CRUD-oriented directory of Klang Valley lots with status, city, coordinates, hours | **Figure 4.21.** Administrator Malls (Car Park Directory) for managing lot master data. |
| `16-admin-parking.png` | Parking management | Static facility attributes: layout, bay counts, rates, active status | **Figure 4.22.** Administrator Parking Management showing static facility information. |
| `17-admin-events.png` | Mall events | Event catalogue used as demand context (All events view with Edit / Remove) | **Figure 4.23.** Administrator Mall Events page for managing demand-context events. |
| `18-admin-users.png` | User management | Accounts, RBAC roles (driver / admin), interaction and trip activity | **Figure 4.24.** Administrator User Management showing accounts, roles, and activity. |

---

## Notes for the report

1. **Saved malls (`06`)** showed an empty state at capture time (0 saved). The page is implemented; bookmarks simply were not present for the signed-in driver session.
2. **Admin Events “Upcoming”** filter was empty for the capture date; the screenshot uses the existing **All events** filter so real seeded event data is visible.
3. Crowding-risk values on the capture date were generally low (e.g. Sunway University Parking interest ≈ 3); screenshots still show the full decision-support UI with live system data.
4. Guest landing (`10`) is optional for Chapter 4 if the report focuses only on authenticated flows; it documents the public entry experience.
5. No application code, styling, or database records were modified for this capture set.
