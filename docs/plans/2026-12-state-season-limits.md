# Plan: state seasons with a limit, or left out

<!-- plan
index: State seasons with a limit ("through Jan. 1", "after Nov. 11") read without it, and some boxes left out
status: Todo
next: Read the limits of a state season, and keep the boxes whose prose ends in "No ... hunting.", as `fix/state-season-limits`
mockups: no
build: Opus, high
gemini: Neon, extra
-->

Status: **Todo** (Dec 24, 2026). Found while building
[archery-only state seasons](../history/2026-12-state-season-lines.md). Claims no migration.

## What is wrong

**1. This year: quail at Flint River WMA (2026).** "Sundays, Wednesdays during State Season after Nov. 11" is stored as one
day, November 11, 2026, when the state's quail season is closed. The area's "State Seasons" for small game then gives quail
every day from November 14 to February 28. It should be Sundays and Wednesdays from November 14 to February 28.

**2. A limit is dropped.**

| Booklet    | Area                        | Printed                                                              | Stored                       |
| ---------- | --------------------------- | -------------------------------------------------------------------- | ---------------------------- |
| 2023, 2024 | Tallulah Gorge (deer, bear) | "State seasons through Jan. 1."                                      | To January 14 and January 12 |
| 2024       | Elbert County               | "State seasons through Jan. 1."                                      | To January 12                |
| 2025       | Richmond Hill               | "State seasons except no early antlerless firearms season Oct. 4-5." | With October 4-5             |

**3. A box is left out.** `noSeasonText` ends in `no .*hunting\.?$`, so in `closeBox` a box that opens its state seasons and
then ends in "No furbearer hunting." counts as having no season. Checked against the committed hunts, these are missing:

| Booklet          | Area                       | Missing                            |
| ---------------- | -------------------------- | ---------------------------------- |
| 2023             | Cedar Grove, Scotland Road | Deer (archery only) and small game |
| 2023, 2024, 2025 | Spirit Creek Forest        | Deer and small game                |
| 2024, 2025       | Featherfield               | Small game                         |
| 2025             | Sprewell Bluff - East      | Deer (archery only) and small game |

Also missing, probably for other reasons (look first): waterfowl at Big Dukes Pond (2023, 2024) and outside the MARSH ponds at B. F.
Grant (2023, 2024), and "Squirrel & Waterfowl state season" at Moody Forest (2025).

**4. "Archery only for deer" on a line with dates** makes the box's small game Archery too: Cedar Grove and Scotland Road
(2024, 2025), Sparks Cut Off (2024).

**5. A misprint read as one day:** Chattahoochee Fall Line's VPA tracts (2024), "Sept. 14-Jan .12", is stored as September
14 only.

## What to change

1. In `closeBox` (`API/src/parser/listings.ts`), a box is without a season only when its prose starts by saying so, as
   `decodeHuntLine` already does.
2. Read "through <date>", "after <date>" and "except no … <dates>" beside a state season as limits on the dates
   `resolveStateSeasons` gives, in prose and in a hunt line. A limited hunt for one animal replaces that animal in the
   area's general small game season.
3. In `decodeHuntLine`, use `archeryOnlyText`, so that only the animals it names take Archery.
4. In `dates.ts`, accept a misplaced point before the day ("Jan .12").
5. Rows that go must merge on a re-import, never stay. Look at every row that changes, then export the seeds again.

## How to test it

Parser fixtures of the areas above, a re-import test, and a comparison of all four booklets. Best merged before the July
launch, as with the other seed changes; the quail hunt is this season's, so it matters sooner.
