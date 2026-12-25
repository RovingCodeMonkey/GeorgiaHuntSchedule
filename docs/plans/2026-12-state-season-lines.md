# Plan: "State seasons; archery only." and "State season & Dec. 1-Jan. 14" read wrong

<!-- plan
index: Archery-only state seasons stored as firearms hunts, and state seasons printed beside dates left out (2023 and 2024)
status: Todo
next: Read "archery only" in a box's prose as its weapon, and keep the state season printed beside dates, as `fix/state-season-lines`
mockups: no
build: Opus, high
gemini: Neon, extra
-->

Status: **Todo** (Dec 24, 2026). Found while building
[a weapon's "State season"](../history/2026-12-one-weapon-state-seasons.md). Claims no migration.

## What is wrong

**1. Firearms hunts at places that are archery only.** A box with one sentence and no weapon label loses its weapon:

```
DEER
State seasons; archery only.
```

The hunt gets no weapon, so `resolveStateSeasons` gives it the state's archery, primitive weapons and firearms seasons,
each under its own weapon. The same words under a "»" line are read right (Bullard Creek, Montezuma Bluffs).

| Booklet    | Areas with primitive weapons and firearms hunts they don't have                                                                                                                                                                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2023       | Doerun Pitcherplant Bog, Flat Creek PFA, Keg Creek, Lake Walter F. George, Ocmulgee (Gum Swamp Creek), Oconee (Rock Hawk Trails & Effigy), Ohoopee Dunes South, Perry Dove Field, Phinizy Swamp, Sandhills - East, Sprewell Bluff - East, Walton, Sparks Cut Off VPA, Charles B. Hensen VPA (deer and bear) |
| 2024       | Elmodel, Sandhills - East, Sprewell Bluff - East                                                                                                                                                                                                                                                                                     |
| 2025, 2026 | None found                                                                                                                                                                                                                                                                                                                           |

**2. A state season printed beside dates is left out.** Only the dates are stored:

| Booklet | Area                 | Archery line                     |
| ------- | -------------------- | -------------------------------- |
| 2023    | Chickasawhatchee     | "State season; Dec. 28-Jan. 31"  |
| 2023    | Oconee               | "State season & Dec. 1-Jan. 14"  |
| 2023    | Ohoopee Dunes North  | "State season & Dec. 3-Jan. 14"  |
| 2024    | Ohoopee Dunes North  | "State season & Dec. 8-Jan. 12"  |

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
