# Plan: "State seasons; archery only." and "State season & Dec. 1-Jan. 14" read wrong

Status: **Done** (Dec 24, 2026), in one PR (no migration). Found while building
[a weapon's "State season"](2026-12-one-weapon-state-seasons.md).

> Historical record, kept for the reasoning. The current rules are in
> [Booklet and import rules](../../.claude/rules/booklet-import.md).

## How the build differed

- **The wrong hunts become the right ones, in place.** Each primitive weapons or firearms row has the days of an archery
  hunt the area does have, so a re-import updates it (`archeryOnlyLine` in `hunt-store.ts`) and none merges away. A hunt
  staff had edited gets the archery version offered.
- **Rows:** 2023 went from 2,236 to 2,241 and 2024 from 2,064 to 2,065. 36 hunts in 2023 and 6 in 2024 change to Archery,
  5 and 1 are new (the state season beside dates; Chickasawhatchee lies in two zones), and the four hunts printed beside a
  state season lose the leftover note "State season &". 2025 and 2026 are the same.
- **Checked:** loaded over the old seeds, every booklet hunt keeps its id. The feral hog hunts at five areas follow.
- **Left for later:** [other state-season lines read wrong](../plans/2026-12-state-season-limits.md), found on the way.

## What is wrong

**1. Firearms hunts at places that are archery only.** A box with one sentence and no weapon label loses its weapon:

```
DEER
State seasons; archery only.
```

The hunt gets no weapon, so `resolveStateSeasons` gives it the state's archery, primitive weapons and firearms seasons,
each under its own weapon. The same words under a "»" line are read right (Bullard Creek, Montezuma Bluffs).

| Booklet    | Areas with primitive weapons and firearms hunts they don't have                                                                                                                                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2023       | Doerun Pitcherplant Bog, Flat Creek PFA, Keg Creek, Lake Walter F. George, Ocmulgee (Gum Swamp Creek), Oconee (Rock Hawk Trails & Effigy), Ohoopee Dunes South, Perry Dove Field, Phinizy Swamp, Sandhills - East, Sprewell Bluff - East, Walton, Sparks Cut Off VPA, Charles B. Hensen VPA (deer and bear) |
| 2024       | Elmodel, Sandhills - East, Sprewell Bluff - East                                                                                                                                                                                                                                                            |
| 2025, 2026 | None found                                                                                                                                                                                                                                                                                                  |

**2. A state season printed beside dates is left out.** Only the dates are stored:

| Booklet | Area                | Archery line                    |
| ------- | ------------------- | ------------------------------- |
| 2023    | Chickasawhatchee    | "State season; Dec. 28-Jan. 31" |
| 2023    | Oconee              | "State season & Dec. 1-Jan. 14" |
| 2023    | Ohoopee Dunes North | "State season & Dec. 3-Jan. 14" |
| 2024    | Ohoopee Dunes North | "State season & Dec. 8-Jan. 12" |

## What to change

1. In `closeBox` (`API/src/parser/listings.ts`), a box whose prose says "archery only" gives its state-season hunt the
   weapon Archery. "Archery only for deer" names the animal: the box's small game keeps its own weapon.
2. A hunt line with both a state season and dates makes two drafts: the dates, and the label's state season
   (`own_weapon_season`). A line such as Flint River's "during State Season after Nov. 11" (2026) is not one of them.
3. The rows that go must merge on a re-import, never stay: the primitive weapons and firearms rows came from the same
   printed line as the Archery rows but have another weapon (`samePrintedLine` and `weaponMatches` in `hunt-store.ts`).
4. Look at every row that changes against its booklet page, then re-export the hunt and excerpt seeds. As with the other
   seed changes, this is best merged before the July launch.

## How to test it

Parser fixtures of Walton WMA, Sparks Cut Off VPA and Oconee WMA (2023), a re-import test, and a check over the committed
seeds that no hunt whose line says "archery only" is a firearms hunt. The 2025 and 2026 seeds don't change.
