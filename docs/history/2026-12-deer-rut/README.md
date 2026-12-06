# Plan: deer rut timing for public land

Status: **done** (Dec 5, 2026), as PR #34 (data, `feat/deer-rut-data`), PR #35 (API filter and DTOs,
`feat/deer-rut-filter`), PR #36 (Web search, `feat/deer-rut-web`), PR #37 (area page panel, `feat/deer-rut-area`),
PR #38 (Statewide map layer, `feat/deer-rut-map`) and PR #39 (docs, `docs/deer-rut-done`). Deer only.

> Historical record, kept for why the rut works as it does. The current rules are in [DESIGN.md](../../../DESIGN.md)
> ("Filters", "Results", "Map", "County map", "Area page", rule 10), the root [CLAUDE.md](../../../CLAUDE.md) ("Deer
> rut") and [API/CLAUDE.md](../../../API/CLAUDE.md) ("Deer rut", search semantics); read those, not this, before
> changing it.

## How the build differed from the plan

- **Filter SQL (step 2):** the plan's stage intervals joined per row with `json_each` took 2.4 s over every hunt
  year. `rutWhere` tests the dated Deer hunts at a land in TypeScript and passes the matching ids as one JSON list
  (13–15 ms).
- **Low-sample counties are their own part** even when they share a week with firm ones, so "Less certain" sits only
  on them.
- **Table Rut column (step 3):** one row per distinct reading of the parts instead of one "main part" tag (a single
  tag showed Bibb County's post-rut for a hunt that matched peak breeding through Monroe). Sorted by a new API sort
  key `rut` (earliest peak week).
- **Card rut line (step 3):** one inline line with every part, to keep DESIGN.md's two-line budget; it goes before
  harvest history only while a rut stage is picked.
- **Map popup (step 3):** the API puts `rut` on map points for lands with matching Deer hunts.
- **Area panel (step 4):** phones don't show the season timeline, so there the strip spans only the rut's own months.
- **Statewide layer (step 5):** built in the browser from `GET /api/rut` and the county outlines the zone map already
  has; low-sample counties hatched with a MapLibre `fill-pattern`.
- **Not built:** the season calendar's rut band (section 7, a follow-up), and the admin upload and fix forms for the
  rut table (the [admin data-sources plan](../../plans/2026-12-admin-data-sources.md), step 5). The cross-plan order
  put the admin framework first; the owner asked for the rut first (Dec 5, 2026).

Show when each public land area goes into the rut, and let hunters search for deer hunts at areas in a given rut stage
on given dates, so they can plan their season around it.

Mockups: [`mockups/RutPhone.html`](mockups/RutPhone.html) (screenshot: [`mockups/RutPhone.png`](mockups/RutPhone.png))
and the county map [`mockups/rut-zones-map.svg`](mockups/rut-zones-map.svg). Read the plan over the mockups where
they differ (they don't show the "Less certain" tag from section 4). The county table transcribed for the build is now [`API/seed/rut-ga.json`](../../../API/seed/rut-ga.json).

Every rule in [DESIGN.md](../../../DESIGN.md#rules-a-design-must-keep) applies: state in the URL, phones first,
colour never the only signal, no sign-in.

## 1. The source: Georgia DNR's county rut map

Georgia DNR's Wildlife Resources Division (WRD) and the University of Georgia publish a **rut map** with one **peak
week per county**, for all 159 counties ([georgiawildlife.com/rut-map](https://georgiawildlife.com/rut-map),
printable [PDF](https://gadnrle.org/sites/default/files/wrd/pdf/research/Georgia-Rut-Map.pdf)).

- **What the date is:** the week of peak deer movement. It comes from Georgia DOT deer-vehicle collision records
  (45,811 collisions, 2005–2012), and the study found "high concurrence among timing of peak conception, peak rut
  movement, and peak DVCs" (conception data from three counties, GPS-collared deer in Harris County, and the older
  DNR rut map built from fetal data). Paper: _Using Deer-vehicle Collisions to Map White-tailed Deer Breeding Activity
  in Georgia_, Journal of the Southeastern Association of Fish and Wildlife Agencies, 2015, pp. 202–207
  ([seafwa.org](https://d11.seafwa.org/journal/2015/using-deer-vehicle-collisions-map-white-tailed-deer-breeding-activity-georgia)).
- **Weeks:** 11 one-week windows from Oct 13 to Dec 28. The map shows month and day only; the weeks are the same
  every year.
- **Caveat on the map itself:** counties marked with an asterisk had fewer than 100 collisions in the sample, and DNR
  says "Accuracy of the dates shown for these counties will be low." The PDF carries the footnote but no asterisk on
  any county, in its text or its drawing. DNR's interactive version of the map
  ([Tableau view](https://public.tableau.com/views/PeakDeerMovementinGeorgia/PeakDeerMovementinGeorgia), embedded on
  the rut-map page) does: its data names **Clay, Quitman, Randolph and Stewart** with an asterisk (read Dec 5, 2026).
  The draft table has `low_sample: true` for those four and `false` for the other 155. Its peak weeks match the PDF
  for all 159 counties. Ben Hill and Telfair (Oct 13, next to Irwin's Nov 24) looked suspect from the map's shape but
  are not marked.
- A third-party copy of the same table ([airgunmaniac.com](https://airgunmaniac.com/?p=22592)) agrees with the PDF
  for every county it lists, which is a check on the transcription.

Georgia's rut runs over two and a half months, earliest on the coast and the east (mid-October) and latest in the far
southwest (late December), with the northeast mountains in late November. That spread is why a single statewide
"rut date" is useless here and a per-area answer is worth building.

## 2. Rut zones

The data is per county, and the app should keep it per county (section 4). For the legend, filters and the
Statewide map, the 11 weeks group into **six rut zones**. Counts are counties.

| Zone | Name             | Peak weeks                                              | Counties                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---- | ---------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1   | Mid–late October | Oct 13–19 (7), Oct 20–26 (22)                           | **Oct 13:** Ben Hill, Camden, Candler, Glynn, Jenkins, McIntosh, Telfair. **Oct 20:** Atkinson, Brantley, Bryan, Bulloch, Burke, Charlton, Chatham, Clay, Clinch, Coffee, Columbia, Effingham, Emanuel, Evans, Glascock, Jefferson, Liberty, Long, McDuffie, Richmond, Screven, Ware                                                                                                                                                                                 |
| R2   | Turn of November | Oct 27–Nov 2 (14)                                       | Bacon, Baldwin, Echols, Hart, Jasper, Lanier, Lincoln, Monroe, Putnam, Schley, Taylor, Warren, Washington, Wilkinson                                                                                                                                                                                                                                                                                                                                                 |
| R3   | Early November   | Nov 3–9 (53)                                            | Appling, Bartow, Berrien, Bibb, Bleckley, Butts, Chattooga, Clayton, Cobb, Crawford, DeKalb, Dodge, Dooly, Elbert, Floyd, Gordon, Greene, Hancock, Haralson, Henry, Houston, Jeff Davis, Johnson, Jones, Lamar, Laurens, Lowndes, Macon, Marion, Meriwether, Montgomery, Morgan, Newton, Oglethorpe, Paulding, Peach, Pierce, Pike, Polk, Pulaski, Rockdale, Spalding, Taliaferro, Tattnall, Toombs, Treutlen, Twiggs, Upson, Walker, Walton, Wayne, Wheeler, Wilkes |
| R4   | Mid November     | Nov 10–16 (30)                                          | Barrow, Carroll, Catoosa, Chattahoochee, Cherokee, Clarke, Coweta, Dade, Douglas, Fayette, Forsyth, Franklin, Fulton, Gilmer, Gwinnett, Hall, Harris, Heard, Jackson, Madison, Murray, Muscogee, Oconee, Pickens, Sumter, Talbot, Troup, Turner, Whitfield, Wilcox                                                                                                                                                                                                   |
| R5   | Late November    | Nov 17–23 (13), Nov 24–30 (14)                          | **Nov 17:** Brooks, Colquitt, Cook, Crisp, Dawson, Fannin, Lee, Randolph, Stewart, Tift, Towns, Union, Worth. **Nov 24:** Baker, Banks, Calhoun, Dougherty, Habersham, Irwin, Lumpkin, Mitchell, Rabun, Stephens, Terrell, Thomas, Webster, White                                                                                                                                                                                                                    |
| R6   | December         | Dec 1–7 (1), Dec 8–14 (2), Dec 15–21 (2), Dec 22–28 (1) | **Dec 1:** Quitman. **Dec 8:** Decatur, Grady. **Dec 15:** Early, Miller. **Dec 22:** Seminole                                                                                                                                                                                                                                                                                                                                                                       |

![Georgia counties coloured by peak rut week](mockups/rut-zones-map.svg)

Roughly: R1 is the coast and the Savannah River side, R2 a band through the eastern Piedmont, R3 the middle of the
state and the northwest ridges, R4 metro Atlanta, the west and the northeast Piedmont, R5 the mountains and the upper
southwest, R6 the far southwest corner around Lake Seminole.

**Zones are a display grouping, not the data.** Matching and stage dates always use the county's own week, so an R5
county that peaks Nov 24 isn't treated as peaking Nov 17.

## 3. Rut stages

DNR publishes one week. Hunters plan around stages, so the app derives them from that week. **Every stage is anchored
to the county's own peak week** (decided by Anthony, Dec 5): the stage lengths are the same everywhere, but the dates
shift with the local peak, so the coast is in seeking & chasing while the far southwest is still two months from it.
Let **P** be the first day of the county's peak week in the hunt year (all peaks fall Oct–Dec, so P is in the season's
start year).

| Stage             | Days         | What hunters see                                                           |
| ----------------- | ------------ | -------------------------------------------------------------------------- |
| Pre-rut           | P−28 to P−15 | Rubs and scrapes; bucks start moving in daylight                           |
| Seeking & chasing | P−14 to P−1  | Bucks cover ground looking for the first does in heat; most buck sightings |
| Peak breeding     | P to P+13    | DNR's peak week plus a week of tending; bucks locked down with does        |
| Post-rut          | P+14 to P+27 | Movement drops, bucks recover                                              |
| Second rut        | P+28 to P+41 | Does not bred return to heat about 28 days later                           |

- The stages are contiguous and don't overlap, so every day near the rut has exactly one stage per county, and outside
  P−28..P+41 there is none ("No rut activity").
- **These offsets are our estimate, not DNR's.** The 28-day return to heat is from Texas Parks and Wildlife
  ([TPWD](https://tpwd.texas.gov/huntwild/hunt/planning/rut_whitetailed_deer/)); "peak of the rut arrives a week or
  two" after chasing starts is from Mississippi State's Deer Lab
  ([MSU](https://msudeer.msstate.edu/biology-of-the-rut.php)). The UI says "estimates" and links to the DNR map.
- The offsets live in one constant (`RUT_STAGES` in `API/src/domain/rut.ts`), so changing them is a one-line PR.

### Worked examples, 2026 season

One row per peak week that occurs, from the coast to the far southwest. Every county in the same peak week has the same
dates (section 2 lists them).

| Zone | Example counties                                | Peak week | Pre-rut       | Seeking & chasing | Peak breeding | Post-rut      | Second rut    |
| ---- | ----------------------------------------------- | --------- | ------------- | ----------------- | ------------- | ------------- | ------------- |
| R1   | Glynn, McIntosh, Camden (coast)                 | Oct 13    | Sep 15–28     | Sep 29–Oct 12     | Oct 13–26     | Oct 27–Nov 9  | Nov 10–23     |
| R1   | Chatham, Bryan, Liberty (coast)                 | Oct 20    | Sep 22–Oct 5  | Oct 6–19          | Oct 20–Nov 2  | Nov 3–16      | Nov 17–30     |
| R2   | Putnam, Jasper (eastern Piedmont)               | Oct 27    | Sep 29–Oct 12 | Oct 13–26         | Oct 27–Nov 9  | Nov 10–23     | Nov 24–Dec 7  |
| R3   | Jones, Houston, Bibb (middle Georgia)           | Nov 3     | Oct 6–19      | Oct 20–Nov 2      | Nov 3–16      | Nov 17–30     | Dec 1–14      |
| R4   | Cherokee, Harris, Troup (Atlanta, west)         | Nov 10    | Oct 13–26     | Oct 27–Nov 9      | Nov 10–23     | Nov 24–Dec 7  | Dec 8–21      |
| R5   | Fannin, Union, Towns (mountains)                | Nov 17    | Oct 20–Nov 2  | Nov 3–16          | Nov 17–30     | Dec 1–14      | Dec 15–28     |
| R5   | Lumpkin, Rabun, Dougherty (mountains, upper SW) | Nov 24    | Oct 27–Nov 9  | Nov 10–23         | Nov 24–Dec 7  | Dec 8–21      | Dec 22–Jan 4  |
| R6   | Quitman (far southwest)                         | Dec 1     | Nov 3–16      | Nov 17–30         | Dec 1–14      | Dec 15–28     | Dec 29–Jan 11 |
| R6   | Decatur, Grady (far southwest)                  | Dec 8     | Nov 10–23     | Nov 24–Dec 7      | Dec 8–21      | Dec 22–Jan 4  | Jan 5–18      |
| R6   | Early, Miller (far southwest)                   | Dec 15    | Nov 17–30     | Dec 1–14          | Dec 15–28     | Dec 29–Jan 11 | Jan 12–25     |
| R6   | Seminole (far southwest)                        | Dec 22    | Nov 24–Dec 7  | Dec 8–21          | Dec 22–Jan 4  | Jan 5–18      | Jan 19–Feb 1  |

So on Nov 10, 2026, Glynn is in its second rut, Jones County is in peak breeding, Fannin is in seeking & chasing and
Seminole hasn't started. Late stages in the far southwest run past most deer seasons' close; the app shows them anyway
and the hunt dates make the overlap plain. Stages that run into January belong to the same hunt year (the season
starting the previous fall), so `rutStages` takes the season's start year, never a calendar year.

## 4. Cross-referencing areas

### Use the land's counties

Every public land already lists its counties (`public_land_counties`, loaded from the locations CSV), and sub-areas and
tracts are their own `public_lands` rows with their own county lists (for example "Bullard Creek WMA" and "Bullard
Creek WMA— Bell Telephone, Montgomery, and Ocmulgee tracts"). So:

> **An area's rut = the set of distinct peak weeks of its counties.**

Checked against the 2026 locations file: all 149 lands have counties, and **35 span more than one peak week**. Most
are one week apart (Allatoona: Bartow Nov 3, Cherokee Nov 10). The wide ones:

| Area                        | Counties (peak week)                                       | Spread  |
| --------------------------- | ---------------------------------------------------------- | ------- |
| Lake Walter F. George WMA   | Clay (Oct 20), Quitman (Dec 1)                             | 6 weeks |
| Bullard Creek WMA tracts    | Telfair (Oct 13), Jeff Davis, Montgomery (Nov 3)           | 3 weeks |
| Sansavilla WMA              | Glynn (Oct 13), Wayne (Nov 3)                              | 3 weeks |
| Lake Seminole WMA           | Decatur (Dec 8), Seminole (Dec 22)                         | 2 weeks |
| Clarks Hill WMA East / West | McDuffie (Oct 20), Lincoln/Warren (Oct 27), Wilkes (Nov 3) | 3 weeks |

The widest spread involves two low-sample counties (Clay and Quitman, both marked "Less certain"); Telfair's is a
real three-week difference.

### How a multi-county area shows and matches

- **Show every part, never an average.** A card or area page lists each distinct week with its counties ("Peak
  breeding: Jones Co. part, Nov 3–16; Post-rut: Jasper, Putnam Co. parts"). An averaged date would be a date no part
  of the area has.
- **Search matches any part** (the API's usual ANY-match for lists). An area is "in peak breeding" on a day if any
  of its counties is. The card then says which part, so the hunter isn't misled.
- **Low-sample counties are included and annotated** (decided by Anthony, Dec 5). They match searches like any other
  county, and wherever their dates show, a **"Less certain"** tag goes beside them, with a tooltip (tap on phones):
  "DNR had few records for this county, so its rut dates are a rough estimate." On a card or the area page the tag is
  on that county's part only, so a multi-county area shows which parts are firm and which aren't. On the Statewide
  map those counties get a hatched fill and a "Less certain" legend entry, so colour isn't the only signal.

### Later: outlines instead of county lists

A land's county list is "every county it touches", from the CSV, so a tract listed under a whole WMA's counties
inherits all of them. When boundary polygons are loaded (`import-geometries`, already planned in DESIGN.md "Where
it's going"), the counties can be computed by intersecting the land's outline with `seed/ga-counties.geojson` (Turf,
at import time). That's a follow-up; the data model below doesn't change for it, because it reads counties through
`public_land_counties` either way.

### Statewide side

Statewide deer hunts are by deer zone (dozens of counties each), so "this zone is in peak breeding" isn't meaningful.
The Statewide side gets the rut as a **map layer** instead (section 6), not the filter.

## 5. Data model (SQLite, Drizzle)

Two new tables, one migration (`0016_deer_rut`), **create-only**:

```ts
/** A published rut map (today: GA DNR/UGA's). Seeded from seed/rut-ga.json. */
export const rutSources = sqliteTable('rut_sources', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  key: text('key').notNull().unique(), // "ga-dnr-dvc-2015"
  name: text('name').notNull(),
  url: text('url').notNull(),
  importedAt: text('imported_at').notNull(),
});

/** One county's peak rut week in a source. The week repeats every year, so it is month-day only. */
export const countyRut = sqliteTable(
  'county_rut',
  {
    sourceId: integer('source_id')
      .notNull()
      .references(() => rutSources.id, { onDelete: 'cascade' }),
    countyId: integer('county_id')
      .notNull()
      .references(() => counties.id), // no cascade: a county with rut data can't be deleted, only merged
    /** "MM-DD", first day of the peak week. */
    peakStart: text('peak_start').notNull(),
    /** Fewer than 100 collisions behind it (asterisked on the DNR map). */
    lowSample: integer('low_sample', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.sourceId, t.countyId] }), index('county_rut_county_idx').on(t.countyId)],
);
```

Why this shape:

- **Built with one addition:** `rut_sources.source_json` keeps the whole source block (method, note, PDF link), so
  `db:seed -- --export` writes the file back unchanged.
- **Per county, not per land.** 159 rows cover every land, tract and future land, and a land's rut follows its county
  list automatically when staff edit counties. Nothing to keep in sync, so no `public_land_rut` table.
- **Month-day, not a date.** The DNR week is the same every year; the hunt year is applied when stages are computed
  (`rutStages(peakStart, seasonStartYear)` in `domain/rut.ts`, pure, unit-tested). Peak end and the stage dates are
  derived, never stored.
- **A source table** so a newer DNR map can be loaded beside the old one and switched over, and so the UI can name and
  link its source. Only one source is active (the latest `imported_at`).
- **Counties through the `counties` lookup**, matched case-insensitively, as zone maps do. The lookup merge must move
  `county_rut` rows (keep the target's row when both have one) the same way it moves `zone_map_counties`; add it to the
  merge and to the "in use" check that blocks deleting a county.

**Migration safety.** The AWS plan (section 2 item 5) found that Drizzle applies migrations in one transaction with
foreign keys on, so a table _rebuild_ of `counties` or `public_lands` would cascade-delete their children. This
migration only creates two new tables and an index, and changes no existing table, so Drizzle Kit emits no rebuild.
Check the generated SQL for `__new_` before committing; if any appears, stop and split the change. `county_rut`'s FK
to `counties` has no `ON DELETE` action, so a future rebuild of `counties` (done with foreign keys off, as that plan
requires) can't delete rut rows either.

**Seed.** `API/seed/rut-ga.json` (the draft here, with `low_sample` filled in) is loaded at start-up when the database
has no row for its source key (`seedMissingRut`, like `seedMissingZoneMaps`). A stored source is left alone. A
`db:seed -- --export` writes it back. No CLI importer: the map changes once a decade, and the JSON is hand-checked.
Staff load a new map or fix a county from the admin area: see
[Admin updates for every data source](../../plans/2026-12-admin-data-sources.md#54-deer-rut-map-upload-or-form).

## 6. API

All additive; no existing semantics change.

- **`GET /api/rut`** (public, ETag): the active source (name, URL) and the 159 counties with `peak_start` and
  `low_sample`, plus the stage offsets. Small (~6 KB), cached forever client-side; the Web uses it for the legend, the
  Statewide map layer and the "About the rut map" text.
- **`PublicLandDto.rut`** (area page): `{ parts: [{ peak_start, counties: string[], low_sample }] }`, one part per
  distinct week, earliest first; `null` for a land with no rut data.
- **`HuntDto.rut`** (search results, deer hunts at a public land only; null otherwise): the same `parts`. The Web
  computes stage dates and "what stage during this hunt / during your dates" itself from `parts` plus the year, with
  the same pure `rutStages` (exported from `@ga-hunts/api/rut`, as `permissions` and `invites` are), so no stage text
  is computed twice.
- **Search filter `rut_stage`** (repeated key, ANY-match: `pre`, `chasing`, `peak`, `post`, `second`) on
  `POST /api/hunts/search`, `…/locations/search`, `…/calendar/search` and the export:
  - Returns **only Deer hunts** (decided by Anthony, Dec 5): it ANDs `animal = Deer` with whatever Animal filter was
    sent, so `animal=Bear&rut_stage=peak` returns nothing rather than bears. It keeps only hunts with a **public land** whose county is in a chosen stage on **some day that the hunt is
    open and that is inside the search window** (`start_date`/`end_date`; a missing end means the season's end, a
    missing start the season's start).
  - With no date window, that is "the hunt is open during that stage at its area": e.g. `rut_stage=peak` alone finds
    every deer hunt that covers peak breeding somewhere on its land. This one rule answers both "where is the rut on
    my dates?" and "which hunts catch the peak?".
  - Undated hunts never match.
  - SQL: built differently from this plan's first idea (stage intervals joined per row with `json_each`), which
    took 2.4 s over every hunt year because SQLite re-parsed the JSON for each row. Instead `rutWhere`
    (`infra/db/sqlite/hunt-query.ts`) reads the dated Deer hunts at a land (a few thousand rows), tests
    `max(hunt.start, stage.from, window.from) <= min(hunt.end, stage.to, window.to)` in TS with `rutStages`, and
    passes the matching ids as one JSON list: 13–15 ms on the committed data.
  - A part's `low_sample` holds for every county in it: low-sample counties form their own part even when they share
    a week with firm ones, so the "Less certain" tag sits only where it applies.
  - `rut_stage` on the Statewide side (`scope=statewide`) is a 400: there is no land to place the hunt.
- `GET /api/hunts/filters` gets nothing new (the stages are a fixed vocabulary in `domain/rut.ts`).
- Document the filter in API/CLAUDE.md's "Search API semantics".

## 7. Web

URL state (DESIGN.md rule 4): **`rut`** = repeated stage keys in `searchSchema`; invalid values fall back to unset.
Sent as `rut_stage` by `src/search/request.ts`.

- **Filters (sidebar and drawer):** a **Deer rut** section of five toggle chips, each with a colour swatch _and_ its
  name (mockup 1). **It exists only while Deer is in the Animal filter** (decided by Anthony, Dec 5): with no animal
  chosen, or only other animals, the section isn't rendered at all, not greyed out. Removing Deer (or "Clear all", or
  switching to the Statewide side) drops `rut` from the URL. A link that carries `rut` without Deer opens with `rut`
  ignored and removed (`src/search/request.ts` sends `rut_stage` only with Deer). With Deer and other animals chosen,
  picking a stage narrows the results to deer hunts, and the help line says so ("Only deer hunts are shown while a rut
  stage is picked"). The help line says what it matches and that the dates
  are estimates, with an "About the rut map" link (a small modal: source, method, low-sample note, county list).
- **Active chip:** "Rut: Seeking & chasing, Peak breeding ✕". "Clear all" clears it; switching side clears it.
- **Cards and table (mockup 2):** deer hunts at a public land get a rut line: one tag per part with the stage
  during the search window if there is one, else during the hunt ("Covers seeking & chasing → peak breeding").
  Desktop table: a "Rut" column, sortable by peak week (API sort key `rut`: the land's earliest peak week, other
  hunts last). Text plus colour, never colour alone. _As built:_ the cell lists each part's stages (parts that read
  the same merged, their counties in a tooltip) instead of one "main part" tag: with a single tag, a hunt that matched
  "peak breeding" through one county showed another county's "post-rut" (seen in the e2e screenshot).
  _As built, cards:_ the rut line is one line (every part inline, "(Jones Co.)" after each when there are several),
  so it fits DESIGN.md's two-line budget; it comes before harvest history while a rut stage is picked.
  When the signed-in user has the hunt marked Going **for some days** (mark days, `from`/`to`), the rut line describes
  those days instead ("Your days: peak breeding"), because that is the window they care about; otherwise the search
  window, then the whole hunt, as above. Marks are read in the browser (`useMarkLookup`), so the API's rut fields
  stay the same for everyone.
- **Area page, Seasons tab (mockup 3):** a **Deer rut** panel above the deer hunts: a stage strip per part on the same
  Aug–May axis as the season timeline (`src/area/timeline.ts` already positions bars; add `rutBands()` beside it), with
  the today line, then a "Stage dates" table with a column per part. Only for lands with deer hunts. _As built:_
  phones don't show the season timeline, and Aug–May was too tight for a two-week band there, so on phones the
  strip spans only the rut's own months (`rutMonths`).
- **Search map:** the marker popup gets the same rut line (from `rut` on the map points, sent for lands with
  matching Deer hunts; it describes the search's dates when both ends are set, else each part's peak week). No recolouring of markers: location-type colours carry
  meaning (rule 2).
- **Statewide county map:** a fourth "Map shows" choice, **Peak rut week**, colouring counties by zone (R1–R6) with a
  legend like [`mockups/rut-zones-map.svg`](mockups/rut-zones-map.svg); a county's popup gives its week and stages,
  with "low-confidence" where it applies. Data from `GET /api/rut` and the county outlines already served.
- **Season calendar:** follow-up, not in the first build. A thin band per day ("Peak breeding starts in 30 counties")
  is possible from the same data.
- **Palette:** five stage colours from cream to rust (pre-rut light, peak darkest), checked for contrast in both light
  and dark mode before the build.

## 8. Build order (one PR each)

1. **Data:** move the draft (low-sample counties marked) to `API/seed/rut-ga.json`, migration
   `0016_deer_rut`, `domain/rut.ts` (`RUT_STAGES`, `rutStages`, unit tests over the Jones and Seminole examples and
   the year boundary), store and seed loading, lookup merge, `GET /api/rut`.
2. **API filter and DTOs:** `rut` on `PublicLandDto` and `HuntDto`, `rut_stage` on the four search endpoints, tests
   for multi-county lands (Cedar Creek: Jasper/Putnam vs Jones), undated hunts, Statewide 400. API/CLAUDE.md.
3. **Web search:** schema and request mapping, filter section, chip, card/table rut line, popup. Unit tests (the section is absent without Deer;
   a `rut` link without Deer drops it; the "Less certain" tag) and an e2e test with `page.clock.setFixedTime` in November.
4. **Area page panel.**
5. **Statewide map layer.**
6. **Docs:** DESIGN.md (Filters, Results, Area page, County map; rule note that rut dates are estimates labelled with
   their source), root CLAUDE.md, move this plan to `docs/history/`.

## 9. Decisions (Anthony, Dec 5)

No open questions. Stages keep the two-week lengths, anchored to each county's own peak week (section 3); low-sample counties are included with a "Less certain" tag (section 4); the rut filter returns only
deer hunts and is present only while Deer is in the search (sections 6 and 7).

## Sources

- Georgia DNR WRD, [Rut Map for White-tailed Deer](https://georgiawildlife.com/rut-map) and
  [printable PDF](https://gadnrle.org/sites/default/files/wrd/pdf/research/Georgia-Rut-Map.pdf)
- [Using Deer-vehicle Collisions to Map White-tailed Deer Breeding Activity in Georgia](https://d11.seafwa.org/journal/2015/using-deer-vehicle-collisions-map-white-tailed-deer-breeding-activity-georgia),
  JSAFWA 2015
- Texas Parks and Wildlife, [Rut in white-tailed deer](https://tpwd.texas.gov/huntwild/hunt/planning/rut_whitetailed_deer/)
  (28-day return to heat)
- Mississippi State University Deer Lab, [Biology of the rut](https://msudeer.msstate.edu/biology-of-the-rut.php)
- Cross-check of the county table: [2024 Georgia Rut Dates by County](https://airgunmaniac.com/?p=22592)
