# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working in `API/`.

## What this is

A TypeScript REST API (Node 24, Hono, Zod 4) that extracts hunting seasons from state regulations booklet PDFs (Georgia DNR), verifies results, stores them in SQLite (Drizzle ORM, WAL), and serves search APIs. Early extraction log: [`../docs/history/2026-12-01-extraction.md`](../docs/history/2026-12-01-extraction.md) (historical; this file, `src/http/rpc.ts`, and `../docs/architecture/` are current).

**Repo layout:** `API/` is the backend workspace; the React front end lives in sibling `../Web/` and consumes only the HTTP API. Run all commands below from `API/`.

## Detailed architecture references

Encyclopedic feature specs live in `../docs/architecture/`:

- **[Search, Spatial Lookup & Ranking](../docs/architecture/api-search-and-ranking.md):** R\*Tree + compiled distance engine (`lib/geo.ts`) spatial search & geometry caching, search API semantics (a strict contract with `Web/`), Quick filters, `-recommended` score, calendar spans, month grid and month rail counts, SQLite search indexes (`0037`), the server cache, and harvest history (`hunt_harvest_history`).
- **[Data Sources & DNR Datasets](../docs/architecture/api-data-sources.md):** `stage → preview → apply` framework, seed rule (`syncSeedLoads`), source archive, place aliases, daily checks & SSRF IP validation, Deer rut, CWD notices, WMA harvest stats, Bear & Turkey harvest, WMA amenities, Acorn survey / EPA ecoregions, and trophy antlers / the Deer Registry (scores in eighths, estimates, staff scores and clashes).
- **[Auth, Permissions, Accounts & Social](../docs/architecture/api-auth-and-social.md):** Better Auth RBAC (`allow`), per-session TOTP MFA (`session.mfa_verified_at`), booklet upload verification (`422` + `force` + audit), `AuditActor`, persistent rate limits (`limit_hits`), Hunt marks & `DayRange` clamping, saved searches (`saved_searches`, `SavedSearchSchema` refuses `near`), Friends, and Hunt invites.
- **[Trips](../docs/architecture/trips.md):** `domain/trips.ts` rules (`visibleTrip`, `canChangeItem`, `handOver`), the five trip tables (`0040_trips`), `rev` and 409 `STALE`, `/api/trips` routes, `placeOf` for pins, and account deletion leaving every trip first. A trip's hunt carries `location_type`; a change answering 200 or 409 `STALE` is typed `ChangeResponse` so the Web's RPC client keeps the trip type. `@ga-hunts/api/trips` exports the pure rules (limits, `tripName`) to the Web.
- **[Domain Features](../docs/architecture/api-domain-features.md):** booklet-to-land links, `public-lands.json`, single-land DTOs, DNR/FWS/DoD/PAD-US/USACE land outlines & `WeakMap` ETag/304 cache, Feral hogs (`hog-rule`), Corps lakes & hunting areas (`corps-rule`, `geopdf`/`fit`/`layer`), New/Expanded detection, Booklet excerpts, and Zone maps.

## Commands

- `npm run dev`: start API (`tsx watch`) on `PORT` (default 3000; worktree root scripts set slot ports via `scripts/with-ports.mjs` and watch `GA_PARENT_PID`).
- `npm run check`: typecheck + lint + unit/HTTP tests. **Run before calling work done.**
- `npm test -- test/infra/db/hunt-search.test.ts`: single test file (always runs via `scripts/vitest.mjs` for Windows drive-letter casing; never call `vitest` directly). Tests time out at 15 s (`vitest.config.ts`: signed-in set-up runs scrypt). A test sign-in refused the right password prints `credentialReport` (`test/helpers/auth.ts`): never add a retry there.
- **Everything else** (importing booklets and DNR data, seeds, migrations, backups, staff accounts): [`../docs/architecture/api-commands.md`](../docs/architecture/api-commands.md). Read it before running or adding one; a new command is listed there.

## Architecture (dependencies point down only)

- **`src/domain`**: types, Zod schemas, typed errors, pure domain logic, and **storage interfaces** (`stores.ts`). Zero I/O.
- **`src/parser`**: pure, profile-driven PDF parser tested against fixtures (XY-cut layout, listings state machine, unruled tables, dates, legend, county zones).
- **`src/services`**: orchestration (`pipeline.ts`, `import-booklet.ts`, `hunt-search.ts`, `verify.ts`, `export.ts`, and domain services). Calls store interfaces only.
- **`src/infra`**: adapters — `pdf/` (`pdfjs`, `pdf-lib`), `llm/` (Gemini with rotation + exhaustion TTL), `db/` (`createStores` + SQLite implementations under `db/sqlite/`), `data/`, `harvest/`, `data-checks/`, `auth/`, `workers/` (threads for CPU-heavy work).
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
  - Commit migrations in `drizzle/sqlite/` and **never edit an applied migration** (a new one takes the number after the last file there).
  - Migrations run with `foreign_keys = OFF` (so a Drizzle Kit table rebuild doesn't cascade its `DROP` into child tables) and `PRAGMA foreign_key_check` must then find no reference a migration broke, or opening fails (checked only when migrations were applied; rows broken before don't count). A rebuild still drops the table's triggers (recreate the R\*Tree triggers of `0001_spatial_rtree.sql` if `public_land_geometries` is rebuilt, and the three `data_version_<table>_*` triggers of any public table; see the next rule).
  - **A new table goes in `PUBLIC_TABLES` or `PRIVATE_TABLES`** (`infra/db/sqlite/data-version.ts`), and a public one gets its three triggers in the same migration (copy the form in `0043_data_version.sql`). They change the token that clears the server cache and that browsers will compare. `test/infra/db/data-version.test.ts` fails when a table or trigger is missing.
  - Journal `when` values must strictly increase (`test/infra/db/migrations.test.ts`): after rebasing onto a `main` that gained a migration, delete the branch's migration and generate it again. Schema changes are expand/contract: the previous release must keep working on the new schema (no `RENAME COLUMN`/`RENAME TABLE`; add nullable or defaulted columns; drop in a later release).
  - Start-up seeding must stay idempotent (`test/bootstrap.test.ts`: a second start changes nothing), which is what makes a rollback safe. `REQUIRE_EXISTING_DB=true` (production) refuses a missing database file instead of creating one.
  - `PRAGMA user_version` is taken: in production the app writes the time there every hour (`services/heartbeat.ts`), and the weekly restore test (`deploy/restore-test.sh`) reads it from the copy in S3.
  - Backups (`Stores.backup(reason)`) copy via SQLite's online backup API before every import or lookup merge into git-ignored `data/backups/`.
  - CSV exports sanitize formulas via `csvSafe` (leading `'` on `= + - @`, tab, CR, also after leading whitespace or control characters).
- **Re-import rule (`importSeasonTx` in `hunt-store.ts`):** hunt ids stay stable across re-imports within a DB.
  - Matches earlier booklet rows on same type, name, animal, and overlapping weapon/dates (with `"Not Specified"` → named weapon, an archery-only area's Archery record → a `"Small Game Weapons"` row, and archery-only state-season exceptions); updates best match (`version` bumps only on change), replaces county/spec links, and absorbs leftover matches via `absorbHunts` (moving marks, invites and trip plans before deletion).
  - Staff rows (`origin = 'manual'`) are never overwritten by imports (`pending_import_json` surfaces changes for staff accept/dismiss); `imported_json` stays the original booklet version; rule-made hunts (`hog-rule`, `corps-rule`) are excluded from import matching and seed export.
- **Hono RPC contract:** `src/http/rpc.ts` exports `ApiRoutes` and DTOs consumed type-only by `../Web/`. Keep route chains intact and return `c.json(typedValue)` or `cachedJson(…)`, typed the same; run root `npm run check` after route/DTO edits. Search endpoints return JSON; exports are `POST /api/hunts/export` only, so coordinates never enter URLs.
- **CPU-heavy work runs in a worker thread, never in a request handler:** everything else the server answers waits behind it. Hunt downloads go through `AppDeps.huntExporter` (`infra/workers/export-pool.ts`: `EXPORT_WORKERS` threads, a queue of 4, 2 per address, then 429; [Exports](../docs/architecture/api-search-and-ranking.md#exports)). The one exception is compressing an answer of up to 256 K characters (5 ms at most; `http/encoded-json.ts` says why). A job is plain data (no functions), and its worker file must load both from `dist/` and, through tsx, from `src/`. Staff imports still break this rule until [their plan](../docs/plans/2026-12-staff-background-jobs.md) is built.
- **Public answers go through the server cache** (`cachedJson`, `http/response-cache.ts`; [Server cache](../docs/architecture/api-search-and-ranking.md#server-cache)): everything an answer depends on is in its key, and an answer that depends on a location or on who asks gets `null` instead of an entry. Never put a place, a user or a mark in a key. The rules are pinned by `test/http/cached-answers.test.ts`. The site's own files are compressed at build time (`scripts/precompress.mjs`) and sent by `http/web.ts`.
- **Security, CSP & Web serving:**
  - `/api/admin/*` runs `requireStaff` (12h session + per-session TOTP MFA + explicit `allow()` permission check before validators) and sets `Cache-Control: no-store`. Check permissions, never role names.
  - Never add a setting that skips staff MFA (local sign-in uses `user:dev-admin` + `user:totp`). `BETTER_AUTH_SECRET` also encrypts stored TOTP keys: change it only by adding `BETTER_AUTH_SECRETS`, or reset accounts with `user:reset-mfa`.
  - `GET /health` runs a query (`Stores.health()`), answers `503` without detail when the database doesn't, and reports `APP_VERSION` ("dev" when unset) and the newest applied migration.
  - Public rate/body limits: `PUBLIC_MAX_BODY_BYTES` (64 KB), `PUBLIC_TIMEOUT_MS` (30 s), `MAX_FILTER_VALUES` (500), `PUBLIC_REQUESTS_PER_MINUTE` (300), `EXPORTS_PER_MINUTE` (10), keying on `clientAddress()` (`TRUSTED_PROXIES` right-most hop).
  - API responses emit `default-src 'none'; frame-ancestors 'none'`. HTML pages via `http/web.ts` (`WEB_DIST`) emit `documentCsp` (`index.html` script hashes + `MAP_HOSTS` + `AVATAR_HOSTS` + `manifest-src 'self'`) and set `Cache-Control: no-cache` on `/`, `/index.html`, `/sw.js`, `/registerSW.js`, `/manifest.webmanifest`, and SPA fallback HTML. Unknown `/api/*` paths return JSON 404.
  - Public pages live under `/hunt/<profile.webName>`; `domain/addresses.ts` (shared with the Web) builds and reads those addresses. `web.ts` redirects `/` (302), and `/harvest`, `/area/:id` and an area's missing or outdated name (301, `no-cache` so a name changed back can't loop). `Web/src/app/router.tsx` holds the same redirects for the installed app: change both together.
- **Toolchain, Config & Secrets:**
  - TS ~6.0, ESLint `strictTypeChecked` (no `!`, use `String(n)` in templates), blank env value = unset, `DATA_CHECKS=on` only in prod, `GEMINI_API_KEY` optional for serving (required without `--no-llm` for extraction). Never read/commit `.env`, `data/*.pdf`, `data/*.db*`, `data/*-output*`, or `data/source-archive/`.
  - Edit regexes/backslashes only with Edit/Write tools, never bash heredocs or `sed`.
- **Hunters' names from the Deer Registry are never stored, logged, previewed or archived:** only county, score, typical or not, method and year leave `parseRegistryHtml` (`test/services/antler-sources.test.ts` checks every place).
