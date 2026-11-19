# Parkwise Entity-Relationship Diagram (Figure 3.4)

**FigJam (editable):** [Open Figure 3.4](https://www.figma.com/board/cDhPdQTrViBClfi5H68opD)

**Export:** Landscape SVG or high-resolution PNG for Chapter 3.

## 1. Database information

| Item | Value |
| --- | --- |
| Database | `smart_parking` |
| Engine | MySQL / InnoDB |
| Migration completing FKs | `database/schema/009_add_missing_foreign_keys.sql` |
| Live verification | Foreign keys confirmed present with matching `ON DELETE` rules |
| Purpose | Relational model for the Smart Parking Availability and Decision Support System |

## 2. Relationship summary

| Parent | Child | Cardinality | ON DELETE |
| --- | --- | --- | --- |
| users | interaction_logs | 1 : N (**optional** `user_id`) | SET NULL |
| malls | interaction_logs | 1 : N | CASCADE |
| users | notifications | 1 : N | CASCADE |
| malls | notifications | 1 : N | CASCADE |
| malls | parking_facilities | 1 : N | CASCADE |
| users | saved_malls | 1 : N | CASCADE |
| malls | saved_malls | 1 : N | CASCADE |
| users ↔ malls via saved_malls | N : M favourites | — | CASCADE both sides |
| malls | mall_events | 1 : N | CASCADE |
| users | trip_plans | 1 : N | CASCADE |
| malls | trip_plans | 1 : N | CASCADE |
| users | situation_reports | 1 : N | CASCADE |
| malls | situation_reports | 1 : N | CASCADE |
| users | malls (`usual_mall_id`) | N : **0..1** preferred mall | SET NULL |

## 3. Mermaid ERD

```mermaid
erDiagram
    direction LR

    users {
        bigint id PK
        varchar name
        varchar email UK
        varchar password_hash
        enum role
        timestamp created_at
        varchar reset_token_hash "Nullable"
        datetime reset_token_expires "Nullable"
        bigint usual_mall_id FK "Nullable preferred mall"
    }

    malls {
        bigint id PK
        varchar name
        varchar address
        varchar city
        varchar opening_hours "Nullable"
        text description "Nullable"
        timestamp created_at
        decimal latitude "Nullable"
        decimal longitude "Nullable"
        enum status
    }

    parking_facilities {
        bigint id PK
        bigint mall_id FK
        varchar name
        int total_bays "Nullable"
        varchar rate_description "Nullable"
        varchar operating_hours "Nullable"
        varchar layout_description "Nullable"
        enum status
    }

    interaction_logs {
        bigint id PK
        bigint user_id FK "Nullable anonymous or deleted user"
        bigint mall_id FK
        enum interaction_type
        timestamp created_at
    }

    notifications {
        bigint id PK
        bigint user_id FK
        bigint mall_id FK
        varchar message
        bool is_read
        timestamp created_at
    }

    saved_malls {
        bigint user_id PK, FK
        bigint mall_id PK, FK
        timestamp created_at
    }

    trip_plans {
        bigint id PK
        bigint user_id FK
        bigint mall_id FK
        enum status
        timestamp planned_at
        timestamp navigation_at "Nullable"
        timestamp arrived_at "Nullable"
        timestamp cancelled_at "Nullable"
        timestamp created_at
        timestamp updated_at
    }

    mall_events {
        bigint id PK
        bigint mall_id FK
        varchar title
        date event_date
        timestamp created_at
    }

    situation_reports {
        bigint id PK
        bigint user_id FK
        bigint mall_id FK
        enum kind
        varchar detail "Nullable"
        timestamp created_at
    }

    users o|--o{ interaction_logs : logs
    malls ||--o{ interaction_logs : receives
    users ||--o{ trip_plans : plans
    malls ||--o{ trip_plans : destination
    users ||--o{ notifications : receives
    malls ||--o{ notifications : about
    users ||--o{ saved_malls : favourites
    malls ||--o{ saved_malls : saved_by
    users ||--o{ situation_reports : reports
    malls ||--o{ situation_reports : described_by
    malls ||--o{ parking_facilities : has
    malls ||--o{ mall_events : schedules
    users }o--o| malls : prefers
```


## 4. Database design notes

1. Nine application tables are used by Parkwise.
2. `saved_malls` is the associative entity for the many-to-many favourite relationship between drivers and car parks.
3. `users.usual_mall_id` is **nullable** (zero or one preferred mall). `ON DELETE SET NULL` keeps the user account if that mall is removed.
4. `interaction_logs.user_id` is **nullable** so anonymous activity and deleted accounts can still leave a mall-level behaviour signal (`ON DELETE SET NULL`).
5. Behaviour for PDI is stored in `interaction_logs`; trip pressure uses `trip_plans`.
6. Soft-deactivate of lots uses `malls.status` / `parking_facilities.status` rather than hard delete in normal operator workflows.

## 5. Migration verification (`009_add_missing_foreign_keys.sql`)

Script path: `database/schema/009_add_missing_foreign_keys.sql`

| Constraint | Column | References | ON DELETE in script | Confirmed in live DB |
| --- | --- | --- | --- | --- |
| `fk_users_usual_mall` | `users.usual_mall_id` | `malls.id` | SET NULL | Yes |
| `fk_trip_user` | `trip_plans.user_id` | `users.id` | CASCADE | Yes |
| `fk_trip_mall` | `trip_plans.mall_id` | `malls.id` | CASCADE | Yes |
| `fk_situation_user` | `situation_reports.user_id` | `users.id` | CASCADE | Yes |
| `fk_situation_mall` | `situation_reports.mall_id` | `malls.id` | CASCADE | Yes |
| `fk_event_mall` | `mall_events.mall_id` | `malls.id` | CASCADE | Yes |

Pre-existing constraints (already in earlier schema) also remain: parking, interaction logs, notifications, and saved malls.
