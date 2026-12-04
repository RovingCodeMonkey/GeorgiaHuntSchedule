# Extraction and search API: decisions log (2026-12-01)

> Historical record, kept for the reasoning behind early decisions. It predates sign-in, the admin area, the
> Public land / Statewide split, the county map, harvest statistics and history, and the harvest results and area
> pages. Some endpoints and settings below are gone (`POST /api/extract`, `ADMIN_TOKEN`). The current rules are in
> `API/CLAUDE.md`; the current API types are `API/src/http/rpc.ts`.

This session took the extractor from "works on the 2026 booklet" to:

- all four Georgia booklets verified and stored in SQLite;
- a search API ready for a separate front-end project.

Durable rules were moved to `CLAUDE.md`; this file was the log and, at the time, the API reference.

## 1. Key decisions

### Extraction

| Decision                                                                                                          | Why                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Parser first; LLM (Gemini) only for lines the parser can't read                                                   | Free tier allows about 20 requests/day/model. The whole run now uses **1 LLM call** (2026); 2023–2025 need none.     |
| LLM rows are **added**, never replace parser rows, matched by (page, area, animal, weapon, first date) per animal | Replacing whole areas duplicated or lost rows. LLM output varies between runs, so there is one retry pass.           |
| Lines where the booklet prints no dates become **Dates Not Published** rows plus a warning                        | These are booklet defects (2024 Chattahoochee NF West of I-75 firearms; 2023 Okefenokee "W C Q30"), not parser gaps. |
| Bear state seasons resolve through the booklet's **bear-zone county lists**                                       | "…and all counties north" is resolved with CSV coordinates.                                                          |
| Areas whose zone can't be determined use statewide or every-zone dates **with a "review" warning**                | 2023 has three VPAs missing from the 2026 locations CSV.                                                             |

### Storage

| Decision                                                                                                                        | Why                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| SQLite + Drizzle + better-sqlite3, **WAL**, foreign keys on                                                                     | User request. Storage interfaces in `src/domain/stores.ts` keep a later move to Postgres to `src/infra/db/<dialect>`. |
| Lookup tables for animals, weapon types, counties, specifications and zones                                                     | User request. Counties and specifications use key tables.                                                             |
| `specifications` key table holds canonical tags only; `hunts.specifications_text` keeps the full text                           | User choice: derived strings like "Quota: 30" and "Days: Wed, Sat" live in the text.                                  |
| `public_land_animals` key table, filled from imported hunts                                                                     | The user wanted the CSV's extra columns ignored.                                                                      |
| Re-import = **merge**: replace earlier rows that match on type/name/animal/weapon and whose dates overlap; keep everything else | User rule. Re-imports are idempotent.                                                                                 |
| Exports kept: each import still writes or returns XLSX/CSV/JSON                                                                 | User choice ("both on import").                                                                                       |

### Spatial

| Decision                                                                                   | Why                                                                                                     |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| One `public_land_geometries` row per shape (the CSV point now, polygons later via GeoJSON) | Split areas need several shapes per land.                                                               |
| SQLite **R\*Tree** for candidates + **Turf** for exact distance                            | Chosen over SpatiaLite (native DLLs on Windows) and H3/geohash (grid resolution depends on the radius). |

### Search API (front-end contract)

| Decision                        | User answer                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------- |
| Date filter                     | **Open during the window** (overlap), both ends inclusive                                         |
| Several specifications          | **ALL** must match                                                                                |
| Undated rows with a date filter | Excluded unless `include_undated=true`                                                            |
| Location names                  | **Exact** (sub-areas "X (Sub)" are separate names)                                                |
| Distance                        | Hunts without a public land are excluded from distance searches                                   |
| Sorting                         | Any searchable field, several keys in order, `-` for descending; id is always the final tie-break |

## 2. File changes (this session)

**Parser fixes for older booklets:**

- `src/parser/layout.ts`: merges column-aligned row bands, and the header band changed from 5.5% to 4.5%.
- `src/parser/listings.ts`:
  - wrapped labels;
  - date lines labelled with an em dash or set off by icons;
  - continuation rules;
  - species-label lines;
  - notes-only seasons;
  - info lines;
  - notices.
- `src/parser/hunt-line.ts`: dates in parentheses become notes; sub-areas; the missing-dates rule; the no-season rule.
- `src/parser/table.ts`: anchor splitting; paragraph band split; gap cut.
- `src/parser/statewide.ts`: plural species names; the `species-limit` table type.
- `src/parser/county-zones.ts` (new): bear-zone county lists.
- `src/parser/vocab.ts`: small vocabulary fixes.
- Profile updates in `src/config/profiles/georgia.ts` and `src/config/profile.ts`.

**Gap filling and verification:**

- `src/services/fill-gaps.ts`: additive merge, retry pass, area-name mapping, `unresolved` list.
- `src/services/verify.ts`: bullet count ignores "acres • phone" separators.
- `src/services/state-seasons.ts`: county zones; coordinate fallback; unzoned fallback with a warning.

**Database:**

- `src/domain/stores.ts`, `src/domain/location.ts`.
- `src/infra/db/index.ts`; `src/infra/db/sqlite/{client,schema,lookups,hunt-store,hunt-query,public-land-store}.ts`.
- `drizzle.config.ts`; `drizzle/sqlite/0000_init.sql`, `0001_spatial_rtree.sql` (R\*Tree + triggers), `0002_search_indexes.sql`.

**Services:**

- `src/services/import-booklet.ts`, `public-lands.ts`, `geometries.ts`, `hunt-search.ts`.
- `src/lib/geo.ts`.
- `src/services/export.ts`: generic records plus extra columns.

**HTTP:**

- `src/http/routes/extract.ts`: persists the import; adds the `X-Import-*` headers.
- `src/http/routes/hunts.ts` and `public-lands.ts` (new); `src/http/validation.ts`.
- `src/domain/hunt-search.ts` (search schema), plus additions to `src/domain/api.ts`.
- `src/app.ts`, `src/bootstrap.ts`, `src/index.ts`.

**CLIs:**

- `src/cli/verify-booklets.ts`: imports verified seasons; tolerates locked files.
- `src/cli/extract.ts` changed; new `src/cli/import-locations.ts`, `import-geometries.ts`, `migrate.ts`.

**Config and docs:**

- `src/config/env.ts` and `defaults.ts`: `DATABASE_URL`.
- `.env.example` refreshed; `.gitignore` adds `data/*.db*`.
- `package.json`: new dependencies and scripts.
- `CLAUDE.md` (new).

**Tests (112 passing):**

- `test/parser/older-booklets.test.ts`;
- `test/services/fill-gaps.test.ts`;
- `test/infra/db/*` (hunt-store, hunt-search, public-land-store, client);
- `test/lib/geo.test.ts`;
- `test/http/{extract,hunts,public-lands}.test.ts`;
- helpers `test/helpers/{fixtures,stores,hunt-fixture}.ts`.

**Data state:** `data/hunts.db` holds:

| Season | Rows  |
| ------ | ----- |
| 2026   | 4,890 |
| 2025   | 2,182 |
| 2024   | 2,092 |
| 2023   | 2,272 |

It also holds 148 public lands (118 with coordinates). Every booklet has a verified `-output.xlsx` and `-output-report.md`.

## 3. Edge cases to remember

- **Location names contain commas** ("Altamaha WMA— Buffalo Swamp, Lewis Island, and McGowan Lake Tracts"). Send several values as repeated keys or JSON arrays, never comma-joined.
- **Sub-areas are their own names**, e.g. "Lake Sidney Lanier (USACE) (Islands Unit)". Use `/api/hunts/filters` to list them.
- **Undated rows** have `start_date`/`end_date` = null and the tag "Dates Not Published" (or an unresolved "State Season"). They sort last on date keys.
- **No public land link** for Statewide and County Zone rows, and for areas missing from the locations CSV:
  - about 100 of 4,243 2026 WMA rows;
  - most Federal Land and State Park rows.

  These never appear in distance searches.

- **"Small Game" as an animal** appears on a few state-season rows that couldn't be expanded into species.
- **Zone colours for 2023–2025** come from the 2026 locations CSV. The colour names match across years, but county membership wasn't verified.
- **Windows file locks:** an output xlsx open in Excel can't be overwritten. `verify-booklets` warns and still imports.
- **The CSV lists Ossabaw Island WMA twice**; the upsert merges the duplicates.
- **2026 Redlands "May 16-3"** was read by the LLM as May 16–31. **Altamaha Butler Island small game** ("opens after last Saturday of waterfowl season") is stored as Dates Not Published.
- **CORS is not enabled** (see next steps). A browser front end on another origin will be blocked until it is.

## 4. Next steps

1. **CORS for the front end.** Add `hono/cors` in `src/app.ts`, with allowed origins from a new `CORS_ORIGINS` env var. Expose `X-Total-Count`, `X-Truncated`, `X-Import-Id`, `X-Rows-Inserted` and `X-Rows-Replaced` so the browser can read them.
2. Optional: generate an OpenAPI document (e.g. `@hono/zod-openapi`) so the front end can generate a typed client.
3. **Locations data:**
   - Add missing public lands (Federal, State Park, ~100 WMA names) to the locations CSV, or a per-year CSV.
   - Load boundary polygons with `npm run import-geometries`.
4. Get a per-year deer zone map to confirm the 2023–2025 zone colours.
5. A "verify every dated line" check: bullet accounting can't see unbulleted date lines, which hid silent row drops until outputs were diffed.
6. Commit the work. Nothing is committed yet; the repo has no commits.

## 5. How to use the API

**Start:** `npm run dev` serves at `http://localhost:3000` (`PORT` in `.env`). The database (`DATABASE_URL`, default `sqlite:data/hunts.db`) is migrated on start. Public lands are seeded from `LOCATIONS_CSV` on first run.

**Errors:** every error is JSON, `{ "error": { "code", "message", "requestId" } }`. Validation failures are 400 `VALIDATION_FAILED`.

### `GET /api/hunts` — search

| Param                                            | Notes                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `location_type` (repeatable)                     | `Statewide`, `County Zone`, `WMA`, `PFA`, `VPA`, `State Park`, `Federal Land` (case-insensitive)                                                                                                                                                                                                                                                        |
| `location_name` (repeatable)                     | Exact, case-insensitive                                                                                                                                                                                                                                                                                                                                 |
| `animal`, `weapon` (repeatable)                  | Case-insensitive; values from `/filters`                                                                                                                                                                                                                                                                                                                |
| `specification` (repeatable, **all must match**) | Quota, Bonus, Specialty, Youth, Veteran, Mobility-Impaired, Hunt & Learn, Sign-in Required, Either-Sex, Either-Sex Last Day, Either-Sex Last Two Days, Antlerless Only, Antlerless Last Day, Buck Only, Bear Only, Antler Restricted, Archery Only Area, Dog Hunting, Night Hunting Only, Shooting Hours End at Noon, State Season, Dates Not Published |
| `start_date`, `end_date`                         | `YYYY-MM-DD`; hunts open at any time in the window (inclusive)                                                                                                                                                                                                                                                                                          |
| `include_undated`                                | `true` to also return undated rows when a date filter is set                                                                                                                                                                                                                                                                                            |
| `season` (repeatable)                            | Season start year, e.g. `2026`                                                                                                                                                                                                                                                                                                                          |
| `lat`, `lon`, `radius_miles`                     | All three together; radius up to 500                                                                                                                                                                                                                                                                                                                    |
| `sort` (repeatable, ordered)                     | `distance` (needs lat/lon), `start_date`, `end_date`, `season`, `location_type`, `location_name`, `animal`, `weapon`, `specifications`, `counties`; prefix `-` for descending                                                                                                                                                                           |
| `limit`, `offset`                                | Default 100, max 1000                                                                                                                                                                                                                                                                                                                                   |
| `format`                                         | `json` (default), `csv`, `xlsx`. Files contain every match up to 50,000 rows and ignore paging; headers `X-Total-Count`, `X-Truncated`.                                                                                                                                                                                                                 |

- Omitting a filter, or passing `all`, means no filter.
- Default sort: `distance` (if searching near a point), then `start_date`, `location_name`, `animal`, `weapon`.

Example request:

```
GET /api/hunts?animal=Deer&animal=Bear&weapon=Archery&start_date=2026-10-01&end_date=2026-10-31
    &lat=33.749&lon=-84.388&radius_miles=50&sort=distance&sort=start_date&limit=50
```

Example response:

```json
{
  "total": 41,
  "limit": 50,
  "offset": 0,
  "hunts": [
    {
      "id": 1234,
      "season_start_year": 2026,
      "import_id": 1,
      "public_land_id": 97,
      "location_type": "WMA",
      "location_name": "Paulding Forest WMA",
      "counties": ["Paulding"],
      "animal": "Bear",
      "weapon_type": "Archery",
      "start_date": "2026-09-12",
      "end_date": "2026-10-09",
      "specifications": ["Sign-in Required"],
      "specifications_text": "Sign-in Required",
      "bag_limit_notes": "",
      "source_page": 46,
      "source_text": "» Sept. 12-Oct. 9",
      "distance_miles": 33.7
    }
  ]
}
```

### `POST /api/hunts/search` — the same search as JSON

Use this for long selections. The body uses the same keys with arrays:

```json
{
  "location_name": [
    "Allatoona WMA",
    "Altamaha WMA— Buffalo Swamp, Lewis Island, and McGowan Lake Tracts"
  ],
  "specification": ["Quota", "Youth"],
  "season": [2026],
  "sort": ["start_date"],
  "limit": 100
}
```

### `GET /api/hunts/filters?season=2026` — dropdown values

Returns `{ seasons, locationTypes, locationNames, animals, weaponTypes, specifications, dateRange: { min, max } }`. `season` (repeatable) scopes everything except `seasons`.

### `GET /api/public-lands/near?lat=&lon=&radius_miles=25&animal=&limit=50` — nearby lands

Returns `{ count, lands: [{ id, name, locationType, distanceMiles, closestGeometry, animals }] }`, closest first.

### `POST /api/extract?format=json|csv|xlsx` — import a booklet (admin)

- Multipart fields:
  - `file`: the PDF;
  - optional `use_llm=false`, `season_start_year`, `pages` ("11-23,32-57"), `legend_page`.
- Extracts the booklet, stores it with the re-import rule, and returns the rows in the requested format.
- Headers `X-Import-Id`, `X-Rows-Inserted`, `X-Rows-Replaced`; the JSON body has `import: { importId, seasonStartYear, rowsInserted, rowsReplaced }`.
- **Unlike `verify-booklets`, it does not check the result before storing it.** It can take minutes when the LLM is used.

### `GET /health`

Returns `{ status: "ok", uptimeSeconds, llm }`.

## 6. Update (same day, later): Web app and API changes

The repo is now an npm-workspaces monorepo: `API/` (this) and `Web/` (React front end). See the root `CLAUDE.md`.

**API changes that supersede section 5:**

- **`format` was removed from search.** `GET /api/hunts` and `POST /api/hunts/search` always return JSON. Files come from **`GET /api/hunts/export?format=csv|xlsx&<same filters>`** (every match up to 50,000; headers `X-Total-Count`, `X-Truncated`).
- **New `GET /api/hunts/locations` and `POST /api/hunts/locations/search`:** same filters, returning map points for _every_ match (not paged).
  - Body: `{ type: 'FeatureCollection', features: [Point per public land with properties public_land_id, name, location_type, hunt_count, animals[], distance_miles], unmapped }`.
  - `unmapped` counts matching hunts with no place on the map (Statewide, County Zone, lands without coordinates).
- **`GET /api/hunts/filters`** also returns `locationGroups: [{ locationType, names[] }]` for grouped pickers.
- **`POST /api/extract` now needs `Authorization: Bearer <ADMIN_TOKEN>`.** Without `ADMIN_TOKEN` configured it returns 404.
- **The API serves the built Web app** (`WEB_DIST`, default `../Web/dist`) from the same origin, so CORS isn't needed.
- **Typed client:** `import type { ApiRoutes } from '@ga-hunts/api/rpc'` with `hc<ApiRoutes>('/api')`.

## 7. Update (2026-12-02): pre-commit review fixes and seed data

**API changes that supersede earlier sections:**

- **Distance search without a radius keeps every hunt.**
  - `lat`/`lon` alone order results by distance, and hunts with no public land (statewide, zones) sort last.
  - Only `radius_miles` drops hunts with no land, or with land outside the radius.
  - `lat` and `lon` must be sent together; `radius_miles` and `sort=distance` need them (400 otherwise).
- **New `public_land` filter** (repeated integer ids). It matches every hunt linked to that land, including sub-areas the booklet lists under other names.
- **`GET /api/hunts/filters` adds `publicLands: [{ id, name }]`.**
- **Seed data:**
  - `seed/hunts-YYYY.json` holds one `SeasonImport` per year.
  - Missing years are loaded on start-up and by `npm run db:seed`.
  - `npm run db:seed -- --export [--season=YYYY]` writes them back after a booklet import.
  - `SEED_DIR` overrides the folder.
- **Config:**
  - Blank env values count as unset.
  - `GEMINI_API_KEY` is optional for serving.
  - The extraction CLIs refuse to run without it unless given `--no-llm`.
- **`@anthropic-ai/sdk` removed** (it was unused).

**Docs:**

- `README.md`: getting started and the yearly import steps.
- `DESIGN.md`: the brief for visual/UX work, with screenshots in `docs/design/screenshots/`.

**Checks:**

- API: 133 tests.
- Web: 50 unit tests.
- e2e: 20 passed, 2 skipped by layout.
