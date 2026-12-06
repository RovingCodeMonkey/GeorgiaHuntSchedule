# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A TypeScript REST API (Node 24, Hono, Zod 4) that extracts every hunting season from a state regulations booklet PDF (Georgia DNR today), verifies the result, stores it in SQLite (Drizzle ORM, WAL), and serves search APIs. The early decisions log is `../docs/history/2026-12-01-extraction.md` (historical; this file and `src/http/rpc.ts` are current).

**Repo layout:** this is the `API/` folder. The front end lives in the sibling `../Web/` folder and consumes only the HTTP API. One git repository at the root covers both. Run every command below from `API/`.

## Commands

- `npm run dev`: start the API (tsx watch, default port 3000).
- `npm run check`: typecheck + lint + tests. **Run it before calling work done.**
- `npm test -- test/infra/db/hunt-search.test.ts`: run a single test file (`npm run test:watch` to re-run on change). `typecheck`, `lint` and `format` run one step each.
  - Tests go through `scripts/vitest.mjs`, which works around a Windows drive-letter casing bug. Don't call vitest directly.
- `npm run verify-booklets -- [--only=2025] [--no-llm] [--verbose]`: the build/test cycle.
  - Extracts every `data/*.pdf` and verifies it against the PDF.
  - Writes `data/<name>-output.xlsx` and `-output-report.md`.
  - **Imports only verified seasons** into the DB.
- `npm run db:seed`: loads committed hunt years (`seed/hunts-YYYY.json`) that the database lacks. The server does this at start-up too.
  - `npm run db:seed -- --export [--season=2026]`: writes the database's years (and the rut map in use) back to `seed/`. Run it after importing a new booklet and commit the file.
  - The full yearly import procedure is in the root `README.md`.
- Other commands:
  - `npm run extract -- <pdf>`: one-off import that also writes a file.
  - `npm run import-locations [csv]`: loads the public_lands table.
  - `npm run import-geometries -- <file.geojson>`: loads area polygons (under the file's name, as a staff upload would: they replace the published outline).
  - `npm run import-land-shapes [-- --no-save]`: fetches published land outlines (Georgia DNR, then USGS PAD-US; a few slow requests), stores them, prints what matched how, the lands left without one and the locations-file points outside their outline, and writes `seed/land-shapes.geojson` (commit it). See "Land outlines".
  - `npm run db:generate`: creates a migration after a schema change.
  - `npm run db:migrate`: applies migrations. They also run automatically when the DB is opened.
  - `npm run dump-text`: writes page fixtures.
  - `npm run plan -- <pdf> [--triage=heuristic|llm|auto]`: prints the page triage and the pages chosen for extraction.
  - `npm run user:invite -- --email <e> --name <n> [--role admin]`: invites a user and prints the single-use link (how the first admin gets in).
  - `npm run db:backup [-- --to <file.db>]`: online copy of the database (safe with WAL) into `BACKUP_DIR`, pruned to `BACKUP_KEEP`.
  - `npm run extract-zones -- <pdf> [--page N] [--force]`: stores a year's zone maps in the database (after a backup, replacing that year's) and writes them as seed files.
    - Deer zones come from the colour map: county fills and legend from the pdf.js operator list (`infra/pdf/page-shapes.ts` + `parser/zone-map.ts`), written to `seed/deer-zones-YYYY.json`.
    - Bear zones come from the county lists (`parser/county-zones.ts`), written to `seed/bear-zones-YYYY.json`. "… and all counties north" is a flood fill over county borders from the northernmost county that never crosses a listed one (`domain/county-graph.ts`). Names and colours are in the profile.
    - Tables: `zone_maps` (one per hunt year and layer), `zone_map_zones`, `zone_map_counties`. Counties go through the `counties` lookup, matched case-insensitively, so staff county merges move them and a county in a zone can't be deleted. Port: `ZoneMapStore` (`stores.zoneMaps`).
    - Start-up loads each committed zone map (`seed/<layer>-YYYY.json`) the database lacks (`seedMissingZoneMaps`); a stored one is left alone. `db:seed -- --export` writes them back with the hunt years.
    - `GET /api/statewide/zones?season=` serves the stored zones with the county outlines (`seed/ga-counties.geojson`, still a file: static geometry read once), plus the statewide hunt names whose hunts list counties (`HuntStore.countyLists`). ETag-revalidated, not cached for a time.
  - `npm run import-turkey -- --spring=2025 [--spring=2026] [--json] [--no-save]`: fetches springs of DNR's Game Check turkey figures (county layer, WMA layer, that summer's brood survey; three slow requests a spring) and stages then applies each as a load of the `turkey` source (hunt year = spring − 1; a preview with errors, such as a spring still running, isn't applied), prints the preview, and writes `seed/turkey-spring-YYYY.json` (commit them). See "Harvest around an area" and "Data sources".
  - `npm run import-wma-info [-- --json] [--no-save]`: fetches DNR's property layer (one slow request) and stages then applies it as a load of the `wma-info` source, prints the preview (lands changing, names matched to no public land), and writes `seed/wma-info.json` (commit it). See "DNR property info".
  - The acorn survey has no command: transcribe DNR's September PDF into `seed/mast-ga.json` (see "Acorn survey"); start-up loads it.
  - `npm run data:check [-- --source=cwd] [--force]`: runs the daily check for new data now (see "Data sources"); stages what changed, applies nothing. `--force` checks sources that aren't due.
  - `npm run import-harvest -- --year=2024 [--year=2025] [--json] [--no-save]`: fetches seasons' harvest statistics from the DNR ArcGIS layer (oldest first, whatever the order given) and stages then applies each as a data load (see "Data sources"; a preview with errors isn't applied), prints the preview's facts, warnings and loose or missing names, and writes the raw rows to `seed/harvest-YYYY.json` (commit them; `--no-save` skips that).

## Architecture (dependencies point down only)

- **`src/domain`**: types, Zod schemas, typed errors, and the **storage interfaces** (`stores.ts`). No I/O.
- **`src/parser`**: the deterministic PDF text parser. It is pure, profile-driven and unit-tested against fixtures:
  - XY-cut layout;
  - listings state machine;
  - unruled-table engine;
  - dates, legend, county zones.
- **`src/services`**: orchestration. Main pieces:
  - `pipeline.ts`: triage → parse → LLM gap fill → state seasons → normalise;
  - `import-booklet.ts`: extract, then persist;
  - `hunt-search.ts`, `verify.ts`, `export.ts`.
- **`src/infra`**: adapters.
  - `pdf/`: pdfjs and pdf-lib.
  - `llm/`: Gemini with model rotation.
  - `db/`: storage. `db/index.ts` `createStores(DATABASE_URL)` picks the dialect; SQLite lives in `db/sqlite/`.
- **`src/http`**: Hono sub-apps, `zValidator` + `rejectInvalid`, and one error handler.
  - `src/app.ts` builds the app from injected deps.
  - `src/bootstrap.ts` opens the stores, seeds public lands, then loads missing seeded hunt years (`services/seed.ts` through the `SeedFiles` port in `domain/seed.ts`; the files are read by `infra/data/seed-files.ts`), zone maps, the data sources' seed files (`syncSeedLoads`, see "Data sources") and the other seeded figures.
- **`src/config/profiles/georgia.ts`**: all Georgia-specific vocabulary, table specs and regexes. A new state means a new profile, not parser edits.

## Durable rules

- **Parser first, LLM only for gaps.**
  - Gemini free tier allows about 20 requests/day/model. Rotate 3.8 → 3.6 → 3.1-flash-lite; use flash-lite while testing (`GEMINI_MODELS=…`; the older single `GEMINI_MODEL` is still read when `GEMINI_MODELS` is unset).
  - Never retry a daily-quota 429.
  - LLM gap filling is **additive**: parser rows are kept, and only LLM rows with a new (area, animal, weapon, first date) identity are added.
- **Verification gates the DB.** Only booklets that pass every check in `services/verify.ts` are imported.
  - If an output is wrong, fix the parser and re-run. Don't hand-edit outputs.
  - Diff parser output across all four booklets after every parser change; fixes for one year have broken others.
- **Booklet defects are notices, not gaps.**
  - Missing dates become rows tagged "Dates Not Published" plus a report warning.
  - Typos go to the LLM.
- **One row per animal and per date range.**
  - Deer-only tags stay on deer rows.
  - "State Season" rows copy statewide dates: deer zones come from the locations data, bear zones from the booklet's county lists.
- **Database portability.**
  - Services use only the interfaces in `src/domain/stores.ts`, and interfaces stay async.
  - Dialect-specific SQL is allowed only inside `src/infra/db/sqlite`: PRAGMAs, the R*Tree query, `group_concat`.
  - Dates are ISO `YYYY-MM-DD` text.
  - Commit migrations in `drizzle/sqlite` and never edit an applied one.
  - **Backups:** `Stores.backup(reason)` writes a copy through SQLite's backup API (`infra/db/sqlite/backup.ts`). It runs automatically before every import (`persistExtraction`) and lookup merge. Copies hold account data: never commit them (`data/backups/` is ignored).
  - **CSV exports** pass every cell through `csvSafe` (a leading `'` on text starting with `= + - @`, tab or CR), because staff-edited text reaches public exports.
- **Re-import rule (`importSeasonTx` in `hunt-store.ts`). Hunt ids are stable:** an import updates matched rows in place and never deletes and re-inserts them. Ids are stable within a database; a fresh seed load numbers rows itself.
  - A new record matches booklet rows from _earlier_ imports with the same location type, location name, animal and weapon type, whose dates overlap (inclusive) or that are both undated in the same season.
  - Each record **updates** its closest match (`assignMatches`): same dates and details first, then the most overlapping days, then the lowest id. Every record takes its own row before any is merged away, so overlapping hunts of one booklet keep their ids.
    - `version` moves only when a value changed, so an open staff edit form gets a 409.
    - County and specification links are replaced (`writeLinks`, as staff edits do).
  - Matches no record takes are **absorbed** into the updated row and deleted (`rowsReplaced`). `absorbHunts` must move every user-data table keyed by hunt id before deleting (today `moveMarks` and `moveInvites`).
  - A record that matches nothing is inserted. A range now printed as two keeps its id on the first record; the second is new.
  - Rows from the same import never match each other. Everything else is kept (merge).
  - Counters on `imports`: `rows_updated`, `rows_inserted`, `rows_replaced` (merged away). `ImportSummary.rowsKept` counts records a staff row covered.
  - **Staff rows (`origin='manual'`) are never changed by an import.** A record that matches one (by its current values, by the booklet values it was edited from in `imported_json`, or by its pending version) is not stored, and matched booklet rows are absorbed into the staff row.
    - The record waits on the staff row as **pending import data** (`pending_import_json`, `pending_import_id`; the latest import's only) and the import gets a warning.
    - Nothing waits when the record equals the row's values, what it was edited from, or the version staff dismissed (`pending_dismissed_json`); an older waiting version is then dropped too.
    - Staff decide on the edit page: **accept** (`POST /api/admin/hunts/:id/pending/accept`, `hunt:revert`) makes the row that import's booklet row again (`version` +1, `imported_json` cleared); **dismiss** (`…/pending/dismiss`, `hunt:update`) keeps the values and remembers that version. Both take the `version` read and are audited (`hunt.accept-import`, `hunt.dismiss-import`); nothing waiting is a 409.
    - Staff edits keep pending data; revert clears it. Imports no longer overwrite `imported_json`: it stays "the booklet version this row was edited from", which revert restores.
  - Seed exports mark staff rows with `"origin":"manual"`, so they stay protected when replayed. Pending data isn't exported.
- **Spatial search:**
  - Every public-land location is a row in `public_land_geometries`: the locations-file point (source `csv`), the published outline (`seed`, see "Land outlines"), or polygons staff uploaded (named after the file).
  - The R*Tree, synced by triggers, picks candidates; Turf computes exact distance (0 inside a polygon; nearest of a land's shapes).
  - **Official outlines win over the locations file.** The CSV is the owner's hand-collected list: each point is a rough access point, not the land. A land with polygons (published or staff's) is measured to its polygons only (`landHits` skips its `csv` row), and its map pin (`points()`) is a point inside the largest polygon (`interiorPoint` in `lib/geo.ts`, cached by geometry row ids). The CSV point is used only for lands without polygons, and for the area page's Directions (`PublicLandDto.access`) when it lies within `ACCESS_MILES` (1 km) of the outline.
  - SpatiaLite and H3 were considered and rejected.
- **One public land** (the Web's area page): `GET /api/public-lands/:id` returns `PublicLandDto` (name, type, counties, zones, `point` or null, `outline` polygons; plus `rut`, `notices`, `nearbyHarvest` and `dnrInfo`, see their sections), built by `areaLand` (`services/public-lands.ts`). `point` is the map pin (inside the outline when there is one); `access` is the locations-file point when the land has no outline or the point lies within 1 km of it (Directions use it), else null; `outline` holds the polygons shown (the published outline or staff's shapes); `outlineSource` (`LandOutlineDto`: `source`, `source_label`, `basis`, `parent`) credits a published one, null otherwise. The `:id` schema (`IdParamSchema`) lives in `domain/api.ts`, shared by public and staff routes. Unknown id: 404; non-numeric: 400. ETag-revalidated with `Cache-Control: no-cache`. Declared after `/near` so that path isn't read as an id.
- **Search API semantics are a contract with the front end. Don't change them silently:**
  - multi-value filters use repeated keys, never commas (location names contain commas);
  - specifications are ALL-match; other lists are ANY-match;
  - dates use the overlap rule;
  - location names match exactly;
  - `public_land` (ids from `filterOptions.publicLands`) matches every hunt linked to that land, including sub-areas listed under other names. The map's "Show these hunts" uses it;
  - `county` (names) matches hunts that list one of those counties in `hunt_counties`; hunts listing none never match. The Statewide map's county-list layers use it;
  - `scope` = `public` | `statewide` splits the public search into two sides (`STATEWIDE_LOCATION_TYPES` in `domain/vocabulary.ts`; every other type is public land). It is ANDed with `location_type`; absent = every hunt (staff pages). `GET /api/hunts/filters?scope=` gives each side's options;
  - `marked` (`interested` | `going` | `both`; public search, locations, names, calendar and export only) keeps the
    signed-in user's marked hunts. The user always comes from the session, never the request; without one it is a 401
    (also with sign-in off). Such responses are `Cache-Control: private, no-store`. Absent = every hunt.
  - `rut_stage` (`pre` | `chasing` | `peak` | `post` | `second`; public search, locations, names, calendar and export) returns **only Deer hunts** (ANDed with any Animal filter, so `animal=Bear&rut_stage=peak` is empty) at a public land with a county in one of those stages on some day the hunt is open **and** inside `start_date`/`end_date` (open-ended when absent; the calendar ignores the search's dates, so there it is the whole hunt). Undated hunts never match. `scope=statewide` with `rut_stage` is a 400. `rutWhere` (`hunt-query.ts`) tests the dated Deer hunts at a land in TS with `rutStages` and passes the matching ids as one JSON list (`IN (SELECT value FROM json_each(?))`), so SQLite parses it once per query.
  - `lat`/`lon` go together.
    - **With `radius_miles`**, hunts with no public land, or with land outside the radius, are dropped.
    - **Without a radius**, every hunt is kept; the distance sort puts unmeasured hunts (statewide/zone) last. The Web's "Any distance" sends no radius.
  - every sort ends with id as a tie-break.
- **The Web app is typed against this API (Hono RPC).**
  - `src/http/rpc.ts` exports `ApiRoutes` and the response DTOs. It is the API's public type surface, imported by `../Web` type-only.
  - Keep routes chained (`new Hono().get(...).post(...)`, `src/http/api.ts`) and return `c.json(typedValue)`, or the client loses its types.
  - After changing a route or DTO, run `npm run check` at the repo root: a Web typecheck failure is a contract break.
  - Search endpoints always return JSON. Files come from `GET` or `POST /api/hunts/export` (the POST takes the search body plus `format`; the Web uses it, so a search point never lands in a URL, browser history or access log).
- **Public endpoints** (mounted in `src/http/api.ts`; each route file's header comment has the details):
  - `GET /health` (outside `/api`, in `src/app.ts`).
  - `GET /api/auth-config` (sign-in options) and `GET /api/me` (that plus the signed-in user; the Web's one source of who is signed in).
  - `GET /api/hunts` and `POST /api/hunts/search` (the Web uses the POST: location names contain commas); `GET /api/hunts/locations` and `POST /api/hunts/locations/search` (map points, GeoJSON; the Web uses the POST); `POST /api/hunts/names/search` (hunt counts per location name, for the zone map); `POST /api/hunts/calendar/search` (openings and closings per day, for the season calendar); `GET /api/hunts/export` and `POST /api/hunts/export` (CSV/Excel; the Web uses the POST); `GET /api/hunts/filters` (options per season and `scope`).
    - **Season calendar:** `POST /api/hunts/calendar/search` takes the search body plus `from`/`to` (inclusive, at most `MAX_CALENDAR_DAYS` = 42; the search's own dates, sort and paging are ignored) and returns `{ events, undated, next_open }`. Events group matching hunts that open (start date) or close (end date) in the window by day, kind, animal and weapon: `areas` counts distinct location names, `names` lists them when there are `CALENDAR_NAMED_AREAS` (5) or fewer, else null. Order: date, openings first, most areas. `HuntStore.calendarEvents` groups in SQL down to location names and folds them in TS (`infra/db/sqlite/hunt-query.ts`).
  - `GET /api/public-lands/near` (lands within a radius, closest first) and `GET /api/public-lands/:id` (one land, for the area page; see "One public land").
  - `GET /api/statewide/zones?season=` (the county map), `GET /api/rut` (see "Deer rut"), `GET /api/county-notices` (see "County notices"), `GET /api/county-harvest` (see "Harvest around an area") and `GET /api/harvest-stats` (see "Harvest statistics").
  - The signed-in user's own data (see "Account data"): `GET /api/me/marks`, `PUT`/`DELETE /api/me/marks/:huntId`,
    `PUT /api/me/settings`, `GET`/`PUT /api/me/profile`; friends under `/api/me/friends` (see "Friends"); hunt invites under `/api/me/invites` (see "Hunt invites").
  - Staff endpoints are under `/api/admin` (see "Auth and permissions"); `/api/auth/*` is Better Auth's own.
- **Auth and permissions** (Better Auth, `src/infra/auth`; mounted at `/api/auth/*`):
  - Off unless `BETTER_AUTH_SECRET` is set. Then every staff endpoint returns 404, which is the default.
  - **Staff endpoints live under `/api/admin`** (`src/http/routes/admin/`). The router uses `requireStaff` (signed in, admin-area access, MFA by an authenticator app (TOTP) only, sign-in under 12 hours old). Only TOTP makes Better Auth ask a password sign-in for a second step, so passkeys were removed (migration `0013`). Other users never need MFA.
    - **MFA is per session, not per account.** Google and Microsoft sign-ins skip Better Auth's code step, so a staff member with an app could otherwise reach the admin area without it. `session.mfa_verified_at` (Better Auth `additionalFields`, migration `0015`) is set when the session is created by the code step (`/two-factor/verify-*`) or by a password sign-in Better Auth let through (a trusted device), and when a signed-in user enters a code (the `hooks.after` step-up). `requireStaff` and `hooks.before` on admin paths refuse a session without it: 403 `MFA_STEP_UP`. `MeUser.mfaVerified` tells the Web. Step-up codes are limited to `MFA_STEP_UP_LIMIT` (10 an hour per user, in `limit_hits`; 429 `TOO_MANY_CODES`), on top of Better Auth's 5 a minute. **Every route then starts with `allow({ resource: ['action'] })`, before any validator.**
    - `test/http/admin-routes.test.ts` walks every admin route (404 with auth off, 401, 403, MFA_REQUIRED); `admin-permissions.test.ts` proves each route names its own permission. A new route is covered automatically.
    - `requirePermission` (both in one) is for a lone staff endpoint outside the router. `requireSession` is for a user's own account features.
  - **Staff writes go through store methods that take an `AuditActor` and write the audit entry in the same transaction.** Hunts and public lands carry a `version`; edits send the version they read, and a stale one is a 409 `CONFLICT`.
  - Editable lookup lists are animal, weapon, county and zone. Specification tags are a fixed vocabulary in code and are not editable.
  - Uploaded shapes are validated by `src/domain/geojson.ts` (closed rings, WGS84 ranges, size caps). The audit log keeps a summary, never coordinates.
  - Booklet uploads are `POST /api/admin/imports` (multipart, as `/api/extract` was).
  - Check permissions, never role names. Roles and statements live in `src/domain/permissions.ts`; a new tier is only a new entry there.
  - `SIGNUP_MODE` (invite | open | approval) is enforced on the server.
    - In invite mode, `/sign-up/email` is disabled, OAuth sign-up is off, and `validateUserInfo` refuses self-made accounts.
    - Self-registered users always get role `user`.
  - The last admin can't be demoted, banned or deleted.
  - **Client address:** Better Auth's sign-in rate limits key on `CLIENT_IP_HEADER`. `app.ts` replaces that header with the socket address unless the connection comes from `TRUSTED_PROXIES` (`http/client-address.ts`); otherwise any client could forge a fresh address per request and guess passwords or TOTP codes without limit.
  - **Admin write limit:** `rateLimit` (`http/middleware/rate-limit.ts`, per user) allows 120 staff changes a minute; reads and `/search` POSTs don't count. Booklet uploads are also limited to 10 an hour. Refusals are 429 `RATE_LIMITED` with `Retry-After`.
  - **Where limits are counted:** windows under an hour in memory, per app instance (a restart forgets them, harmless at that length). Windows of an hour or more (`PERSISTENT_WINDOW_MS`) are counted in the database (`limit_hits`, port `LimitStore` = `stores.limits`), so restarts and deploys don't reset daily and monthly caps; such a limit needs a unique `name` (it throws at start-up without one). `onceADay` (notice emails) uses the same table.
  - **User management** is `/api/admin/users` (`routes/admin/users.ts` → `AuthService.users`, `infra/auth/users.ts`). It calls Better Auth's admin API with the acting admin's headers, so Better Auth re-checks the permission and our `hooks.before` (staff MFA, last admin) runs too. Its `APIError`s become our typed errors in `translate`.
    - Nobody changes the role of, disables, signs out or deletes their own account there (409); the account page covers that.
    - Invitation links go by email only, never in a response. Re-sending deletes the user's earlier `reset-password:` tokens.
    - "Disable" is Better Auth's ban (it revokes sessions); "enable" also approves a `pending-approval` registration (`user.approve` in the audit log).
    - Session listings never include tokens or ids; sessions are revoked per user, all at once.
  - Account events and admin changes go to `audit_log` (append-only). Never put secrets in audit or log fields; the logger redacts secret-looking keys as a safety net.
  - Invitations reuse Better Auth's `reset-password:<token>` verification format with a 72-hour expiry (`infra/auth/index.ts`). Tests cover it; re-check after upgrading Better Auth.
  - Auth tables are in `src/infra/db/sqlite/auth-schema.ts`. Their property names must match Better Auth's field names.
  - Tests: `test/helpers/auth.ts` builds an app with sign-in on and walks the real invite → password → TOTP flow.
- **Account data** (`http/routes/me.ts`, port `HuntMarkStore` = `stores.marks`, `infra/db/sqlite/hunt-mark-store.ts`;
  tables `hunt_marks`, `user_settings`):
  - Hunt marks: one per user and hunt, `interested` or `going` (a new one replaces the old). At most
    `MAX_MARKS_PER_USER` (5,000; changing an existing mark is still allowed). An unknown hunt is a 404.
  - A mark may cover some days of its hunt: `PUT /api/me/marks/:huntId` takes optional `from`/`to` (both or neither,
    inside the hunt's dates; an undated hunt takes none, else a 400). Left out, the stored days stay; `null` clears
    them (the whole hunt). Days are **clamped at read time** (`markDay()` in `hunt-mark-store.ts`): days that a
    re-import or staff edit put outside the hunt read as null, so nothing rewrites marks when dates move.
  - `user_settings.hunt_filter` is the "Show hunts" choice (`all` default), returned as `MeUser.hunt_filter` by
    `GET /api/me`.
  - Routes use `requireSession` (404 with sign-in off, 401 signed out) and are `no-store`; writes are limited to 120 a
    minute per user. Marks are personal and high volume, so they are **not audited**.
  - Marks follow their hunt: a staff delete cascades, a re-import keeps the id, and `absorbHunts` moves them with
    `moveMarks` (when a user marked both hunts, `going` wins, then the newer mark; days are kept only if they fit the
    kept hunt). A user's deletion cascades too.
  - `GET`/`PUT /api/me/profile` are the friend settings in `user_settings`: `phone` (US numbers only, stored as
    E.164, unverified, so indexed but **not unique**), `findable_by_name` (false), `share_marks` (true),
    `email_notices` (true). Only the user themself ever gets `phone`.
  - `GET /api/me` also returns `MeUser.image` (the sign-in provider's photo URL, or null) and
    `MeUser.notices.friend_requests` and `hunt_invites` (waiting requests and invites, for the avatar).
- **Friends** (`http/routes/friends.ts` at `/api/me/friends`, port `FriendStore` = `stores.friends`,
  `infra/db/sqlite/friend-store.ts`, helpers `domain/friends.ts`; table `friendships`, one row per pair with
  `user_a` < `user_b`):
  - Every route uses `requireSession` and `no-store`. Nothing returns another user's email or phone: people are
    `FriendDto { id, name, image }`. Disabled and pending-approval accounts are never found, listed or asked.
  - `POST /search` `{ query }` (`classifyQuery`): an exact email (lower-cased), an exact US phone (at most 5), or a
    name of 3+ characters matching the start of a word, only among users with `findable_by_name` (at most 10). Results
    carry `relation` (`none` | `friend` | `outgoing` | `incoming`) and the response `query_kind` (null = too short).
    Limited to 20 a minute and 200 a day per user.
  - `POST /requests` `{ user_id }` returns `sent`, `accepted` (they had asked first) or `unchanged`. A declined
    request is kept as `declined` for `DECLINE_COOLDOWN_DAYS` (30): it still looks pending to its sender, and their
    new requests reply `sent` but store and email nothing. At most `MAX_PENDING_OUTGOING` (50) waiting.
    `…/requests/:userId/accept|decline`, `DELETE …/requests/:userId` (cancel), `DELETE /:userId` (unfriend) return the
    lists. Writes are limited to 60 a minute per user.
  - `POST /invite` `{ email, name? }` needs `friendInvite:send` (granted to `user` and staff): an address without an
    account gets one (`AuthService.inviteFriend`: role `user`, email verified, never held for approval, audited as
    `user.invite`) plus a pending friendship, and `friendInviteEmail`; an invited account never used gets a fresh link
    at most once a day; a used account gets a request; a disabled one nothing. The reply is always `{ status: "sent" }`.
    Limited to 5 a day and 20 in 30 days per user (counted in the database).
  - Request emails (`friendRequestEmail`, linking to `/friends`) go only to users with `email_notices` on, at most one
    a day per sender and recipient (`onceADay`, counted in the database). Failures are logged, never thrown.
  - `GET /marks?season=` gives friends' marks on that hunt year's hunts: `{ friends: FriendDto[], marks: [{ hunt_id,
user_id, status, from, to }] }`, only accepted friends whose `share_marks` is on and who aren't disabled. Search
    responses stay the same for everyone; the Web merges.
  - Friendships are personal data and **not audited**; deleting either user deletes the row. Unfriending also deletes
    pending hunt invites between the two.
- **Hunt invites** (`http/routes/invites.ts` at `/api/me/invites`, port `HuntInviteStore` = `stores.invites`,
  `infra/db/sqlite/hunt-invite-store.ts`, rules in `domain/invites.ts`, also exported to the Web as
  `@ga-hunts/api/invites`; table `hunt_invites`, at most one pending per hunt, sender and recipient):
  - `POST /` `{ hunt_id, user_ids (1–20), from?, to?, note? (≤ 200) }`: the sender must have the hunt marked Going
    (409); recipients must be accepted, usable friends (400); days must lie inside the sender's days, or the hunt's
    when they set none (400); without days the invite takes the sender's days; a hunt that ended before today is a
    409 ("This hunt has ended": its invites would never be listed). Sending again to someone waiting updates that
    invite. At most `MAX_PENDING_INVITES` (200) waiting per sender. Limited to 30 sends an hour.
  - `GET /` `{ incoming, outgoing }`: waiting invites to the user, and the user's waiting or lately answered ones (30
    days), only on hunts that haven't ended (`georgiaToday()` in `lib/georgia-today.ts`, America/New_York), newest
    first, at most 100 each. Invites from a disabled sender are hidden, uncounted, and can't be answered (404).
    Unlike friend requests, a declined invite shows as declined to its sender: it answers a plan for particular days
    (so they know to ask someone else), not a person.
  - `POST /:inviteId/accept` sets the invitee's mark to Going for the invite's days (`writeMark`, replacing any mark;
    days no longer inside the hunt mean the whole hunt); `…/decline`; `DELETE /:inviteId` (sender withdraws).
    Each returns the lists.
  - A mark that stops being Going (or is cleared) deletes the sender's pending invites to that hunt (`writeMark`,
    `clear`). Narrowing one's Going days narrows those invites to the days they still share, and withdraws the ones
    left with none (`fitInvites`); widening changes nothing. Days are clamped at read time, like marks;
    `moveInvites` moves invites with merged hunts.
  - `huntInviteEmail` (hunt, days, note; links to `/friends`) goes to new recipients with `email_notices` on, at most
    once a day per sender, hunt and recipient. One request sends them side by side (`Promise.all`), so a slow mail
    server delays the reply by one send. Personal data: **not audited**.
- **Deer rut** (`domain/rut.ts`, also exported to the Web as `@ga-hunts/api/rut`; port `RutStore` = `stores.rut`, `infra/db/sqlite/rut-store.ts`; tables `rut_sources`, `county_rut`):
  - Source: Georgia DNR and UGA's county rut map, one peak week per county ("MM-DD", the same every year) and a `low_sample` flag (DNR's asterisk: shown as "Less certain"). Committed as `seed/rut-ga.json` (`infra/data/rut-files.ts`), hand-checked; no importer. Start-up loads it when no stored map has its `source.key` (`seedMissingRut`); a stored map is left alone. The latest imported map is the one used.
  - Stages are **our estimate**, anchored to each county's own peak P: `RUT_STAGES` (pre-rut P−28..P−15, seeking & chasing P−14..P−1, peak breeding P..P+13, post-rut P+14..P+27, second rut P+28..P+41). `rutStages(peakStart, seasonStartYear)` takes the hunt year, never a calendar year (December peaks run into January). `RUT_ZONES` (R1–R6) is a display grouping only; matching always uses the county's week.
  - Counties go through the `counties` lookup (case-insensitive, as zone maps). A merge moves `county_rut` rows (the target's week wins when both have one); a county with rut data can't be deleted.
  - `GET /api/rut`: `{ source, stages, counties }` (`RutResponse`), ETag-revalidated with `Cache-Control: no-cache`; `source: null` without a map.
  - `HuntDto.rut` (Deer hunts at a public land; null otherwise) and `PublicLandDto.rut` are `{ parts: RutPart[] }` or null: a land's counties grouped by peak week, low-sample counties as their own part (`rutParts`), earliest first (`services/rut.ts`, one `RutStore.forLands` query per page). Stage dates are never sent: the Web computes them with `rutStages`.
  - Map points (`HuntLocationProperties.rut`) carry the same value when the land has matching Deer hunts, for the popup.
  - Sort key `rut`: a Deer hunt's earliest peak week among its land's counties (`rutPeakSort` in `hunt-query.ts`; weeks before July sort after December); other hunts last in both directions.
- **County notices** (`domain/notices.ts`, `services/notices.ts`; port `CountyNoticeStore` = `stores.notices`, `infra/db/sqlite/notice-store.ts`; table `county_notices`, one row per kind and county, unique):
  - Today one kind, `cwd`: Georgia DNR's Chronic Wasting Disease Management Area (the counties on georgiawildlife.com/CWD). `NOTICE_ANIMALS` says which animal a kind applies to (`cwd`: deer). A rule, not an estimate.
  - Committed as `seed/county-notices.json` (`infra/data/notice-files.ts`: kind, name, `source_url`, `as_of`, counties with `since`, the day DNR announced a county when known). It is the `cwd` data source (`services/data-sources/cwd.ts`, see "Data sources"): staff edit the list in the admin area (a form started from the applied list), and start-up applies the file through the seed rule, so a changed file reaches a database whose list came from a seed, and is only staged where staff applied one. The preview names each county's public lands and counts the latest hunt year's deer hunts gaining or losing the notice (`huntNotices` with the new list); errors: a county not among Georgia's 159 (`seed/ga-counties.geojson`), an empty list; a county twice is a 400; a warning when more than 5 are added at once or DNR's link changes. `infra/data/notice-files.ts` writes the file back as committed (`countyNoticesText`).
  - Counties go through the `counties` lookup; a merge moves the rows (the target's row wins when both have one) and a county under a notice can't be deleted.
  - `HuntDto.notices` (`PlaceNotice[]`: `{ kind, counties }`, empty when none): for hunts of the kind's animal, the counties of the hunt's land, else the counties the hunt lists, else its zone's in that hunt year's zone maps (`CountyNoticeStore.zoneCounties`, any layer, by location name); a Statewide hunt covers every county. One `list()` plus one land query per page (`huntNotices`). Admin hunt DTOs leave it empty.
  - `PublicLandDto.notices`: every kind over the land's counties (the Web shows those for animals hunted there).
  - `GET /api/county-notices`: `{ notices: [{ kind, source_url, counties: [{ county, since }] }] }` for the county map, ETag-revalidated with `Cache-Control: no-cache`.
- **Harvest statistics** (`services/harvest-stats.ts`; tables `harvest_stats`, `harvest_stat_hunts`):
  - Source: the public ArcGIS FeatureServer behind the DNR "WMA Hunt Summaries" dashboard, read through its `/query` endpoint (`infra/harvest/arcgis.ts`). Never scrape the dashboard.
  - **Be polite to it:** requests are sequential, paced by `RateLimiter` at `HARVEST_STATS_RPM` (default 4/min) plus jitter, honour `Retry-After`, and retry at most twice. Tests never call it; `HARVEST_STATS_URL=off` turns it off (a blank value means the default URL).
  - One row per source row and animal: deer get hunters, bucks (`harvested_male`), does and total; bear gets hunters and total (male/female null). `Deer/Bear` labels give both, with one hunter count.
  - The place is a public land or, for areas without one (some parks and tracts), a hunt `location_name`. Area names go through `services/harvest-names.ts` (alias, exact, loose, tokens, prefix, parent; ambiguous means no match). Label words, weapons and aliases are in the profile's `harvest` section.
  - Links use hunt ids. Re-imports update hunts in place, so links survive them, but dates or places can move: `relinkHarvestStats` still runs after every booklet import and seed load. Undated statistics ("Deer Archery Either Sex") cover every hunt of that weapon not taken by a dated one. When a place has no hunt with the statistic's weapon, `WEAPON_FALLBACKS` allows close ones ("Firearms" ↔ "Shotgun Only").
  - Staff load it from the Data sources page: source `wma-summaries` (`services/data-sources/wma-summaries.ts`, see "Data sources"). `prepareHarvestSeason` parses and resolves a season's rows, `storeHarvestSeason` writes it; `importHarvestStats` (fetch, prepare, backup, store) is what's left for tests. Public read: `GET /api/harvest-stats?season=&public_land=&animal=&hunt_id=`.
    - `season` repeats for several seasons at once (the Web's compare, the area page's trend); absent = the latest. The response's `season` is the first asked for (even one with no statistics), `seasons` every season with any, `stats` the rows of every season asked for, each with its `seasonStartYear`.
    - Rows carry `tags` (the label's tie-break tags) and `locationType` (the public land's; null without one).
    - ETag-revalidated with `Cache-Control: no-cache`: statistics change only on import.
  - A season older than our booklets has no hunts of its own: its area names are resolved against every season's hunt locations, and nothing is linked.
  - Rules shared with history (tie-break tags, weapon fallbacks, participant tags, day numbers) are in `services/harvest-rules.ts`.
- **Seeded harvest** (`seed/harvest-YYYY.json`, `infra/data/harvest-seed-files.ts`, port `HarvestSeedFiles`): the source's raw rows per season, one per line. They are the `wma-summaries` source's seed files: start-up applies them through the seed rule (see "Data sources"), oldest first, so fresh clones, worktrees and e2e servers get statistics and history without calling ArcGIS. When nothing was applied, start-up still recomputes history, so databases pick up formula changes.
- **Data sources** (`domain/data-sources.ts`, `services/data-sources/`, routes `http/routes/admin/data.ts` at `/api/admin/data`; port `DataLoadStore` = `stores.dataLoads`, `infra/db/sqlite/data-load-store.ts`; table `data_loads`). Every published source outside the booklet gets in the same way: **stage, preview, apply**, with every load kept and restorable. The plan is `docs/plans/2026-12-admin-data-sources.md` (built: `wma-summaries`, `turkey`, `wma-info`, `cwd`; the other seeded figures move over in later steps).
  - One adapter per source (`DataSourceAdapter`, `types.ts`; registry `DATA_SOURCES`, `registry.ts`): `inputSchema`, `inputHash` (what the source said, not when it was fetched), `canFetch`/`fetch`, `preview` (writes nothing), `apply`, `storedSeasons`, `hasData`, `seeds`, `afterSeeds`, `seedFile`, `form` for a source staff type in, and `seasonUnit` (`hunt-year`, or `spring` for turkey: loads are still keyed by hunt year, and `DataSourceSummary.seasonUnit` tells the Web to show the spring after it). `DataSourceDeps` carries the sources (`harvestSource`, `turkeySource`, `wmaInfoSource`), the seed-file ports (`harvestSeeds`, `turkeySeeds`, `wmaInfoSeeds`, `noticeSeeds`) and `countyNames` (Georgia's counties from the committed outlines). A load stores its **input** (normalised rows), never the rows it became, so applying is a function of the input plus our current lands and aliases, and an old load picks up a new alias.
  - `LoadPreview` (one shape for every source): `counts` (added, changed, removed, unchanged), `changes` (at most `MAX_PREVIEW_CHANGES`, cells before and after, `diffRows`), `facts`, `notMatched`, `looseMatches`, `errors` (block apply) and `warnings`.
  - `services/data-sources/loads.ts` is the one code path for routes, the CLI and start-up: `stageFetch` (fetch, archive the raw rows, preview, stage; `base_load_id` = the current applied load), `applyLoad` (one at a time per source; refuses a preview with errors (400) and a load whose base is no longer current (409 "preview it again"); backup `before-<source>-<season>`; the adapter writes, then the store marks it applied and the previous one superseded, audited `data.apply` with counts only), `refreshPreview`, `discardLoad`, `restoreLoad` (stages an applied or superseded load's input again, origin `restore`), `seedFileOf`, `pruneLoads` (staged and discarded loads after `STAGED_LOAD_DAYS`, 30, at start-up).
  - **Seed rule** (`syncSeedLoads`, start-up, owner's decision Dec 5): for each committed seed file, by source and season: the newest load already has its input hash: nothing; no load and no data: applied (origin `seed`, actor `seed`, no backup); no load but data: an applied seed load is recorded without writing ("adopted"); the current load came from a seed: a changed file is applied; staff applied the current one: a changed file is **staged** for review, once per hash. A committed file never overwrites a staff apply.
  - Routes (each starts with `allow`): `GET /sources`, `GET /sources/:key/loads`, `POST /sources/:key/fetch { season }` (`data: ['stage']`, `DATA_FETCH_LIMIT` 10 an hour, 201), `GET /loads/:id`, `POST /loads/:id/apply` (`apply`), `…/discard` and `…/preview` (`stage`), `…/restore` (`apply`), `GET /loads/:id/seed` (the seed file, as an attachment), `GET /loads/:id/files/:n` (an archived raw file), `POST /sources/:key/form { season, input }` (`stage`; `stageForm` checks the input against the source's schema, 400 with its first issue; 404 for a source without a form; 201) and `GET /sources/:key/current` (`SourceCurrent`: the applied load's input a form starts from, or null). Permission `data: ['read', 'stage', 'apply']` (admin), which replaced `harvestStats`.
  - **Source archive** (`SourceArchive` port, `infra/data/source-archive.ts`: a folder, `SOURCE_ARCHIVE_DIR`, default `data/source-archive/`, git-ignored): raw files named `raw/<source>/<sha256>.<ext>`, stored once. A fetch archives the rows it read as JSON. S3 comes with the AWS deployment.
  - **Place aliases** (`place_aliases`, port `PlaceAliasStore` = `stores.aliases`; `services/place-aliases.ts`): staff-kept spellings, a source's name (keyed by the resolver's `areaKey`) → a public land, a hunt location name, or `ignore` (not one of ours: never reported). `areaAliasesOf` layers them over the profile's `harvest.areaAliases` (staff win). Versioned and audited (`alias.create`, `alias.update`, `alias.delete`); a duplicate name or stale version is a 409. Routes `GET/POST /aliases`, `PUT/DELETE /aliases/:id` (DELETE takes `?version=`; writes need `data: ['apply']`). Read by the WMA summaries today.
  - **Daily check** (`domain/data-checks.ts`, `services/data-sources/check.ts`; port `SourceCheckStore` = `stores.sourceChecks`, table `source_checks`, one row per source: probe states as JSON, `failures`, `last_error`, `note`, `next_check_at`; housekeeping, not audited). An adapter's `check` (`SourceCheckSpec`: `canCheck`, `everyDays(today)`, `run`) makes cheap probes through the `SourceProbes` port (`infra/data-checks/http-probes.ts`: ArcGIS through the shared `ArcgisClient`, one pace with harvest fetches; DNR's pages by conditional GET at `DNR_WEB_RPM`, generic User-Agent, two retries, Retry-After) and downloads only when one moved. `stageChecked` stages a download (origin `auto`, raw file archived) unless it is the applied input or a kept load already has it (a discarded one too: staff said no); an older automatic load of the same season still waiting is discarded.
    - `wma-summaries`: the layer's `dataLastEditDate`; when it moved, one grouped statistics query (rows and sums of hunters, deer, bears per `Season`) compared with each applied season's rows; a season is fetched only when they differ, and a season still running (before February 1 after it) only if we hold it; a season older than the newest we hold that we don't hold is never fetched (history nobody chose to load). Daily February to May, else weekly. `expected`: from June, last season's summaries.
    - `turkey`: the three layers' `dataLastEdit` (county, WMA, brood); when any moved, one grouped query per layer (rows and gobbler sums per `Year` / `SeasonYear`, hens and poults per `survey_year`) compared with each applied spring; a spring is fetched (three requests, metered) only when they differ, only once it is over (`springOver`: from June 1), and only if held or newer than the newest held. The summer brood survey arriving changes a held spring, so it is staged again. Weekly June to October, else every 30 days. `expected`: from August, this year's spring.
    - `wma-info`: the layer's `dataLastEdit` (every 30 days); when it moved (or the layer doesn't say), one download, staged only if it differs from the applied input.
    - `cwd`: DNR's page (`CWD_PAGE_URL`, never the link typed in the list: the server fetches it and archives the response), conditionally; its main text (`mainText` in `cwd-page.ts`: scripts, styles, nav, header and footer stripped) hashed; counties read only from sentences saying what the CMA includes (`cmaCounties`, Georgia's names, whole words). A different set is staged with known `since` dates kept and `as_of` today; no list read leaves a `note`. Daily October to January, else weekly.
    - `runChecks` (one run at a time): skips sources not due (`force` skips that), meters every request against `DATA_CHECK_MAX_REQUESTS` (40; a run out of budget stops and saves nothing for the rest, so they are due next time), and on failure backs off 1, 2, 4, then 7 days (`backoffDays`). Next checks are 12 hours early, so the next morning's run still finds a daily source due. Off unless `DATA_CHECKS=on`: then the server's timer (`check-timer.ts`, a random minute 2–5 AM Georgia time, `nextCheckTime`) runs it daily, and `POST /sources/:key/check` (`data: ['stage']`, `DATA_CHECK_LIMIT` 10 an hour, 404 where the source isn't checked) runs one source now, returning a `CheckReport`. Nothing is ever applied.
    - `DataSourceSummary` carries `lastChecked` and `badge` (`sourceBadge`, most urgent first: `review` (staged loads), `failing` (3 failures in a row), `attention` (a note), `expected`, `current`, `unchecked`), and `ways` includes `check` where this server checks the source.
  - Tests: `test/http/admin-data.test.ts` (stage, archive, apply, seed file, 409, restore, discard, aliases, Check now), `test/services/data-loads.test.ts` (the seed rule, adoption, restore, pruning), `test/services/data-checks.test.ts` (the checker with fake probes: unchanged layer, changed figures, same download, budget, back-off, CWD page) and `test/services/turkey-source.test.ts` (fetch, preview, a running spring refused, seed rule, check).
- **Harvest around an area** (`domain/county-harvest.ts`, `services/area-harvest.ts`; port `AreaHarvestStore` = `stores.areaHarvest`, `infra/db/sqlite/area-harvest-store.ts`; tables `harvest_sources`, `county_harvest`, `land_harvest`, `region_harvest`): DNR's harvest by county, by WMA and by zone, for animals our check-in history covers poorly. Bear and turkey.
  - Source: DNR's yearly North Georgia Black Bear Harvest Summary PDFs, transcribed by hand into `seed/bear-harvest-ga.json` (`infra/data/bear-harvest-files.ts`; add one season a year). `BearHarvestSeedSchema` refuses a season whose county or WMA rows don't add up to the PDF's subtotal rows. DNR published no summary for 2021 or 2022; zone totals (North, Central, South) come from the latest PDF's chart, which covers every year.
  - Before 2020 the county table left out bears taken on WMAs (`county_table: "outside-wmas"`): those rows stay in the file but are not stored as county totals.
  - Start-up (`seedBearHarvest`, after harvest statistics) reloads the source whenever the parsed file differs from the stored copy (`harvest_sources.source_json`).
  - WMA names are matched to public lands with `createAreaResolver`, as check-in statistics are (profile `harvest.areaAliases`, e.g. "Rich Mt"). Several names on one land in one season are added up ("Coosawattee" and "Coosawattee - Carter's Lake"). Names without a land (Pine Log, Otting Tract: not in the locations data) are logged and skipped.
  - County figures are **never a chance of success** (no hunter counts) and never about the land itself: an average over the latest `AVERAGE_SEASONS` (5) seasons with a full county table, per 100 square miles of county (`areaSqMi` of the outline), put into fixed `BEAR_LEVELS` (high ≥ 10, moderate ≥ 5, low ≥ 1, rare). An area shows the range of its counties' levels (`levelRange`), never an average.
  - Counties go through the `counties` lookup; a merge moves the rows and a county with figures can't be deleted.
  - **County areas** (`county_areas`, one row per county, cascades with it): start-up (`seedCountyAreas`, after the bear seed) gives every stored county without one its outline's area (`seed/ga-counties.geojson`); counties aren't created. A merged-away county takes its row along; the target keeps its own.
  - `AreaHarvestStore.bearAreas(landIds)` (`bearAreasIn`, `area-harvest-store.ts`) builds each land's `AreaBearHarvest` (`areaBearHarvest`): its counties' figures (null outside DNR's county table), DNR's WMA rows for the land, and, when a county has no figure, its zone's totals (the zone from the latest stored `bear-zones` map: "Northern" → `north`).
  - `HuntDto.nearby_harvest` is `NearbyHarvest` = `NearbyBearHarvest` | `NearbyTurkeyHarvest`, told apart by `animal`: **Bear and Turkey hunts at a public land only** (`nearbyLandOf`), null otherwise or without figures; one `bearAreas` and one `turkeyAreas` call plus the sources per page (`huntNearbyHarvest`). Bear (`toNearbyBearHarvest`): `level_range`, `counties` with `level`/`per_year`/`per_100_sq_mi`/`seasons`, `land`, `zone`, `source`; rounded to 0.1. `PublicLandDto.nearbyHarvest` is `{ bear, turkey }` for the area page, whatever is hunted there (the Web shows each with its animal).
  - `GET /api/county-harvest?animal=Bear|Turkey` (`routes/county-harvest.ts`, the Statewide map's harvest layers): `CountyHarvestResponse` (`toCountyHarvestResponse`): `unit`, `levels` (`BEAR_LEVELS` or `TURKEY_LEVELS`), `source`, and every county with figures (`AreaHarvestStore.countyFigures`, `countyHarvestFigure`): `level`, `rate` (bears per 100 sq mi, or gobblers per sq mi), `per_year`, `years` (hunt years for bear, springs for turkey). Other animals are a 400. ETag-revalidated with `Cache-Control: no-cache`.
  - Sort key `nearby_harvest`: `bearSortValue` / `turkeySortValue` (highest county level, then bears or gobblers a year on the land) for Bear and Turkey hunts; other hunts last in both directions. Every land's value is computed in TS and bound as one JSON object per animal (`nearbyHarvestSort` in `hunt-query.ts`).
  - **Turkey** (source key `ga-gamecheck-turkey`): DNR's Game Check layers behind the Turkey Harvest Map dashboard (`infra/harvest/turkey-arcgis.ts`, URLs in `config/defaults.ts`), read with the shared polite `ArcgisClient` (`infra/harvest/arcgis-client.ts`, also used by the check-in summaries) at `HARVEST_STATS_RPM`. Only aggregate fields; never the per-record table.
    - One seed file per spring (`seed/turkey-spring-YYYY.json`, `TurkeySpringSchema`, `infra/data/turkey-files.ts`): every county's gobblers and physiographic region, every WMA row (`name`, `tract`, `gobblers` with null as 0, DNR's `area_sq_mi`), and that summer's brood survey (hens, poults per region). `season` is the hunt year: spring 2026 belongs to 2025.
    - It is the `turkey` data source (`services/data-sources/turkey.ts`, see "Data sources"), one load per hunt year: staff fetch a spring from the Data sources page, the daily check stages changed springs, and start-up applies the seed files through the seed rule. The preview compares counties, WMA rows and brood regions with the applied spring; errors: the spring is still running (until June 1: county levels are five-spring averages, and a part-spring would pull them down), no counties, a county not among Georgia's; warnings: a county more than 3× off last spring (when either has 10 or more), no brood survey yet, WMA names matched to no place. Applying (`importTurkeySpring`) replaces that spring (`replaceTurkeySpring`: that hunt year's county and land rows, that year's brood rows, and every county's `physio` region in `county_regions`).
    - WMA rows match public lands like the bear table (`matchTurkeyWmas`, through `areaAliasesOf`, so staff aliases apply and `ignore` names are never reported; a tract row falls back to its WMA; Game Check spellings are in `harvest.areaAliases`). Rows on one land in one spring are added up, areas too. State parks, VPAs and WMAs split into two lands here (Clarks Hill, Ohoopee Dunes) stay unmatched.
    - Levels: `TURKEY_LEVELS` (gobblers per sq mi of county a spring, five-spring average: high ≥ 0.30, moderate ≥ 0.17, low ≥ 0.08, rare). A WMA's own figure (`turkeyWmaFigure`): `count` from 5 a spring on average (a rate per sq mi only from 10 a spring on 5 sq mi or more), `few` below 5, `none` when nothing was reported.
    - Tables: `turkey_broods` (source, region, survey year), `county_regions` (county, kind, region; cascades with the county).
    - Around a land (`turkeyAreasIn`, `areaTurkeyHarvest`): its counties' figures (with their region), its Game Check rows (`land` null when the WMA layer doesn't list it), and `broodFigures` (each region's latest survey and its average over the latest five). `NearbyTurkeyHarvest` (`toNearbyTurkeyHarvest`): `level_range`, `counties` with `level`/`per_year`/`per_sq_mi` (0.01)/`springs`, `land` with `kind`/`per_year`/`per_sq_mi`/`springs`/`source_names`, `brood` with `region_name`/`survey_year`/`poults_per_hen`/`average_per_hen`, `source`. Turkey figures carry `springs` (`{ spring, harvested }`, the calendar year), not hunt years.
- **DNR property info** (`domain/wma-info.ts`, `services/wma-info.ts`; port `DnrInfoStore` = `stores.dnrInfo`, `infra/db/sqlite/dnr-info-store.ts`; table `public_land_dnr_info`, one row per land, cascading with the land and with its `harvest_sources` row):
  - Source: DNR's `WMA_HuntingOpportunities` ArcGIS layer (`WMA_INFO_URL`, `infra/harvest/wma-info-arcgis.ts`, the polite `ArcgisClient`): per property `Camping`, `ADA`, `BoatRamp` (Y/N), its page (`ShowcaseUR`) and the page's nearby-lodging link (`Accomodations`). Only those fields are asked for; the layer's free-text season summaries never are (the booklet is our source for seasons). Links must be http(s) (`webUrl`; georgiawildlife.com links become https), because the Web renders them as anchors.
  - Committed as `seed/wma-info.json` (`infra/data/wma-info-files.ts`, one row per line). It is the `wma-info` data source (`services/data-sources/wma-info.ts`, see "Data sources"): one load for the whole layer (no season); staff fetch it from the Data sources page, the daily check asks the layer's `dataLastEdit` monthly and downloads it only when that moved, and start-up applies the file through the seed rule. Applying (`importWmaInfo`) replaces every land's DNR row (`harvest_sources.source_json`, key `ga-dnr-wma-info`, keeps the stored copy). The preview has one row per public land (Camping, ADA access, Boat ramp, DNR page, Lodging, DNR name) against the stored copy, names matched to no place, and warnings for lands set by staff whose DNR values change and for more than 25 lands changing at once.
  - Rows match public lands by DNR's `Crosswalk` name (the booklet's spelling), then its property name, through `matchWmaNames` (`createAreaResolver`, staff's place aliases over the profile's `harvest.areaAliases`; `ignore` names are never reported). Several rows on one land (`dnrInfoByLand`): a flag is on if any row has it, the first row's links are kept. State parks, VPAs and fish hatcheries without a public land stay unmatched.
  - **Staff's values** (table `public_land_amenities`, one row per land, cascading with it): `GET`/`PUT`/`DELETE /api/admin/public-lands/:id/amenities` (`publicLand: ['read']` / `['update']`; PUT takes `{ version, camping, ada, boat_ramp, dnr_url, lodging_url }`, links http(s) only; DELETE `?version=` goes back to DNR's). Writes move the land's `version` (409 when stale) and are audited (`amenities.set`, `amenities.clear`). They replace DNR's values for that land in `forLands`, even for a land DNR doesn't list, and a load never touches them. `LandAmenities` (`{ version, dnr, staff }`) is what the admin land page reads.
  - `PublicLandDto.dnrInfo`: `{ camping, ada, boat_ramp, dnr_url, lodging_url, source_names }` (staff's values where set), or null when neither DNR nor staff list the land.
- **Land outlines** (`domain/land-outlines.ts`; build `services/land-outline-build.ts`, load `services/land-outlines.ts`; port `LandOutlineStore` = `stores.outlines`, `infra/db/sqlite/land-outline-store.ts`; tables `public_land_outlines`, one row per land cascading with it, and `seed_files`):
  - Sources, in order: Georgia DNR's `GADNR_Managed_Lands` layer (`DNR_LANDS_URL`; names in `NAME`, "dnr18b", no licence text), then USGS PAD-US 4.1's Fee layer (`PADUS_URL`, public domain, cite doi:10.5066/P96WBCHS) filtered to Georgia land managed by `SDNR`, `USACE`, `USFS`, `FWS`. Read as GeoJSON through the polite `ArcgisClient.queryFeatures` (servers thin the shapes first).
  - `buildLandOutlines` (pure): source names are shortened (profile `outlines.nameWords`: "Wildlife Management Area" → "WMA") and matched with `createAreaResolver` (`harvest.areaAliases` plus `outlines.aliases`; `prefix` matches are refused: greenways, hatcheries and boat ramps share a WMA's first words). A land keeps the first source that has it (`own`). A name that is a land's parent (dash or `outlines.parents`) is never that land's own. Then `outlines.splits` (the national forest's halves: the forest clipped east or west of `outlines.splitLine`, I-75, with `@turf/intersect`: `split`), then a sub-area's parent outline (`dashParent`, or `outlines.parents`: `parent`). `split` and `parent` are guesses for staff. Shapes are simplified to about 10 m and rounded to 5 decimals (`tidy`). The file (`LandOutlinesSeedSchema`) is one MultiPolygon per land, with `source`, `source_name`, `basis`, `parent` and the sources' credits.
  - Start-up (`seedLandOutlines`, after `seedCountyAreas`, before `seedMast`/`seedLandEcoregions`) loads the file when its SHA-256 differs from `seed_files` (key `land-shapes`): every land's row in `public_land_outlines` (the geometry kept there too), lands the file dropped lose theirs, names without a land are logged.
  - **Staff shape wins.** A land shows its outline as its `seed` rows in `public_land_geometries` only when it has one, staff haven't hidden it and no other source than `csv`/`seed` exists (`syncSeedTx` in `public-land-store.ts`, run after every write). Uploading shapes hides it; removing them shows it again. `DELETE …/geometries?source=seed` sets `hidden_by_staff` (kept across reloads); `POST /api/admin/public-lands/:id/outline/restore` (`geometry: ['upload']`, takes `version`, audited `geometry.restore`) clears it. Nothing else may write `seed` or `csv` (`GeometryUploadSchema`, `assertStaffSource`). `PublicLandDetail.outline` (`StoredLandOutline`: `source`, `sourceName`, `basis`, `parent`, `hiddenByStaff`, `shown`) tells the admin pages.
  - A land with an outline is pinned inside it and measured to its nearest edge (0 inside), whatever its locations-file point says (see "Spatial search").
- **Acorn survey** (`domain/mast.ts`, `services/mast.ts`; port `MastStore` = `stores.mast`, `infra/db/sqlite/mast-store.ts`; tables `mast_ratings`, one row per hunt year, kind (`route`, `ecoregion`, `total`) and name, and `mast_route_lands`, both cascading with their `harvest_sources` row, the links also with the land):
  - Source: Georgia DNR's North Georgia Oak Acorn and Hickory Nut Survey, one PDF each September (linked from georgiawildlife.com/bear-info, which keeps only the latest), transcribed by hand into `seed/mast-ga.json` (`infra/data/mast-files.ts`; add one survey a year). Ratings are DNR's words, `Poor` / `Fair` / `Good`, null where DNR left a cell blank; columns white, red, chestnut and total oak, and hickory. No earlier years: DNR's older PDFs are gone, and third-party summaries (estimated, all rights reserved) are not a source.
  - `MastSeedSchema`: a route table (each route either on a `wma` or a region with `counties`) and `surveys` (hunt year = the September's year, `surveyed_on`, `pdf`, routes, `ecoregions`, `north_georgia`); a survey route missing from the table is refused.
  - Start-up (`seedMast`, last) reloads the source whenever the parsed file differs from the stored copy. Matching (`matchMastRoutes`): a WMA route goes to its WMA through `matchWmaNames` (relation `own`; Lake Burton and Coleman River have no public land and are logged); a region route (Burnt Mountain, Blue Ridge Lake: areas holding WMAs without being one) goes, as `nearby`, to every public land of type WMA listing one of its counties.
  - **Ecoregions** (table `land_ecoregions`: one row per public land, `l3_code`/`l4_code`, cascading with the land): EPA's Level IV ecoregions of Georgia, committed as `seed/ga-ecoregions.geojson` (public domain, read by `readEcoregions`; rebuilt from EPA's `ga_eco_l4` shapefile by `scripts/ecoregions-to-geojson.mjs`, which needs only the devDependencies `shapefile`, `proj4`, `@turf/simplify`; EPA's boundaries don't change yearly). Start-up (`seedLandEcoregions`, after `seedMast`) replaces the table every time: a land with an outline (published or staff's) takes the commonest Level IV ecoregion on a grid of samples inside it; otherwise its map point is used when it lies in one of the land's own counties (`seed/ga-counties.geojson`; some points in the locations data are geocoded to the wrong place), else its counties' commonest Level IV ecoregion on a grid of samples, only when every listed county falls in the same survey ecoregion. `surveyEcoregionOf` maps EPA to DNR's rows: 66 → `blue_ridge`; 67 and 68 (Lookout and Pigeon Mountain) → `ridge_valley`; Level IV 45a (Southern Inner Piedmont) only → `upper_piedmont`; the rest of Georgia → null (owner's choices, Dec 2026).
  - `PublicLandDto.mast` (`landMast`, `toLandMast`): the latest survey's rows for the land's routes (own first), `region` (the land's survey ecoregion row, or null), `previous` (the survey before, same routes), every ecoregion and the north Georgia total, `source`; null when the land has neither a route nor a rated ecoregion. `HuntDto.acorns` (`huntAcorns`, `toHuntAcorns`): **Bear hunts at a public land only**, the survey of the hunt's own year (null in other years), total oak per route, the region's (`region`) and north Georgia's; `routes` is empty when only the region covers the land.
- **Harvest history** (`services/harvest-history.ts`; table `hunt_harvest_history`, one row per hunt with any):
  - Each deer or bear hunt of season Y is matched to at most one statistic of every earlier season S (not through the earlier season's hunts, which we may not have): same place (public land, or loose location name / source area name), animal, participants (`PARTICIPANT_TAGS`: Youth, Mobility-Impaired, Hunt & Learn must agree) and weapon (or a `WEAPON_FALLBACKS` one when the season has none of its own).
  - Dates: the statistic's are moved forward Y − S years (29 Feb → 28th) and must be within `DATE_TOLERANCE_DAYS` (7) of the hunt's, start and end each; the closest wins, then tag agreement, then area-name agreement, then the lowest id. Else the season's undated statistic. Undated hunts match undated statistics only. Seasons with 0 hunters are skipped.
  - Stored: `last_*` from the latest matched season (success = harvest ÷ hunters, as reported) and `avg_success` = (Σ w·harvest + k·p₀) ÷ (Σ w·hunters + k), with w = λ^(Y − 1 − S), λ = `HISTORY_DECAY` (0.7: weight halves about every two seasons; a missing season keeps its gap), k = `PRIOR_HUNTERS` (30) and p₀ the pooled success of every earlier-season statistic for the same animal and the matched statistics' weapon. k steadies small hunts (3 hunters, 2 deer) toward the typical rate; big hunts barely move. Only seasons before the hunt's own count.
  - λ and k were chosen by backtest: predicting 1,792 hunts' 2023–2025 success from earlier seasons, hunter-weighted RMSE 6.2 points (λ = 3/7 without k: 7.4; last season only: 11.3). λ from 0.6 to 0.8 scores about the same. Re-run such a backtest before changing them.
  - `refreshHarvestHistory` rebuilds the whole table (≈0.3 s for every season). It runs after every harvest import, in `relinkHarvestStats` (booklet imports, seed loads) and after staff create, update, revert or accept an import for a hunt (`routes/admin/hunts.ts`); deletes cascade. Start-up recomputes it whenever no harvest season was seeded, so databases pick up formula changes.
  - Search returns it as `StoredHunt.harvest` (batch lookup per page) and flat `HuntDto` fields `last_season`, `last_hunters`, `last_harvest`, `last_success`, `avg_success`, `avg_seasons`, `avg_first_season`. Sort keys `last_hunters`, `last_harvest`, `last_success`, `avg_success` put hunts without history last in both directions. Exports add six history columns.
- **Public limits** (`src/app.ts`), for everything outside `/api/admin`:
  - request bodies up to `PUBLIC_MAX_BODY_BYTES` (64 KB, 413 beyond) and `PUBLIC_TIMEOUT_MS` (30 s); staff routes keep `MAX_UPLOAD_MB` and `REQUEST_TIMEOUT_MS`;
  - filter lists up to `MAX_FILTER_VALUES` (500) values of `MAX_FILTER_VALUE_LENGTH` (300) characters (`domain/hunt-search.ts`), so a huge selection is a 400, not an SQLite "too many variables" 500;
  - `rateLimit` keyed by `byAddress`: `PUBLIC_REQUESTS_PER_MINUTE` (300) on `/api/*` except admin and auth (Better Auth limits its own), plus `EXPORTS_PER_MINUTE` (10) on `/api/hunts/export` (GET and POST together). In memory, per process.
- **Client address:** `clientAddress(c, header, trustedProxies)` (`http/client-address.ts`) is the socket address, or, when the socket is a trusted proxy, the right-most address in `CLIENT_IP_HEADER` that isn't one. Every rate-limit key uses it (`byAddress`); never key on a raw header.
- **Content-Security-Policy:** API responses get `default-src 'none'; frame-ancestors 'none'`. HTML pages get `documentCsp` (`http/web.ts`): self-only scripts plus the hashes of `index.html`'s inline scripts, inline styles (Mantine), and the map hosts (`MAP_HOSTS`) in img/connect, plus sign-in photo hosts (`AVATAR_HOSTS`: Google's; Microsoft's photo is a data: URL) in img. It is computed once at start-up, so a rebuilt Web needs a restart. A new map tile host must be added to `MAP_HOSTS`.
- **Serving the Web app:** when `WEB_DIST/index.html` exists, `src/http/web.ts` serves it from the same origin, with an SPA fallback for non-`/api` paths. So no CORS. Unknown `/api/*` paths still get JSON 404s.
- **Editing code with regexes:** use the Edit/Write tools. Writing backslash code through bash heredocs, `node -` or sed on this Windows machine has silently corrupted regexes (`\s` → `s`, `\b` → backspace).
- **Toolchain pins:**
  - TypeScript is pinned to ~6.0, because typescript-eslint doesn't support TS 7.
  - ESLint runs `strictTypeChecked`. Avoid non-null `!`, and use `String(n)` inside template literals.
- **Config:**
  - A blank env value (`KEY=`) counts as unset.
  - `DATA_CHECKS` is `off` unless set to `on` (production only); tests and both e2e servers set it off.
  - `GEMINI_API_KEY` is optional for serving; without it the LLM is off (`llm.missingKey`) and the server logs a warning.
  - The extraction CLIs call `requireLlmProvider` and refuse to run without a key unless given `--no-llm`.
- **Secrets and git:**
  - Never print or read `.env` (it holds `GEMINI_API_KEY`).
  - These stay out of git: data PDFs, `data/*-output*`, `data/*.db*`, `data/source-archive/`.
  - The seed JSON (`seed/`) and `data/ga-locations-2026.csv` **are** committed: a fresh clone gets its data from them.
