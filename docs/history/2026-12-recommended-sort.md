# Plan: a "Recommended" sort

Status: **done** (Dec 8, 2026), as `feat/recommended-sort`. Asked for by the owner on Dec 8, 2026. Re-checked against
PRs #74 and #75 the same day (section 10). The open question in section 9 (a DNR records request for turkey) stays
open; it doesn't change the build.

> Historical record, kept for why the Recommended sort weighs what it does. The current rules are in
> [DESIGN.md](../../DESIGN.md) ("Sort", rule 9), the root [CLAUDE.md](../../CLAUDE.md) ("Recommended sort") and
> [API/CLAUDE.md](../../API/CLAUDE.md) (the `recommended` sort key, harvest history); read those, not this, before
> changing them. "How the build differed" is at the end.

## 1. Context

The owner wants a **Recommended** sort that weighs several things at once. It is the **default sort whenever it applies
to the selected animals** (owner, Dec 8), which includes the animal quick filters:

- **Deer:** distance, success rate (where we have it, ignored where we don't), and whether the user has marked the
  hunt Interested or Going, or has history with the area.
- **Bear:** distance, plus success if there is enough data.
- **Other animals:** probably not available.

Their questions: what calculation balances a higher success rate against distance, how to move hunts up for marks
and history, and whether bear has enough success data.

Today's sorts (`SORT_PRESETS` in `Web/src/search/sort.ts`) are single-minded: **Nearest** (`distance`, then start
date), **Best success rate** (`-avg_success`), and so on. "Nearest" puts a 3% archery hunt 10 miles away above a
30% hunt 25 miles away; "Best success rate" sends a hunter from Atlanta to the coast.

## 2. What the data supports (measured Dec 8, 2026 on the committed seed)

Searched the public-land side of each hunt year through the API (`POST /api/hunts/search`, every page):

| Hunt year | Animal | Hunts | With check-in history (`avg_success`) | With "around this area" figures (`nearby_harvest`) |
| --------- | ------ | ----: | ------------------------------------: | -------------------------------------------------: |
| 2026      | Deer   |   631 |                             573 (91%) |                                                  — |
| 2026      | Bear   |   172 |                    149, but see below |                                          163 (95%) |
| 2026      | Turkey |   231 |                                     0 |                                          211 (91%) |

**Deer has good success data.** 2026 deer hunts with history have a median average success of 9.5% (10th–90th
percentile 3.6%–30%), mostly from 5–7 seasons. The average (`HISTORY_DECAY` 0.7, `PRIOR_HUNTERS` 30 in
`API/src/services/harvest-history.ts`) is already shrunk toward the typical rate for the animal and weapon, so a
3-hunter hunt with 2 deer does not read as 67%. **The Recommended sort needs no new small-sample handling for deer:
it reuses that average.**

Success differs a lot by weapon, so raw success would bury archery:

| Weapon (2026 deer, with history) | Hunts | Median avg success | Highest |
| -------------------------------- | ----: | -----------------: | ------: |
| Archery                          |   255 |               5.8% |     46% |
| Primitive Weapons                |    48 |              13.7% |     60% |
| Firearms                         |   260 |              14.4% |     96% |
| Quota hunts (any weapon)         |    85 |                31% |         |

**Bear does not have usable success data.** Its check-in "success" is bears ÷ hunters on DNR's combined
"Deer/Bear …" check-ins, where nearly every hunter is after deer: the 2026 median is 0.1% and the 90th percentile
1.5%. Bear-only check-in rows numbered 0 in 2024 and 2025, and DNR publishes no bear hunter counts anywhere (the
county-harvest plan's finding). What bear does have is the "around this area" data already on every bear hunt
(`nearby_harvest`): the land's counties' harvest level (High / Moderate / Low / Rare) for 163 of 172 hunts, and
bears taken on the WMA itself (DNR's WMA table) for 30 lands, from 0 to 39 a season. That is a fair measure of
**where bears are**, not of a hunter's chance (DESIGN.md rule 9), and it is what the Recommended sort uses for bear.

**Turkey has no per-hunt success data either** (checked again Dec 8 at the owner's question). DNR's WMA check-in
summaries, our deer source, have no turkey rows in any season 2019–2025. DNR's Statewide Turkey Harvest Annual Report
has WMA sign-in success, but only statewide (5.9% for WMA hunters in 2024) and a "Top five WMAs for hunter success"
list, which DNR itself says may be skewed on small tracts. Game Check, which we already import, counts gobblers per
WMA and per county but has no hunter counts. So turkey gets the same kind of quality as bear: where gobblers are
taken (section 3.4), on 211 of 231 2026 hunts. DNR does collect WMA sign-ins, so a full per-WMA table is a possible
records request to DNR later (open question 1). **Small game, migratory birds, hogs and the rest** have no per-area figures at all. (DNR's WMA summaries do
have hog rows; the harvest import skips them today, `harvest.otherSpecies` in the Georgia profile. The hog-category
thread may change that; until it does, hogs get nothing here.)

## 3. The calculation

Every hunt gets a score; higher sorts first. Ties go to start date, then location name (as every preset does).

```
score = quality × closeness × boost
```

All three are plain multipliers around 1, so they read as trade-offs: a hunt with a record 1.25× better is worth the
same as being 40 miles closer to home.

### 3.1 Closeness: how distance counts

```
closeness = 1 / (1 + miles / 120)
```

Owner's choice (Dec 8): **a hunt 40 miles away counts 75% as much as one on the doorstep** (25% less). In code that is
two constants, `RECOMMEND_REFERENCE_MILES = 40` and `RECOMMEND_REFERENCE_CLOSENESS = 0.75`, from which the 120 follows
(`40 × 0.75 / 0.25`). The curve flattens with distance, which matches how people choose: once you are driving an hour,
another 20 minutes matters less. Closeness is 0.6 at 80 miles, 0.5 at 120 and 0.33 at 240.

What a better hunt must offer to beat a closer one:

| Closer hunt | Farther hunt | Farther one must be this much better |
| ----------: | -----------: | -----------------------------------: |
|        0 mi |        40 mi |                                1.33× |
|       20 mi |        60 mi |                                1.29× |
|       40 mi |        80 mi |                                1.25× |
|       60 mi |       120 mi |                                1.33× |

Distance now counts for less than success: the best possible record (3×, section 3.2) beats a typical hunt on the
doorstep from up to 240 miles away, so a strong hunt anywhere in the hunter's half of the state can lead the list.
The build's dev printout (section 4) shows whether that feels right; if not, the lever is the clamp (say 2×, which
means 120 miles), not the distance curve.

**Small hunts get the steeper curve** (owner, Dec 8): a deer hunt whose last season had **fewer than 30 hunters**
uses `closeness = 1 / (1 + miles / 40)`, so 40 miles costs it **50%** instead of 25% (0.33 at 80 miles, 0.25 at 120).
A small hunt's record can be skewed by a few lucky hunters even after the average's shrinkage, so it has to be closer
to earn its place. Details:

- The count is `last_hunters` (the most recent matched season, already stored and shown). Constants:
  `SMALL_HUNT_HUNTERS = 30`, `SMALL_HUNT_CLOSENESS = 0.5` at the same 40 reference miles.
- It applies only to deer hunts with history. A hunt without history has no record to be skewed (quality 1), and bear
  and turkey quality has no hunter counts, so both keep the 25% curve.
- It affects 108 of the 573 2026 deer hunts with history (fewer than 30 hunters last season), including 18 of the
  71 quota hunts with history. Their median average success (11.4%) is a little above the larger hunts' (8.9%).
- Same shape as the main curve, so "50% at 40 miles" means 33% at 80, not 25% (that would be a compounding curve,
  `0.5 ^ (miles / 40)`, which punishes distance much harder).

- **No search point** (location off, statewide side): closeness is 1 for every hunt, so Recommended ranks by quality
  and marks alone. The sort menu says "Add your location to include distance" under the option.
- **Unmeasured hunts** (no land, zone-wide hunts) sort after every measured one when there is a search point, as
  **Nearest** does today.
- A radius filter still applies first; Recommended only orders what is left.

### 3.2 Quality: deer

```
quality = clamp(avg_success / typical_success, 1/3, 3)      when the hunt has history
quality = 1                                                 when it has none
```

- `typical_success` is the p₀ the history already computes: the pooled success of every earlier statistic for the
  same animal and weapon. Comparing against it (a "lift") is what keeps archery alive: a 12% archery hunt (about
  2× the typical archery rate) ranks like a 29% firearms hunt, not below every 15% firearms hunt. When the user
  filters to one weapon this changes nothing; when they don't, it stops the list from being all quota firearms.
- **No history = 1 = "typical".** This is the owner's "ignored where we don't have it": a hunt without figures is
  neither pushed down nor promoted, and distance and marks decide where it goes.
- The clamp (⅓ to 3) stops one outlier (a 96% quota hunt) from topping every list in the state.
- **Quota hunts are ranked like any other hunt** (owner's decision, Dec 8). The Specialty filters plan hides them by
  default; when the user includes them, their records count in full, so the list helps choose which quota hunt to
  apply for. Deer quality is per hunt, so two quota hunts on the same WMA are told apart by their own records.
- Small samples are already handled: `avg_success` leans toward `typical_success` by 30 hunters' worth, and a single
  season weighs less than a long record. Nothing more is needed.

### 3.3 Quality: bear

Bear uses where bears are taken, from the hunt's `nearby_harvest`, never the check-in success:

```
quality = level factor × land factor
level factor = High 1.6 · Moderate 1.3 · Low 1.0 · Rare 0.7 · no figure 1.0   (highest level among the land's counties)
land factor  = 1 + 0.5 × min(1, bears on the land per season / 10)             (1 when DNR's WMA table doesn't list it)
```

So a High-county WMA where 10 or more bears are checked in a season scores 2.4; a Rare-county one with none, 0.7.
This follows the order of the existing **Bears nearby** column (`bearSortValue`: level first, then the land's own
count) but as a multiplier, so it can be weighed against distance. The constants (`BEAR_LEVEL_FACTORS`,
`BEAR_LAND_FULL = 10`) live in one place and are checked by eye against the north Georgia list during the build.

Rule 9 still holds: the sort is named Recommended, the cards keep their "nearby" wording, and nothing calls this a
chance of success.

### 3.4 Quality: turkey

Like bear, from the hunt's `nearby_harvest` (Game Check), never as a chance of success:

```
quality = level factor × land factor
level factor = the bear table's (highest level among the land's counties)
land factor  = 1 + 0.5 × min(1, gobblers per sq mi on the WMA / 0.30)
               only where rule 9 already allows the per-sq-mi figure (10+ gobblers a spring on 5+ sq mi), else 1
```

0.30 per sq mi is the county "High" threshold, so a WMA as productive as a High county gets the full 1.5. Bear and
turkey quality is the same for every hunt on a land; only deer separates hunts on the same WMA.

### 3.5 Quality: other animals

Quality is 1 for any hunt without a model, so a mixed search (Deer plus Rabbit) still sorts sensibly. But the option
is only **offered** when every selected animal has a model (section 5), so the owner's "not available" holds for
small game, birds and hogs.

### 3.6 Boost: marks and history with the area

Only for a signed-in user; for everyone else `boost = 1`.

| The user has…                                                                                                               | Boost |
| --------------------------------------------------------------------------------------------------------------------------- | ----: |
| marked **this hunt** Going                                                                                                  |   2.0 |
| marked **this hunt** Interested                                                                                             |   1.5 |
| **history with the area**: marked any hunt at the same public land in an earlier hunt year, or another hunt there this year |  1.25 |
| none of these                                                                                                               |   1.0 |

- Take the **largest** that applies, not the product, so a Going hunt on a familiar WMA is still 2.0 and no hunt runs
  away with the list.
- Read as trade-offs: Interested is worth about 60 more miles from home (or a 50% better record); Going is worth
  about 120 miles (or double the record). Going hunts get a boost, not a pin (owner, Dec 8): they usually land on the
  first page without hiding everything else.
- "History with the area" is what we store today: the user's marks. Marks are per hunt, and hunts carry their public
  land, so earlier seasons' marks find the land even though the hunt ids differ each year. A future "I hunted here"
  log would feed the same boost.
- Friends' marks are not part of it (they are shown with `FriendBubbles`, and a boost from them would be hard to
  explain).

### 3.7 Worked example

A hunter near Macon, Deer, firearms (typical ≈ 15%), signed in:

| Hunt | Miles | Hunters last season | Avg success | Quality | Closeness | Boost            | Score | Rank |
| ---- | ----: | ------------------: | ----------: | ------: | --------: | ---------------- | ----: | ---: |
| A    |    12 |                 300 |         10% |    0.67 |      0.91 | 1                |  0.61 |    6 |
| B    |    45 |                 400 |         30% |     2.0 |      0.73 | 1                |  1.45 |    2 |
| C    |    90 |                  25 |         45% |     3.0 |      0.31 | 1                |  0.92 |    4 |
| D    |    20 |                   — |           — |     1.0 |      0.86 | 1                |  0.86 |    5 |
| E    |    30 |                 150 |         12% |     0.8 |      0.80 | 1.5 (Interested) |  0.96 |    3 |
| F    |    25 |                 250 |         15% |     1.0 |      0.83 | 2.0 (Going)      |  1.66 |    1 |

Recommended gives F, B, E, C, D, A. C is a small hunt (25 hunters), so its 90 miles cost it the steeper curve; with 30 or more hunters it would score 1.71 and lead. "Nearest" would give A, D, F, E, B, C; "Best success rate" C, B, F,
E, A, D.

## 4. Where it is computed: the API

The sort must run in SQL with paging, like every other key, so it is an API sort key, not a Web-side reorder.

1. **Pure domain module** `API/src/domain/recommend.ts` (unit-tested): the constants above
   (`RECOMMEND_REFERENCE_MILES`, `RECOMMEND_REFERENCE_CLOSENESS`, `LIFT_RANGE`, `BEAR_LEVEL_FACTORS`, `BEAR_LAND_FULL`, `MARK_BOOSTS`),
   `deerQuality(avg, typical)`, `bearQuality(area)`, `closeness(miles)`, `markBoost(...)` and `recommendScore(...)`.
2. **Typical success stored with the history.** Add `typical_success` (real, nullable) to `hunt_harvest_history`
   (next migration after `0027`), written by `buildHarvestHistory` from the `prior` it already computes, and add it
   to `HuntHarvestHistory`. Not sent to the Web (no DTO change).
3. **Sort key** `'recommended'` in `HUNT_SORT_KEYS` (`domain/stores.ts`), descending only in practice (the Web sends
   `-recommended`; ascending stays valid for symmetry).
4. **Viewer in the page.** `HuntPage` gains `viewerId?: string`. `services/hunt-search.ts` passes the signed-in user
   when the sort includes `recommended` (search and export). The filter is untouched, so `markedBy` keeps its meaning.
5. **SQL** (`infra/db/sqlite/hunt-query.ts`), following `nearbyHarvestSort`'s pattern:
   - quality per hunt in TS for the season's Deer and Bear hunts (history rows, `bearAreasIn`), bound as one JSON
     object `{ huntId: quality }` and read with `json_each`; missing = 1;
   - boost from two `EXISTS` subqueries on `hunt_marks` for the viewer (this hunt's status; any other hunt with the
     same `public_land_id`), as a `CASE`;
   - closeness from the existing distance `CASE` (`1.0 / (1 + distance / 120)`, or `/ 40` when the hunt's
     `last_hunters` is under 30 and the animal is Deer, both from the constants, or 1 without a point), with
     unmeasured rows last as for `distance`;
   - `score = quality × closeness × boost`.
     The same function backs an `npm run plan`-style dev printout (`src/cli/recommend.ts`): the top 20 for a point,
     animal and when, to tune the constants by eye.
6. **Which animals have a model:** `profile.recommendAnimals` (Georgia: `['Deer', 'Bear', 'Turkey']`), sent as `FilterOptions.recommendAnimals` on `GET /api/hunts/filters`, so the Web doesn't
   hard-code Georgia's list.

## 5. Web

1. **Preset** in `SORT_PRESETS`: `{ id: 'recommended', label: 'Recommended', rules: [desc('recommended'),
asc('start_date')] }`, first in the menu. `SORT_LABELS.recommended = 'Recommended'`. Help text under it in the
   sort menu: "Weighs distance, past success and the hunts you've marked" (deer), "Weighs distance, bears taken
   nearby and your marks" (bear only), "Weighs distance, gobblers taken nearby and your marks" (turkey only); a
   mixed selection uses the deer text.
2. **Offered only when it applies** (`recommendAvailable(search, options)` in `src/search/sort.ts`, pure): the
   `animal` selection is non-empty and every animal is in `filterOptions.recommendAnimals`. Not offered for "all
   animals", groups (Small game, Migratory birds) or any other animal.
3. **Falls back when it stops applying:** `effectiveSort` (`src/search/request.ts`) drops `recommended` when
   `recommendAvailable` is false, as it drops `distance` without a point, so a link or a changed animal filter never
   sends a sort that means nothing. The default sort then applies.
4. **The default when it applies.** `defaultSort(hasLocation, recommendOk)`: Recommended (`-recommended`, then start
   date) when `recommendAvailable`, else today's Nearest or Soonest. The URL keeps no `sort` for a default, so a
   shared link opens on Recommended for the recipient too, with their own marks. The quick filters need nothing extra:
   `quickFilterSearch` already drops `sort`, and Deer, Bear and Turkey then get the default. Picking another sort
   writes it to the URL as today; picking Recommended again while it is the default removes `sort`.
5. **Caching per user.** The result now depends on who is signed in, so `useMarksOwner` also drops queries whose body
   sort contains `recommended` when the user changes, and sign-out's `dropPersonalQueries` does the same.
   A mark write does **not** re-sort the list at once (a card jumping away under the thumb right after a tap is worse
   than a list that is a few minutes behind); the new order shows on the next search or refetch.
6. **Table and cards:** no new column. The desktop table's header sort leaves the preset on "Custom" as today when a
   column is clicked.

## 6. Fit with the other plans

- **Animal quick filters** (not built yet): nothing to add in either order. Their reset drops `sort`, so Deer, Bear
  and Turkey open on Recommended through the default.
- **Animal groups:** clusters sit where their first member sorts, so Recommended needs nothing from it. Groups never
  get the option.
- **Remembered search:** `sort` is already a saved key (up to 5 strings), so `-recommended` is saved and restored with
  no change. A saved Recommended that no longer applies falls back through `effectiveSort`.
- **Specialty and Hunt specifics filters:** independent. Quota hunts are hidden by default there; when the user turns
  them on, Recommended ranks them like every other hunt.
- **Harvest around an area:** reused as is (`bearAreasIn`, levels, the WMA table). No new figures are shown.
- **Hogs:** no model, so no option, unless the hog thread brings in hog check-ins; then a `recommendAnimals` entry and
  a quality rule would be a small follow-up.

## 7. Docs

- **DESIGN.md:** the Sort line (Recommended first; when it is offered; that it is the default whenever it is offered); a
  sentence under rule 9 that a ranking may use "around" figures without calling them odds.
- **Root CLAUDE.md (Web):** `recommendAvailable`, the preset, `filterOptions.recommendAnimals`, the cache rule in
  `useMarksOwner`.
- **API/CLAUDE.md:** the `recommended` sort key, `domain/recommend.ts` and its constants, `typical_success`,
  `profile.recommendAnimals`.

## 8. Verification

- **API unit tests** (`domain/recommend.ts`): the clamp; quality 1 without history; closeness 0.75 at 40 miles (0.5 for a deer hunt
  with 29 hunters, 0.75 with 30 or without history) and 1 without a point; the largest boost wins; bear factors; the worked example's order (section 3.7).
- **API store test:** `sort=-recommended` near a point orders a seeded set as the pure function does; unmeasured rows
  last; a signed-in viewer's Interested hunt moves up and another viewer's marks don't; no viewer = no boost.
- **History test:** `typical_success` equals the prior used in the average.
- **Web unit tests:** `recommendAvailable` (Deer, Bear, Deer + Bear yes; none, Rabbit, Deer + Rabbit, a group no);
  `effectiveSort` drops `recommended` when it doesn't apply; `defaultSort` is Recommended for Deer, Bear, Turkey and
  mixes of them, else Nearest or Soonest.
- **e2e** (`search.spec.ts`, phone and desktop): pick Deer; the sort reads Recommended with no `sort` in the URL; pick
  Rabbit and the sort reads Nearest (or Soonest without a location).
- **By eye:** the dev printout for Atlanta, Macon and Blairsville, deer and bear, this weekend; the owner looks at the
  top 10 before the PR.
- Run `npm run check` and `npm run test:e2e`, then open the PR.

## 9. Open questions for the owner

1. **Turkey records request:** DNR has per-WMA turkey sign-in success but publishes only the top five. Ask DNR for the
   full table? Recommended: **later**, once the sort is built on Game Check; it would replace the land factor for
   turkey with a real success rate.

Decided by the owner on Dec 8, 2026: turkey is in (Game Check); quota hunts are ranked in full when included; Going
hunts get a boost, not a pin; Recommended is the default whenever it applies; 40 miles costs 25%, not half, except
for deer hunts with fewer than 30 hunters last season, where it costs 50% (lowered from 100, then 50, the same day).

## 10. Re-analysis after PRs #74 and #75 (Dec 8, 2026)

Animal groups, clustered results, the Specialty filters (#75) and the calendar's week of bars (#74) landed after this
plan was written. The calculation (section 3) stands. These parts change:

1. **Groups count as their animals.** Section 5.2 said groups never get the option. A picked group now means its
   animals (`selectedAnimals(search, groups)` in `Web/src/search/animals.ts`), so **Big game** (Deer, Bear, Turkey)
   gets Recommended like Deer + Bear + Turkey picked one by one; Small game, Trapping and Migratory birds don't.
2. **No extra round trip.** `recommendAnimals` goes on every `GET /api/hunts/filters` answer. The search already
   waits for the all-years answer (`useSeasons`, key `['filters', 'all']`) before it builds a body, so availability
   and the groups' animals are read from that same answer: the first search goes out with the right sort, and the
   default never flips after the season's options arrive.
3. **Turkey quality** is computed beside bear (`turkeyAreasIn`), which section 4.5 left out.
4. **Deer quality in SQL.** `avg_success ÷ typical_success`, clamped, reads straight from `hunt_harvest_history`, so
   only bear and turkey need the per-land JSON object (as `nearbyHarvestSort` does). The pure function and the SQL
   use the same constants, and a store test checks they agree.
5. **Marks as a JSON object, not subqueries.** The viewer's marks (one indexed read) become `{ huntId: boost }` and the
   set of lands they marked; the SQL reads both with `json_each`. The land boost applies when the viewer marked another
   hunt there, so a hunt's own Interested still wins over it.
6. **Personal responses are not cached.** Today only `marked` reads the session (`viewerFor` in `routes/hunts.ts`)
   and sets `Cache-Control: private, no-store`. A sort with `recommended` must do both too (without a session: no
   boost, never a 401).
7. **Clusters** sort with the same `orderBy` (`searchClusters`), so the viewer reaches both through `HuntPage`; a
   cluster sits where its best member sorts.
8. **Specialty hunts** stay hidden unless picked (`hide_specialty`), so quota hunts are ranked only when the user
   includes them, as decided.
9. **Calendar and area page** send no sort the API uses (the calendar body drops it; the area page sorts by date), so
   they are untouched.
10. Migration number: `0028`.

## 11. How the build differed

- **Public-land side only.** `recommendAvailable` also needs the public-land side: statewide and zone hunts have no
  history, no land and no distance, so every score there would be 1.
- **Groups from the all-years answer.** Availability reads the animal groups of the all-years filter options (every
  year's animals), not the season's, so it is known as soon as the hunt years are. A group whose animals all have a
  model in some year but not in this one would wrongly lose the option; no profile group is like that today.
- **Picking Recommended while it is the default** removes `sort` from the URL (section 5.4), so a shared link falls
  back for a recipient searching other animals.
- **Signed out, still not cached.** `viewerFor` sets `Cache-Control: private, no-store` on every `recommended` search,
  signed in or not: the same request with a session cookie gets another order.
- **Export** follows the same order (the viewer reaches `searchHunts` for both). Map points, zone counts and the
  calendar ignore the sort, but a body carrying `recommended` still makes them `no-store`.
- **Turkey's land factor** uses gobblers per sq mi only where the area page shows that figure (10 or more a spring on
  5 sq mi or more); "a few" and "none" add nothing.
- **Dev printout** (`npm run recommend`) prints deer quality; bear and turkey rows say "area" (their quality is
  computed in SQL from the harvest around the land). The first run (Macon, Atlanta, Blairsville; Dec 8) showed two
  things worth a look: a deer hunt whose weapon is "Not Specified" is compared with the pooled rate of the matched
  statistics' weapon (Bartram Forest WMA: 24.1% against 7.1%, the archery rate, so it leads at the cap of 3), and
  the cap lets a hunt far away with a big lift (Sapelo Island archery, 236 miles from Atlanta) sit in the top ten.
  Both follow the plan's rules; the owner may tune `LIFT_RANGE` or the closeness reference after looking.
