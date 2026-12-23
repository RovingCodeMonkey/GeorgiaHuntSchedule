# Plan: Trophy buck scores and sorts

Status: **Done** (Dec 23, 2026), in three PRs: #181 (`feat/antler-data`), #187 (`feat/antler-admin`) and
#188 (`feat/trophy-sorts`).

> Historical record, kept for the reasons behind the design. The current rules are in
> [Results](../../design/screens/results.md), [Area page](../../design/screens/area-page.md),
> [the admin screens](../../design/screens/accounts-and-admin.md),
> [data sources](../../architecture/api-data-sources.md#trophy-antlers-and-the-deer-registry) and
> [search and ranking](../../architecture/api-search-and-ranking.md). Its "Before launch" check is now in
> [launch readiness](../../plans/2026-12-launch-readiness.md).

## Why

The owner wants hunters to see how big the bucks run at an area while they pick a hunt, and to sort by it:

- the best buck on record for every area, and for the county or counties it is in;
- a sort that weighs **distance and antler size**;
- a sort that weighs **distance, antler size and success**, where success counts **bucks only**;
- in the admin area: load a fresh list, correct an area's score by hand, and choose which score to use when the two
  clash.

[brief.md](brief.md) is the owner's original brief with the list of 155 areas. **Its scored bucks and county records are
the basis of the data.** The owner took them from Georgia Outdoor News's 2025 figures. Everything else comes from public
sources the app can fetch by itself (owner, Dec 22). This plan replaces the brief's estimates and deliverables; section 2
says where and why.

## 1. What was approved

The owner approved these designs on Dec 22, 2026, with the badge version of the hunt card. They were drawn over the
real app with the brief's scores and the 2026–27 hunts. Two things in them are made up: the load in design 6 and staff's
score in design 7. Base maps are blank only in the pictures.

| Design                             | Picture                                          |
| ---------------------------------- | ------------------------------------------------ |
| 1. Two new sorts in the Sort menu  | [1-sort-menu.png](mockups/1-sort-menu.png)       |
| 2. Best buck in the results table  | [2-table.png](mockups/2-table.png)               |
| 3. Badge on the hunt card          | [3-phone-card.png](mockups/3-phone-card.png)     |
| 4. Trophy bucks on the area page   | [4-area-page.png](mockups/4-area-page.png)       |
| 5. Clashes shown on Data sources   | [5-data-sources.png](mockups/5-data-sources.png) |
| 6. Choosing a score for each clash | [6-clashes.png](mockups/6-clashes.png)           |
| 7. Correcting one area's score     | [7-edit-score.png](mockups/7-edit-score.png)     |

Estimates in the pictures (such as "~120″") are the brief's. The built app shows the ones from section 2.

## 2. The scores

### Which score an area gets

The first of these that exists. The number shown is always the number ranked.

1. **Staff's score**, set by hand (section 6).
2. **A scored buck** taken on the area: the brief's `Official` rows.
3. **The parent area's score**, for a tract with none of its own ("Rich Mountain WMA— Cartecay Tract" takes Rich
   Mountain's). It counts and shows as an estimate.
4. **An estimate**, calculated from public data (below).
5. **Nothing**, for a land with no county set: the badge is left out, and the area page says "No scored buck on record
   here".

County records are shown for context only. They never rank a hunt, because they include private land.

### What the brief's list holds

Checked against our 200 public lands on Dec 22:

| Finding                                     | Figure                                             |
| ------------------------------------------- | -------------------------------------------------- |
| Rows with a scored buck                     | 89, plus Chattahoochee National Forest (see below) |
| Rows with an estimate                       | 65                                                 |
| Our lands with a scored buck                | 91 (some rows cover several of our lands)          |
| Our lands with only an estimate             | 76                                                 |
| Our lands with nothing                      | 33; 25 once tracts take their parent's score       |
| Rows that match no land of ours             | 10                                                 |
| Counties our lands touch, and with a record | 121, of which 87 have a record in the list         |

To settle while making the first data file:

- **Chattahoochee National Forest** is `Official` but reads `~140 0/8`. Load it as an estimate.
- **Two rows name a county the land isn't in**, by our data: Treat Mountain (list Polk, ours Haralson) and Panola
  Mountain (list Henry, ours DeKalb and Rockdale). Our counties are used.
- **Rows with no land of ours:** Ocmulgee WMA West Lake Tract, Lake Burton WMA, Hitchiti, Ogeechee WMA, Coleman River
  WMA, Fort Benning, Pine Log WMA, Allen Creek WMA, King Tract WMA and Charles Hensen VPA. They are reported as "not
  matched". Staff can point one at a land with a place alias.

### Two sources fetched automatically

| Source                                                                                   | What it gives                                                                 | State                                                  |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------ |
| [Georgia Deer Registry](https://georgiawildlife.com/georgia-deer-registry) (Georgia DNR) | 1,791 officially scored bucks: county, score, typical or not, method and year | **New.** One public page, about 410 KB, fetched Dec 22 |
| DNR's WMA check-in summaries                                                             | Bucks checked in on each WMA each season, 2019–2025                           | **Already loaded** and checked by the daily job        |

What the registry adds, checked on Dec 22:

- It covers 143 counties. It gives a record to **31 of the 34 counties the list is missing** (not Stephens, Charlton or
  Liberty).
- It holds a bigger buck than the list for 26 counties, such as Jasper (199 5/8″ against 188″). **The county record
  shown is the higher of the two**, with its source.
- Its newest entries are from 2021, so it changes rarely. It shows which counties grow big bucks, not last season.
- It has no WMA column, so it can't give an area its own score.

### Estimates: tested, and better than the brief's

The brief estimates an area at 78–85% of its county's record. That rule and others were tested on the scored areas,
predicting each one from all the others. These are the 67 separate areas that have check-in data and whose buck isn't
also the county record:

| Way to estimate                                                            | Average miss |
| -------------------------------------------------------------------------- | ------------ |
| The brief's rule (81.5% of the county record)                              | 15.4″        |
| 75% of the county record                                                   | 12.8″        |
| The average score of all areas                                             | 11.7″        |
| A line fitted to the county record                                         | 11.7″        |
| How many registry bucks the county has for its size                        | 10.5″        |
| **Registry bucks for the county's size, and bucks checked in on the area** | **10.0″**    |

One record says little about a county. How many big bucks it has produced says more, and an area where more bucks are
taken has had more chances at a big one. So:

```text
estimate = 103 + 10 × ln(1 + registry bucks per 100 sq mi of county) + 3.7 × ln(1 + bucks checked in per season)
```

- It is rounded to whole inches and kept within 100–150. For several counties, their logs are averaged.
- **103** is the fitted 111 less 8. An area missing from the list has probably produced fewer big bucks. The 8 is a
  judgment, since nothing measures those areas.
- **No check-in data** (state parks, most refuges): use 45 bucks a season, the middle scored area.
- Examples: Conasauga River 118″ (the brief has 120), Fishing Creek 125″ (140), Silver Lake 126″ (135).
- **It is still a guess.** A 10″ miss is only a little better than the 11.7″ of using one score everywhere. That is why
  estimates show "~" and count half in the sorts.
- The brief's 65 estimates are not loaded. Estimates are worked out again whenever the list, the registry or the
  check-in summaries change.

### Sources tried and left out

| Source                                                                                     | Why not                                                                                     |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| DNR Game Check: bucks taken per county and sq mi                                           | Reads fine, but made the estimate no better                                                 |
| USDA Cropland Data Layer: crops per county                                                 | Reads fine for all 159 counties, but made it no better                                      |
| EPA ecoregions (already in the app)                                                        | Almost no gain on top of the registry (rank agreement 0.44 against 0.39, same average miss) |
| Antler-restricted and quota tags, buck success rate                                        | No gain                                                                                     |
| USDA soil survey                                                                           | Its query service refused requests on Dec 22                                                |
| DNR's CWD test results                                                                     | Age and sex by county but no antlers, and the rows hold part of people's phone numbers      |
| [Studies of deer measured by Georgia DNR](https://digitalcommons.unl.edu/natrespapers/873) | They publish results by region, not by WMA or county                                        |
| Boone and Crockett, Pope and Young                                                         | Not open data: Boone and Crockett limits its records to personal use                        |

**Rule for adding a source later:** it goes in only if it predicts the scored areas better by the same test. The test
is kept as a script (`npm run antler-test`, first PR). The owner may ask DNR or GON for data in future; nothing here
waits for that, and either would load through the same import.

## 3. The two sorts

Both reuse Recommended's distance curves, mark boosts and New or Expanded factor (`API/src/domain/recommend.ts`), so
they behave the same way apart from what makes a hunt good:

```text
trophy         = antlers × closeness × boost × freshness
trophy_success = antlers × buck success × closeness × boost × freshness
```

**Antlers.** `2 ^ ((score − 135) / 40)`, kept within 1/3–4. 135″ is the middle scored area, and every 40″ doubles the
factor:

| Score       | 215 7/8″ | 175″ | 155″ | 135″ | 115″ |
| ----------- | -------- | ---- | ---- | ---- | ---- |
| Scored buck | 4.0      | 2.0  | 1.4  | 1.0  | 0.7  |

- **Estimates count half as far from 135″** (the exponent is halved), so a guess never outranks a real buck of the same
  size above 135″.
- **No score at all** counts 0.7.
- **Staff's score** counts as scored or as an estimate, whichever staff said it is.
- **Antlerless Only hunts** go last (0). Five of the 645 deer hunts on public land in 2026 have that tag. Hunts such
  as "Quality Buck and Antlerless" are not affected.
- **Non-typical racks** score higher for the same frame. Only 7 areas have one, so they are ranked as scored and
  labelled "non-typical". Look at this again when the registry data is in.

**Buck success.** The hunt's average buck success ÷ the typical buck success for its weapon, kept within 1/3–3. It is
worked out exactly like today's average (same matching, `HISTORY_DECAY` and `PRIOR_HUNTERS`), with `harvested_male` in
place of the total. **Does never count**, in the hunt's rate or in the typical rate. A season without a buck count is
skipped. A hunt with no buck history counts 1, as in Recommended.

**In numbers:** of the 645 deer hunts, 576 have buck history. With the brief's list, 601 have a score, and 421 of those
are a scored buck.

**When they are offered:** on the public-land side, when Deer is the only animal searched. Recommended stays the
default. A link whose search no longer qualifies falls back to the default sort, as Recommended does today.

**The words:** the names and help text say what is weighed, never odds (DESIGN.md rule 9).

| Sort menu              | Help text                                                                  |
| ---------------------- | -------------------------------------------------------------------------- |
| Trophy bucks           | Weighs distance and the best buck on record there                          |
| Trophy bucks + success | Weighs distance, the best buck on record and how often hunters take a buck |
| Best buck on record    | Highest score first, distance ignored (no help text)                       |

## 4. Storage and API

### Migration

| Table                  | Holds                                                                                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `land_antlers`         | One row per land from the applied list: `score_eighths`, `kind` (`scored`, `parent`, `estimate`), `non_typical`, `method`, `source_name`, `load_id` |
| `county_antlers`       | The list's record per county: `score_eighths`, `non_typical`, `load_id`                                                                             |
| `deer_registry`        | One row per registry buck: `county_id`, `score_eighths`, `non_typical`, `method`, `year`, `load_id`. **No names**                                   |
| `public_land_antlers`  | Staff's score per land: the same fields, `reason`, `updated_at`, `updated_by`, and the **list's score at the time** (`base_*`)                      |
| `hunt_harvest_history` | New columns `buck_last_season`, `buck_last_hunters`, `buck_last_harvest`, `buck_avg_success`, `buck_avg_seasons`, `buck_typical_success`            |
| `data_loads`           | New column `choices` (JSON): staff's answer to each clash                                                                                           |

Scores are stored as whole eighths of an inch, so `162 4/8` is 1300 and comparisons are exact.

### Code

- **`API/src/domain/antlers.ts`** (new, pure): score parsing and labels, which score wins, the estimate, the antler
  factor, and the clash rule. The typical score, the estimate's numbers and the publishers' names go in the
  Georgia profile (DESIGN.md rule 11).
- **`API/src/domain/recommend.ts`:** `trophyScore`. The SQL in `hunt-query.ts` uses the same constants, and a store
  test checks the two agree, as for `recommendedScore`.
- **`HUNT_SORT_KEYS`:** `trophy`, `trophy_success`, `antlers`.
- **`services/harvest-history.ts`:** `buildHarvestHistory` runs a second time over the bucks. The matching code is shared.
- **`HuntDto`** gains `antlers` (`score_eighths`, `kind`, `non_typical`, `method`, `county`: the highest county record)
  and `buck_history`; both null for other animals. The area endpoint returns every county's record and the area's
  place among scored areas.
- **Exports** gain Best buck, Best buck type, County record (county-wide) and Buck success.
- **`GET /api/hunts/filters`** gains `trophyAnimals` from the profile, so the Web doesn't name Deer.

**Personal results stay private.** Both sorts boost the signed-in user's marked hunts, so everything that treats
`recommended` as personal must cover them too: `sortsByRecommended` in the API (no caching), and `hasRecommendedBody` in
`Web/src/marks/useMarks.ts`, which `queryPersist.ts` uses to keep signed-in searches out of the offline copy.

## 5. Public screens

### Sort menu ([design 1](mockups/1-sort-menu.png))

The two sorts go under Recommended with their help text. "Best buck on record" goes above "Best success rate".

### Hunt cards ([design 3](mockups/3-phone-card.png))

- A badge with a trophy icon and the score, beside the location type: **162″**, or **~123″** for an estimate. It is
  rounded down, so it never overstates.
- It shows on every Deer hunt on public land with a score, whatever the sort.
- The rut and harvest lines stay as they are. With **Trophy bucks + success** on, the harvest line counts bucks:
  "2025: 105 bucks by 417 hunters (25%) · avg 26% over 6 seasons".
- Its accessible name is the full meaning: "Best buck on record 162 4/8 inches, non-typical". Phones have no hover, so
  **Details** says the same in words. This line is the one addition to the approved design.
- The badge row must wrap on a 320 px phone when New, a county notice and the location type are all there.
- The county record is not on the card. It is in the table and on the area page.

### Results table ([design 2](mockups/2-table.png))

- **Best buck**, sortable, shown when a hunt on the page has a score: `162 4/8″ NT` with "County-wide: Pulaski 189″"
  under it. Estimates read `~123″` with "Estimate". A tooltip explains NT.
- **Buck success** appears only while Trophy bucks + success is on. It can't be sorted by itself.

### Area page ([design 4](mockups/4-area-page.png))

A **Trophy bucks** panel between Seasons and Deer rut, for areas with a Deer hunt:

- the best buck, scored or estimated, its method, and its place among areas with a scored buck;
- how often hunters took a buck, for the area's best-attended deer hunt, naming that hunt;
- every county's record, each with the **ⓘ County-wide** label and the private-land note;
- "Record scores, not a forecast" and **About these scores**: where they come from, what an estimate is, and that a
  record can be decades old. Georgia Outdoor News and the Georgia Deer Registry are credited here.

An area with no score still shows its counties' records.

## 6. Admin

### The Deer Registry, checked automatically

**Georgia Deer Registry** (`deer-registry`) is a second new data source. The daily check fetches the page once a month,
through the same metered requests as the other sources. **Check now** does it on demand. As with every source, a change
is staged with a preview for staff to apply; nothing applies itself.

- **Hunters' names are dropped while the page is read.** They are never stored, logged or previewed. The archive keeps
  the cleaned rows, not the page, unlike other sources.
- The page gives no "last changed" header, so the cleaned rows are hashed to tell whether anything changed.
- **Cleaning:** 13 repeated rows are removed. County misspellings ("Chattahooch", "Olgethorpe", "Henry'") go through a
  short alias list. Rows with no known county are reported and skipped. An impossible year (2038) becomes unknown.
- **Checks:** fewer than 90% of the rows held now, or a changed column layout, stops the load.
- A committed seed file (`API/seed/deer-registry.json`, without names) means a fresh clone needs no network.

### A fresh import

**Trophy antler records** is a new data source (`antlers`) in the existing framework: stage, preview, apply, restore,
download the seed file.

- **Ways in:** upload a CSV, or edit the list in a form. The CSV uses the brief's columns, so a list built that way
  loads as it is. `Rank` and estimate rows are ignored. A second, optional file has `County, Score, Method`.
- **Preview:** added, changed, removed and unchanged areas; names that matched loosely or not at all; and checks. A
  score outside 60–260″, an area listed twice with different scores, or a county that doesn't exist stops the load. A
  drop of more than 20% in matched areas is a warning.
- **First data:** `API/seed/antlers-ga.json`, made from the brief's list and committed, so a fresh clone has scores.
- The brief's Python script isn't needed: this import does its job in the app's own language, and staff can run it.

### Correcting one area ([design 7](mockups/7-edit-score.png))

A **Trophy antlers** section on the public land's admin page, built like Amenities:

- score in inches and eighths, scored or estimate, method, non-typical, and a **required reason**;
- the list's own score beside it, and the effect: "from 103rd to 59th of the 167 areas with a score";
- **Use the list's score** removes staff's. Every change goes in Change history.
- Saving uses the land's `version`, so two people can't overwrite each other.

### When an import clashes ([designs 5](mockups/5-data-sources.png) and [6](mockups/6-clashes.png))

Staff's score remembers what the list said when it was set. That decides what counts as a clash:

| The new list says                           | What happens                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------ |
| The same as when staff set theirs           | Staff's score stays. Nobody is asked                                     |
| The same as staff's score                   | Staff's score is dropped, since the list now agrees. The preview says so |
| Something else, or no longer lists the area | **Clash:** staff must choose                                             |

- **Being told:** Data sources shows "3 clashes" on the source, the admin Overview shows an alert linking to the load,
  and whoever uploads the list lands on the choice straight away.
- **Choosing:** each clash shows staff's score with its reason and the new list's, side by side, with "Keep all staff
  scores" and "Use all new scores". Answers are saved as they are made, so another admin can finish.
- **Apply stays off until every clash has an answer.** The server refuses it too.
- **Keep staff's** remembers the new list's score, so the same list never asks again. **Use the new list's** removes
  staff's score; Change history keeps it.
- **If staff's score changes after the choice**, apply answers 409 and that clash is asked again.
- **Seed files and restored loads follow the same rule.** Today a changed seed file applies itself at start-up while
  the data came from a seed. With a clash it must wait for review instead (`syncSeedLoads` in `loads.ts`).
- **Estimates never clash.** Staff's score already replaced a guess, so a recalculated guess doesn't ask again. Silver
  Lake in design 6, where one estimate meets another, would not be asked about.

In code: `LoadPreview` gains `clashes` (empty for other sources), the adapter's `apply` receives the choices, and
`PUT /api/admin/data/loads/:id/choices` saves them. `applyLoad` works the clashes out again inside its one-at-a-time
section before it writes.

## 7. Build order

Three stacked PRs. Each keeps DESIGN.md, `API/CLAUDE.md` and `docs/architecture/` current.

1. **`feat/antler-data`** (Opus, medium)**:** migration, `domain/antlers.ts`, the seed files, the `antlers` and `deer-registry` sources with staging and
   apply, staff's scores and the clash rule in the API, and buck history. Nothing changes for hunters.
2. **`feat/antler-admin`** (Opus, medium)**:** the source's upload and form, the clash screen, the Overview alert and the land's section.
   It goes before the public screens, so a wrong score can be fixed the day it shows.
3. **`feat/trophy-sorts`** (Sonnet, medium)**:** the sorts, badge, table columns, area panel and exports.

The [antler rule badges](../../history/2026-12-antler-rule-badges.md) and the search filter redesign change the same cards and
page. Whichever merges second keeps both.

### Progress

**PR 1, `feat/antler-data`: built (Dec 23, 2026).** Migration `0042_antlers.sql`, `domain/antlers.ts`, both seed files,
the `antlers` and `deer-registry` sources, staff's scores with the clash rule (`GET`/`PUT`/`DELETE
/api/admin/public-lands/:id/antlers`, `PUT /api/admin/data/loads/:id/choices`), the calculated estimates and buck history.
Nothing changes for hunters. Current behaviour is in
[docs/architecture/api-data-sources.md](../../architecture/api-data-sources.md#trophy-antlers-and-the-deer-registry).

Where the build differs from this plan:

- **The registry is a form POST.** The list behind `georgiawildlife.com/georgia-deer-registry` is an iframe at
  `webapp.gadnr.org/wrd/showdeer_iframe.php`, searched by POST. The probes gained `postForm` (same SSRF check, no
  redirects, size cap), so the registry can only be fetched or checked where the daily checks run (`DATA_CHECKS=on`).
  Elsewhere it loads from the seed file.
- **No `load_id` columns.** Each source replaces its rows whole on apply, and the load that did it is already in
  `data_loads`, so the tables don't repeat it. `land_antlers` has one row per land and origin (`list`, `calculated`)
  instead.
- **8 repeated registry rows, not 13.** A row counts as a repeat only when every cell matches, the hunter's name
  included (hashed in memory, never kept), which finds 8. The seed holds 1,789 rows; 4 name counties we don't hold and
  are skipped on load (1,785 stored).
- **The estimate test ran on 80 areas, not 67**, because the seed pins more areas to their lands. The order is the same:
  registry density with check-ins misses by 9.5″ on average, density alone 10.6″, a fitted line 11.3″, the average of
  all areas 11.8″, 75 % of the county record 13.5″, the brief's rule 19.0″. `npm run antler-test` reruns it.
- **The seed pins lands by hand** (`lands` on an area) where a name alone would miss or match the wrong land: Oconee
  National Forest, the Chattahoochee National Forest estimate's three lands, Rum Creek with Berry Creek, Allatoona and
  Lake Seminole WMAs with their Corps lakes, and the East/West or North/South halves of Clarks Hill, Sandhills, Sprewell
  Bluff and Ohoopee Dunes. Six listed areas match no land we hold: Lake Burton, Ogeechee, Coleman River, Pine Log, Allen
  Creek and King Tract.
- Fort Stewart's county record "Bordering Evans" is read as Evans, and the table reader drops "Bordering " for any county.

**PR 2, `feat/antler-admin`: built (Dec 23, 2026).** The list's upload and form, the clash screen, the "N clashes" badge,
the Overview alert and the land's **Trophy antlers** section. Current behaviour is in
[the admin screens](../../design/screens/accounts-and-admin.md). Where it differs from the designs:

- The land section opens with **Set a score…** and doesn't yet say where the score shows, because hunters see nothing
  until PR 3. **PR 3 adds "It shows on hunt cards and the area page, and the two Trophy sorts use it."** to its
  description (`AntlersSection.tsx`).
- Estimates carry "~" in staff's scores too, as they will on hunt cards.
- A place counts every land with a score; equal scores share it.

**PR 3, `feat/trophy-sorts`: built (Dec 23, 2026).** The three sorts, the card badge, the table columns, the area panel,
the export columns, `trophyAnimals` in the filter options and `npm run recommend -- --sort=trophy`. Where it differs:

- "Best buck on record" is offered under the same rule as the two trophy sorts (public land, Deer alone).
- The area endpoint's `trophy` holds the county records and the land's place; the success figure and the hunt it
  names are picked in the Web from the hunts already on the page.
- A card's `antlers` is null for a land without a score, even where its county has a record (the area page shows it).

## 8. Tests

- **Registry:** a saved page with made-up names parses to rows with none of those names anywhere in the database, archive
  or log; repeats, misspelled counties and the 2038 year are handled; a short page is refused.
- **Domain:** parsing (`215 7/8*`, `~158"`, `<100"`), which score wins, the estimate and its limits, the antler factor at
  its clamps, and every row of the clash table, including an area dropped from the list.
- **Buck history:** a season with no buck count is skipped, and a hunt where only does were taken rates low.
- **Store:** the SQL score equals `trophyScore` for scored, estimated, missing and Antlerless Only hunts, with and
  without a location.
- **Loads:** apply refused with an open clash; 409 after staff's score moves; keeping staff's doesn't ask twice; a
  clashing seed file is staged at start-up; a restore can clash.
- **Privacy:** signed-in trophy searches are neither cached nor kept offline; anonymous ones are kept.
- **Web:** the sorts appear only for Deer alone; the badge's name and wrapping; County-wide labels; the clash screen's
  Apply button.
- **E2E (`phone` and `desktop`):** sort by Trophy bucks + success and open an area; as admin, set a score, upload a
  clashing list, choose, apply, and see the result on the card.

## 9. Before launch

- **Owner: check the order.** Extend `npm run recommend` with `--sort=trophy` and look at the top 20 from a few towns
  before the third PR merges. The 40″ step and the half weight for estimates are the two numbers to adjust.
