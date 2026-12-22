# Plan: statewide bag notes read wrong (doubled limits, the youth turkey note)

<!-- plan
index: Statewide bag notes: doubled limits and the youth turkey note
status: Todo
next: Find where the statewide tables' bag and possession cells are read, and fix the parser
mockups: no
-->

Status: **Todo** (Dec 21, 2026). From `feat/west-point-corps-hunts`, which shows the statewide and zone bag notes on
every rule-made Corps hunt, so these faults now reach the Corps lakes too. Claims no migration.

## Why

Some statewide rows in the committed seeds carry notes the booklet doesn't say (measured Dec 21, 2026):

| Seed years | Rows                                                                           | Note today                                                                                                              |
| ---------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| 2024–2026  | Raccoon and Opossum, Statewide (Public Lands)                                  | "No limit No limit"                                                                                                     |
| 2025–2026  | Squirrel, Rabbit, Grouse, Quail (2025 only), Statewide                         | "12 per day 12 per day", "3 per day 3 per day"                                                                          |
| 2025–2026  | Turkey, Statewide (Private Lands) and Statewide (WMAs, VPAs & National Forest) | Starts "Only for youth under 16 years of age and mobility-impaired persons… This season does not apply to public lands" |

- **Doubled limits:** the daily-limit and possession-limit cells (or one cell read twice) are joined into one note.
- **Turkey:** the youth and mobility-impaired season's note is copied onto the adult seasons below it, so a
  public-land turkey row says the season doesn't apply to public lands.

## Changes

- **Parser (`API/src/parser/`):** find where the statewide tables' bag-limit cells become `bagLimitNotes` (the
  unruled table reader and the profile's statewide table specs in `API/src/config/profiles/georgia.ts`).
  - Join a daily and a possession limit as "12 per day, 36 in possession" when both are printed. Keep one copy when the
    two cells repeat each other.
  - Keep the youth season's note on the youth row only. The other turkey rows keep their bag limits ("2 gobblers per
    season…").
- **Seeds:** run `npm run verify-booklets -- --no-llm` and `npm run db:seed -- --export` for all four years. Check
  that the diff changes only these notes. The hunt-seed hash then reloads held databases (`seedMissingSeasons`).
- **Corps rows** pick up the fixed notes on their next rebuild: bump `CORPS_RULE_VERSION`.

## Tests

- `API/test/parser/`: the 2025 and 2026 statewide small-game and turkey rows carry the booklet's notes (fixtures
  `test/fixtures/2025/page-018.json` and `test/fixtures/pages/page-018.json` hold the turkey page).
- Diff parser output across all four booklet years, as the API rules require.
