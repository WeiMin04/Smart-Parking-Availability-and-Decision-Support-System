# Parkwise database scripts

`schema/` holds the historical migrations (001–013) and `seed/` the initial car-park catalogue.
The backend also applies every schema change on startup (`backend/src/config/ensureSchema.js`
and `backend/src/services/parkingRates.js`); both paths are checked by
`npm run verify:migrations` (see below).

## Choosing the database explicitly

Only `001_initial.sql` contains `CREATE DATABASE` / `USE smart_parking`. Files 002–013 and
`seed/001_malls.sql` act on whichever database the client selected, so always pass it on the
command line rather than relying on a default:

```sh
# Fresh install into a database you name
mysql -h 127.0.0.1 -u root -p -e 'CREATE DATABASE parkwise_dev'
for f in database/schema/0*.sql; do
  grep -v -E '^\s*(USE |CREATE DATABASE)' "$f" | mysql -h 127.0.0.1 -u root -p parkwise_dev
done
mysql -h 127.0.0.1 -u root -p parkwise_dev < database/seed/001_malls.sql
```

Every file from 002 onwards is idempotent: columns, indexes and foreign keys are guarded with
`information_schema` checks, so re-running the chain is safe. `001_initial.sql` is the baseline for
an empty database only: re-running it stops with "table already exists" errors and changes nothing
(`npm run verify:migrations` checks this). Never run it against an existing database. The one-time relabel in 013
(legacy rate confidence → `verification_status`) runs only in the execution that adds the
column, and never changes a rate amount.

## Upgrading an existing database

1. Back up and verify first: `cd backend && npm run backup:live`. It dumps `DB_NAME`, restores
   the dump into a throw-away `parkwise_backupcheck_*` database, compares row counts, then
   drops only that check database. The dump stays in `backups/` (git-ignored) and is never
   deleted automatically.
2. Rehearse on a copy: `npm run verify:migrations` (reads `DB_NAME` with `mysqldump`, upgrades
   a `parkwise_verify_upgrade` copy twice, and writes `docs/evidence/migration-verification.json`).
3. Apply to the real database by starting the backend (`npm start`), which runs the same
   bootstrap, or by applying the missing numbered files with an explicit database name.

## Data-source labelling

`interaction_logs.data_source` and `trip_plans.data_source` separate recorded activity
(`real`) from demonstration rows (`synthetic`). Production reads use `real` only; synthetic
rows are created and used only with `DEMO_MODE=true` and are labelled in API responses.

## Tests never use the configured database

Integration tests and verification scripts use `TEST_DB_NAME` (`parkwise_itest`,
`parkwise_itest_auth`, `parkwise_verify_*`, `parkwise_e2e`). The backend refuses to start a
test run when `TEST_DB_NAME` equals `DB_NAME`.
