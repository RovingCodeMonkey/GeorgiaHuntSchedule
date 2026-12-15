# Plan: flag new and expanded public land

> **Historical record** (December 2026). The current rules are in `API/CLAUDE.md` ("New and expanded land"), the
> root `CLAUDE.md` and `DESIGN.md`.

Status: **Done** (Dec 15, 2026). Built as `feat/new-expanded-areas`, with migration `0036` (after the Corps lakes' `0035`, which merges first). On Dec 15 the owner
answered section 10: Expanded means acres up 10% **and** 100 acres; the bump is New 1.30 and Expanded 1.20, halved the
next hunt year; two chips, any of between them, each also finding last season's flags; the press-release check comes
later ([plan](../plans/2026-12-land-change-press-releases.md)); staff add flags by hand meanwhile.

## How the build differed from the plan

- **No acres re-extraction.** Section 4.3's `areas` block and `public_land_acres` table were not built. The booklet
  excerpts (`booklet_excerpts`, built since this plan was written) already keep every listing's info line, "6,870
  acres • 229.426.5267", so the rule reads acres from them (`acresOf`), summed per land over that year's listings.
  Nothing had to be re-extracted on the owner's workstation, and a new booklet's import stores them as it goes.
- **The rule runs over the stored hunt years** (`findLandChanges`) after every import and at start-up, rather than
  inside the parsing engine. It takes about 25 ms for four hunt years, and a re-run never undoes staff's removals.
- **Seed write-back only through `db:seed -- --export`**, as the feral hog marks do, not on every admin write: an
  API writing into its own `seed/` folder would dirty a production checkout. Start-up applies the file only to a
  database without staff state.
- **Review stamp:** `reviewed_at` is set when staff Keep, Remove or Restore a flag, not when they open the list, so the
  nav count goes down only for flags someone decided on.
- **Permission:** the routes use `publicLand: ['read' | 'update']`, the land edit page's own (the plan said
  `lands: ['update']`, which isn't a resource).
- **Page path:** `/admin/public-lands/changes`, under the lands list, with its own nav item ("New and expanded").
- **Badge colour:** an ink outline (`color="dark"`, `variant="outline"`) with a sparkle: every hue near the badge row
  already carries a meaning.
- **First run on the committed seeds** (Dec 15): 20 flags. 2026: Expanded Allatoona, Chattahoochee Fall Line (Almo,
  Ft. Perry, Hilliard; VPA Tracts), Conasauga River, Coosawattee, Doerun Pitcherplant Bog, Lake Walter F. George; New
  Rayonier Corridor Lands (the booklet prints 41 acres) and Upatoi Natural Area. 2025: Expanded Altama Plantation,
  Sansavilla; New Chattahoochee Fall Line Almo… and Satellite Tracts. 2024: New F.D. Roosevelt State Park,
  Featherfield, Little River (removed in `seed/land-changes.json`: a rename), Mistletoe State Park; Expanded Flat
  Tub, Sprewell Bluff West, Tallapoosa River VPA. Not flagged as VPAs that became WMAs: Cochrans Creek (2024),
  Tallapoosa (2025), Treat Mountain (2025). The owner reviews the rest on the admin page.

## The plan as written (Dec 8, 2026)

**Owner's decisions (Dec 8, 2026):** detection goes into the parsing engine and the imports are re-run; a land that
fits the criteria is **flagged automatically**, and staff can remove a flag that is wrong. **A VPA that became a WMA
never gets the flag.**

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
  same in 2025. **Owner (Dec 8): these never get the flag.**
- **Expansions are invisible in our data.** Nothing we store measures a land's size by year. The booklet prints it:
  each area header has an acres line ("100 acres • 229.426.5267"), which the parser recognises (`areaInfoLine` in
  the Georgia profile, `classify` → `info` in `parser/listings.ts`) and throws away. Keeping it gives a per-year
  acreage to compare.
- **DNR announces changes outside the booklet.** Press releases cover new tracts ("New Tract at Bullard Creek WMA
  Opens Nov. 24 for Archery Deer Hunting"), added acres ("More Than 1,300 Acres Added to Georgia's Oconee WMA") and
  new areas (a WMA on land bought from the Okefenokee mining company, AJC, Mar 2026). They also announce purchases of
  land already hunted (Pine Log WMA, AJC, Sep 2026), which must **not** be flagged.

**Conclusion (owner, Dec 8):** the import flags what fits the criteria straight away, and staff remove the flags that
are wrong (a rename such as Little River). Staff can also add a flag the booklet can't show (a press release).

## 3. How a change is found

Detection runs in the import, after the parser, as a pure step (`API/src/services/land-changes.ts`, rules in
`domain/land-changes.ts`), so re-running an import (or every import, on a fresh database) gives the same flags:

1. **New land, flagged by the import.** A land with hunts this hunt year and none in any earlier year held, after
   `place_aliases` (a renamed land that staff aliased is not new). Flagged `new` for this year.
2. **Never flagged: VPA → WMA** (owner, Dec 8). A land whose earlier year had hunts under the same key with location
   type VPA, or whose name matches an earlier VPA once the suffix is ignored (`TALLAPOOSA RIVER VPA` → Tallapoosa
   River WMA), gets no flag of either kind in the year it converts, even if its acres changed. The import log names
   it ("Tallapoosa River WMA: was a VPA, not flagged") so a surprise is easy to trace.
3. **Expanded land, flagged by the import.** The parser keeps the header's acres (`area.acres`, the first
   `([\d,]+)\s*acres` on the info line). A land whose acres grew by **10% and at least 100 acres** over the previous
   hunt year is flagged `expanded`, with both figures. A new sub-area label under an existing land (a new "Tract" or
   parenthetical) is only logged, because most are relabels.
4. **Staff, from DNR.** Staff add a flag by hand from a press release or rule 391-4-2-.72, with its link. This also
   covers a mid-season opening (Bullard Creek's new tract opened Nov 24): the flag's year is the current hunt year.

**Un-flagging.** Staff remove a wrong flag (the Little River rename, a purchase of land already hunted) on the admin
page (section 5). The row stays, marked dismissed, so the next re-import does not flag it again; a dismissed flag can
be restored. The first run over the committed seeds would flag Little River WMA (2024): the plan expects staff to
dismiss it, or to add the alias Cedar Creek— Little River Area → Little River WMA before re-running.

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
| `origin`            | text          | `import` (found by the import) \| `staff` (added by hand)      |
| `dismissed_at`      | text, null    | set when staff remove the flag; the public never sees it then  |
| `dismissed_by`      | text, null    | staff email, as `edited_by` on hunts                           |

Primary key `(public_land_id, season_start_year, kind)`, plus an index on `(season_start_year)`. Every public read
filters `dismissed_at IS NULL`. A re-import upserts its own rows (`origin = 'import'`) and never touches
`dismissed_at` or staff rows; an import row it no longer finds (say the land turned out to have earlier hunts) is
deleted unless dismissed.

### 4.2 Seed file

Import flags are not seeded: they are derived from the hunt seeds at start-up, by the same step the import runs, so
they always match the committed data. `API/seed/land-changes.json` (`format: "ga-hunts/land-changes/v1"`) holds only
what staff did: rows they added and the import flags they dismissed, by land **name** (matched with `areaKey`, as the
other seeds do). It is loaded after the derived flags.

### 4.3 Acres

The acres from the booklet go into the hunt seed as an `areas` block (`[{ key, name, acres, page }]`) beside
`records`, and into `public_land_acres (public_land_id, season_start_year, acres)`. The admin land page shows them by
year. The seeds are re-extracted on the owner's workstation, where the booklet PDFs are (owner, Dec 8: add it to the
parsing engine and re-run the imports); a seed without `areas` still loads (no acres, so no Expanded flags for that
year). The 2023 seed needs acres too, as the base for 2024's comparison.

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

## 5. Admin: "New and expanded land"

The flags are on the public site as soon as the import writes them; the admin page is for removing and adding.

- **List page** `/admin/lands/changes` (permission `lands: ['update']`, as land edits): every flag, newest hunt year
  first, with land, kind, year, origin ("Found by the import" / "Added by staff"), acres before and after, and the
  evidence (first booklet page). A filter shows only this year's import flags, which is the yearly review after a
  new booklet. `AdminLayout` shows the count of this hunt year's import flags nobody has looked at yet (a
  `reviewed_at` stamp, set when staff open the list or act on a row), so a new booklet's flags get a glance.
- **Remove flag** (a `ConfirmButton`) sets `dismissed_at`; **Restore** clears it. **Add a flag**: land (select from
  public lands), kind, first hunt year (held years and the next), acres, note, link. Edits send the row's `version`
  like other admin writes (409 on a conflict).
- The land edit page shows the land's flags with the same buttons.
- Every write is in the audit log and calls `refreshAfterWrite` (search, area pages and filter options change).
- **Seed:** `API/seed/land-changes.json` keeps the staff part (staff rows and dismissals), written back on every
  write as other admin-edited seeds are, so a fresh clone that re-derives the import flags still has the owner's
  removals and additions.
- No press-release check at first: the booklet comes once a year and press releases are irregular (open question 6).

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

- **As trade-offs** (closeness `1 / (1 + miles / 60)`, the owner's curve since Dec 14): a New land this year is worth
  about **18 miles** (a hunt 18 miles away ties one on the doorstep); last season's New, about 9; Expanded, about 12
  and then 6. For a deer hunt it is the same as a record 30%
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
2. **Parser acres and detection:** keep the header acres, write `areas` into the hunt seed; the detection step in the
   import (new, VPA → WMA skipped, expanded) and at start-up. Re-extract 2023–2026 on the owner's workstation (the
   booklet PDFs are there) and commit the seeds.
3. **Admin page** (list, remove, restore, add; land edit page; seed write-back). The owner looks over the first run's
   flags and removes the wrong ones (Little River WMA 2024 at least).
4. **Search:** `land_change` field, SQL condition, filter options; recommend `freshness`.
5. **Web:** schema, chips in `HuntSpecificsFilter`, `ActiveChips`, reconcile, `LandChangeBadge` on cards, table,
   popup and area page; Harvest tab note; admin form.
6. **Docs, e2e, screenshots;** plan to history.

## 10. Open questions for the owner

1. ~~Does a VPA that became a WMA count?~~ **Decided (Dec 8): no, never.**
2. **What counts as Expanded?** Recommended: **more acres** (the booklet's figure up 10% and 100 acres, or a DNR
   announcement), not new seasons or weapons on the same land. A land opening to turkey for the first time could be
   a later "New hunt" flag.
3. **Bump sizes.** Recommended: New 1.30 → 1.15, Expanded 1.20 → 1.10 (section 8). Alternative: the same for both.
4. **Do the chips find "last season" hunts too?** Recommended: **yes**, one "New area" chip for both years (the badge
   tells them apart). Alternative: four chips, or a "this season only" choice.
5. **One chip or two?** Recommended: **two** ("New area", "Expanded area"), any of between them. Alternative: one
   "New or expanded" chip.
6. **Watch DNR's press releases?** Recommended: **later**: a weekly check that adds a flag (staff can remove it, as
   for import flags) when a release names a WMA with "new" or "acres". Its wording is less certain than the booklet's,
   so it could instead only notify staff.
7. **Flags DNR announced that the booklet can't show** (for example Oconee WMA's added acres or Bullard Creek's new
   tract, if they fall in 2025 or 2026): add them by hand once the admin page is built? Recommended: **yes**. From the
   seeds alone the first run flags Rayonier Corridor Lands WMA (New 2026) and Little River WMA (2024, a rename, to
   remove); 2024's Featherfield WMA is past its two years.

## 11. Fit with the other plans

- **Recommended sort** (built): one new factor, section 8.
- **Specialty / Hunt specifics** (built): two chips added to Hunt specifics; Specialty untouched.
- **Remembered search** (Todo): adds `land_change` to its key table.
- **Animal quick filters** (Todo): their reset drops `land_change` with the rest.
- **Feral hogs** (Todo): hog rows sit on lands, so they get the badge and filter with no extra work.
- **Booklet listing in hunt details** (Todo) also re-extracts seeds on the workstation; doing step 2 in the same run
  saves one pass. **Archery-only areas** (built,
  [history](../history/2026-12-archery-only-areas.md)) changed the hunt seeds already; nothing waits on it.
- Migration numbers: whichever lands first takes the next free one.

## 12. Verification

- **API unit:** `landChangeFor` ages 0/1/2, both kinds in reach, labels; `freshness` values; recommend worked example.
- **API store:** `land_change=[new]` returns age 0 and 1 hunts only, AND with `specification=[Bonus]`, any of between
  kinds; filter options list kinds only when in reach; Recommended order with a fresh land, SQL equals pure function.
- **Import:** a fixture with a new land, a rename covered by an alias, a VPA → WMA conversion (with and without an
  acreage change) and a 12% acreage gain flags the new land and the expanded one only; a dismissed flag stays
  dismissed after a re-import; staff rows survive it.
- **Web unit:** schema parse and drop, chip visibility per side and year, `ActiveChips` label, badge wording.
- **e2e (phone + desktop):** pick "New area" in Hunt specifics, see Rayonier Corridor Lands WMA with its badge;
  staff flow removes Rayonier's flag (the badge and chip match go), then restores it.
- `npm run check` and `npm run test:e2e` before the PR.
