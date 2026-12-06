# Plan: keep every harvest and area data source up to date from the admin area

> **Historical record** (December 2026). It predates any later change to data sources; current rules are in
> [API/CLAUDE.md](../../API/CLAUDE.md) ("Data sources" and each source's section), [CLAUDE.md](../../CLAUDE.md) (admin
> UI) and [DESIGN.md](../../DESIGN.md) (admin screens). How each step was built is under "As built" in section 10.

Status: **Done**, except step 3. PRs: #50 (framework), #51 (CWD form), #52 (checker and badges), #53 (turkey), #54
(WMA amenities), #55 (rut), #56 (acorn survey), #57 (bear) and the docs PR that moved this plan here. Step 3 (S3
archive and seed sync) waits for the AWS deployment and is now its own plan:
[raw source files in S3](../plans/2026-12-source-archive-s3.md). Builds the admin side of the
[deer rut](../history/2026-12-deer-rut/README.md) (built) and [county harvest](../history/2026-12-county-harvest/README.md) (built) plans, and moves the WMA
hunt summary import we already have onto the same footing.

**Reviewed Dec 5, 2026, after the rut, county harvest and land outline plans were built.** Those plans built their
sources from committed seed files, each with its own start-up rule, before this framework existed. The sections below
were corrected for that and for how step 1 was built; section 12 lists what changed and why.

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
- **The server checks every source for new data on its own**, once a day at most, with cheap conditional requests
  (ArcGIS layers' last-edit date, the DNR pages' ETag and Last-Modified, a hash of what was fetched). When a source
  that can be fetched has changed, it downloads it, slowly and one request at a time, and stages a load for staff to
  review. When a PDF changed, it downloads it and stages what it could read, for staff to finish. Nothing is applied
  without a person (section 6).
- **Every raw file is archived to S3** (ArcGIS responses, PDFs, uploads, the CWD page), named by its SHA-256, so any
  load can be checked against what DNR published and re-read after a parser fix. Applied loads also write their seed
  file to S3, and a weekly GitHub Action opens a PR with the changed seed files (section 7).
- The booklet import keeps its own flow (upload, verify, pending staff rows). It already has provenance and protects
  staff edits; it gets a link from the new page, nothing more.

## 2. What exists today

Before step 1 (Dec 5, 2026):

| Data                           | How it got in                                                                                     | Start-up rule                                                              | Admin screen?                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------- |
| Hunts (booklet PDF)            | `POST /api/admin/imports` (multipart), CLI `verify-booklets` / `extract`                          | Missing hunt years from `seed/hunts-YYYY.json`                             | **Yes**, Booklet imports page |
| WMA hunt summaries (ArcGIS)    | `POST /api/admin/harvest-stats/import { year }`, CLI `import-harvest`                             | Missing seasons from `seed/harvest-YYYY.json`                              | **No** (API only)             |
| Zone maps (booklet PDF)        | CLI `extract-zones`                                                                               | Missing years                                                              | No                            |
| Public lands, shapes, lookups  | Admin forms and shape upload; CLI `import-locations`, `import-geometries`                         | Locations file                                                             | Yes                           |
| Land outlines (DNR, PAD-US)    | CLI `import-land-shapes`; staff shapes win per land, staff can hide and restore the published one | Reloaded when the file's SHA-256 changes (`seed_files`)                    | Per land (outline panel)      |
| Name aliases for DNR spellings | `harvest.areaAliases` and `outlines.aliases` in `config/profiles/georgia.ts` (code)               | n/a                                                                        | No                            |
| Deer rut map                   | `seed/rut-ga.json`, transcribed by hand                                                           | Loaded when no stored map has its key                                      | No                            |
| CWD counties                   | `seed/county-notices.json`, by hand                                                               | **Replaced whenever the file differs**                                     | No                            |
| Bear harvest (PDF)             | `seed/bear-harvest-ga.json`, transcribed by hand                                                  | **Reloaded whenever the file differs**                                     | No                            |
| Turkey harvest and broods      | CLI `import-turkey` (ArcGIS), `seed/turkey-spring-YYYY.json`                                      | Missing springs                                                            | No                            |
| WMA amenities                  | CLI `import-wma-info` (ArcGIS), `seed/wma-info.json`                                              | **Reloaded whenever the file differs**                                     | No                            |
| Acorn survey                   | `seed/mast-ga.json`, transcribed by hand; ecoregions from EPA                                     | **Reloaded whenever the file differs**; ecoregion placement every start-up | No                            |

Three things follow:

1. **The WMA harvest import had no screen**, so "the same as the ArcGIS statistics" meant a CLI or a raw API call. It
   is the first source on the new page, and it proves the pattern on data we already have.
2. **Hand-transcribed seeds only reach production through a release.** That works for a developer, not for staff. Each
   source needs a way in from the admin area, and the committed seed stays as the fresh-clone copy (section 7).
3. **"Reloaded whenever the file differs" would undo a staff apply** at the next deploy, if the committed file is
   older than what staff applied. Each source that moves onto the framework drops its own start-up loader for the
   shared seed rule in section 7, which never overwrites a staff load.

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
| Acorn (mast) survey                          | PDF, one a year                                      | Each September                   | **Edit form**: a 25-route grid of Good/Fair/Poor, started from last year's routes | 25 rows × 5 ratings. Typing is faster than checking a parser. The PDF is archived (section 7).                                                                                  |
| Acorn route → WMA table                      | (ours)                                               | When routes change               | **Edit form** on the same page                                                    | Our own judgement (Burnt Mountain and Blue Ridge Lake still to confirm).                                                                                                        |
| DNR name spellings → our lands (all sources) | (ours)                                               | When a fetch reports a new name  | **Edit form**, offered straight from a preview's "Not matched" list               | Today in code, so a new DNR spelling needs a release. Every fetch and the bear WMA table depend on it.                                                                          |

Not in scope: zone maps (they come from the booklet and stay a CLI step of the yearly booklet import), the booklet
itself (already on the admin area), and land outlines (staff already correct them per land; DNR and USGS publish new
versions every few years, so `import-land-shapes` stays a CLI step; a fetch adapter can come later if that changes).

**Network note.** The production server calls ArcGIS (`services6.arcgis.com`) and, for the checker (section 6), DNR's
pages and PDFs on `georgiawildlife.com` and `gadnrle.org`: metered, conditional requests, per the Dec 5 decision
(section 11). Every fetch stays optional: a person can always download a file and upload it, so no load depends on
those hosts being reachable (older cloud sessions couldn't reach them with curl). Tests never call any of them.

## 4. The shared pattern: stage, preview, apply

### Data model (built in step 1: migration `0025_data_sources`, create-only)

`data_loads`: one attempt to load a source, staged, then applied or discarded. Append-only apart from `status`,
`preview_json` (a re-preview) and the applied fields.

| Column                                   | Holds                                                                                                     |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `source_key`                             | `wma-summaries` today; later `turkey`, `bear`, `rut`, `cwd`, `mast`, `wma-info`                           |
| `season_start_year`                      | The hunt year it covers; null for sources without one (rut, CWD, amenities)                               |
| `origin`                                 | `fetch` \| `upload` \| `form` \| `seed` \| `restore` \| `auto` (staged by the daily check, section 6)     |
| `status`                                 | `staged` \| `applied` \| `superseded` \| `discarded`                                                      |
| `base_load_id`                           | The applied load it was previewed against; apply refuses if another was applied since (409)               |
| `source_url`, `file_name`, `file_sha256` | Where it came from: the layer URL, or an uploaded or seed file's name and SHA-256                         |
| `input_sha256`                           | Hash of the input, ignoring when it was fetched: the seed rule and the checker compare it                 |
| `archive_keys_json`                      | Raw files behind it in the source archive (section 7)                                                     |
| `input_json`                             | The normalised input rows, exactly what apply reads. Small: at most a few hundred rows                    |
| `preview_json`                           | Counts, changed rows (at most 2,000), facts, unmatched and loose names, errors and warnings               |
| `created_*`, `applied_*`                 | When and who, with a label kept beside the user id (`created_by_label`), so a deleted account still reads |
| `restored_from`                          | Restore: the load whose input this one re-applies                                                         |

`place_aliases`: staff-kept spellings, how a source names a place → a public land, a hunt location name, or `ignore`
(not one of ours: a private tract, a closed WMA; stop reporting it). `source_key` is the resolver's normalised key
(unique), `source_name` as typed; versioned and audited (`alias.create`, `alias.update`, `alias.delete`).

- **Input, not output, is what's kept.** A load stores the rows as the source gave them (normalised), not the database
  rows they became. Applying is a deterministic function of the input plus our current lands and aliases. That keeps
  restore simple and lets an old load pick up a new alias.
- **No `load_id` on data rows** (changed in step 1). "Which load is this from" is the latest applied load of that source
  and season, which `data_loads` answers on its own. A column on every data table would need a table rebuild for
  `harvest_stats` and would go stale whenever a store rewrites rows outside a load (merges, re-links). The area page can
  still say "DNR, loaded Dec 5, 2026" from `GET /sources`.
- **Migration.** Check the generated SQL for `__new_` before committing, as the other plans require, because a table
  rebuild with foreign keys on would cascade-delete linked rows.
- **Aliases.** `place_aliases` is read on top of the profile's `harvest.areaAliases` (a staff alias wins). Step 1
  reads them for the WMA summaries only; each later source reads them as it moves over (the bear WMA table, turkey, the
  amenities and acorn routes all match through `createAreaResolver`). The profile ones stay for fresh clones; the
  seed export will write staff aliases to `seed/place-aliases.json` (step 3).
- The daily check keeps its own state in `source_checks` (step 2, with the checker): `source_key`, `probe` (a layer
  URL or page URL), `etag`, `last_modified`, `data_last_edit` (ArcGIS), `content_sha256`, `checked_at`, `changed_at`,
  `failures`, `next_check_at`. It is housekeeping, not history, so rows are updated in place.
- Staged loads are pruned at start-up: a staged or discarded load older than 30 days is deleted. Applied and
  superseded loads are kept (a few hundred KB a year in total).

### One adapter per source (API)

`src/services/data-sources/` holds a registry, `DATA_SOURCES` (`registry.ts`), with one adapter per source
(`types.ts`, built in step 1):

```ts
interface DataSourceAdapter<I> {
  readonly key: SourceKey;
  readonly name: string; // "WMA hunt summaries"
  readonly description: string;
  readonly publisher: string; // "Georgia DNR"
  readonly seasonal: boolean;
  readonly inputSchema: z.ZodType<I>;
  inputHash(input: I): string; // what the source said, not when it was fetched
  canFetch(deps): boolean; // e.g. HARVEST_STATS_URL=off
  fetch?(season: number | null, deps): Promise<Fetched<I>>; // input + raw files to archive
  preview(input: I, season: number | null, deps): Promise<LoadPreview>; // writes nothing
  apply(
    input: I,
    season: number | null,
    deps,
    actor: AuditActor,
  ): Promise<void>; // and what depends on it
  storedSeasons(deps): Promise<number[]>;
  hasData(season: number | null, deps): Promise<boolean>; // data loaded before loads were recorded
  seeds(deps): Promise<SeedEntry<I>[]>; // the committed seed files
  afterSeeds?(applied: boolean, deps): Promise<void>;
  seedFile(
    input: I,
    season: number | null,
    meta,
    deps,
  ): { name: string; text: string };
}
```

Later steps add what their sources need: `parseUpload?` (step 5, rut; step 6, bear), a form's starting rows
(`current?`, step 4, CWD), and `probes?` / `expected` for the checker (step 2). Each lands with its first user.

- `LoadPreview` is the same shape for every source: counts (`added`, `changed`, `removed`, `unchanged`), the changed
  rows (key, label, before and after cells), `facts` (labelled numbers, e.g. "Rows from the source"), `notMatched`
  names, `looseMatches` (name → land, method), `errors` and `warnings`. The Web renders it with one component.
- `importHarvestStats` is split into `prepareHarvestSeason` (parse labels, resolve names) and `storeHarvestSeason`
  (`replaceSeason`, links, history). The adapter's `preview` diffs the prepared season against what is stored; its
  `apply` stores it. The service functions `stageFetch`, `applyLoad` (one at a time per source, backup first),
  `restoreLoad`, `discardLoad`, `refreshPreview` and `syncSeedLoads` (`loads.ts`) are what the routes, the CLI
  `import-harvest` and start-up call, so there is one code path.

### Routes (all under `/api/admin/data`, new permission statement `data`)

| Route                                          | Permission                     | Does                                                                                   | Step |
| ---------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------- | ---- |
| `GET /sources`                                 | `data: ['read']`               | Every source: ways in, seasons held, last applied load, staged loads waiting           | 1    |
| `GET /sources/:key/loads`                      | `data: ['read']`               | A source's loads, newest first (`?season=`, `?limit=`)                                 | 1    |
| `GET /loads/:id`                               | `data: ['read']`               | One load with its preview                                                              | 1    |
| `POST /sources/:key/fetch { season }`          | `data: ['stage']`              | Fetches, archives the raw rows and stages (10 an hour, as the old harvest import); 201 | 1    |
| `POST /loads/:id/apply`                        | `data: ['apply']`              | Applies a staged load if no other load was applied since its preview (else 409)        | 1    |
| `POST /loads/:id/discard`                      | `data: ['stage']`              | Discards a staged load                                                                 | 1    |
| `POST /loads/:id/preview`                      | `data: ['stage']`              | Previews a staged load again against what is stored now (after a 409, or a new alias)  | 1    |
| `POST /loads/:id/restore`                      | `data: ['apply']`              | Stages a new load with an applied or superseded load's input (`origin: restore`)       | 1    |
| `GET /loads/:id/seed`                          | `data: ['read']`               | Downloads that load's seed file, to commit                                             | 1    |
| `GET /loads/:id/files/:n`                      | `data: ['read']`               | Downloads one of the load's archived raw files                                         | 1    |
| `GET/POST /aliases`, `PUT/DELETE /aliases/:id` | `data: ['read']` / `['apply']` | Place aliases (versioned, audited; DELETE takes `?version=`)                           | 1    |
| `POST /sources/:key/check`                     | `data: ['stage']`              | Runs the source's probes now, metered as the daily check (section 6; 10 an hour)       | 2    |
| `GET /sources/:key/current?season=`            | `data: ['read']`               | What is stored now, as the form's starting rows                                        | 4    |
| `POST /sources/:key/form { season, rows }`     | `data: ['stage']`              | Stages rows typed in a form                                                            | 4    |
| `POST /sources/:key/upload` (multipart)        | `data: ['stage']`              | Parses a file and stages (10 an hour, `MAX_UPLOAD_MB`)                                 | 5    |

- `data: ['read', 'stage', 'apply']`, granted to `admin`. It replaced `harvestStats: ['run']` in step 1 (its one
  route, `POST /api/admin/harvest-stats/import`, is gone); keeping the actions apart lets a future "editor" role stage
  loads that an admin applies.
- Every route starts with `allow(...)` before its validator, so `admin-routes.test.ts` and
  `admin-permissions.test.ts` cover them without new code.
- **Apply** runs one at a time per source, takes a backup (`stores.backup('before-<source>-<season>')`), checks that the
  load's `base_load_id` is still the current applied load (else 409), writes the data through the adapter, then marks
  the load `applied` and the previous one `superseded` with one audit entry `data.apply` (counts and the load it
  replaced, never the rows). A preview with errors is refused (400). Staged loads based on the old one become stale and
  must be previewed again (the 409 says so).
  - The data write and the load's status are two steps, not one transaction: a source's stores each run their own
    transaction (`replaceSeason`, links, history). The per-source queue and the conflict check keep them in order; a
    crash between the two leaves the data applied and the load staged, and applying it again is harmless.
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

Built in step 1.

- **Fetch season** (default: the latest completed hunt year: last year until February, then the year before). The
  preview shows rows fetched, other species skipped, statistics that would be stored and the hunts they describe,
  added / changed / removed against the stored season (keyed by `statKey`: place, animal, weapon, dates, tags), loose
  and missing name matches, and names staff marked "not one of ours".
- Warnings: unparsed hunt labels (each once, with a count), unmatched names, statistics that describe none of the
  season's hunts, and a season older than our booklets (it only feeds later seasons' history). Error: no rows.
- Apply runs `replaceSeason`, links and `refreshHarvestHistory`.
- "Seed file" gives `seed/harvest-YYYY.json` in the committed format.

### 5.2 Turkey harvest and broods (fetch)

- One adapter, `turkey`, fetching three things for a **spring** and storing them under its hunt year (spring 2026 =
  2025): county layer 0, WMA layer 1, and that year's brood survey row per region. Same polite client as
  `ArcgisClient` (`infra/harvest/arcgis-client.ts`, one `RateLimiter` at `HARVEST_STATS_RPM`, so turkey and WMA fetches can't stack up).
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

The PDF is archived (section 7) and the load keeps its SHA-256, so the preview can link to the exact file read.

### 5.4 Deer rut map (upload or form)

- **A new DNR map** (once a decade): upload the transcribed JSON (the format of `API/seed/rut-ga.json`) or a CSV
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
- This is the county plan's small admin page (its section 8.1), which wasn't built: CWD shipped from
  `seed/county-notices.json` only. Same data, one place for staff; the permission is `data`, not `lookup: update`.
- Its start-up loader (`seedCountyNotices`, "replace whenever the file differs") gives way to the shared seed rule
  (section 7), so a county staff add mid-season survives the next deploy.
- **As built (step 4):** source `cwd`, a form (one row per county: name, optional "since" day, remove; an "Add a
  county" box; DNR page and "as of" date) started from the applied list (`GET /sources/:key/current`), staged by
  `POST /sources/:key/form`. The preview's rows are counties with their public lands; its facts count the latest hunt
  year's deer hunts gaining or losing the notice (totals, not per county: one hunt can span several). Counties are
  checked against Georgia's 159 in `seed/ga-counties.geojson`, not the county lookup, which grows on its own when a
  name is first stored. The page check (hashing DNR's CWD page) joins the checker in step 2.

### 5.6 Acorn survey (form)

- A grid of routes for a season: route, ecoregion, white oak, red oak, chestnut oak, total oak, hickory (Good, Fair,
  Poor, or blank), started from last year's routes. Paste from a spreadsheet works. The PDF (downloaded by the daily check, or
  uploaded) is archived (section 7), not parsed.
- The **route → land** table is a second tab: each route's public land (or none, then its ecoregion is shown,
  "Region-wide"). It is ours, so it is edited directly (versioned, audited), not staged.

### 5.7 WMA amenities (fetch with staff overrides)

- Fetch the whole `WMA_HuntingOpportunities` layer (no season). Match on `Crosswalk`, then `place_aliases`. The preview
  lists lands whose camping, ADA, boat ramp or links change, kept staff edits, and names not matched.
- On the public land edit page, an **Amenities** panel shows the fetched values with a "Set by staff" switch per land
  (makes the row `manual`) and "Use DNR's values" to go back.

## 6. Knowing when DNR has new data, and fetching it automatically

Decided (Anthony, Dec 5): a badge is enough, and anything that can be downloaded from its source should be, without a
person asking, as long as access is metered.

### How "new data" is decided, per source

Every check is a cheap, conditional probe first. A full download happens only when the probe says something changed,
and a load is staged only when the downloaded rows' hash differs from the last applied load's input. So a layer that
DNR re-saved without changing figures stages nothing.

| Source                      | Probe (how often)                                                                                                                                                                                                                                                            | When it changed                                                                                                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WMA hunt summaries          | The layer's `?f=json`: `editingInfo.dataLastEditDate` (weekly; daily Feb–May, when the season's summaries appear)                                                                                                                                                            | Query counts per season (`returnCountOnly`), download only the seasons whose count or rows changed, stage one load per season                                                     |
| Turkey harvest, broods      | `dataLastEditDate` of county, WMA and poult layers (daily Mar 20–May 31 while Game Check updates daily; weekly to Sept; monthly after). Checked Dec 5: the turkey county layer gives it (last edit Oct 9, 2026)                                                              | Download that spring's rows; a spring still running is staged as "so far" and the badge says "Spring 2027 so far"                                                                 |
| WMA amenities               | `dataLastEditDate` (monthly)                                                                                                                                                                                                                                                 | Download the layer, stage                                                                                                                                                         |
| Deer by county (when built) | `dataLastEditDate` (as turkey, in deer season)                                                                                                                                                                                                                               | As turkey                                                                                                                                                                         |
| Bear harvest PDF            | DNR's [Harvest Summaries](https://georgiawildlife.com/harvest-summaries) page with `If-None-Match` / `If-Modified-Since` (weekly Jun–Oct, monthly after). Its bear links are listed; a link not seen before, or a known one whose `HEAD` ETag or Last-Modified moved, is new | Download the PDF, archive it, stage the prefilled grid with status **Needs typing**. Checked Dec 5: the 2025 PDF answers with `ETag` and `Last-Modified: Mon, 14 Sep 2026`        |
| Acorn survey PDF            | DNR's hunting pages for a "Mast Survey" link, conditional (weekly Sep–Nov)                                                                                                                                                                                                   | Download and archive it; the badge says **New survey, needs typing** with a link to the archived PDF                                                                              |
| Rut map PDF                 | `HEAD` of the rut PDF (monthly)                                                                                                                                                                                                                                              | Archive it; badge **DNR changed the rut map file**. No staging: a new map is transcribed by a person                                                                              |
| CWD counties                | The [CWD page](https://georgiawildlife.com/CWD), conditional (weekly; daily Oct–Jan). Its main text is hashed (navigation and scripts stripped), so a changed menu doesn't count                                                                                             | Archive the page. The county names in it are matched against our 159; if the set differs from the stored list, a suggested load is staged (form origin `auto`) for staff to check |

When a probe can't tell (no ETag, no Last-Modified, no `dataLastEditDate`), the checker falls back to downloading
and hashing, at the slowest cadence in the table.

### The badge

One per source on the Data sources page, worked out from `source_checks`, the source's loads and its expected
calendar (each adapter's `expected` months, e.g. bear: summary for the fall season by September):

- **Up to date:** the last check found nothing newer than the applied load.
- **New data to review:** an automatic load is staged and waiting. Opens its preview.
- **Needs typing:** a new PDF was downloaded (bear, acorns); the staged grid is incomplete.
- **Expected:** the usual publishing month has passed and the checks have found nothing yet. Informational only:
  DNR publishes late some years.
- **Check failing:** the last 3 checks failed (with the error and when it last worked).

The admin nav shows a count beside "Data sources" when anything is waiting.

### Metered access

- One checker, `services/data-sources/check.ts`, run by a timer in the API process once a day at a random minute
  between 2 and 5 AM Eastern (one app instance on Lightsail, so no lock needed; a second instance would need one). The
  same code runs on demand from a source page ("Check now", 10 an hour) and as `npm run data:check`.
- **One request at a time**, through the existing `RateLimiter`, one key per host: ArcGIS at `HARVEST_STATS_RPM`
  (4 a minute) and DNR's web hosts at `DNR_WEB_RPM` (2 a minute), plus jitter. `Retry-After` is honoured, at most two
  retries, and a source that fails backs off (1, 2, 4, then 7 days) before it is tried again.
- **A request budget per run** (`DATA_CHECK_MAX_REQUESTS`, 40): a quiet day costs about ten small probes; a run that
  would go over the budget stops and carries on the next night.
- Only the fields we use are requested; responses are compared before anything heavier is asked for. Generic
  `User-Agent`, as today.
- Off unless `DATA_CHECKS=on`. Tests, e2e servers and developer machines leave it off; production turns it on.
- **Never applied automatically.** An automatic load is staged like any other and waits for Apply. If staff find
  every clean turkey preview tiresome in April, an "apply when the preview has no errors and no warnings" switch per
  source can come later.

## 7. Raw source archive (S3) and seeds

### Archive

Every raw file the app reads is kept, so a load can be verified against exactly what DNR published, and re-read after
a parser fix without asking DNR again:

- ArcGIS query responses (gzipped JSON), downloaded PDFs, staff uploads (PDF, JSON, CSV) and the CWD page's HTML.
- Key: `raw/<source>/<sha256>.<ext>`, so the same file is stored once however often it's fetched. `data_loads.archive_keys_json`
  lists a load's files; the preview links to them ("Source file, fetched Dec 5, 2026").
- Port `SourceArchive` (`put`, `get`) with two adapters: a folder (`SOURCE_ARCHIVE_DIR`, default
  `data/source-archive/`, git-ignored; built in step 1) for developers, e2e and production until step 3, and S3.
- Step 1 archives what a fetch returned (the season's rows as JSON), not each ArcGIS page: the pages are an artefact of
  paging, and the rows are what the load reads. PDFs and uploads are archived as sent.
- **Bucket:** a second bucket beside the AWS plan's `ga-hunts-db`, e.g. `ga-hunts-sources` (us-east-1, SSE-S3, public
  access blocked, versioning off, **no expiry**). Not the database bucket, whose lifecycle expires old versions after
  30 days. The app's key gets `s3:PutObject` and `s3:GetObject` on it, no delete. A few hundred MB a year at most:
  cents a month. The AWS plan's base Terraform gains the bucket and policy.
- Re-use: `npm run data:reparse -- --source=bear-pdf --season=2025` re-reads an archived file into a new staged load,
  and a restore whose input predates an adapter change can be re-parsed from the original file instead.

### Seeds reach git on their own

- **Start-up seed rule** (`syncSeedLoads`, built in step 1; decided by Anthony, Dec 5: "stage if staff applied"). For
  each committed seed file of a source on the framework, by source and season:
  - the newest load already has this file's input hash: nothing;
  - no load and no data: the file is applied as a `seed` load;
  - no load but data (loaded before loads were recorded): an applied `seed` load is recorded without writing anything
    ("adopted"), so history starts somewhere;
  - the current applied load came from a seed: a changed file is applied, so a release still carries corrected data;
  - staff applied the current load (fetch, upload, form, restore): a changed file is **staged** for review, once per
    file hash, never applied. A production apply is never overwritten by an older committed file.

  This replaces each moved source's own loader (`seedMissingHarvest` in step 1; later `seedCountyNotices`,
  `seedBearHarvest`, `seedMissingTurkey`, `seedWmaInfo`, `seedMast`, `seedMissingRut`).

- **On every apply**, the server writes that source's seed file (the format committed in `API/seed/`) to
  `seeds/` in the archive bucket. Place aliases go to `seeds/place-aliases.json`.
- **A weekly GitHub Action** (`seed-sync.yml`, read-only key to `seeds/`) copies those files into `API/seed/`, and when
  anything changed, pushes a `chore/seed-sync-YYYY-MM-DD` branch and opens a PR for Anthony to merge. It never pushes
  to `main`. It reads from our bucket, not from DNR, so it adds no traffic to DNR, and the seeds match what staff
  approved in production.
- Before the site is deployed, the same happens by hand: `npm run data:check` (metered, stages loads), apply in the
  local admin area, then `npm run db:seed -- --export` and commit.
- "Download seed file" stays on each source page for one-off use.
- Restore and rollback are inside the app. A database backup is still taken before every apply, for the rare case the
  app's restore can't cover (a bad migration, a bad adapter).

## 8. Web

- **Admin nav:** "Data sources" (permission `data: ['read']`), below "Booklet imports" (step 1), with a count of
  sources waiting for review (step 2, with the badges).
- **Data sources page** (`src/pages/admin/data/DataSourcesPage.tsx`): a table of sources: name, seasons held, last
  applied (when, by whom, how: fetched / checked automatically / uploaded / typed / seed), last checked, and the
  badge (section 6). Booklet imports is listed too, linking to its own page.
- **Source page** (`/admin/data/$key`): the actions the source allows (Check now, Fetch season…, Upload…, Edit…),
  then its loads (when, season, origin, who, counts, status) with **Preview**, **Restore** on applied and superseded
  loads, the archived source files, and **Download seed file**.
- **Preview page** (`/admin/data/loads/$id`): one shared component (`LoadPreviewView`): count badges, errors
  (red, Apply disabled) and warnings, the changed rows in a table (filter: added / changed / removed; before → after
  per cell), loose matches to confirm and names not matched, each with a **Match to…** land picker (saves an alias,
  then re-previews), the source files, and **Apply** / **Discard**. A 409 on apply shows "Another load was applied
  since this preview" with **Preview again**.
- **Forms:** `GridForm` (Mantine table of inputs, paste from spreadsheet, live column sums, "Start from last season")
  serves bear, mast and the rut fix form; a county multi-select serves CWD.
- Queries and writes go in `src/admin/api.ts` (keys start with `'admin'`); after apply or restore call
  `refreshAfterWrite`.
- Tests: Vitest for the preview component (errors disable Apply, a 409 shows the stale message), the grid's paste and
  sums, and the badge rules (pure: `sourceBadge(checks, loads, expected, today)`); the checker against msw-style fake
  responses (304s, a moved `dataLastEditDate`, a same-hash download that stages nothing, the request budget, back-off).
  e2e on the staff server: checks and fetches are off there, so the e2e test stages a CWD form load, previews,
  applies, sees the badge on a deer hunt, then restores the earlier list.

## 9. Not in this plan

- Applying loads automatically (section 6 leaves room for it per source).
- A preview step for booklet imports. The booklet already has verification, pending staff rows and its own history.
- Zone maps from the admin area (a CLI step of the yearly booklet import).
- Emails when a source has new data (the badge is enough, decided Dec 5).

## 10. Build order (one PR each)

1. **Framework, with WMA hunt summaries moved onto it** (branch `feat/data-sources-framework`): migration
   (`data_loads`, `place_aliases`), adapter registry, `data` permission (replacing `harvestStats`), routes, the seed
   rule, `SourceArchive` (folder adapter), the Data sources, source and preview pages, alias picker. `import-harvest`
   CLI uses the adapter. Tests: route walk, apply conflict (409), restore, alias re-preview, the seed rule; e2e
   restores a seed load and applies it (checks and fetches are off on the staff server).
2. **Checker and badges:** `source_checks`, probes, metering, back-off, `data:check`, the timer behind `DATA_CHECKS`,
   badges and the nav count. The WMA summaries are the first source it checks.
   **As built (branch `feat/data-checks`):** `source_checks` is one row per source (probe states as JSON keyed by
   probe), not one per probe: back-off, notes and the next check are per source. The WMA summaries' check compares
   each season's row count and sums (hunters, deer, bears) from one grouped statistics query against the applied
   load's rows, so a re-saved layer downloads nothing, and edited figures are caught without downloading every
   season; a season still running (before February 1 after it) is left alone unless we hold it. The CWD check reads
   counties only from sentences saying what the CMA includes; a changed page it can't read leaves a note ("Look at
   the source"). Badges: To review, Check failing, Look at the source, Expected, Up to date, Not checked; "Needs
   typing" comes with the PDF sources. One ArcGIS client is shared by harvest fetches and the check (one pace).
3. **S3 archive and seed sync:** S3 adapter, the bucket and IAM in the AWS plan's Terraform, seeds written on apply,
   `seed-sync.yml`. Can wait until the deployment is built; the folder adapter covers development until then.
   **Not built here:** split out as [its own plan](../plans/2026-12-source-archive-s3.md) when the rest was done.
4. **CWD form** (the CWD notice is built; branch `feat/cwd-form`): the smallest new source and the e2e test above.
   Its page check moves to step 2, with the checker it needs.
5. **Rut** (the rut data is built): JSON/CSV upload as a new `rut_sources` row, fix form, PDF check.
   **As built (branch `feat/rut-source`):** source `rut`, one load, no season. The framework gained the `upload` way:
   `POST /sources/:key/upload` (multipart, 2 MB, 20 an hour), an adapter's `upload.extensions` and `parse`, the file
   archived like a fetch, origin `upload`; `DataSourceSummary.uploadExtensions` tells the page what to accept. A CSV
   holds only the counties, so the map's key, name and link are typed beside it (prefilled from the map in use).
   Applying calls `RutStore.replace`, which makes the map the one in use; restoring an earlier load makes its map the
   one in use again. Missing Georgia counties are a **warning**, not an error (a map may leave a county out; its hunts
   then show no rut); a county Georgia lacks is the error. Other warnings: a week the map in use doesn't have, a new
   map key. The check is a monthly conditional HEAD of the map's `source.pdf` (a new `SourceProbes.file`): a changed
   ETag, Last-Modified or length leaves a note, never a download. The form ("Fix a county") picks from the map's own
   weeks; a new week comes by upload. `seedMissingRut` is gone (the seed rule loads `rut-ga.json`).
6. **Bear** (the bear data is built): `GridForm`, PDF discovery and prefill with the unique-placement rule,
   totals check. Unit tests on the 2024 and 2025 PDFs' text (fixtures), including rows with empty cells.
   **As built (branch `feat/bear-source`):** source `bear`, one load a hunt year, its input the seed file's season with
   nullable cells plus the PDF's zone chart. The reader places numbers by **column position first** (the SubTotal
   rows' right edges; DNR's numbers are right-aligned), checked against the row's sums, and falls back to the
   unique-placement rule only when positions can't tell; order alone is rarely enough (legal and illegal cells add
   up the same way), so positions do the real work. It reproduces the committed 2024 and 2025 transcriptions exactly.
   Cells it can't place come back null and are preview errors; "Finish in the form" opens the grid on that staged
   load (`GET /sources/:key/current?load=`), so the grid isn't a separate `GridForm` component but the bear form.
   Only legal female and male are kept in the input (the seed format is unchanged); the other columns are used only
   to place numbers. The zone chart is read too (years kept when the zones add up to Statewide) and replaces stored
   years unless a newer summary is held. The check leaves a note for a bear PDF newer than the newest season held,
   without downloading it (as the acorn and rut checks do), so there's no "Needs typing" badge. Not built: the
   "county outside the bear zones and their neighbours" warning. WMA names now go through staff's place aliases.
   `seedBearHarvest` is gone (the seed rule loads the file).
7. **Turkey** (the turkey data and `import-turkey` are built): fetch adapter over the existing client for the three layers, spring ↔ hunt year, partial
   spring.
   **As built (branch `feat/turkey-source`):** source `turkey`, one load per hunt year, `seasonUnit: 'spring'` so
   the pages say "Spring 2026" and the fetch form asks for the spring. A spring still running is **not** stored with a
   `partial` flag (the turkey tables have none, and every average would need to skip it): it previews with an error
   until June 1 and can't be applied, and the check skips it. The check probes the three layers' last edits, then
   compares per-spring row counts and sums (gobblers; hens and poults) with the applied spring before downloading,
   so the brood survey arriving in the fall stages the spring again. It fetches only springs we hold or newer ones,
   never older history; the WMA summaries' check got the same rule. Turkey WMA names now go through staff aliases
   (`areaAliasesOf`). `seedMissingTurkey` is gone (the seed rule loads the springs), and `import-turkey` stages and
   applies through the loads path like `import-harvest`.
8. **Acorn survey** (the acorn data is built): grid form, route → land table, PDF discovery.
   **As built (branch `feat/mast-source`):** two sources sharing `mast-ga.json`: `mast` (one load a hunt year, the
   ratings grid with spreadsheet paste) and `mast-routes` (the route table). The route table is **staged, previewed
   and applied** like the other sources instead of edited directly: the preview shows each route's public land as
   matched today, removing a route a survey rates is an error, and the edit is audited (`data.apply`) and
   restorable. Routes come before surveys in `SOURCE_KEYS`, so a fresh database takes both seed parts. A load's seed
   file is the whole `mast-ga.json` (`seedFile` may now be async), written as transcribed (`mastText`, byte-identical
   to the committed file). The check reads DNR's bear page conditionally and leaves a note for a survey PDF no stored
   survey has; it doesn't download or archive the PDF (a note with the link is enough to type from). `seedMast` is
   gone. The "Needs typing" badge isn't built: the note shows as "Look at the source".
9. **WMA amenities** (the data and `import-wma-info` are built): fetch adapter, staff overrides on the land edit page.
   **As built (branch `feat/wma-info-source`):** source `wma-info`, one load for the whole layer, checked monthly by
   the layer's last edit. Staff overrides are a table of their own (`public_land_amenities`, migration `0027`), not a
   `manual` flag on DNR's rows: a load replaces DNR's rows wholesale, and the override must survive that. An override
   holds every field (flags and links) and wins for that land even where DNR lists nothing; writes move the land's
   version and are audited. The land page's Amenities panel shows DNR's values, "Set by staff…" and "Use DNR's
   values". The preview's rows are public lands; it warns about lands set by staff whose DNR values change.
   `seedWmaInfo` is gone and `import-wma-info` uses the loads path.
10. **Docs:** API/CLAUDE.md (a "Data sources" section replacing the per-import notes), root CLAUDE.md (admin UI),
    README (the yearly checklist shrinks to "review what the Data sources page shows"), DESIGN.md (admin screens).
    Move this plan to `docs/history/`.
    **As built (branch `docs/admin-data-sources-history`):** most of the docs went in with each step's PR, as the
    repo's rules ask; this PR checks they agree, splits step 3 out and moves the plan. The README's yearly checklist
    points at the Data sources page for every source on the framework.

The rut and county harvest plans were built ahead of this one (Dec 5), from committed seed files, so steps 4–9 now move
an existing source onto the framework: an adapter over its existing store, its own start-up loader replaced by the
seed rule, and its admin way in. Each is its own PR. The numbers are dependencies, not the calendar: the
[order across plans](../plans/README.md#build-order-across-plans) builds step 4 (CWD) right after step 1, while deer season is
open, and its page check joins the checker in step 2.

## 11. Decisions (Anthony, Dec 5)

- **One admin role** for now: `data: ['read', 'stage', 'apply']` is granted to `admin` only. The split in the
  statement costs nothing and lets an editor role stage loads later.
- **A badge**, not emails, shows that a source has new data or is due (section 6 says how it's decided).
- **Download from the source automatically** wherever DNR publishes something a machine can fetch, **metered**:
  one request at a time, per-host rate limits, conditional requests, a daily budget and back-off. PDFs are downloaded
  automatically too; only their reading needs a person.
- **Keep raw source files in S3** for verification and re-use; seed files reach git through a weekly PR built from
  the bucket.
- **Seed files after a staff apply** (asked in the Dec 5 review): a changed committed file applies itself only while
  the source's current data came from a seed; once staff applied a load, a changed file is staged for review instead
  (section 7).
- **Plan corrections ride with step 1**, not a separate docs PR.

## 12. What the Dec 5 review changed

- Section 2 now lists the sources the rut, county harvest and land outline plans built, each with its own start-up
  rule. Several reload "whenever the file differs", which would undo a staff apply; the seed rule in section 7 replaces
  them as each source moves over.
- No `load_id` columns on data rows (section 4): the latest applied load per source and season says the same, without
  a `harvest_stats` rebuild or a column that goes stale.
- `data_loads` gained `input_sha256` (the seed rule and the checker compare inputs, not fetch times) and
  `created_by_label` / `applied_by_label` (history still reads after an account is deleted).
- `source_checks` moves to step 2, with the checker that uses it; the upload, form, current-rows and check routes move
  to the steps of their first sources; the nav count moves to step 2.
- The adapter interface is the one built (section 4); fields for uploads, forms and probes arrive with their users.
- The archive keeps a fetch's rows as JSON, not each ArcGIS page (section 7).
- Staff aliases are read by the WMA summaries first; the other sources read them as they move over.
- Land outlines stay a CLI step (section 3).
- Steps 4–9 now move built sources onto the framework rather than building sources (section 10).
