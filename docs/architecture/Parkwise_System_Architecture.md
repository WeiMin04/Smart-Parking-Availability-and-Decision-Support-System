# Parkwise System Architecture

**Figure 3.X: Overall System Architecture of Parkwise**

Capstone Project 2 report figure — landscape, layered, technically accurate to the CP2 implementation.

## FigJam board (editable)

[Open Figure 3.X in FigJam](https://www.figma.com/board/0lYLLQcBDsKrl8QcY6PDWG)

**Export:** File → Export as SVG or PNG at full size. Place on a **landscape** A3 / 16:9 page in the report.

## Legend

| Style | Meaning |
| --- | --- |
| Solid arrow | Internal processing / database read-write |
| Dashed arrow | External API communication |
| Double-headed arrow | Bidirectional communication |

## Key data-flow notes

- **Historical Same-Hour Forecast Blend** reads from MySQL via **Historical Interaction Records** (stored activity patterns; not an ML model).
- **Module-specific DB access:** Interaction Logging & Trip Management → User Activity; Saved Locations & Auth → User Management; Parking Catalogue → Parking Information; In-App Notification Manager → System Notifications.
- **Google Maps JavaScript API** includes Traffic Layer (implemented in `GoogleTrafficMap`).
- **Situation reports** = decision context only; excluded from PDI.

## Layer map

| # | Layer | Contents |
| --- | --- | --- |
| 1 | Presentation | Driver / Admin → Parkwise Web SPA (React + TypeScript + Vite) → Driver Portal & Administrator Portal |
| 2 | Application | Express REST API + six modules (Auth/RBAC, Catalogue, Trips, Interaction Logging, Saved Locations, Places Search & Map Config) |
| 3 | User Behaviour Analytics | Interaction Activity Collection → Preference and Behaviour Signals |
| 4 | Parking Demand Estimation | Aggregation → Rule-based PDI → PDI Score + Historical Same-Hour Forecast; situation reports excluded from PDI |
| 5 | Intelligent Decision Support | Situation Notes (context only) → Leave-Home Engine → Ranking/Alternatives + In-App Notifications |
| 6 | Data Management | MySQL `smart_parking` InnoDB — four groups covering all nine tables |
| — | External Services | Google Places API (New) via backend proxy; Google Maps JavaScript API from browser |

## Database groups (nine tables)

| Group | Tables |
| --- | --- |
| User Activity | `interaction_logs`, `trip_plans`, `situation_reports` |
| User Management | `users`, `saved_malls` |
| Parking Information | `malls`, `parking_facilities`, `mall_events` |
| System Notifications | `notifications` |

Recommendations are computed at request time and are **not** a separate table.
