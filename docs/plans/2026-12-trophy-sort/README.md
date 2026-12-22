# Plan: Trophy buck scores and sorts

<!-- plan
index: Trophy buck scores and sorts
status: Todo
next: Build as three stacked PRs, `feat/antler-data` first (next free migration); send DNR the data request
mockups: yes
-->

Status: **Todo** (Dec 22, 2026). Needs one migration: the next free number when it is built (the
[staff jobs plan](../2026-12-staff-background-jobs.md) also expects `0040`).

## Why

The owner wants hunters to see how big the bucks run at an area while they pick a hunt, and to sort by it:

- the best buck on record for every area, and for the county or counties it is in;
- a sort that weighs **distance and antler size**;
- a sort that weighs **distance, antler size and success**, where success counts **bucks only**;
- in the admin area: load a fresh list, correct an area's score by hand, and choose which score to use when the two
  clash.

[brief.md](brief.md) is the owner's original brief with the list of 155 areas. This plan replaces its method and
deliverables (section 2 says where and why); its list of scored bucks is the first data loaded.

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
4. **An estimate** we calculate from the county records.
5. **Nothing:** the badge is left out, and the area page says "No scored buck on record here".

County records are shown for context and feed the estimate. They never rank a hunt directly, because they include
private land.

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

### Estimates: why the brief's rule is replaced

The brief estimates an area at 78–85% of its county's record. Only 6 of the 63 estimates that can be checked follow
that rule. The rule itself was then tested on the 86 scored areas whose buck isn't also the county record, predicting
each from the others:

| Way to estimate                           | Average miss |
| ----------------------------------------- | ------------ |
| The brief's rule (81.5% of county record) | 16.3″        |
| 74–75% of the county record               | 11.8″        |
| The middle score of all areas, no county  | 11.5″        |
| A line fitted to the county record        | 11.0″        |

**One county record says little about public land in that county** (correlation 0.37). So the estimate leans on the
typical area and lets the county move it a little:

```text
estimate = 124 + 0.3 × (average record of the area's counties − 180), kept within 110–145, whole inches
```

- **0.3** and **180** come from the fitted line and the average county record.
- **124** is the lower quarter of the scored areas, not their middle (133). An area with no scored buck in GON's list
  has probably produced fewer big ones. This is a judgment, since nothing measures unscored areas.
- With no record for any of its counties, an area gets no estimate.

A 175″ county gives about 123″, and a 240″ one about 142″. Estimates are worked out when a list is applied, never
typed in the file. The brief's own estimates are left out of the first file.

### Better data, in the order to add it

| Source                                                                                   | What it adds                                                                                   | What it takes                                                                                          |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Georgia DNR's check-station measurements                                                 | Age, beam length, spread and points for deer checked on WMAs: the typical buck, not one record | Not published per area. The owner asks DNR (below)                                                     |
| [Georgia Deer Registry](https://georgiawildlife.com/georgia-deer-registry)               | Several hundred officially scored bucks by county, method and year                             | Public, but by county only. Newest entry seen: 2021. The entry form asks which WMA, so DNR may hold it |
| [GON's county rankings](https://gon.com/hunting/top-georgia-counties-for-big-bucks-2021) | All 159 counties from ten years of certified scores, adjusted for county size                  | GON's robots rules refuse automated reading of the newer pages: get permission, or type them in        |
| Antler rules in our booklets                                                             | A small lift to estimates where bucks must meet a spread or beam length                        | Already stored as `Antler Restricted`; the exact rule is only in the booklet text                      |

- The value of the DNR data shows in [a study of ten Georgia WMAs, 2003–2013](https://bpb-us-e2.wpmucdn.com/wordpress.auburn.edu/dist/0/141/files/2019/09/Gulsby_et_al-2019-Wildlife_Society_Bulletin.pdf):
  staff measured the deer checked in. WMAs with a spread or beam rule took 1.70 bucks aged 3.5 per 405 ha a year,
  against 0.77 elsewhere. "Four points on one side" rules showed no clear gain.
- **Never store hunters' names** from the registry or any record book.
- **A new source replaces the estimate only if it predicts the scored areas better**, by the test above.

**The request to DNR** (owner, doesn't block the build): for each WMA and season since 2015, the number of bucks
measured by age class with their average beam length, basal circumference, inside spread and points; and the
registry's entries with score, year, method and WMA, without names.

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
| `county_antlers`       | One row per county: `score_eighths`, `non_typical`, `load_id`                                                                                       |
| `public_land_antlers`  | Staff's score per land: the same fields, `reason`, `updated_at`, `updated_by`, and the **list's score at the time** (`base_*`)                      |
| `hunt_harvest_history` | New columns `buck_last_season`, `buck_last_hunters`, `buck_last_harvest`, `buck_avg_success`, `buck_avg_seasons`, `buck_typical_success`            |
| `data_loads`           | New column `choices` (JSON): staff's answer to each clash                                                                                           |

Scores are stored as whole eighths of an inch, so `162 4/8` is 1300 and comparisons are exact.

### Code

- **`API/src/domain/antlers.ts`** (new, pure): score parsing and labels, which score wins, the estimate, the antler
  factor, and the clash rule. The typical score, the estimate's three numbers and the publisher's name go in the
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
  record can be decades old. Georgia Outdoor News is credited here.

An area with no score still shows its counties' records.

## 6. Admin

### A fresh import

**Trophy antler records** is a new data source (`antlers`) in the existing framework: stage, preview, apply, restore,
download the seed file.

- **Ways in:** upload a CSV, or edit the list in a form. Nothing is fetched from GON, because its robots rules refuse
  it. The CSV uses the brief's columns, so a list built that way loads as it is. `Rank` and estimate rows are ignored.
  A second, optional file has `County, Score, Method`.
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
- **Estimates can clash too**, when a new county record moves one by a whole inch or more.

In code: `LoadPreview` gains `clashes` (empty for other sources), the adapter's `apply` receives the choices, and
`PUT /api/admin/data/loads/:id/choices` saves them. `applyLoad` works the clashes out again inside its one-at-a-time
section before it writes.

## 7. Build order

Three stacked PRs. Each keeps DESIGN.md, `API/CLAUDE.md` and `docs/architecture/` current.

1. **`feat/antler-data`:** migration, `domain/antlers.ts`, the seed file, the `antlers` source with staging and
   apply, staff's scores and the clash rule in the API, and buck history. Nothing changes for hunters.
2. **`feat/antler-admin`:** the source's upload and form, the clash screen, the Overview alert and the land's section.
   It goes before the public screens, so a wrong score can be fixed the day it shows.
3. **`feat/trophy-sorts`:** the sorts, badge, table columns, area panel and exports.

The [antler rule badges](../2026-12-antler-rule-badges.md) and the search filter redesign change the same cards and
page. Whichever merges second keeps both.

## 8. Tests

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

- **Owner: GON's permission** to show scores taken from its records, with credit. The brief's list comes from GON.
- **Owner: the DNR request** in section 2. It can go now, and nothing waits for it.
- **Owner: check the order.** Extend `npm run recommend` with `--sort=trophy` and look at the top 20 from a few towns
  before the third PR merges. The 40″ step and the half weight for estimates are the two numbers to adjust.
