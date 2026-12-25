# Plan: state seasons with a limit, or left out

Status: **Done** (Dec 25, 2026), in one PR (no migration). Found while building
[archery-only state seasons](2026-12-state-season-lines.md).

> Historical record, kept for the reasoning. The current rules are in
> [Booklet and import rules](../../.claude/rules/booklet-import.md).

## How the build differed

- **More areas had the same faults**, found by reading every state-season line of the four booklets:
  - A box with listed hunts lost the state season in its prose: waterfowl at B. F. Grant, Mead Farm and Rocky Mountain (Heath
    Lake) in 2023 to 2025, at Lula Bridge and Phinizy Swamp in 2023 and 2024, and at Clybel in 2026; small game at Di-Lane;
    deer at Rogers (2024) and Grand Bay (2023 to 2025).
  - More limits: Conasauga River waterfowl (Saturdays in January, all four years; 2026 had every day of the season), Flat Creek
    ("2nd season", all four years) and Flint River quail in 2025.
- **Big Dukes Pond** was missing because "waterfowl" is broken over two lines there. B. F. Grant and Moody Forest were left out by
  the box rules.
- **Quail "on designated dates only"** at seven areas in 2026 (and by weekday at Sandhills) also replaces the daily quail season
  the general small game line gave them.
- **Dates broken inside their list** were lost where the second line starts at the margin, which showed when Alexander's quail
  lost January 12 to February 13. The same fix brings back Big Hammock archery (Nov. 10 to Jan. 11, 2025), Yuchi doves (Dec. 19 to
  Jan. 31, 2026), Clybel small game (from mid December, 2025 and 2026), Chestatee (2025, 2026) and Little River (2026).
- **Rows:** 2023 went from 2,241 to 2,382, 2024 from 2,065 to 2,176, 2025 from 2,175 to 2,283 and 2026 from 4,890 to 4,892.
- **Checked:** loaded over the old seeds, 30 booklet hunts merge into the right one, every other keeps its id, and each year
  holds exactly the hunts of its seed. The feral hog hunts follow. The two 2026 hunts only Gemini could read (Altamaha
  Butler Island waterfowl, Redlands coyote) are kept.
- **Left for later:** [other words that narrow a state season](../plans/2026-12-state-season-leftovers.md).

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
