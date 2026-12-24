# Plan: "Archery & Primitive" deer hunts stored as firearms hunts

Status: **Done** (Dec 24, 2026), in one PR (no migration). Found while checking the
[hunt seed drift](2026-12-hunt-seed-drift.md) rows against the booklets.

> Historical record, kept for the reasoning. The current rules are in
> [Booklet and import rules](../../.claude/rules/booklet-import.md).

## How the build differed

- **One draft per weapon.** The profile's label names both weapons (`weaponHeaders`), and the parser makes an Archery and a
  Primitive Weapons draft of each line below it. Each takes only its own weapon's state dates (`own_weapon_season`).
- **The rows below the label were wrong too.** The area's printed firearms hunts carried "(Archery & Primitive)" in their
  name, since the label had opened a part of the area. They now have the area's own name, and kept their weapon and dates.
- **Marks and trips move.** The re-import matches a row named after the label to the area's new rows (`earlierNames`,
  `labelSeason` in `hunt-store.ts`), so it keeps its id. The state's firearms season the area doesn't have merges into the
  hunt it overlaps. Loaded over the old seeds, no year inserted a row: every row left is an old one, updated.
- **Rows:** 2023 went from 2,258 to 2,249, 2024 from 2,090 to 2,080 and 2025 from 2,179 to 2,175. Only the areas in the table below
  changed, and 2026 is the same. A second load of the new seeds changes nothing.
- **Left for later:** [a weapon's "State season" gives it the other weapons' dates](../plans/2026-12-one-weapon-state-seasons.md),
  a mistake of the same kind under a label naming one weapon.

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
