# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working in `API/`.

## What this is

A TypeScript REST API (Node 24, Hono, Zod 4) that extracts hunting seasons from state regulations booklet PDFs (Georgia DNR), verifies results, stores them in SQLite (Drizzle ORM, WAL), and serves search APIs. Early extraction log: [`../docs/history/2026-12-01-extraction.md`](../docs/history/2026-12-01-extraction.md) (historical; this file, `src/http/rpc.ts`, and `../docs/architecture/` are current).

**Repo layout:** `API/` is the backend workspace; the React front end lives in sibling `../Web/` and consumes only the HTTP API. Run all commands below from `API/`.

## Detailed architecture references

Encyclopedic feature specs live in `../docs/architecture/`:

- **[Search, Spatial Lookup & Ranking](../docs/architecture/api-search-and-ranking.md):** R\*Tree + compiled distance engine (`lib/geo.ts`) spatial search & geometry caching, search API semantics (a strict contract with `Web/`), Quick filters, `-recommended` score, calendar spans, month grid and month rail counts, SQLite search indexes (`0037`), and harvest history (`hunt_harvest_history`).
- **[Data Sources & DNR Datasets](../docs/architecture/api-data-sources.md):** `stage → preview → apply` framework, seed rule (`syncSeedLoads`), source archive, place aliases, daily checks & SSRF IP validation, Deer rut, CWD notices, WMA harvest stats, Bear & Turkey harvest, WMA amenities, Acorn survey / EPA ecoregions, and trophy antlers / the Deer Registry (scores in eighths, estimates, staff scores and clashes).
- **[Auth, Permissions, Accounts & Social](../docs/architecture/api-auth-and-social.md):** Better Auth RBAC (`allow`), per-session TOTP MFA (`session.mfa_verified_at`), booklet upload verification (`422` + `force` + audit), `AuditActor`, persistent rate limits (`limit_hits`), Hunt marks & `DayRange` clamping, saved searches (`saved_searches`, `SavedSearchSchema` refuses `near`), Friends, and Hunt invites.
- **[Trips](../docs/architecture/trips.md):** `domain/trips.ts` rules (`visibleTrip`, `canChangeItem`, `handOver`), the five trip tables (`0040_trips`), `rev` and 409 `STALE`, `/api/trips` routes, `placeOf` for pins, and account deletion leaving every trip first.
- **[Domain Features](../docs/architecture/api-domain-features.md):** booklet-to-land links, `public-lands.json`, single-land DTOs, DNR/FWS/DoD/PAD-US/USACE land outlines & `WeakMap` ETag/304 cache, Feral hogs (`hog-rule`), Corps lakes & hunting areas (`corps-rule`, `geopdf`/`fit`/`layer`), New/Expanded detection, Booklet excerpts, and Zone maps.

## Commands

- `npm run dev`: start API (`tsx watch`) on `PORT` (default 3000; worktree root scripts set slot ports via `scripts/with-ports.mjs` and watch `GA_PARENT_PID`).
- `npm run check`: typecheck + lint + unit/HTTP tests. **Run before calling work done.**
- `npm test -- test/infra/db/hunt-search.test.ts`: single test file (always runs via `scripts/vitest.mjs` for Windows drive-letter casing; never call `vitest` directly). Tests time out at 15 s (`vitest.config.ts`: signed-in set-up runs scrypt). A test sign-in refused the right password prints `credentialReport` (`test/helpers/auth.ts`): never add a retry there.
- `npm run verify-booklets -- [--only=2025] [--no-llm] [--verbose]`: extract, verify, write `data/<name>-output.{xlsx,md}`, and **import only verified seasons**.
- `npm run db:seed` / `npm run db:seed -- --export [--season=2026]`: load missing seeded hunt years (and import a held year again when its file changed since it was loaded, `seed_files` key `hunts-YYYY`, but only while the year's latest import read the same booklet as the file: a newer booklet staff uploaded is never overwritten; rows the file dropped stay, as in any re-import) or export booklet/excerpt/rut/feral-hog/land-change seeds (rule-made hunts `hog-rule`/`corps-rule` never export). Full yearly workflow is in `../README.md`.
- **Additional data & maintenance CLIs:**
  - `npm run extract -- <pdf> [--force]`: one-off import writing an output file; stores only a booklet that passes verification (`--force` overrides, exit 1 when refused).
  - `npm run extract-booklet -- <pdf> [--no-save]`: build booklet excerpts from PDF into `seed/booklet-YYYY.json` ([Booklet excerpts](../docs/architecture/api-domain-features.md#booklet-excerpts)); saving also draws the staff page pictures into the source archive ([Booklet page pictures](../docs/architecture/api-domain-features.md#booklet-page-pictures-staff)).
  - `npm run import-locations [csv]` / `npm run import-lands [-- --dry-run]`: import owner locations CSV or rebuild `seed/public-lands.json` ([Public lands](../docs/architecture/api-domain-features.md#public-lands)).
  - `npm run relink-lands [-- --dry-run]`: re-link committed hunt seeds after `LAND_LINK_VERSION` changes ([Land links](../docs/architecture/api-domain-features.md#land-links)).
  - `npm run import-geometries -- <file.geojson>`: upload staff area polygons.
  - `npm run import-land-shapes [-- --no-save] [--cache <file>]`: fetch DNR/FWS/DoD/PAD-US boundaries & designated areas into `seed/land-{shapes,areas}.geojson` ([Land outlines](../docs/architecture/api-domain-features.md#land-outlines)).
  - `npm run import-corps-maps -- --maps <folder> [--land "<land>"] [--no-fetch] [--dry-run]`: extract USACE GeoPDF/fitted/ArcGIS hunting areas into `seed/corps-hunting-areas.geojson` ([Corps hunting areas](../docs/architecture/api-domain-features.md#corps-of-engineers-lakes-and-hunting-areas)).
  - `npm run extract-zones -- <pdf> [--page N] [--force]`: store deer/bear zone maps into `seed/{deer,bear}-zones-YYYY.json` and rebuild Corps hunts ([Zone maps](../docs/architecture/api-domain-features.md#zone-maps)).
  - `npm run import-turkey`, `npm run import-wma-info`, `npm run import-harvest`: fetch and apply DNR Game Check turkey, WMA info, or WMA harvest summaries ([Data sources](../docs/architecture/api-data-sources.md)).
  - `npm run data:check [-- --source=cwd] [--force]`: run due daily source checks now (stages changes only).
  - `npm run antler-test`: the leave-one-out test every antler estimate must pass; prints each method's average miss ([Trophy antlers](../docs/architecture/api-data-sources.md#trophy-antlers-and-the-deer-registry)).
  - `npm run db:generate` / `npm run db:migrate [-- --check]` / `npm run db:backup [-- --to <file.db>]`: Drizzle migrations (`--check` lists pending ones without applying them, exit 10 when there are some) and online SQLite backups (never migrate: `openSqlite(path, { migrate: false })`). In production these run as `node dist/cli/<name>.js` (README "Deploying").
  - `npm run dump-text`, `npm run plan -- <pdf>`, `npm run recommend -- --lat=… --lon=… --animal=Deer`, `npm run user:invite -- --email <e> [--name <n>] [--email …] [--role admin]` (several `--email`s invite several people in one run; `--name` defaults to the part before `@`).
  - `npm run user:dev-admin [-- --email <e>]` / `npm run user:totp [-- --email <e>]`: a local admin with the authenticator app on, and its current code (refused on production sites). `npm run user:reset-mfa -- --email <e>`: remove an account's app after a lost phone or a changed `BETTER_AUTH_SECRET` (works in production; see [MFA recovery](../docs/architecture/api-auth-and-social.md#auth-and-permissions)).

## Architecture (dependencies point down only)

- **`src/domain`**: types, Zod schemas, typed errors, pure domain logic, and **storage interfaces** (`stores.ts`). Zero I/O.
- **`src/parser`**: pure, profile-driven PDF parser tested against fixtures (XY-cut layout, listings state machine, unruled tables, dates, legend, county zones).
- **`src/services`**: orchestration (`pipeline.ts`, `import-booklet.ts`, `hunt-search.ts`, `verify.ts`, `export.ts`, and domain services). Calls store interfaces only.
- **`src/infra`**: adapters — `pdf/` (`pdfjs`, `pdf-lib`), `llm/` (Gemini with rotation + exhaustion TTL), `db/` (`createStores` + SQLite implementations under `db/sqlite/`), `data/`, `harvest/`, `data-checks/`, `auth/`.
- **`src/http`**: Hono sub-apps, `zValidator` + `rejectInvalid`, unified error handler. `src/app.ts` injects deps; `src/bootstrap.ts` wires stores, shared `dataSourceDeps`, and idempotent start-up seeding (`public-lands.json`, hunts, booklet excerpts, land links, zone maps, `syncSeedLoads`, counties/ecoregions, hog/Corps rule hunts, land changes, harvest history).
- **`src/config/profiles/georgia.ts`**: Georgia vocabulary, table specs, regexes, `animalGroups`, `recommendAnimals`, and `quickFilters`. New states add profiles, not parser forks.

## Durable rules

- **Parser first, LLM only for gaps:**
  - Rotate Gemini models (`GEMINI_MODELS`, fallback `GEMINI_MODEL`). `infra/llm/gemini.ts` applies a `120s` request timeout (`AbortSignal.timeout`) and TTL exhaustion (`exhaustedUntil`, 24h default or `RetryInfo`) rather than permanent process-lifetime exhaustion; short-429 loops rotate cleanly. Never retry daily-quota 429s; use flash-lite in dev.
  - LLM gap filling is additive: parser rows stay, and only new `(area, animal, weapon, first_date)` identities are added.
- **Verification gates the DB:** only booklets passing `services/verify.ts` import (`verify-booklets`, `extract`, and HTTP `POST /api/admin/imports`, unless staff explicitly pass `force`). Never hand-edit outputs; diff parser output across all four booklet years after every parser change. Missing dates notice as `"Dates Not Published"`; typos go to LLM.
- **One row per animal and per date range:** deer-only tags stay on deer rows; `"State Season"` expands statewide/zone dates; Archery-only area deer hunts without printed weapons default to **Archery** (never overriding printed weapons), and state-season deer listings there become one Archery span per zone (`resolveStateSeasons`). Where the area's notes say so plainly (profile `archeryAllText`: "No firearms hunting allowed", "Archery only for all species"; five areas, pinned by `test/config/archery-all.test.ts`), every animal that prints no weapon is Archery, except those its line excepts ("…, except small game"). A hunt printing a firearm (`firearmWeapons`) never carries the "Archery Only Area" tag (Clayhole Swamp's firearms deer hunts lie outside its archery-only part).
- **Database portability & SQLite rules:**
  - Services use async `stores.ts` interfaces only; dialect SQL (PRAGMAs, R\*Tree, `group_concat`, `json_extract`) stays strictly inside `src/infra/db/sqlite/`. Dates are ISO `YYYY-MM-DD` text. `PRAGMA temp_store = MEMORY` runs on open and `PRAGMA optimize` on close.
  - Commit migrations in `drizzle/sqlite/` and **never edit an applied migration** (next free migration number after `0042_antlers.sql` is `0043`).
  - Migrations run with `foreign_keys = OFF` (so a Drizzle Kit table rebuild doesn't cascade its `DROP` into child tables) and `PRAGMA foreign_key_check` must then find no reference a migration broke, or opening fails (checked only when migrations were applied; rows broken before don't count). A rebuild still drops the table's triggers (recreate the R\*Tree triggers of `0001_spatial_rtree.sql` if `public_land_geometries` is rebuilt).
  - Journal `when` values must strictly increase (`test/infra/db/migrations.test.ts`): after rebasing onto a `main` that gained a migration, delete the branch's migration and generate it again. Schema changes are expand/contract: the previous release must keep working on the new schema (no `RENAME COLUMN`/`RENAME TABLE`; add nullable or defaulted columns; drop in a later release).
  - Start-up seeding must stay idempotent (`test/bootstrap.test.ts`: a second start changes nothing), which is what makes a rollback safe. `REQUIRE_EXISTING_DB=true` (production) refuses a missing database file instead of creating one.
  - Backups (`Stores.backup(reason)`) copy via SQLite's online backup API before every import or lookup merge into git-ignored `data/backups/`.
  - CSV exports sanitize formulas via `csvSafe` (leading `'` on `= + - @`, tab, CR, also after leading whitespace or control characters).
- **Re-import rule (`importSeasonTx` in `hunt-store.ts`):** hunt ids stay stable across re-imports within a DB.
  - Matches earlier booklet rows on same type, name, animal, and overlapping weapon/dates (with `"Not Specified"` → named weapon, an archery-only area's Archery record → a `"Small Game Weapons"` row, and archery-only state-season exceptions); updates best match (`version` bumps only on change), replaces county/spec links, and absorbs leftover matches via `absorbHunts` (moving marks, invites and trip plans before deletion).
  - Staff rows (`origin = 'manual'`) are never overwritten by imports (`pending_import_json` surfaces changes for staff accept/dismiss); `imported_json` stays the original booklet version; rule-made hunts (`hog-rule`, `corps-rule`) are excluded from import matching and seed export.
- **Hono RPC contract:** `src/http/rpc.ts` exports `ApiRoutes` and DTOs consumed type-only by `../Web/`. Keep route chains intact and return `c.json(typedValue)`; run root `npm run check` after route/DTO edits. Search endpoints return JSON; exports support `POST /api/hunts/export` so coordinates never enter URLs.
- **Security, CSP & Web serving:**
  - `/api/admin/*` runs `requireStaff` (12h session + per-session TOTP MFA + explicit `allow()` permission check before validators) and sets `Cache-Control: no-store`. Check permissions, never role names.
  - Never add a setting that skips staff MFA (local sign-in uses `user:dev-admin` + `user:totp`). `BETTER_AUTH_SECRET` also encrypts stored TOTP keys: change it only by adding `BETTER_AUTH_SECRETS`, or reset accounts with `user:reset-mfa`.
  - `GET /health` runs a query (`Stores.health()`), answers `503` without detail when the database doesn't, and reports `APP_VERSION` ("dev" when unset) and the newest applied migration.
  - Public rate/body limits: `PUBLIC_MAX_BODY_BYTES` (64 KB), `PUBLIC_TIMEOUT_MS` (30 s), `MAX_FILTER_VALUES` (500), `PUBLIC_REQUESTS_PER_MINUTE` (300), `EXPORTS_PER_MINUTE` (10), keying on `clientAddress()` (`TRUSTED_PROXIES` right-most hop).
  - API responses emit `default-src 'none'; frame-ancestors 'none'`. HTML pages via `http/web.ts` (`WEB_DIST`) emit `documentCsp` (`index.html` script hashes + `MAP_HOSTS` + `AVATAR_HOSTS` + `manifest-src 'self'`) and set `Cache-Control: no-cache` on `/`, `/index.html`, `/sw.js`, `/registerSW.js`, `/manifest.webmanifest`, and SPA fallback HTML. Unknown `/api/*` paths return JSON 404.
- **Toolchain, Config & Secrets:**
  - TS ~6.0, ESLint `strictTypeChecked` (no `!`, use `String(n)` in templates), blank env value = unset, `DATA_CHECKS=on` only in prod, `GEMINI_API_KEY` optional for serving (required without `--no-llm` for extraction). Never read/commit `.env`, `data/*.pdf`, `data/*.db*`, `data/*-output*`, or `data/source-archive/`.
  - Edit regexes/backslashes only with Edit/Write tools, never bash heredocs or `sed`.
- **Hunters' names from the Deer Registry are never stored, logged, previewed or archived:** only county, score, typical or not, method and year leave `parseRegistryHtml` (`test/services/antler-sources.test.ts` checks every place).
