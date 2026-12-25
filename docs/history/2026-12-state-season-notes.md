# Plan: closed animals, overlapping waterfowl dates and other state-season words not read

Status: **Done** (Dec 25, 2026), in one PR (no migration). Found while building
[state seasons with a limit](2026-12-state-season-limits.md).

> Historical record, kept for the reasoning. The current rules are in
> [Booklet and import rules](../../.claude/rules/booklet-import.md).

## How the build differed

- **Quail (section 1), the owner's answer:** "If a wma displays specific quail dates, those are its only dates." Built for every
  area with listed quail dates, not only the two. The Chattahoochee National Forest outside of WMAs isn't a WMA and lists quail
  only for the part west of I-75. Asked about it, the owner agreed the same day: January only there, and the daily season east of
  I-75. The hunt the whole forest had becomes the east part's, with its marks.
- **Closed animals (section 2)** also closed foxes and bobcats at Doerun Pitcherplant Bog, whose own box says "No fox squirrel, fox,
  or bobcat hunting.".
- **Waterfowl (section 3)** changed at Clybel only, in all four years. The other areas' small game follows the state season, or
  prints no dates. Clybel's waterfowl was also tagged Youth in 2023 to 2025 because its note mentions youth waterfowl days, and
  its Hunt & Learn rabbit days (2023, 2024) were misread; both are right now.
- **Snipe (section 4)** is an animal of its own, instead of eight small game animals at Altamaha.
- **Hunts with none to merge into (section 5):** an import deletes a row when it reads the row's own printed state-season line and
  the line no longer gives that animal. A row that a user marked, was invited to or planned stays, and the import warns staff,
  so no import takes a hunt from someone. Every other row without a match stays, as before.
- **Rows:** 2023 kept 2,382, 2024 went from 2,176 to 2,178, 2025 from 2,283 to 2,293 and 2026 from 4,892 to 4,887.
- **Checked:** every changed row in the four booklets was looked at. Loaded over the old seeds, each year holds exactly the hunts
  of its seed. The two 2026 hunts only Gemini could read are kept.
- **Left for later:** [parts of an area with days of their own](2026-12-state-season-area-parts.md) (built the same day), found on the way.

## What is wrong

**1. Quail listed by date beside the daily season (2026): a question for the owner.** Seven areas print
"Quail hunting on designated dates only" above their quail days, so only those days are stored. Two list days without saying it:

| Area                                                | Listed quail days             | Also stored                   |
| --------------------------------------------------- | ----------------------------- | ----------------------------- |
| Chattahoochee Fall Line (Almo, Ft. Perry, Hilliard) | Dec. 12 and 26, Jan. 9 and 21 | Every day, Nov. 14 to Feb. 28 |
| John's Mountain                                     | Jan. 2 to 31                  | Every day, Nov. 14 to Feb. 28 |

Are the listed days the only ones there? Until the owner (or DNR) says so, both stay, as the booklet prints them.

**2. Animals an area's notes close are still stored.** `coveredAnimals` reads "No fox or bobcat hunting." only in the
hunt's own box, not under AREA NOTES:

| Booklet          | Area         | Printed under AREA NOTES                          | Stored anyway         |
| ---------------- | ------------ | ------------------------------------------------- | --------------------- |
| 2026             | Elmodel      | "No fox or bobcat hunting."                       | Fox and bobcat        |
| 2024, 2025, 2026 | Featherfield | "No fox or bobcat hunting."                       | Fox and bobcat        |
| 2026             | Upatoi       | "No fox squirrel, quail, bobcat, or fox hunting." | Quail, fox and bobcat |

**3. Waterfowl during small game dates.** "Waterfowl allowed during state season dates that overlap with small game dates"
(11 areas in 2026) and "State season during small game dates" (2023 to 2025: B. F. Grant, Big Lazer Creek, Clybel, West
Point) are stored as the whole waterfowl season. The note is on the hunt, but the dates are too many where the area's small
game season is shorter (Clybel, for one).

**4. Snipe at Altamaha (2023, 2024)**, "Snipe: Wed.-Sun. & state holidays during season.", is stored as small game.

## What to change

1. If the owner says so, treat the two areas of section 1 like the seven that print it (`ownSeason` in
   `API/src/parser/listings.ts`).
2. Apply the profile's `exclusions` to a state-season draft from the area's notes too, but not a sentence about a part of
   the area ("No furbearer hunting or dog training in archery only areas").
3. Cut a waterfowl state season to the area's small game dates where the words above are printed, after
   `resolveStateSeasons` knows both.
4. Read "Snipe:" as an animal of its own (`listings.animalAliases`).
5. **Re-import:** the foxes and bobcats of section 2 have no hunt left to merge into, and `importSeasonTx` never deletes a
   row without one. Decide how such a row leaves a live database without losing someone's mark, for example by showing it
   to staff.
6. Look at every row that changes in all four booklets, then export the seeds again.

## How to test it

Parser fixtures of the areas above, a re-import test for the rows without a successor, and a comparison of all four
booklets. Best merged before the July launch, as with the other seed changes.
