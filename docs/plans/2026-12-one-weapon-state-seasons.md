# Plan: a weapon's "State season" gives it the other weapons' dates

<!-- plan
index: A weapon's "State season" gives it the other weapons' dates too (2023 and 2024)
status: Todo
next: Give a weapon that says "State season" only its own weapon's dates, as `fix/one-weapon-state-seasons`
mockups: no
build: Opus, medium
gemini: Neon, extra
-->

Status: **Todo** (Dec 24, 2026). Found while building
["Archery & Primitive" labels](../history/2026-12-archery-primitive-label.md). Claims no migration.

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
