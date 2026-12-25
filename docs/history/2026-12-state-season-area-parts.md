# Plan: waterfowl where a part of an area has days of its own

Status: **Done** (Dec 25, 2026), in PR #259 (no migration), with the owner's answer about quail in the national forest. Found while
building [state-season words not read](2026-12-state-season-notes.md).

> Historical record, kept for the reasoning. The current rules are in
> [Booklet and import rules](../../.claude/rules/booklet-import.md).

## How the build differed

- **Parts named in the prose** become places of their own: "Big Lazer Creek WMA (Big Lazer Creek PFA)" and "West Point WMA (Daniels
  Pond and Pond 1)". The rest of the area has the whole season, without the weekdays. In 2025 Big Lazer Creek opens only the PFA, so
  the whole area has none.
- **Small game dates** still take nothing off: neither area prints any.
- **Re-import:** the whole area's hunts keep their ids and marks. In 2025 Big Lazer Creek's move to the PFA with them (`wholeAreaName`).
- **Rows:** 2023 went from 2,382 to 2,416, 2024 from 2,178 to 2,204 and 2025 from 2,293 to 2,309. 2026 keeps 4,887. No other area
  changed.

## What is wrong

Waterfowl on a part's days is stored for the whole area, in past seasons only.

| Booklet      | Area            | Printed                                                                                                                              | Stored                       |
| ------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| 2023, 2024   | Big Lazer Creek | "PFA: Wed. & Sat. during small game dates concurrent with state season. WMA outside of PFA is open during small game dates …"        | Wed. and Sat., the whole WMA |
| 2023 to 2025 | West Point      | "Daniels Pond and Pond 1 are only open for Youth Waterfowl Days & Saturdays … The rest of the WMA is open during small game dates …" | Saturdays, the whole WMA     |

Big Lazer Creek's 2025 row doesn't name the PFA either.

## What to change

1. In `API/src/parser/listings.ts`, give a state season one draft for each part its prose names ("PFA", "Daniels Pond and Pond 1"),
   with that part's weekdays, and one for the rest of the area without them.
2. The rows change place, so check that a re-import moves their marks (`samePrintedLine` and `wholeAreaName` in `hunt-store.ts`).
3. Rebuild all four booklets, look at every row that changes, then export the seeds again.

## How to test it

Parser fixtures of the areas above, a re-import test, and a comparison of all four booklets. Best merged before the July launch, as
with the other seed changes.
