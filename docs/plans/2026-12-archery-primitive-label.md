# Plan: "Archery & Primitive" deer hunts stored as firearms hunts

<!-- plan
index: "Archery & Primitive" deer hunts stored as firearms hunts (2023 to 2025)
status: Todo
next: Read the label as weapons, not as part of the area's name, as `fix/archery-primitive-label`
mockups: no
build: Opus, high
gemini: Neon, extra
-->

Status: **Todo** (Dec 24, 2026). Found while checking the [hunt seed drift](../history/2026-12-hunt-seed-drift.md) rows
against the booklets. Claims no migration.

## What is wrong

Some areas print one label for two weapons:

```
DEER
ARCHERY & PRIMITIVE    State seasons.
FIREARMS               Oct. 21-Jan. 1
```

The parser takes the label as part of the area's name and gives every row below it the weapon **Firearms**. So Germany
Creek WMA is stored as "Germany Creek WMA (Archery & Primitive)", with firearms deer hunts from September 9, and with the
statewide firearms season (to January 14) that the area doesn't have.

| Booklet | Areas                                                                                                                   |
| ------- | ----------------------------------------------------------------------------------------------------------------------- |
| 2023    | Big Dukes Pond, Flat Tub, Germany Creek, Hart County (deer and bear), Mayhaw, Redlands, Soap Creek, Oconee NF (outside) |
| 2024    | The same, and Lower Broad River                                                                                         |
| 2025    | Germany Creek, Lower Broad River                                                                                        |
| 2026    | None: the booklet prints the weapons apart                                                                              |

A search for this season isn't affected. Past seasons are, and the 2027 booklet may use the label again.

## What to change

1. In the listings parser (`API/src/parser/`) and the profile's weapon labels, read "ARCHERY & PRIMITIVE" (and "… WEAPONS")
   as a section label for both weapons.
2. When "State seasons" stands under it, keep only the state's archery and primitive weapons spans, never its firearms
   span (`resolveStateSeasons`).
3. Rows change weapon and area name, and the re-import matches on the name. Check that marks and trips on the old rows move
   to the new ones. If they can't, the old rows must not stay beside the new ones.
4. Compare the parser's output for all four booklets, and re-export the hunt and excerpt seeds.

## How to test it

A parser fixture of one such listing, and a check over the committed seeds that no area name ends in "(Archery &
Primitive)". The 2026 seeds don't change.
