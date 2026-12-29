---
paths:
  - 'API/src/infra/db/**'
  - 'API/drizzle/**'
  - 'API/drizzle.config.ts'
  - 'API/src/bootstrap.ts'
  - 'API/test/infra/db/**'
---

# Database rules

- **Portability:** services use async `stores.ts` interfaces only; dialect SQL (PRAGMAs, R\*Tree, `group_concat`, `json_extract`) stays strictly inside `API/src/infra/db/sqlite/`. Dates are ISO `YYYY-MM-DD` text.
- **PRAGMAs:** `PRAGMA temp_store = MEMORY` runs on open and `PRAGMA optimize` on close. `PRAGMA user_version` is taken: in production the app writes the time there every hour (`services/heartbeat.ts`), and the weekly restore test (`deploy/restore-test.sh`) reads it from the copy in S3.
- **Migrations:** commit them in `API/drizzle/sqlite/` and **NEVER edit an applied migration** (a new one takes the number after the last file there).
  - They run with `foreign_keys = OFF` (so a Drizzle Kit table rebuild doesn't cascade its `DROP` into child tables). `PRAGMA foreign_key_check` must then find no reference a migration broke, or opening fails (checked only when migrations were applied; rows broken before don't count).
  - A rebuild still drops the table's triggers: recreate the R\*Tree triggers of `0001_spatial_rtree.sql` if `public_land_geometries` is rebuilt, and the three `data_version_<table>_*` triggers of any public table (see the next rule).
  - Journal `when` values must strictly increase (`test/infra/db/migrations.test.ts`): after rebasing onto a `main` that gained a migration, delete the branch's migration and generate it again.
  - Schema changes are expand/contract: the previous release must keep working on the new schema (no `RENAME COLUMN`/`RENAME TABLE`; add nullable or defaulted columns; drop in a later release).
  - `deploy.sh` migrates while the previous release still runs. A migration that rebuilds a table locks the database longer than a write waits (5 s), so say in its PR that the app must be stopped first: `docker compose stop app` on the server, then the deploy. If that fails before the swap, nothing starts the app again: `docker compose start app`, unless there is a `.blocked`.
- **Two connections write:** the server's, and that of a staff job's thread. A transaction that reads before it writes starts as a writer (`lockingAtOnce`, `infra/db/sqlite/client.ts`), or SQLite refuses its first write when the other wrote in between. A write waits 5 s at most, and the server's waiting stops every answer: keep parsing, drawing and the AI outside transactions, and write in bulk.
- **A new table goes in `PUBLIC_TABLES` or `PRIVATE_TABLES`** (`infra/db/sqlite/data-version.ts`), and a public one gets its three triggers in the same migration (copy the form in `0043_data_version.sql`). They change the token that clears the server cache and tells browsers to ask again for the public answers they keep. A server start changes it too, so a public answer may hold a setting. `test/infra/db/data-version.test.ts` fails when a table or trigger is missing.
- **Start-up seeding must stay idempotent** (`test/bootstrap.test.ts`: a second start changes nothing), which is what makes a rollback safe. It covers `public-lands.json`, hunts, booklet excerpts, land links, zone maps, `syncSeedLoads`, counties/ecoregions, hog/Corps rule hunts, land changes and harvest history. `REQUIRE_EXISTING_DB=true` (production) refuses a missing database file instead of creating one.
- **Backups** (`Stores.backup(reason)`) copy via SQLite's online backup API before every import or lookup merge into git-ignored `data/backups/`.
- **Hunt ids stay stable across re-imports:** read [`booklet-import.md`](booklet-import.md) before changing `hunt-store.ts`.
