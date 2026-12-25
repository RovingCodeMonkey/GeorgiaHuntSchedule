# Plan: a weapon's "State season" gives it the other weapons' dates

Status: **Done** (Dec 24, 2026), in one PR (no migration). Found while building
["Archery & Primitive" labels](2026-12-archery-primitive-label.md).

> Historical record, kept for the reasoning. The current rules are in
> [Booklet and import rules](../../.claude/rules/booklet-import.md).

## How the build differed

- **Only where the state has a season for that weapon.** Two areas in the 2026 booklet print "State Seasons" for small
  game under "SHOTGUN & ARCHERY", and the state's small game seasons name no weapon. Filtering those by weapon left them
  without dates, so the filter is used only for a weapon the statewide tables have a season for.
- **The rows that go merge into the row that stays,** never into the area's hunt under another weapon. They share no day
  with it, so a re-import knows them by their printed line (`samePrintedLine` in `hunt-store.ts`), and a mark or a trip
  keeps the weapon it was made for.
- **Rows:** 2023 went from 2,249 to 2,236 and 2024 from 2,080 to 2,064, all deer, at the areas in the table below and
  as their booklet pages print them. No turkey or bear hunt changed, and 2025 and 2026 are the same.
- **Checked:** loaded over the old seeds, 29 hunts merge away, none is inserted and every other hunt keeps its id. The
  feral hog hunts at four areas follow the shorter deer dates in both years.
- **Left for later:** [two other ways a state season is read wrong](../plans/2026-12-state-season-lines.md).

## What is wrong

Some areas print "State season" under one weapon and dates of their own under the others:

```
DEER
ARCHERY      Sept. 9-20, Sept. 24-Oct. 13
PRIMITIVE    State season.
FIREARMS     Sept. 21-23, Oct. 21-Nov. 30
```

`resolveStateSeasons` copies every statewide row of the zone and gives them all the printed weapon. So Clarks Hill WMA -
East has primitive weapons deer hunts from September 9 to January 14, when the state's primitive weapons week is
October 14 to 20.

| Booklet | Weapon printed with "State season" | Areas                                                    |
| ------- | ---------------------------------- | -------------------------------------------------------- |
| 2023    | Primitive                          | Chickasawhatchee, Clarks Hill - East, Lanahassee, Oconee |
| 2023    | Archery                            | Yuchi                                                    |
| 2024    | Primitive                          | Chickasawhatchee, Clarks Hill - East, Lanahassee, Oconee |
| 2024    | Archery                            | Lake Seminole, Yuchi                                     |
| 2025    | None found                         |                                                          |
| 2026    | None: the booklet prints the dates |                                                          |

"State seasons; archery only." is **not** this mistake (Bullard Creek, Montezuma Bluffs, West Point's Dixie Creek and
Glovers Creek, Chattahoochee Fall Line's VPA tracts): the area follows the whole deer season, with a bow. Those rows stay.

## What to change

1. A draft whose weapon comes from its **label** (`box.weapons` in `API/src/parser/listings.ts`) and whose line says
   "State season" takes only that weapon's dates. The parser already marks the drafts of a label naming several weapons
   (`own_weapon_season`), and `resolveStateSeasons` already filters by it: set it for one weapon too.
2. Keep it off where the weapon comes from the line itself ("State seasons; archery only."), and in archery-only areas.
3. The rows that go have dates the area doesn't have. A re-import doesn't delete rows no record matches, so make them
   merge into the row that stays, or into the area's printed hunt they overlap (`weaponMatches` in `hunt-store.ts`).
4. Look at every row that changes against its booklet page, for other animals too (turkey, bear), then re-export the
   hunt and excerpt seeds.

## How to test it

A parser fixture of Clarks Hill WMA - East (2023) and of Montezuma Bluffs WMA (2023, unchanged), and a re-import test that
the extra rows don't stay. The 2025 and 2026 seeds don't change.
