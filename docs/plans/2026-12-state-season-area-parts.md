# Plan: waterfowl and quail where a part of an area has days of its own

<!-- plan
index: Waterfowl and quail where only a part of an area has its own days (Big Lazer Creek, West Point, the national forest)
status: Todo
next: The owner answers the question in section 1 (quail in the national forest west of I-75), then build as `fix/season-area-parts`
mockups: no
build: Opus, high
gemini: Neon, extra
-->

Status: **Todo** (Dec 25, 2026). Found while building
[state-season words not read](../history/2026-12-state-season-notes.md). Claims no migration.

## What is wrong

**1. Quail in the Chattahoochee National Forest outside of WMAs (2026): a question for the owner.** The booklet lists "QUAIL (WEST
OF I-75): Jan. 1-31", and "Small game: State Seasons" for the whole forest. Stored are both: January west of I-75, and every day
from Nov. 14 to Feb. 28 for the whole forest. The owner's rule (Dec 25) is about WMAs. Is January the only quail season west of I-75,
with the daily season east of it? Until the owner says so, both stay.

**2. Waterfowl on a part's days is stored for the whole area (past seasons only).**

| Booklet      | Area            | Printed                                                                                                                              | Stored                       |
| ------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| 2023, 2024   | Big Lazer Creek | "PFA: Wed. & Sat. during small game dates concurrent with state season. WMA outside of PFA is open during small game dates …"        | Wed. and Sat., the whole WMA |
| 2023 to 2025 | West Point      | "Daniels Pond and Pond 1 are only open for Youth Waterfowl Days & Saturdays … The rest of the WMA is open during small game dates …" | Saturdays, the whole WMA     |

Big Lazer Creek's 2025 row doesn't name the PFA either.

## What to change

1. If the owner says so, keep quail's daily season for the forest only east of I-75.
2. In `API/src/parser/listings.ts`, give a state season one draft for each part its prose names ("PFA", "Daniels Pond and Pond 1"),
   with that part's weekdays, and one for the rest of the area without them.
3. The rows change place, so check that a re-import moves their marks (`samePrintedLine` in `hunt-store.ts`).
4. Rebuild all four booklets, look at every row that changes, then export the seeds again.

## How to test it

Parser fixtures of the areas above, a re-import test, and a comparison of all four booklets. Best merged before the July launch, as
with the other seed changes.
