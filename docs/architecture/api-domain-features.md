# API Domain Features: Lands, Outlines, Rules, Excerpts, and Zones

Detailed reference for booklet-to-land linking, public lands catalog, single-land details, official/federal/USACE outlines and designated areas, feral hogs, Corps of Engineers lakes & hunting areas, new/expanded land detection, booklet excerpts, and statewide zone maps. See [API/AGENTS.md](../../API/AGENTS.md) for extraction, re-import, and DB rules.

## Land links

`buildLocationIndex` in `services/locations.ts`, `services/hunt-land-links.ts`:

- A booklet listing of a public-land type resolves its `public_land_id` (`landKeyOf`) by trying, per name variant (`listingNames`: whole name, then stripping trailing brackets while keeping nested brackets whole): a profile alias (`landLinks.aliases` keyed by `areaKey`), exact key, loose key, and finally the land named before an em/en dash or spaced hyphen only when its inferred type (`landTypeOf`) matches the listing's. Word-prefix matching was removed permanently (it falsely linked Oconee National Forest to Oconee WMA). Unmatched listings keep `public_land_id = null`; real cases get profile aliases.
- **Counties follow the land:** a place's hunts carry its land's counties, or none without a land; counties Gemini gives a place are dropped (`resolveStateSeasons`). `npm run relink-lands` (`relinkRecords`) sets the land and counties of every committed hunt as an import would, without a PDF or Gemini. Run it after any change to `public-lands.json` or the linking rules, and commit the seeds, or the next re-import changes hundreds of rows. It leaves the dates alone: when a land's **zones** change, or a "State seasons" listing first gets a land, import that year's booklet again.
- Changing linking rules: bump `LAND_LINK_VERSION`, run `npm run relink-lands`, and commit seeds. Start-up (`syncHuntLandLinks`, `seed_files` key `hunt-land-links` / `land-links`) relinks stored `origin = 'import'` rows once per version (`HuntStore.relinkLands`, which gives a hunt that moves the new land's counties; staff rows keep manual land links, hog rows follow sources), then recomputes land animal lists, harvest links, and affected seasons' feral hog rows.
- `test/services/locations.test.ts` checks every committed seed against the current rule (land and counties) and verifies allowed cross-type renames.

## Public lands

`seed/public-lands.json`, `domain/public-lands-seed.ts`, `infra/data/public-land-files.ts` (one land per line):

- `origin` (`LAND_ORIGINS`): `owner` (`data/ga-locations-2026.csv`), `dnr` / `fws` / `dod` / `pad-us` / `corps` (booklet places without an owner row that a published map outlines; counties covered = `countiesCovered`, zones from those counties, no CSV point), `staff` (admin-created; never in the seed file).
- Rebuilt by `npm run import-lands` (`buildPublicLandsSeed`, `services/land-catalog.ts`, pure): keeps owner rows first, preserves lands from prior runs, matches unlinked booklet places (including renames via `landLinks.aliases`, e.g., Fort Gordon → Fort Eisenhower) against DNR's hunting map, FWS refuges, DoD installations, and PAD-US (`outlines.nameWords`, refusing `prefix`/`parent` matches), plus `outlines.unions` and `outlines.parents` (Okefenokee hunt units). Intentionally left unlinked: the two combined Corps listings (each spans multiple lakes) and four DNR places with no published outline.
- **Parts of a land** (`outlines.parents`) take the whole land's counties, unless the profile's `outlines.unitCounties` names their own (Okefenokee's three hunt units, from the refuge's hunting brochure).
- Start-up (`seedPublicLands`, `services/public-lands.ts`) runs when `seed/public-lands.json` SHA-256 differs from `seed_files` (`public-lands`): `PublicLandStore.addSeedLands` adds only lands whose name key is neither in `public_lands` nor in `seeded_land_keys` (recording every key there so deleted/renamed lands stay deleted).
  - A land it already holds gets the file's **counties** (nothing else) unless staff created or changed it (`version` above 1); those left alone are logged as a warning.
  - To correct a county, change the CSV, then run `npm run import-lands` and `npm run relink-lands`.
- Falls back to CSV only when the table is empty.

## One public land

`GET /api/public-lands/:id` (`IdParamSchema` in `domain/api.ts`, shared by public and staff routes; declared after `/near`; 400 non-numeric, 404 unknown; ETag-revalidated with `Cache-Control: no-cache`) returns `PublicLandDto` built by `areaLand` (`services/public-lands.ts`):

- Metadata: `id`, `name`, `type`, `counties`, `zones`, `point` (map pin: interior point inside the outline when polygons exist, else CSV point, or null), `access` (locations-file CSV point when the land has no outline or the point lies within `ACCESS_MILES` = 1 km of it, by `trustedAccess` in `lib/geo.ts`, the rule `HuntDto.land_map` also uses; Directions use it),
  - `outline` (shown polygons: published outline or staff shapes), `outlineSource` (`LandOutlineDto`: `source`, `source_label`, `basis`, `parent`, or null for staff shapes),
  - `areas` (`LandAreaDto[]`: `name`, `designation`, `kind`, `geometry`, largest first — DNR designated areas or USACE hunting/marked areas when the shown outline matches any `basis` except `parent` and `split`; empty for staff shapes), `changes` (un-dismissed New/Expanded rows), plus `rut`, `notices`, `nearbyHarvest`, `dnrInfo`, `mast`, `feralHogs`, and `corps`.

## Land outlines

`domain/land-outlines.ts`, build `services/land-outline-build.ts`, load `services/land-outlines.ts`; port `LandOutlineStore` = `stores.outlines`, `infra/db/sqlite/land-outline-store.ts`; tables `public_land_outlines`, `public_land_areas`, `seed_files`.

- **Sources (in priority order):**
  1. Georgia DNR interactive hunting map (`WRD_WMA_Public`, `DNR_HUNTING_MAP_URL`, source `ga-dnr-wma`, credited `"Georgia DNR"`): layer 14 `Boundary` (`Public_Map != 'No'`, property union under `PropName` + `"PROPERTY - TRACT"`, `huntingMapPolygons`), plus layer 17 `Dove_Fields` for properties missing from Boundary (Rogers).
  2. DNR older `GADNR_Managed_Lands` (`DNR_LANDS_URL`, source `ga-dnr`, fallback).
  3. US Fish & Wildlife Service National Realty Tracts (`FWS_REALTY_URL`, source `fws`, credited `"US Fish and Wildlife Service"`; `RSL_TYPE = 'NWR'`, `INTTYPE1` in `O`/`S`/`A` only — never easements/reserved rights; Georgia bounding envelope).
  4. US Department of Defense MIRTA installations (`MIRTA_URL`, source `dod`, credited `"US Department of Defense"`; `SITENAME`).
  5. USGS PAD-US 4.1 Fee (`PADUS_URL`, public domain, doi:10.5066/P96WBCHS; Georgia lands managed by `SDNR`, `USACE`, `USFS`, `FWS`, `NPS`).
     Read politely via `ArcgisClient.queryFeatures`.
- **`buildLandOutlines` (pure):** shortens source names (`outlines.nameWords`, e.g., `"National Wildlife Refuge"` → `"NWR"`, `"National Seashore"` → `"NS"`), resolves via `createAreaResolver` (`harvest.areaAliases` + `outlines.aliases`, joining Fort Stewart + Hunter Army Airfield; `prefix`/`parent` refused), and takes first matching `own` source.
  - Corps lands with `seed/corps-hunting-areas.geojson` outlines take their union (`corps-areas` or `corps-approx`, source `usace`). Lands in `outlines.outside` (Chattahoochee & Oconee National Forests `"Outside of WMAs"`) subtract every other non-Corps `own` outline, dropping slivers < 10 acres (`outside`). `outlines.unions` combines constituent `own` outlines (`own`). `outlines.splits` clips national forest outside WMAs across I-75 (`split`).
  - Sub-areas fall back to `dashParent` or `outlines.parents` (`parent`: Okefenokee hunt units). Short/flat rings are dropped before Turf clip/cut/simplify; output simplified ~10 m, rounded to 5 decimals (`tidy`), written one MultiPolygon per line to `seed/land-shapes.geojson` (currently 196 total outlines; 188 non-`parent` shown on search map).
- **Designated & Corps areas (`domain/land-areas.ts`, `public_land_areas`):** DNR layer 16 (`designatedAreas`) + Corps hunting/marked areas (`seed/corps-hunting-areas.geojson`), clipped to the land (`MIN_AREA_SQ_MI` = 0.002 and ≥ 10% inside), capped at `MAX_AREAS_PER_LAND`, mapped via `areaKindOf` (`hunting`, `archery`, `no-hunting`, `restricted`, `other`), written to `seed/land-areas.geojson`.
- **`land-outlines` data source (`services/data-sources/land-outlines.ts`):** input is `land-shapes.geojson` + `land-areas.geojson` together (`LandOutlinesLoadSchema`, ignoring fetch timestamps for hash). Fetch re-runs `outlineBuildOf`; apply (`storeLandOutlines`) replaces `public_land_outlines` and `public_land_areas`, stores hashes in `seed_files` (`land-shapes`, `land-areas`), and recomputes `seedLandEcoregions` (see [api-data-sources.md](api-data-sources.md#acorn-survey-and-ecoregions)). Adopted/synced at start-up via the seed rule.
- **Staff shape wins (`syncSeedTx` in `public-land-store.ts`):** a land uses its published `seed` outline only when present, not hidden (`hidden_by_staff`), and no staff shapefile rows exist. Uploading staff shapes hides the seed outline; deleting staff shapes restores it. `DELETE …/geometries?source=seed` hides the seed (`hidden_by_staff` persists across reloads); `POST /api/admin/public-lands/:id/outline/restore` restores it (`geometry: ['upload']`, versioned, audited `geometry.restore`).
- **`GET /api/public-lands/outlines` (`cachedLandOutlinesPayload` in `services/public-lands.ts` + `http/routes/public-lands.ts`):** returns the `FeatureCollection` (all shown outlines excluding `basis === 'parent'`, `public_land_id`, `location_type` and `labels`, plus publisher `sources`) with ETag and `Cache-Control: no-cache`.
  - `labels` is where the Web names the land, largest piece first, `labelParts` in `lib/geo.ts`: the largest part by `@turf/area`, then every other part of at least `LABEL_PART_MIN_AREA` (0.5 km²) and `LABEL_PART_MIN_SHARE` (10 %) of the largest whose point lies at least `LABEL_PART_GAP_KM` (3 km) from every point kept, at most `LABEL_PARTS_MAX` (12);
  - each entry's `point` (`[lon, lat]`) is polylabel's pole of inaccessibility of that part, longitudes scaled by the cosine of its latitude, precision 0.0005°, rounded to 5 decimals, and its `fit_zoom` the zoom at which that part's box spans `FIT_PIXELS` (600) across in Web Mercator with 512 px tiles, one decimal (`labelPoint` / `fitZoom` give the largest part's alone); computed once into the cached payload (multi-piece lakes and forests add about 10 KB raw), and `test/lib/geo.test.ts` checks every committed outline's label points lie inside it.
  - The built payload is cached in a `WeakMap` keyed by `stores.publicLands.mapOutlines()` reference equality (automatically invalidated via `onGeometryChange` when geometries or outlines mutate), and its compressed copies in another keyed by the payload (`EncodedJson`, `http/encoded-json.ts`): gzip once, then Brotli at best quality in the background (about 4 s of work, 346 kB instead of 658 kB), with gzip sent until it is ready. All share one weak ETag, checked before anything is sent, for an instant `304`;
  - `EncodedJson.send` types the response as `c.json` would (`JsonResponse<LandOutlinesResponse>`), so the Web's RPC client gets the real type. Declared before `/:id`.

## Feral hogs

`domain/feral-hogs.ts` (pure), `services/feral-hogs.ts`; port `FeralHogStore` = `stores.feralHogs`, `infra/db/sqlite/feral-hog-store.ts`; tables `hunt_hog_sources`, `land_feral_hogs`; migration `0029`.

- Generates `hunts.origin = 'hog-rule'` rows from existing seasons on WMAs, PFAs, VPAs, State Parks, and National Forests (`hogRuleApplies`; refuges, Fort Stewart, and USACE lakes get none — their booklet/Corps rules apply).
- **Eligibility (`hogStatus`):** staff section mark → whole-land mark → booklet evidence anywhere on the land across any season (`hogEvidence`: `Feral Hog` hunt or `"Feral hogs may be hunted…"` text) → unknown.
- **Season mapping (`hogWeapon`, `hogRows`):** merges seasons per location name with the same hog weapon (`Turkey Weapons`, `Small Game Weapons`, deer/bear weapon, or `Archery` on archery-only areas; omits waterfowl/dove/alligator/coyote/trapping) and kept tags (`KEPT_TAGS`) over overlapping/touching dates. `hunt_hog_sources` links generated rows to source seasons.
- **Rebuild & guards (`rebuildHogHunts`, `replaceRuleHuntsTx`):** preserves hunt ids on matching place/weapon/overlapping dates and absorbs leftovers (`absorbHunts`); triggers on `HOG_RULE_VERSION` change (`seed_files` key `hog-rule`), booklet import, staff hunt changes, hog mark changes, or land deletion. Booklet imports match only `origin = 'import'`; harvest relink skips rule rows; staff edits/reverts/deletes return `409`; seed exports omit rule rows.
- **Search (`HuntFilter.hideHogRule`):** hidden on all public searches unless Feral Hog is included after group expansion (booklet `Feral Hog` rows stay visible; staff sees everything). `HuntDto.hog_rule` lists source seasons; rut, notices, nearby harvest, acorns, and harvest history remain null on `hog-rule` rows. `PublicLandDto.feralHogs` exposes `status: 'yes' | 'unknown'`, `animal`, and `sections_without` (never leaks `'no'`).
- **Staff marks:** `GET`/`PUT /api/admin/public-lands/:id/feral-hogs` (`publicLand: ['read']` / `['update']`, versioned, audited `feral-hogs.set`, rebuilds that land's hog rows).
- **Seed (`seed/feral-hogs.json`):** applied at start-up only when no staff marks exist; exported with `db:seed -- --export` (includes the 34 places plus Chattahoochee National Forest's own land).

## Corps of Engineers lakes and hunting areas

`domain/corps.ts`, `services/corps.ts`; port `CorpsStore` = `stores.corps`, `infra/db/sqlite/corps-store.ts`; table `corps_projects`, migration `0035`.

- **Project catalog (`seed/corps-lands.json`, `corps-lands` data source):** one project per USACE lake in Georgia (`key`, `land`, `name`, `phone`, `url`, `permit`, `rules`, `hunts`, `sources`, `as_of`; `http(s)` links only; Allatoona, W.F. George, Hartwell, Russell, Seminole, Lanier, West Point have hunts; others carry contacts/rules). Applying via `corps-lands` stores projects and rebuilds Corps hunts.
- **Rule-made hunts (`corpsRows`, `hunts.origin = 'corps-rule'`):** follows statewide-side seasons matching the lake's counties (`corpsSourceZones`), excluding private-land listings, county lists (e.g., extended archery), `excludedWeapons`, specialty-tagged, or undated rows, and keeping only days **every** spanned zone is open (`corpsDays`). Animals already covered at the land by booklet or staff rows are skipped (e.g., Lanier quota deer). Notes (`corpsNotes`): the project's note, then each distinct bag rule of the seasons the row follows, in their order (a lake in two zones gets both), each part ending a sentence; a hunt following another animal's seasons (`during`: hogs, coyotes during deer season) gets only the project's note.
- **Rebuild & guards (`rebuildCorpsHunts`):** runs on `corps-lands` apply, booklet import, staff hunt write, project land update, land delete, `extract-zones`, and start-up (`CORPS_RULE_VERSION` via `seed_files` key `corps-rule`). Shares `RULE_ORIGINS` protections (409 on edit/delete, omitted from seed export, excluded from booklet import match).
- **Corps hunting areas (`seed/corps-hunting-areas.geojson`, `corps-map-sources.json`):** generated by `npm run import-corps-maps` (retaining pieces with a point inside Georgia counties, `piecesInside`; missing map files keep committed shapes) from three source kinds:
  - `geopdf` (Allatoona): `readGeoMap` (`infra/pdf/geo-raster.ts`) + `/Measure` affine fit (`lib/affine.ts`, max residual 0.0001°) + swatch mask/trace (`services/corps-maps.ts`, `lib/trace.ts`), dropping pieces/holes < 0.5 acre.
  - `fit` (West Point, Hartwell Quarry, W.F. George): `readMapImage` + hand-fitted `control_points` (`fittedRaster`, max residual 0.0003°) + colour/flood mask (`enclosedMask`), flagged `approximate: true`.
  - `layer` (Savannah District ArcGIS layers — Thurmond, Hartwell designated, Russell): fetched via polite `ArcgisClient`, mapped via `designations`, unioned by name (`layerAreas`).
  - Outline build unions `outline` areas into `basis: 'corps-areas'` (or `'corps-approx'` if any piece is approximate); projects with marked exceptions only (Russell) keep their worked-out `'corps'` outline and add non-`no-hunting` open areas.
- **DTOs:** `HuntDto.corps` (`HuntCorpsDto` + `rule_made`) and `PublicLandDto.corps` (`LandCorpsDto`).

## New and expanded land

`domain/land-changes.ts` (pure), `services/land-changes.ts`; port `LandChangeStore` = `stores.landChanges`, `infra/db/sqlite/land-change-store.ts`; table `public_land_changes`, migration `0036`. Design history: [docs/history/2026-12-new-expanded-areas.md](../history/2026-12-new-expanded-areas.md).

- **`detectLandChanges`:** evaluates hunt years oldest first (first year flags nothing):
  - **New:** land has booklet or staff hunts this year and none earlier, unless a staff place alias points an earlier year's listing name at it.
  - **Expanded:** booklet acres (`acresOf` on non-`copied` excerpt `info` lines) grew by ≥ `EXPANDED_MIN_SHARE` (10%) **and** `EXPANDED_MIN_ACRES` (100) over the prior year held. VPAs promoted to WMAs under the same land or matching prefix are logged and skipped.
- Runs after every booklet import (`persistExtraction`) and at start-up (`syncLandChanges`). Upserts `origin = 'import'` rows while preserving staff removals and staff-added flags.
- Visible in its hunt year (`age: 0`, `"New"`) and next (`age: 1`, `"New last season"`), boosting `-recommended` score (`1.30`/`1.20`, halved at age 1). Returned on `HuntDto.land_change`, map points (single-year searches), `PublicLandDto.changes`, and `FilterOptionsResponse.landChanges`.
- **Staff (`/api/admin/land-changes`):** list (`publicLand: ['read']`), create (`POST /`, `publicLand: ['update']`), `/dismiss`, `/restore`, `/review` (versioned, audited `land-change.*`, sets `reviewed_at`). Seed file `seed/land-changes.json` applies only when no staff state exists and exports with `db:seed -- --export`.

## Booklet excerpts

`domain/booklet.ts`, `services/booklet.ts`; port `BookletStore` = `stores.booklet`, `infra/db/sqlite/booklet-store.ts`; tables `booklet_sources`, `booklet_excerpts`, `booklet_links`, migration `0034`.

- Listings parser captures typed `ExcerptLine` records (`EXCERPT_LINE_KINDS`: title, icons, info, box, label, hunt, heading, body, item — never HTML/Markdown), plus icon legend names, PDF-point `box` rectangles (`[x, last line's baseline, width, height]`, outlined on the staff page pictures below), cross-referenced `copied` lines (excluding directions), and `TableExcerpt` structures for statewide tables.
- **`booklet_links`:** stores hunt identity (`location_type`, `location_name`, `animal`, `weapon_type`, `start_date`, `end_date`) alongside excerpt/line indexes — no hunt-id foreign keys, so re-imports, staff edits (`imported_json` match, `staff_edited: true`), and `absorbHunts` stay decoupled (`origin = 'manual'` edited rows match their booklet origin; staff-added and `hog-rule` rows have none).
- Written by `persistExtraction` and `extract-booklet`; seeded via `seed/booklet-YYYY.json` (`seedBooklets`, refusing seeds whose `source.sha256` disagrees with the stored booklet import `file_sha256`). A re-import keeps the recorded seed hash, so the next start doesn't put the committed file's older excerpts back over it.
- Endpoints: `GET /api/hunts/:id/booklet` (declared last; ETag-revalidated) and `GET /api/public-lands/:id/booklet?season=`; `HuntDto.has_excerpt` computed via batch lookup.

### Booklet page pictures (staff)

`domain/booklet-pages.ts`, `services/booklet-pages.ts`, renderer `infra/pdf/page-pictures.ts` (`PageRenderer` port: pdf.js with `@napi-rs/canvas`, a direct API dependency with prebuilt binaries and no install script); table `booklet_pages` (migration `0038`; primary key `(season_start_year, page)`, with `sha256`, `width`, `height`, `bytes`), read and replaced through `BookletStore.pages` / `pageCounts` / `replacePages`.

- **Drawn once, at import.** `persistExtraction` takes optional `BookletPageDeps` (stores, `SourceArchive`, renderer); the admin upload (`pageDepsOf` in `http/page-deps.ts`), `verify-booklets` and `extract` pass them, and `extract-booklet` calls `drawBookletPages` after saving. It archives the PDF at `raw/booklet/<sha256>.pdf` (`bookletPdfKey`) and draws every page at `BOOKLET_PAGE_SCALE` 2 (a 576 × 756 pt page is 1152 × 1512 px), WebP quality 80 (about 280 KB, under a second a page), one page at a time, to `booklet/<sha256>/page-NNN.webp` (`bookletPageKey`; `SourceArchive.putAt`, keys checked by `isArchiveKey`). A year already holding this file's pictures is skipped; a page that fails is logged and left out; `drawBookletPagesQuietly` never fails the import.
- **Not in SQLite or git:** about 25 MB a booklet would bloat the database and its backups, and git would keep every year's for good. The files live in the source archive (S3 in production, a folder elsewhere: [Source archive](api-data-sources.md#data-sources-framework)).
- **Routes** (`http/routes/admin/booklets.ts`, under `requireStaff`): `GET /api/admin/booklets` (`import: ['read']`; each hunt year with its picture count and whether this server draws); `POST /api/admin/booklets/:season/pdf` (Attach PDF; `import: ['run']`, the booklet upload limit `BOOKLET_IMPORT_LIMIT`, audited `booklet.attach`) refuses with 409 unless the file's SHA-256 is the year's held booklet (`heldBooklet`: its latest import or seed load), 404 for a year without hunts or a server without an archive; `GET /api/admin/booklets/:season/pages/:page` (`hunt: ['read']`) streams the WebP with `Cache-Control: private, max-age=86400` (the admin router's `no-store` makes way for exactly that value, `BOOKLET_PAGE_CACHE`) and an ETag of the hash and page (304 on `If-None-Match`).
- **`AdminHuntDetailDto`** gains `booklet` (`HuntBookletDto`: the excerpt with its line `box`es and the hunt's line indexes) and `booklet_pages` (`BookletPagesDto`: the year's page count, `scale`, and the sizes of the excerpt's own pages that are stored; null without pictures). The Web places each box itself, so one stored picture serves every hunt on its page.
- Tests: `test/services/booklet-pages.test.ts` (drawn with the real renderer from a pdf-lib PDF: WebP size and a dark band, skip on the same file, a failing page, Attach's checks, ETag), `test/http/admin-booklets.test.ts` (routes, cache headers, 304, an upload drawing its pages, the hunt detail's fields).

## Zone maps

Generated by `npm run extract-zones -- <pdf> [--page N] [--force]`:

- **Deer zones** (`seed/deer-zones-YYYY.json`): county fills and legend extracted from the pdf.js operator list (`infra/pdf/page-shapes.ts` + `parser/zone-map.ts`).
- **Bear zones** (`seed/bear-zones-YYYY.json`): extracted from county lists (`parser/county-zones.ts`); `"… and all counties north"` uses flood-fill over Georgia county borders (`domain/county-graph.ts`).
- Tables: `zone_maps`, `zone_map_zones`, `zone_map_counties` (`ZoneMapStore` = `stores.zoneMaps`), resolving through `counties` lookup so staff county merges keep zones intact and prevent deleting referenced counties.
- Start-up loads missing seasons via `seedMissingZoneMaps`; `db:seed -- --export` writes them out.
- `GET /api/statewide/zones?season=` serves stored zones combined with county shapes (`seed/ga-counties.geojson`) and county-list hunt counts (`HuntStore.countyLists`), ETag-revalidated with `Cache-Control: no-cache`.

## Season planner

Which hunt to be at on each of a hunter's days, for the [assistant plan](../plans/2026-12-ai-hunt-planning/README.md). `domain/season-plan.ts` chooses (pure), `services/season-plan.ts` reads the hunts and works out the days, `http/dto/plans.ts` shapes and words the answer.

- **`POST /api/plans/build`** (`PlanBuildSchema`, `domain/season-plan-request.ts`): everything is optional. Lists are bounded (`MAX_PLAN_DAY_SETS` 60, `MAX_PLAN_NAMES` 12) and unknown fields, animals and weapons are a 400 that names the choices, as a typo would otherwise give an empty plan. The same for everyone, signed in or not.
- **Days:** each entry of `days` is dates, weekdays, or both (the weekdays inside the dates), and the entries add up. Weekdays without dates run from the first to the last day one of the hunts is open. Named days win, else the hunter's free days, else weekends. Days before today (Georgia's), days to avoid and booked days come off, and the answer names each. Only `buildSeasonPlan`'s `personal` argument carries free and booked days; the public route never passes it.
- **Trips:** a run of up to 3 days is one trip. In a longer one the best hunt takes its best days in a row (most peak rut, then longest, then earliest; `max_trip_days` at most), and what is left is planned again, days before it first. A single day left over stays open unless a hunt is open where the hunter already is; a single day that was asked for is planned. Stays that touch at one place are one trip, which keeps to `max_trip_days` too and may hold two hunts.
- **Choice (`comparator`):** the priorities in order down to the last of `peak_rut` and `bonus` (each yes or no), a hunt neither planned nor booked, more peak days, the priorities left, more days, the id. Priorities not named follow in the default order. `max_trips` keeps the best trips by the same comparison.
- **Hunts:** the public side, dated. Quota hunts are never in a trip: they are the `quota` list, at most `MAX_QUOTA_HUNTS`. Hunts with another `SPECIALTY_TAGS` tag need `include_specialty`.
- **Quota applications (`domain/quota-deadlines.ts`):** the profile's `quotaDeadlines`, by animal and, for dog hunts, tag. A closed kind of hunt is named in `applications` and its hunts are left out; one DNR's page has no dates for has the status `unknown`.
- **Memory and time:** each animal's hunts (`plan-hunts:<year>:<animal>`) are kept until the data changes, never with a distance or a day. Measured Dec 24, 2026 on the owner's PC: 7 ms for deer weekends, 90 ms with the hunts to read, and about 0.1 s for the longest request allowed (12 animals, every day, one-day trips).
- **`POST /api/plans/resolve`** (at most 60 items): each hunt as the search shows it (with up to 3 swap alternatives for regular hunts, `quota_url`, `quota_applications`, and `rut_source`), or `changed` without one when it is gone, is from another year, doesn't start on `first_date`, or isn't open on the days. An id alone could be another hunt in a rebuilt database.
- **Plan links (`domain/plan-link.ts`, `@ga-hunts/api/plan-link`):** browser-safe `v1.<base64url>` codec for `/plan?p=...` (state `'ga'`, max 60 items, max 4096 chars; never holds location, name, priorities, or free dates).
- Tests: `test/domain/season-plan.test.ts` (against every combination on small seasons), `test/domain/quota-deadlines.test.ts`, `test/domain/plan-link.test.ts`, `test/http/plans.test.ts` (the plan's two examples on the committed 2026 hunts).
