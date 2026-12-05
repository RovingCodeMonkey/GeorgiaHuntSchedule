# Plan: keep every harvest and area data source up to date from the admin area

Status: **Todo** (plan only, Dec 5, 2026). Builds the admin side of the
[deer rut](2026-12-deer-rut/README.md) and [county harvest](2026-12-county-harvest/README.md) plans, and moves the WMA
hunt summary import we already have onto the same footing.

Anthony asked (Dec 5): "All of the harvest data that is being aggregated should be able to be updated via the admin
interface. Currently there is a method to data-mine the Georgia hunting guide, grab the statistics from arcgis. All of
the information for all of the animals that is being gathered as a part of the new plan should also be updatable
similarly."

This plan says how each source gets into the database from the admin area, and the one pattern they all share:
**stage → preview → apply**, with every load recorded, its source named, and any earlier load restorable.

## 1. The short answer

- One new admin page, **Data sources**, lists every source with when it was last loaded, which seasons it holds, and
  when DNR usually publishes the next one. Each source has one way in, chosen by how DNR publishes it:
  - **Fetch** (a button) where DNR publishes a public ArcGIS layer: WMA hunt summaries (exists, no screen yet), turkey
    harvest and broods, WMA amenities, and later deer by county.
  - **Upload with preview** where DNR publishes a file a person has to read: the bear harvest PDF (prefilled where the
    text can be trusted, typed where it can't), and the rut table (JSON or CSV, for a new DNR map).
  - **Edit form** where the data is a short list a person keeps: the CWD county list, the acorn survey ratings, and
    the acorn route-to-WMA table. Small fixes to the rut and bear tables use the same form.
- Every way in produces a **staged load** first. Staff see what would change (added, changed, removed rows, names that
  matched loosely or not at all, checks that failed) and press **Apply**. Nothing reaches the public site before that.
- Every applied load keeps its **input**, its file's checksum or URL, who applied it and when. **Restore** re-applies an
  earlier load as a new one, so the history never loses a step. A database backup is still taken before each apply.
- The booklet import keeps its own flow (upload, verify, pending staff rows). It already has provenance and protects
  staff edits; it gets a link from the new page, nothing more.

## 2. What exists today

| Data                                     | How it gets in today                                                                                             | Admin screen?                 | Preview?                        | History / rollback                                        |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------- | --------------------------------------------------------- |
| Hunts (booklet PDF)                      | `POST /api/admin/imports` (multipart), CLI `verify-booklets` / `extract`                                         | **Yes**, Booklet imports page | No, but verification gates it   | `imports` table, staff rows kept as pending, backup first |
| WMA hunt summaries (ArcGIS)              | `POST /api/admin/harvest-stats/import { year }`, CLI `import-harvest`                                            | **No** (API only)             | No: replaces the season at once | One audit entry with counts; backup first; no restore     |
| Zone maps (booklet PDF)                  | CLI `extract-zones`                                                                                              | No                            | No                              | Backup first                                              |
| Public lands, shapes, lookups            | Admin forms and shape upload; CLI `import-locations`, `import-geometries`                                        | Yes                           | Shapes are validated            | `version` + audit per edit                                |
| Name aliases for DNR spellings           | `harvest.areaAliases` in `config/profiles/georgia.ts` (code)                                                     | No                            | n/a                             | git                                                       |
| Rut, bear, turkey, CWD, acorn, amenities | Not built. The plans say: seed JSON transcribed by hand (rut, bear, acorn, CWD), a CLI fetch (turkey, amenities) | Only CWD (a small edit page)  | No                              | No                                                        |

Two things follow:

1. **The WMA harvest import has no screen**, so "the same as the ArcGIS statistics" today means a CLI or a raw API call.
   It is the first source to move onto the new page, and it proves the pattern on data we already have.
2. **Hand-transcribed seeds only reach production through a release.** That works for a developer, not for staff. Each
   source needs a way in from the admin area, and the committed seed stays as the fresh-clone copy (section 7).

## 3. Per-source recommendation

| Source                                       | DNR publishes                                        | How often                        | Recommended way in                                                                | Why not the others                                                                                                                                                              |
| -------------------------------------------- | ---------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WMA hunt summaries (deer, bear check-ins)    | ArcGIS feature layer (exists)                        | Each season, spring              | **Fetch** a season                                                                | Already automated; only the screen and preview are missing.                                                                                                                     |
| Turkey harvest, county and WMA               | ArcGIS (`Turkey_Harvest_Update_Layers`, layers 0, 1) | Daily in spring; final by summer | **Fetch** a spring (stored as its hunt year)                                      | Public, structured, queryable. Same polite client as today.                                                                                                                     |
| Turkey brood survey                          | ArcGIS (`Public_Turkey_Poult_Summary`)               | Yearly                           | **Fetch**, with the turkey fetch                                                  | 5 rows a year; same host.                                                                                                                                                       |
| Deer by county (parked)                      | ArcGIS (`DeerHarvestReports`)                        | Daily in season                  | **Fetch**, when picked up                                                         | The adapter slot exists; nothing else to design.                                                                                                                                |
| WMA amenities and DNR page links             | ArcGIS (`WMA_HuntingOpportunities`)                  | Rarely                           | **Fetch**, plus per-land **staff overrides** that a refetch never changes         | Structured; but DNR's Y/N flags can be wrong, and staff know better for a given land.                                                                                           |
| North Georgia bear harvest, county and WMA   | PDF, one a year                                      | Yearly, summer                   | **Upload the PDF**, prefilled grid, staff complete and confirm; or type the grid  | The text layer drops empty cells, so no parser can be trusted alone. The PDF's own totals row checks the result. About 40 county rows and 15 WMA rows.                          |
| Deer rut map                                 | PDF + Tableau view, 159 counties                     | Once a decade                    | **Upload** JSON/CSV as a new map version; **edit form** for single-county fixes   | A fetch from Tableau's undocumented session API would break silently and runs once a decade; the transcribed JSON is checked by hand. A new DNR map is a new `rut_sources` row. |
| CWD Management Area counties                 | Web page list                                        | A few times a season             | **Edit form** (county picker, "since" date, DNR link)                             | Six counties; a scraper of a prose page is more work than the list. Can change mid-season, so it must not need a release.                                                       |
| Acorn (mast) survey                          | PDF, one a year                                      | Each September                   | **Edit form**: a 25-route grid of Good/Fair/Poor, started from last year's routes | 25 rows × 5 ratings. Typing is faster than checking a parser. The PDF may be attached for provenance.                                                                           |
| Acorn route → WMA table                      | (ours)                                               | When routes change               | **Edit form** on the same page                                                    | Our own judgement (Burnt Mountain and Blue Ridge Lake still to confirm).                                                                                                        |
| DNR name spellings → our lands (all sources) | (ours)                                               | When a fetch reports a new name  | **Edit form**, offered straight from a preview's "Not matched" list               | Today in code, so a new DNR spelling needs a release. Every fetch and the bear WMA table depend on it.                                                                          |

Not in scope: zone maps (they come from the booklet and stay a CLI step of the yearly booklet import) and the booklet
itself (already on the admin area).

**Network note.** The production server calls ArcGIS (`services6.arcgis.com`) only. Nothing fetches
`georgiawildlife.com` or `gadnrle.org`: PDFs are downloaded by a person and uploaded, so the fetch code never depends on
those hosts (which older cloud sessions couldn't reach with curl either).

## 4. The shared pattern: stage, preview, apply

### Data model (one create-only migration)

```ts
/** One attempt to load a source: staged, then applied or discarded. Append-only apart from `status`. */
export const dataLoads = sqliteTable(
  'data_loads',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sourceKey: text('source_key').notNull(), // "wma-summaries", "turkey", "bear-pdf", "rut", "cwd", "mast", "wma-info"
    /** The hunt year it covers; null for sources without one (rut, CWD, amenities). */
    seasonStartYear: integer('season_start_year'),
    /** fetch | upload | form | seed | restore */
    origin: text('origin').notNull(),
    /** staged | applied | discarded | superseded */
    status: text('status').notNull(),
    /** The applied load this one was previewed against; apply refuses if another was applied since (409). */
    baseLoadId: integer('base_load_id'),
    /** Where it came from: the layer URL, or the uploaded file's name and SHA-256, or "staff form". */
    sourceUrl: text('source_url'),
    fileName: text('file_name'),
    fileSha256: text('file_sha256'),
    /** The normalised input rows, exactly what `apply` reads. Small: at most a few hundred rows. */
    inputJson: text('input_json').notNull(),
    /** The preview: counts, changes, unmatched names, errors (block apply) and warnings (don't). */
    previewJson: text('preview_json').notNull(),
    createdAt: text('created_at').notNull(),
    createdBy: text('created_by'), // user id; "seed" for start-up loads
    appliedAt: text('applied_at'),
    appliedBy: text('applied_by'),
    /** Restore: the load whose input this one re-applies. */
    restoredFrom: integer('restored_from'),
  },
  (t) => [index('data_loads_source_idx').on(t.sourceKey, t.seasonStartYear, t.id)],
);

/** Staff-kept spellings: how a source names a place → our public land or hunt location name. */
export const placeAliases = sqliteTable('place_aliases', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  /** Normalised (upper case, collapsed spaces), as the source spells it. */
  sourceName: text('source_name').notNull().unique(),
  publicLandId: integer('public_land_id').references(() => publicLands.id, {
    onDelete: 'cascade',
  }),
  locationName: text('location_name'),
  /** true: the name is not one of ours (a private tract, a closed WMA); stop reporting it. */
  ignore: integer('ignore', { mode: 'boolean' }).notNull().default(false),
  version: integer('version').notNull().default(1),
});
```

- **Input, not output, is what's kept.** A load stores the rows as the source gave them (normalised), not the database
  rows they became. Applying is a deterministic function of the input plus our current lands and aliases, exactly as
  `seedMissingHarvest` replays `seed/harvest-YYYY.json` today. That keeps restore simple and lets an old load pick up a
  new alias.
- **Data rows name their load.** Every new table from the two plans (`county_rut`, `county_harvest`, `land_harvest`,
  `mast_surveys`, `county_notices`, `public_land_dnr_info`) gets a `load_id` column (FK to `data_loads`, no cascade).
  `harvest_stats` gets it by `ALTER TABLE … ADD COLUMN` (nullable; Drizzle emits a plain `ADD COLUMN`, no rebuild).
  The area page and detail sheets can then say "DNR, loaded Dec 5, 2026".
- **Migration.** Create-only plus one `ADD COLUMN`: check the generated SQL for `__new_` before committing, as the other
  plans require, because a table rebuild with foreign keys on would cascade-delete linked rows. Number: the next free
  one. The rut and county plans name `0013` and `0014`, but `0013` is now `drop_passkeys`, so each takes the next free
  number when it is built.
- **Aliases.** `place_aliases` is read on top of the profile's `harvest.areaAliases` (a staff alias wins). The profile
  ones stay for fresh clones; the seed export writes staff aliases to `seed/place-aliases.json` so they reach git.
- Staged loads are pruned: a staged or discarded load older than 30 days is deleted. Applied and superseded loads are
  kept (they are a few hundred KB a year in total).

### One adapter per source (API)

`src/services/data-sources/` holds a registry, `DATA_SOURCES`, with one adapter per source:

```ts
interface DataSourceAdapter<Input> {
  readonly key: SourceKey;
  readonly name: string; // "Turkey harvest (Game Check)"
  readonly ways: readonly ('fetch' | 'upload' | 'form')[];
  readonly seasonal: boolean;
  /** When DNR usually publishes, for the "due" hint. */
  readonly cadence: string;
  readonly inputSchema: z.ZodType<Input>;
  fetch?(season: number, deps): Promise<Input>; // ArcGIS
  parseUpload?(file: Uint8Array, name: string, season: number | null, deps): Promise<Input>; // PDF, JSON, CSV
  /** Matches names, runs checks and diffs against what is stored. Pure apart from reads. */
  preview(input: Input, season: number | null, deps): Promise<LoadPreview>;
  /** In one transaction: replace the source's rows for that season, write `load_id`, audit. */
  apply(input: Input, season: number | null, loadId: number, actor: AuditActor, deps): Promise<ApplySummary>;
  /** Recomputes what depends on it (harvest history, nearby-harvest cache). */
  afterApply?(deps): Promise<void>;
  /** The committed seed file for this source and season. */
  seedFile(season: number | null, deps): Promise<{ name: string; json: string }>;
}
```

- `LoadPreview` is the same shape for every source: counts (`added`, `changed`, `removed`, `unchanged`), the changed
  rows (key, before, after), `notMatched` names, `looseMatches` (name → land, method), `errors` and `warnings`. The Web
  renders it with one component.
- The current `importHarvestStats` splits into the adapter's `preview` (fetch, parse labels, resolve names, diff) and
  `apply` (backup, `replaceSeason`, links, history). The CLI `import-harvest` and seed loading call the same two
  functions, so there is one code path.

### Routes (all under `/api/admin/data`, new permission statement `data`)

| Route                                      | Permission        | Does                                                                                     |
| ------------------------------------------ | ----------------- | ---------------------------------------------------------------------------------------- |
| `GET /sources`                             | `data: ['read']`  | Every source: last applied load, seasons held, staged loads waiting, cadence             |
| `GET /sources/:key/loads`                  | `data: ['read']`  | A source's loads, newest first                                                           |
| `GET /loads/:id`                           | `data: ['read']`  | One load with its preview                                                                |
| `GET /sources/:key/current?season=`        | `data: ['read']`  | What is stored now, as the form's starting rows                                          |
| `POST /sources/:key/fetch { season }`      | `data: ['stage']` | Fetches and stages (10 an hour, like today's harvest import)                             |
| `POST /sources/:key/upload` (multipart)    | `data: ['stage']` | Parses a file and stages (10 an hour, `MAX_UPLOAD_MB`)                                   |
| `POST /sources/:key/form { season, rows }` | `data: ['stage']` | Stages rows typed in a form                                                              |
| `POST /loads/:id/apply`                    | `data: ['apply']` | Applies a staged load if no other load was applied since its preview (else 409)          |
| `POST /loads/:id/discard`                  | `data: ['stage']` | Discards a staged load                                                                   |
| `POST /loads/:id/restore`                  | `data: ['apply']` | Stages a new load with this applied load's input (`origin: restore`), shown as a preview |
| `GET /sources/:key/seed?season=`           | `data: ['read']`  | Downloads the seed file for that source and season, to commit                            |
| `GET/POST/PUT/DELETE /aliases`             | `data: ['apply']` | Place aliases (versioned, audited)                                                       |

- `data: ['read', 'stage', 'apply']`, granted to `admin`. Today's `harvestStats: ['run']` is replaced by it (its one
  route moves); keeping the two apart lets a future "editor" role stage loads that an admin applies.
- Every route starts with `allow(...)` before its validator, so `admin-routes.test.ts` and
  `admin-permissions.test.ts` cover them without new code.
- **Apply** takes a backup (`stores.backup('before-<source>-<season>')`), writes in one transaction (rows, `load_id`,
  the load's `status` → `applied`, the previous applied load → `superseded`, one audit entry `data.apply` with the
  counts, never the rows), then runs `afterApply`. Staged loads based on the old one become stale and must be
  re-previewed (the 409 says so).
- Fetches stay synchronous in the request, as today: a turkey spring is three layers of a page or two each, about a
  minute at `HARVEST_STATS_RPM` = 4. The preview is stored, so apply is quick and the page can be reloaded.
- Public ETags already hash the data they serve, so they change after an apply. The Web's `refreshAfterWrite` adds
  the new public keys (`rut`, `nearby-harvest`, `county-harvest`, `county-notices`) as each is built.

### Staff overrides that a refetch keeps

Only the WMA amenities need them (staff know a land has a boat ramp that DNR's layer misses). `public_land_dnr_info`
gets an `origin` (`fetch` | `manual`) per row, like hunts: staff edits make it `manual`, a fetch never changes a manual
row and its preview lists it under "Kept staff edits, DNR now says …". The other sources are DNR's own figures, so staff
correct them by staging a new load (form or upload), never by editing one row behind the source's back.

### Checks (errors block apply; warnings don't)

| Source        | Errors                                                                                                | Warnings                                                                                        |
| ------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| All           | Input doesn't match its schema; unknown county; season outside 2000–next year                         | Names matched loosely; names not matched (shown with a "Match to…" picker)                      |
| WMA summaries | No rows for the season                                                                                | Unparsed hunt labels; statistics linked to no hunt (as today's summary lists)                   |
| Turkey        | A county or WMA twice in one spring; negative counts                                                  | A county's gobblers moved more than 3× from last spring; the spring is still running ("so far") |
| Bear PDF      | County or WMA legal F + M doesn't match the totals row staff typed from the PDF; any column total off | A county outside the bear zones and their neighbours                                            |
| Rut           | Not exactly 159 counties; a peak week that isn't one of the 11 DNR weeks                              | More than 10 counties changed week (a new map, not a fix?)                                      |
| CWD           | none                                                                                                  | The list grows by more than 5 counties at once                                                  |
| Mast          | A rating that isn't Good, Fair, Poor or blank                                                         | A route with no land and no ecoregion                                                           |
| Amenities     | none                                                                                                  | A land lost its DNR page link                                                                   |

## 5. Source by source

### 5.1 WMA hunt summaries (exists; first on the new page)

- **Fetch season** (default: the latest completed hunt year). The preview shows rows fetched, statistics that would be
  stored, added / changed / removed against the stored season (keyed by `sourceObjectId` + animal), loose and missing
  name matches, and how many hunts would gain or lose history.
- Apply runs today's `replaceSeason`, links and `refreshHarvestHistory`.
- "Download seed file" gives `seed/harvest-YYYY.json` in today's format.

### 5.2 Turkey harvest and broods (fetch)

- One adapter, `turkey`, fetching three things for a **spring** and storing them under its hunt year (spring 2026 =
  2025): county layer 0, WMA layer 1, and that year's brood survey row per region. Same client as
  `infra/harvest/arcgis.ts` (one `RateLimiter` key `arcgis` for all layers, so turkey and WMA fetches can't stack up).
- The form asks for the spring, not the hunt year ("Spring 2026 (hunt year 2025–26)"), because that is how DNR labels
  it. A spring still running is fetched and stored, flagged `partial`, and left out of averages (county plan, section
  10); the preview says so.
- WMA rows go through the resolver and `place_aliases`; unmatched WMAs appear with "Match to…".
- Deer by county, when it leaves the parked list, is a second adapter on the same client.

### 5.3 North Georgia bear harvest (PDF upload, prefilled grid)

1. Staff download the year's PDF from DNR and upload it with its year.
2. The API reads the text layer (pdf.js, as the booklet does) and finds the county and WMA tables. Each row's numbers
   are placed into columns only when that is certain: a row with a value in every column is taken as is; a row with
   fewer numbers is solved by trying every placement of the empty cells and keeping it only if **exactly one**
   placement satisfies the row's own sums (total harvest = female + male + illegal; total mortality = total harvest +
   roadkill and the other mortality columns, checked against the 2025 PDF's column list at build time). Anything else
   is left blank and flagged "type this row".
3. The Web shows the grid (county or WMA, then the columns), with flagged rows highlighted, the totals row typed by
   staff from the PDF, and live sums under each column. Staff fix or fill rows and stage it. Only legal female and male
   are used by the app; the other columns are kept to check the sums.
4. Apply refuses unless the column totals equal the totals row.

Without a PDF, staff can type or paste the grid (tab-separated, from a spreadsheet) into the same form; it starts from
last year's county and WMA names with blank numbers. WMA names go through `place_aliases`.

The PDF is not stored; its name and SHA-256 are, with the DNR URL staff pasted (optional).

### 5.4 Deer rut map (upload or form)

- **A new DNR map** (once a decade): upload the transcribed JSON (the format of `rut-counties-draft.json`) or a CSV
  (`county,peak_start,low_sample`). It stages a new **`rut_sources` row** (name, URL, key). Apply makes it the active
  source. Restore = re-activate the earlier source, which is never deleted.
- **A fix** (one county's week, or a "Less certain" flag that DNR adds): the form lists the 159 counties of the active
  source with a week picker (the 11 DNR weeks) and a low-sample switch; changed rows are previewed as usual.
- No Tableau fetch: it runs once a decade and depends on an undocumented session API. The README's curl steps stay in
  the rut plan for the person transcribing.

### 5.5 CWD Management Area (form)

- The form is a county multi-select with a "since" date per county and the DNR page link, prefilled with the current
  list. The preview lists counties added and removed, and **which public lands and deer hunts gain or lose the CWD badge**
  (the useful check: "Lowndes added: these 2 lands, these 14 deer hunts").
- This replaces the county plan's separate small admin page (its section 8.1): same data, one place for staff. The
  permission becomes `data`, not `lookup: update`.

### 5.6 Acorn survey (form)

- A grid of routes for a season: route, ecoregion, white oak, red oak, chestnut oak, total oak, hickory (Good, Fair,
  Poor, or blank), started from last year's routes. Paste from a spreadsheet works. The PDF may be attached for its
  checksum, not parsed.
- The **route → land** table is a second tab: each route's public land (or none, then its ecoregion is shown,
  "Region-wide"). It is ours, so it is edited directly (versioned, audited), not staged.

### 5.7 WMA amenities (fetch with staff overrides)

- Fetch the whole `WMA_HuntingOpportunities` layer (no season). Match on `Crosswalk`, then `place_aliases`. The preview
  lists lands whose camping, ADA, boat ramp or links change, kept staff edits, and names not matched.
- On the public land edit page, an **Amenities** panel shows the fetched values with a "Set by staff" switch per land
  (makes the row `manual`) and "Use DNR's values" to go back.

## 6. Web

- **Admin nav:** "Data sources" (permission `data: ['read']`), below "Booklet imports".
- **Data sources page** (`src/pages/admin/data/DataSourcesPage.tsx`): a table of sources: name, seasons held, last
  applied (when, by whom, how: fetched / uploaded / typed / seed), a **Due** badge when DNR's usual publishing month
  has passed with no load for it (from `cadence`), and a **Waiting for review** badge for staged loads. Booklet imports
  is listed too, linking to its own page.
- **Source page** (`/admin/data/$key`): the actions the source allows (Fetch season…, Upload…, Edit…), then its loads
  (when, season, origin, who, counts, status) with **Preview**, **Restore** on applied and superseded loads, and
  **Download seed file**.
- **Preview page** (`/admin/data/loads/$id`): one shared component (`LoadPreviewView`): count badges, errors
  (red, Apply disabled) and warnings, the changed rows in a table (filter: added / changed / removed; before → after
  per cell), loose matches to confirm and names not matched, each with a **Match to…** land picker (saves an alias,
  then re-previews), and **Apply** / **Discard**. A 409 on apply shows "Another load was applied since this preview"
  with **Preview again**.
- **Forms:** `GridForm` (Mantine table of inputs, paste from spreadsheet, live column sums, "Start from last season")
  serves bear, mast and the rut fix form; a county multi-select serves CWD.
- Queries and writes go in `src/admin/api.ts` (keys start with `'admin'`); after apply or restore call
  `refreshAfterWrite`.
- Tests: Vitest for the preview component (errors disable Apply, a 409 shows the stale message), the grid's paste and
  sums; e2e on the staff server: fetch is never called (the e2e env turns ArcGIS off), so the e2e test stages a CWD
  form load, previews, applies, sees the badge on a deer hunt, then restores the earlier list.

## 7. Seeds, production and git

- Start-up loading stays as it is: a seed is loaded only when the database has nothing for that source and season, so
  a production apply is never overwritten by an older committed file. Each seed load records a `data_loads` row with
  origin `seed`, so every source's history starts somewhere.
- After an apply in production, staff press **Download seed file** and Anthony commits it (or a developer runs
  `npm run db:seed -- --export`, which writes every source's seeds and `seed/place-aliases.json`). Fresh clones,
  worktrees and e2e servers then match production. Committing remains a person's step: the server never writes to the
  repository.
- Restore and rollback are inside the app. A database backup is still taken before every apply, for the rare case the
  app's restore can't cover (a bad migration, a bad adapter).

## 8. Not in this plan

- **Scheduled fetches.** DNR publishes most of these once a year; the "Due" badge is enough at first. A later cron
  (see the AWS plan) could stage a fetch weekly in turkey season and email staff when its preview has changes, never
  apply it.
- A preview step for booklet imports. The booklet already has verification, pending staff rows and its own history.
- Zone maps from the admin area (a CLI step of the yearly booklet import).
- Storing uploaded PDFs. Only their name, checksum and the DNR URL are kept.

## 9. Build order (one PR each)

1. **Framework, with WMA hunt summaries moved onto it:** migration (`data_loads`, `place_aliases`,
   `harvest_stats.load_id`), adapter registry, `data` permission (replacing `harvestStats`), routes, seed loads
   recorded, the Data sources, source and preview pages, alias picker. `import-harvest` CLI uses the adapter.
   Tests: route walk, apply conflict (409), restore, alias re-preview.
2. **CWD form** (with the county plan's step 7): the smallest new source, and the e2e test above.
3. **Rut** (with the rut plan's step 1): `load_id` on `county_rut`, JSON/CSV upload, fix form.
4. **Bear** (with the county plan's step 1): `GridForm`, PDF prefill with the unique-placement rule, totals check.
   Unit tests on the 2024 and 2025 PDFs' text (fixtures), including rows with empty cells.
5. **Turkey** (with the county plan's step 3): ArcGIS adapter for the three layers, spring ↔ hunt year, partial spring.
6. **Acorn survey** (with the county plan's step 8): grid form and route → land table.
7. **WMA amenities** (with the county plan's step 9): fetch adapter, staff overrides on the land edit page.
8. **Docs:** API/CLAUDE.md (a "Data sources" section replacing the per-import notes), root CLAUDE.md (admin UI),
   README (the yearly checklist: which sources to load when), DESIGN.md (admin screens). Move this plan to
   `docs/history/`.

Steps 2–7 each go in the same PR as the data step of their own plan, so no source is built without its admin way in.

## 10. Open questions for Anthony

1. **Who applies?** The plan gives `stage` and `apply` to admins only today. Should a future "editor" role stage loads
   for an admin to apply, or is one role enough for now? (Recommended: one role now; the split costs nothing later.)
2. **Due reminders:** is the "Due" badge on the Data sources page enough, or do you want an email when a source is
   due? (Recommended: badge only until the site is deployed.)
3. **Committing production data:** happy for seeds to stay a manual download-and-commit, or should the deployment
   push them back to the repository some other way? (Recommended: manual; the server never writes to git.)
