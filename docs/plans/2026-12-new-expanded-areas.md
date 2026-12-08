# Plan: flag new and expanded public land

Status: **Todo** (Dec 8, 2026). Branch: `feat/new-expanded-areas`. Open questions are in section 10.

The owner wants every public land that is **newly open to hunting** or **has been expanded** flagged **New** or
**Expanded**. The following hunt year it keeps the flag with **"last season"** added; the year after, the flag is
gone. The flags join the filter Bonus is in (**Hunt specifics**), and flagged hunts get a bump in the
**Recommended** sort that halves in the second year and is gone in the third.

## 1. The rule in one table

The flag belongs to the **land** and to the **hunt year** it first applies to (`season_start_year`, the booklet's
year: 2026 = the 2026–27 booklet). For a hunt in hunt year `Y` on a land changed in year `C`, its age is `Y − C`:

| Age | Badge                                          | Hunt specifics chip matches | Recommended bump |
| --: | ---------------------------------------------- | --------------------------- | ---------------: |
|   0 | **New** / **Expanded**                         | yes                         |             full |
|   1 | **New last season** / **Expanded last season** | yes                         |             half |
|  ≥2 | none                                           | no                          |             none |

Example: Rayonier Corridor Lands WMA first appears in the 2026 booklet. Its 2026 hunts read **New**; if it is in the
2027 booklet, those hunts read **New last season**; its 2028 hunts carry nothing. An earlier hunt year is never
re-labelled: browsing 2025 shows nothing for it, because it had no hunts then.

## 2. What the data shows today (measured Dec 8, 2026 on the committed seeds)

Lands that appear in a hunt year by `publicLandKey` but in no earlier one (`API/seed/hunts-YYYY.json`):

| Hunt year | Lands with hunts | New keys                           | Gone keys                                 |
| --------: | ---------------: | ---------------------------------- | ----------------------------------------- |
|      2024 |              145 | Featherfield WMA, Little River WMA | none                                      |
|      2025 |              141 | none                               | 4 Chattahoochee Fall Line tracts (merged) |
|      2026 |              141 | Rayonier Corridor Lands WMA        | Sparks Cut Off VPA                        |

What that tells us:

- **A year-over-year diff finds real new land, but not only that.** Featherfield WMA is real: DNR's rule
  391-4-2-.72, "Provisional Regulations for Recently Acquired Wildlife Management Areas", names it
  ([Cornell LII copy](https://www.law.cornell.edu/regulations/georgia/Ga-Comp-R-Regs-R-391-4-2-.72)). **Little
  River WMA is a rename**: the 2023 booklet lists the same ground as "Cedar Creek— Little River Area". A diff on raw
  location names is far noisier (12 "added" in 2024, 9 in 2025, 29 in 2026), mostly punctuation, renames and new
  sub-area labels.
- **VPA to WMA conversions keep their key.** Cochrans Creek (VPA 2023, WMA 2024) is in rule .72 as recently acquired,
  so DNR bought it, yet a hunter could hunt it as a VPA the year before. Tallapoosa River and Treat Mountain did the
  same in 2025. Whether those count is open question 1.
- **Expansions are invisible in our data.** Nothing we store measures a land's size by year. The booklet prints it:
  each area header has an acres line ("100 acres • 229.426.5267"), which the parser recognises (`areaInfoLine` in
  the Georgia profile, `classify` → `info` in `parser/listings.ts`) and throws away. Keeping it gives a per-year
  acreage to compare.
- **DNR announces changes outside the booklet.** Press releases cover new tracts ("New Tract at Bullard Creek WMA
  Opens Nov. 24 for Archery Deer Hunting"), added acres ("More Than 1,300 Acres Added to Georgia's Oconee WMA") and
  new areas (a WMA on land bought from the Okefenokee mining company, AJC, Mar 2026). They also announce purchases of
  land already hunted (Pine Log WMA, AJC, Sep 2026), which must **not** be flagged. So a person decides.

**Conclusion:** the import suggests, staff decide. No flag reaches the public until staff confirm it.

## 3. How a change is found

Three ways in, all ending in the same staff review (section 5):

1. **New land, suggested by the import.** After `import-booklet` writes a hunt year, list the lands with hunts that
   year and none in any earlier year held, after `place_aliases` (so a renamed land that staff aliased is not new). A
   key that only changed location type (VPA → WMA) is listed separately as "Converted", for staff to decide per open
   question 1.
2. **Expanded land, suggested by the import.** The parser keeps the header's acres (`area.acres`, the first
   `([\d,]+)\s*acres` on the info line). A land whose acres grew by **10% and at least 100 acres** over the previous
   hunt year is suggested as Expanded, with both figures. A new sub-area label under an existing land (a new "Tract"
   or parenthetical) is listed as a hint without a suggestion, because most are relabels.
3. **Staff, from DNR.** Staff add a row by hand from a press release or rule 391-4-2-.72, with its link. This also
   covers a mid-season opening (Bullard Creek's new tract opened Nov 24): the row's year is the current hunt year.

The import never applies anything itself: it stages a load on the new data source, which shows as "waiting for
review" on the admin Data sources page (the existing badge and count in `AdminLayout`).

## 4. Storage

### 4.1 Table

`public_land_changes` (next free migration number when built; 0028 is taken):

| Column              | Type          | Notes                                                          |
| ------------------- | ------------- | -------------------------------------------------------------- |
| `public_land_id`    | integer, FK   | `on delete cascade`                                            |
| `season_start_year` | integer       | the first hunt year the change applies to                      |
| `kind`              | text          | `new` \| `expanded`                                            |
| `acres_before`      | integer, null | expanded only, when known                                      |
| `acres_after`       | integer, null |                                                                |
| `note`              | text, null    | one line shown in the badge's popover ("New tract north of …") |
| `source_url`        | text, null    | DNR's announcement, rule or booklet page                       |

Primary key `(public_land_id, season_start_year, kind)`, plus an index on `(season_start_year)`. Only confirmed rows
are stored: suggestions live in the staged load, as for every other data source.

### 4.2 Seed file

`API/seed/land-changes.json` (`format: "ga-hunts/land-changes/v1"`), rows by land **name** (matched with `areaKey`,
as the other seeds do), loaded at start-up like `county-notices.json`, so a fresh clone has the flags. Apply writes
the seed back, as the CWD source does.

### 4.3 Acres

The acres from the booklet go into the hunt seed as an `areas` block (`[{ key, name, acres, page }]`) beside
`records`, and into `public_land_acres (public_land_id, season_start_year, acres)`. The admin land page shows them by
year. The seeds are re-extracted on the owner's workstation, where the booklet PDFs are; old seeds without `areas`
still load (no acres, so no Expanded suggestions for those years).

### 4.4 Domain

`API/src/domain/land-changes.ts` (pure, unit-tested):

- `LAND_CHANGE_KINDS = ['new', 'expanded']`, `LAND_CHANGE_YEARS = 2` (the flag lives this many hunt years).
- `landChangeFor(changes, huntYear)` → `{ kind, season, age: 0 | 1, acresBefore, acresAfter, note, sourceUrl } |
null`: the change with the smallest age in `0..1`; when a land has both kinds in reach, the more recent wins, and
  `new` wins a tie.
- `landChangeLabel(change)` → "New", "Expanded", "New last season", "Expanded last season" (exported to the Web
  through `@ga-hunts/api/vocabulary`, so the wording lives once).

### 4.5 Contract

- `HuntDto.land_change: LandChangeDto | null` (kind, season, age, note, acres added, source URL).
- `PublicLandDto.changes: LandChangeDto[]` (every row for the land, newest first; the area page picks by its season).
- `FilterOptions.landChanges: ('new' | 'expanded')[]`: which kinds the season and side have (age 0 or 1), so the
  chips show only when they can match. Always empty on the statewide side (no lands).

## 5. Admin: a "New and expanded land" data source

Built on the data-sources framework like the CWD list (`services/data-sources/cwd.ts`):

- Key `land-changes`, `ways: ['form']`, not seasonal (one list, each row carries its year), publisher "Georgia DNR
  (booklet and announcements)".
- **Form** (`LandChangesForm` in `SourceFormPage`, pure helpers in `Web/src/admin/land-changes.ts`): one row per
  change: land (select from public lands), kind, first hunt year (held years and the next), acres before/after,
  note, link. Starts from the applied list. "Preview changes" stages it.
- **Import suggestions:** `import-booklet` stages a load whose input is the applied list plus the suggested rows,
  each marked `suggested: "new" | "converted" | "expanded"` with its evidence (first page, acres). The preview shows
  them highlighted; staff remove what is wrong (the Little River rename, a purchase of land already hunted) and
  apply. Nothing is public until applied.
- **Preview** counts per row how many hunts of that year and the next gain the badge, like the CWD preview's
  "hunts gain or lose the notice".
- Apply calls `refreshAfterWrite` (search, area pages and filter options change).
- No daily check at first: the booklet comes once a year and press releases are irregular. Watching DNR's press
  release page for "WMA" plus "new" or "acres" is a possible follow-up (open question 6).

## 6. Search filter: in Hunt specifics, beside Bonus

Hunt specifics today (`HUNT_SPECIFIC_TAGS`): Bonus, Antler restricted, Antlerless only, Buck only (deer only), Archery
only, Dog hunting; all of them must match. Two chips join the end: **New area** and **Expanded area**.

- They are **not booklet tags**, so they get their own URL key and body field rather than `specification`:
  `land_change` (list of `new`, `expanded`), parsed value by value like `specialty` (unknown values drop). The
  chips sit in the same chip group, so to the hunter it is one filter.
- **Matching:** each chip matches ages 0 and 1, so "New area" also finds "New last season" hunts (open question 4).
  Between the two land chips it is **any of** (a land is rarely both, and "all of" would usually return nothing);
  with the other Hunt specifics it is **all of**, as today. So Bonus + New area = bonus hunts on new or
  new-last-season land.
- Not deer only: they show for every animal, on the public-land side only, and only when `FilterOptions.landChanges`
  has the kind (the year reconcile drops them otherwise, as it does tags the year lacks).
- `ActiveChips` reads "New area" / "Expanded area". "Clear all" drops `land_change`; switching side drops it (the
  statewide side has none). It joins `LIST_FILTERS` and, when the remembered-search plan is built, its key table.
- **SQL** (`conditions` in `hunt-query.ts`): `EXISTS (SELECT 1 FROM public_land_changes c WHERE c.public_land_id =
hunts.public_land_id AND c.kind IN (…) AND hunts.season_start_year - c.season_start_year BETWEEN 0 AND 1)`. Map,
  zone counts, calendar and export follow through `conditions` as every filter does.

## 7. Showing the flag

- **Badge** `LandChangeBadge` (`Web/src/components/results/`): "New", "Expanded", "New last season", "Expanded last
  season", with a sparkle-type Tabler icon, in a colour clear of the location-type, Specialty, rut and CWD colours
  (picked in the build), always with its word. A popover says what changed: "First open to hunting in 2026–27",
  "About 1,300 acres added for 2026–27 (now 6,800)", the note, and the DNR link.
- **Where:** `HuntCard` beside the notice and type badges; `HuntsTable` under the type line, as `NoticeBadges` is; the
  map popup; the area page summary ("New for 2026–27" with the popover's sentence). Cluster cards show it when every
  member's land shares it (they share one place, so in practice always).
- **Area page, Harvest tab:** for an Expanded land, a one-line note above the history: "Expanded in 2026–27: earlier
  seasons were on a smaller area." For a New land the tab already says it has no history.
- Cards keep DESIGN.md's two-line budget: the badge sits in the badge row, not a data line.

## 8. Recommended sort: the bump

The Recommended score today (`API/src/domain/recommend.ts`,
[history](../history/2026-12-recommended-sort.md)) is `quality × closeness × boost`. This adds a fourth multiplier:

```
score = quality × closeness × boost × freshness

freshness = 1 + LAND_CHANGE_BUMP[kind] × LAND_CHANGE_FADE[age]
LAND_CHANGE_BUMP = { new: 0.30, expanded: 0.20 }
LAND_CHANGE_FADE = [1, 0.5]          (age 0 full, age 1 half, age ≥ 2 → freshness 1)
```

| Land     | Age 0 | Age 1 | Age 2+ |
| -------- | ----: | ----: | -----: |
| New      |  1.30 |  1.15 |   1.00 |
| Expanded |  1.20 |  1.10 |   1.00 |

- **As trade-offs** (closeness `1 / (1 + miles / 120)`): a New land this year is worth about **36 miles** (a hunt 36 miles
  away ties one on the doorstep); last season's New, about 18; Expanded, about 24 and then 12. For a deer hunt it is the same as a record 30%
  (or 15%) better than its weapon's typical rate.
- **Why New is larger:** a new land has no check-in history, so deer quality is 1 ("typical"), and nobody has had
  a season to learn it. An expanded land has history, from the smaller area.
- **A separate factor, not a mark boost.** Marks take the largest of Going / Interested / land history; freshness
  multiplies on top, so a Going hunt on a new land is 2 × 1.3 = 2.6. It stays small next to the marks.
- **Every animal Recommended covers** (Deer, Bear, Turkey) gets it; it also applies for signed-out users.
- **SQL:** like bear quality, computed in TS for the searched hunt year as one JSON object `{ landId: freshness }`
  (only lands with a change in reach), read with `json_each`; missing = 1. Constants live in `recommend.ts`; the store
  test checks SQL and pure function agree.
- **Worked example** (added to the recommend unit tests), the history's hunter near Macon: a new land 50 miles away
  with no history scores `1 × 0.71 × 1 × 1.30 = 0.92` (rank 5 of 7, a hair behind hunt C's 0.923), `0.81` the next
  year (rank 6, behind D's 0.86), and `0.71` the year after (still rank 6, ahead of A's 0.61 on distance alone).
- The dev printout (`npm run recommend`) gets a `fresh` column.

## 9. Build steps

1. **API domain and storage:** `domain/land-changes.ts`, migration, `public_land_changes` and `public_land_acres`,
   seed loader for `land-changes.json`, `HuntDto.land_change`, `PublicLandDto.changes`, `FilterOptions.landChanges`.
2. **Parser acres:** keep the header acres, write `areas` into the hunt seed; re-extract 2025 and 2026 on the
   owner's workstation (the booklet PDFs are there), commit the seeds.
3. **Data source** `land-changes` (form, preview, apply, seed write-back) and the import's suggestions; first list
   reviewed by the owner (open question 7).
4. **Search:** `land_change` field, SQL condition, filter options; recommend `freshness`.
5. **Web:** schema, chips in `HuntSpecificsFilter`, `ActiveChips`, reconcile, `LandChangeBadge` on cards, table,
   popup and area page; Harvest tab note; admin form.
6. **Docs, e2e, screenshots;** plan to history.

## 10. Open questions for the owner

1. **Does a VPA that became a WMA count as New?** Cochrans Creek (2024), Tallapoosa River and Treat Mountain (2025)
   were huntable as VPAs before. Recommended: **no, unless the acreage grew** (then Expanded). A hunter could already
   hunt there; the import lists them as "Converted" for staff to decide case by case.
2. **What counts as Expanded?** Recommended: **more acres** (the booklet's figure up 10% and 100 acres, or a DNR
   announcement), not new seasons or weapons on the same land. A land opening to turkey for the first time could be
   a later "New hunt" flag.
3. **Bump sizes.** Recommended: New 1.30 → 1.15, Expanded 1.20 → 1.10 (section 8). Alternative: the same for both.
4. **Do the chips find "last season" hunts too?** Recommended: **yes**, one "New area" chip for both years (the badge
   tells them apart). Alternative: four chips, or a "this season only" choice.
5. **One chip or two?** Recommended: **two** ("New area", "Expanded area"), any of between them. Alternative: one
   "New or expanded" chip.
6. **Watch DNR's press releases?** Recommended: **later**: a weekly check that stages a suggestion when a release
   mentions a WMA with "new" or "acres", like the CWD page check.
7. **First list.** From the seeds: Rayonier Corridor Lands WMA **New 2026**. Nothing for 2025 by the diff (the
   conversions above aside). Expansions for 2025 and 2026 come from the acres once the seeds are re-extracted. Should
   the owner add others known from DNR (for example Oconee WMA's added acres or Bullard Creek's new tract, if they fall
   in 2025 or 2026)? Recommended: **yes**, through the form once it is built.

## 11. Fit with the other plans

- **Recommended sort** (built): one new factor, section 8.
- **Specialty / Hunt specifics** (built): two chips added to Hunt specifics; Specialty untouched.
- **Remembered search** (Todo): adds `land_change` to its key table.
- **Animal quick filters** (Todo): their reset drops `land_change` with the rest.
- **Feral hogs** (Todo): hog rows sit on lands, so they get the badge and filter with no extra work.
- **Booklet listing in hunt details** and **Archery-only areas** (Todo) also re-extract seeds on the workstation; doing
  step 2 in the same run saves one pass.
- Migration numbers: whichever lands first takes the next free one.

## 12. Verification

- **API unit:** `landChangeFor` ages 0/1/2, both kinds in reach, labels; `freshness` values; recommend worked example.
- **API store:** `land_change=[new]` returns age 0 and 1 hunts only, AND with `specification=[Bonus]`, any of between
  kinds; filter options list kinds only when in reach; Recommended order with a fresh land, SQL equals pure function.
- **Import:** a fixture with a new land, a rename covered by an alias, a VPA → WMA conversion and a 12% acreage gain
  stages the right suggestions; nothing public before apply.
- **Web unit:** schema parse and drop, chip visibility per side and year, `ActiveChips` label, badge wording.
- **e2e (phone + desktop):** pick "New area" in Hunt specifics, see Rayonier Corridor Lands WMA with its badge;
  staff flow adds an Expanded row and the badge appears on that land's hunts, then restores the list.
- `npm run check` and `npm run test:e2e` before the PR.
