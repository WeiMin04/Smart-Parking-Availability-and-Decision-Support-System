# Parkwise system design diagrams

These figures describe the application at revision `2b65965`. Use the SVG files for scalable figures, the high-resolution PNGs for word processors and the PlantUML files for editing. Keep [style.puml](diagrams/style.puml) beside the editable files.

| Figure | Report topic | Vector | Image | Editable |
|---|---|---|---|---|
| 1 | Entity relationships | [SVG](diagrams/erd.svg) | [PNG](diagrams/erd.png) | [PlantUML](diagrams/erd.puml) |
| 2 | Use cases | [SVG](diagrams/use-case.svg) | [PNG](diagrams/use-case.png) | [PlantUML](diagrams/use-case.puml) |
| 3 | Driver activity | [SVG](diagrams/activity.svg) | [PNG](diagrams/activity.png) | [PlantUML](diagrams/activity.puml) |
| 4 | Trip replacement sequence | [SVG](diagrams/sequence.svg) | [PNG](diagrams/sequence.png) | [PlantUML](diagrams/sequence.puml) |

## 1. Entity relationships and schema audit

**The previous ERD was incomplete.** The reference database contains **14 tables, 123 columns and 17 enforced foreign keys**. The earlier diagram listed 13 tables. All 17 foreign keys remain present.

The audit used a fresh, isolated MySQL 8.4.5 instance. It applied [001_initial.sql](../../database/schema/001_initial.sql), the [catalogue seed](../../database/seed/001_malls.sql) and the [application bootstrap](../../backend/src/config/ensureSchema.js). After a second bootstrap, the generated document passed the schema check. The audit also checked all 123 field names, base types and nullability flags in the printable ERD against the generated column dictionary. An older installation may retain additional legacy fields.

| Object | Correction and significance |
|---|---|
| `parking_rate_history` | Added the missing table with `id`, `rate_id`, `snapshot` and `reviewed_at`. A snapshot preserves the previous rate and steps. |
| `parking_rates` | Added `zone`, `grace_minutes` and `rule_code` for tariff selection and conditional pricing. |
| `mall_events` | Added `source_url` for event provenance and the event date and mall index. |
| `notifications` | Added `trigger_key`. The unique pair of user and non-null trigger key prevents duplicate alerts. |
| `trip_plans` | Added `last_level` for the crowding band last recorded by the monitor. |
| `malls` and `parking_facilities` | Recorded the unique name and city pair for malls and unique mall and name pair for facilities. |
| `users` | A fresh build omits `reset_token_hash` and `reset_token_expires`. Older databases can retain them. The application uses `password_reset_tokens`. |

![Figure 1. Parkwise relational schema](diagrams/erd.svg)

**Figure 1. Parkwise relational schema.** Each mall can have multiple parking facilities. Each tariff belongs to one facility and one source and can have multiple pricing steps. The composite key of `saved_malls` links a driver to each saved destination once. A user can have many historical trips. The one-active-trip rule is enforced through a user lock in the trip transaction.

The orange dashed link represents an application reference. The [rate service](../../backend/src/services/parkingRates.js) writes `parking_rate_history.rate_id` without declaring a foreign key. The database permits the history row to outlive the referenced rate. Likewise, a notification trigger can encode a trip identifier without a separate trip foreign key. The [generated ERD and data dictionary](../erd/Parkwise_ERD.md) list only enforced relationships, including delete rules and indexes. Its Mermaid dashed lines denote non-identifying foreign keys, a different convention from the printable figure.

## 2. Use case diagram

![Figure 2. Actors and use cases](diagrams/use-case.svg)

**Figure 2. Parkwise actors and their goals.** Visitors register, sign in or recover an account. Drivers compare parking options, review estimated crowding, manage saved locations and trips, and report conditions. Administrators maintain catalogue data, pricing, schedules and roles and inspect activity. Google Maps Platform supports place and route information. The SMTP provider delivers password reset links when configured.

The figure follows the [React interface](../../frontend/src/main.tsx). Several [catalogue API routes](../../backend/src/routes/malls.js) also support optional authentication. The [admin routes](../../backend/src/routes/admin.js) require both a valid session and the administrator role. The monitor runs inside the API process.

## 3. Activity diagram

![Figure 3. Search, comparison and trip lifecycle](diagrams/activity.svg)

**Figure 3. Driver activity from search to trip closure.** Parkwise looks up catalogue matches before requesting nearby places. Catalogue results remain available when Google fails. The driver can compare two or three car parks. The system uses the intended duration and arrival time and displays unavailable prices when no applicable rule can support a quote. Estimated crowding comes from app activity and trip signals. It cannot establish the number of vacant bays.

The figure follows a search with at least one selectable destination. Re-selecting the active destination reuses the trip. Choosing another destination prompts the driver to keep or replace the existing plan. A driver can cancel before or during navigation. Only a navigating trip can become ARRIVED. A stale trip is cancelled by the monitor after six hours from planning or starting navigation, whichever happened later.

Sources include [journey and quotes](../../backend/src/services/journey.js), [search fallback](../../backend/src/routes/places.js), [trip routes](../../backend/src/routes/trips.js) and the [monitor](../../backend/src/services/monitor.js).

## 4. Sequence diagram

![Figure 4. Replacement request, rollback, monitoring and arrival](diagrams/sequence.svg)

**Figure 4. Replacing an active trip and confirming arrival.** The signed-in driver has trip A and requests a different destination B. The API returns HTTP 409 and the React app displays a confirmation dialog. Declining preserves A. Confirming sends a second request with the JSON Boolean `replace: true`. Parkwise locks the driver row and rechecks the destination and current trip. Cancelling A, creating B and logging both actions form one transaction. A failed write rolls back the transaction. Success returns HTTP 201.

The sequence follows the successful navigation path and shows one possible monitor check. The monitor runs independently every five minutes and rechecks active state before delivery. Arrival closes the trip and prevents later active-trip alerts. A trip may finish before any scheduled check. The Express API, trip service and monitor are logical components within a single backend. The diagram groups SQL statements and omits routine demand reads for clarity.

Sources include [React trip requests](../../frontend/src/main.tsx), [HTTP responses](../../backend/src/routes/trips.js), [transaction and state rules](../../backend/src/services/trips.js) and [database integration tests](../../backend/integration/db.itest.js).

## Maintaining the figures

After preparing a disposable reference database and running application bootstrap, run the following from the repository root with the database connection configured. The first command checks the existing Markdown. Omit `--check` to regenerate it. Review any differences and update the printable PlantUML sources when the schema or workflows change.

```bash
node backend/scripts/generate-erd.js --database smart_parking --check
cd docs/system-design/diagrams
plantuml -tsvg erd.puml use-case.puml activity.puml sequence.puml
plantuml -Sdpi=192 -tpng erd.puml use-case.puml activity.puml sequence.puml
```

The checked-in figures were rendered locally with PlantUML 1.2025.4, Graphviz and DejaVu Sans. See the [implementation and testing report](../Parkwise_Implementation_and_Testing_Report.md) for the recorded regression results.
