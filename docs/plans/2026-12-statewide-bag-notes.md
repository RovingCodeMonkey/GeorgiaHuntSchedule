# Plan: statewide bag notes read wrong (doubled limits, the youth turkey note)

<!-- plan
index: Statewide bag notes: doubled limits and the youth turkey note
status: In progress
next: Owner reviews fix/statewide-bag-notes; move this plan to history once it merges
mockups: no
-->

Status: **In progress** (Dec 22, 2026): built as `fix/statewide-bag-notes`, waiting for review. From
`feat/west-point-corps-hunts` (PR #150). That PR puts the statewide and zone bag notes on every rule-made Corps hunt,
so these faults now reach the Corps lakes too. Claims no migration.

## How the build differed (Dec 22, 2026)

- **The rule is stricter than planned.** "Several paragraphs in a band go row by row" broke deer and bear. Their
  merged cells print several paragraphs too: deer's last one sits below the last row, and bear's footnote sits
  beside no row. So a band splits only when its paragraphs fit its rows exactly: each row has exactly one paragraph
  beside it, and each paragraph sits beside a row. Otherwise every row takes every paragraph, as before
  (`paragraphsByRow` in `API/src/parser/table.ts`).
- **2023 and 2024 had the turkey fault too.** Those booklets print the gobbler limits right under the youth note, with
  no blank line. So a paragraph now also ends where a sentence ends and the next line sits on a row's first line.
- **Changed rows:** 3 in 2023 (turkey), 7 in 2024 (turkey, Raccoon and Opossum), and 15 each in 2025 and 2026. Only
  their `bag_limit_notes` change, plus the matching cells of each year's summary-table excerpt. Deer, bear and
  migratory rows don't change.
- **The seeds carry only this change.** A fresh re-export also brings changes unrelated to this fix: filled counties
  and five rows. Main's parser gives them too. So the PR applies only its own rows to the committed seeds;
  [the drift plan](2026-12-hunt-seed-drift.md) covers the rest.
- **Existing databases:** checked on one seeded from main's seeds. Start-up reloads all four years with ids kept (0
  inserted, 0 replaced) and rebuilds the Corps rows. Allatoona's and West Point's Corps rows read the fixed notes. A
  second start changes nothing.

## What is wrong

Some statewide rows in the committed seeds carry notes that belong to other rows (measured Dec 21, 2026):

| Seed years | Rows                                                                           | Note today                                                                                                              |
| ---------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| 2024–2026  | Raccoon and Opossum, Statewide (Public Lands)                                  | "No limit No limit"                                                                                                     |
| 2025–2026  | Squirrel, Rabbit, Grouse, Quail (2025 only), Statewide and Falconry            | "12 per day 12 per day", "3 per day 3 per day"                                                                          |
| 2025–2026  | Turkey, Statewide (Private Lands) and Statewide (WMAs, VPAs & National Forest) | Starts "Only for youth under 16 years of age and mobility-impaired persons… This season does not apply to public lands" |

The booklet excerpts (`seed/booklet-YYYY.json`) and the Corps lakes' rule-made hunts copy these notes. The feral hog
rule writes its own notes; it only reads these as evidence.

## Why

The booklet is right: it prints one limit beside each row. On the 2026 page 18 (fixture
`API/test/fixtures/pages/page-018.json`):

- **Grouse:** "3 per day" beside Statewide (y 263) and another "3 per day" beside Falconry (y 250).
- **Turkey:**
  - The youth note (y 366–349) sits beside the youth Special Opportunity row (y 353–362).
  - The gobbler limits (y 336–310) sit beside the Private Lands and WMAs rows (y 336 and 321–312).

The parser reads the page wrong:

- **The table spec:** from 2025 the booklet folds small game into the main season table.
  - The profile reads that table as `summary` (`API/src/config/profiles/georgia.ts`).
  - Its limits column is a paragraph grouped by species: `paragraphs: [{ column: 'LIMITS & RESTRICTIONS', groupBy: 'SPECIES' }]`.
- **The grouping:** `buildTable` in `API/src/parser/table.ts` gives each paragraph to every row of the species band its
  top falls in (`spanForY`).
  - The SPECIES cell "Grouse" covers both Grouse rows, so both "3 per day" paragraphs go to both rows, and each row
    reads "3 per day 3 per day".
  - "Turkey" covers three rows, so all three get the youth note and the gobbler limits.
- **Why only some years:** the fault shows only where one animal has several rows, each with its own limit.
  - In 2024 that is only Raccoon & Opossum (Private lands and Public lands); Grouse has one row.
  - From 2025, Falconry rows and the split turkey seasons add more.
  - Older booklets that print small game in a separate table with a `LIMIT` column read it as the `species-limit`
    table, which takes the limit as a value, one per row.
- **Why the grouping is there:** some limits really are printed once for a whole species band. Deer's "12 per season,
  Statewide. No more than 10 may be antlerless" covers every deer row. The fix must keep that.

## Fix

### 1. One paragraph per band goes to the whole band; several go row by row (`API/src/parser/table.ts`)

In the paragraph loop of `buildTable`, for a grouped column (`groupBy` set):

- First collect the paragraphs of each band (`spanForY(para.top)`), as today.
- **A band with one paragraph:** it goes to every row of the band, as today (deer, and a merged cell printed once).
- **A band with several paragraphs:** each goes to the band's rows whose anchor lies within its height (top to bottom,
  give or take `WRAP_GAP`). A paragraph covering none goes to the band's nearest row.
  - Grouse, Quail, Rabbit, Squirrel and Raccoon & Opossum: one limit per row.
  - Turkey: the youth note goes to the youth row. The gobbler limits go to Private Lands and WMAs.
- Rows a paragraph misses get nothing from it. This is right: the booklet prints nothing beside them.
- Ungrouped paragraph columns (`groupBy: null`: county lists, dog-deer counties) don't change.

### 2. Rebuild the seeds

- In the main checkout's `API/data/` (the booklet PDFs are not committed), run `npm run verify-booklets -- --no-llm`.
- Then run `npm run db:seed -- --export` and `npm run extract-booklet` for each year whose excerpts change.
- **Diff all four years** (the API rules require it). Only the statewide `bag_limit_notes` (and the matching excerpt
  cells) should change, at the rows in the table above. Any deer, bear or migratory change is a regression.
- Commit `seed/hunts-2023…2026.json` and `seed/booklet-YYYY.json`.

### 3. The fixes reach existing databases and rule-made rows

- **Hunt seeds:** a changed `hunts-YYYY.json` reloads the year at start-up (`seedMissingSeasons`, `seed_files` key
  `hunts-YYYY`). Notes change in place, so hunt ids, marks and staff rows stay. Nothing new is needed.
- **Corps rows:** start-up rebuilds them for the reloaded years (`syncCorps`). Check this happens on a database seeded
  before the change; if it doesn't, bump `CORPS_RULE_VERSION`.
- **Hog rows:** the hog rule reads source notes only as evidence (`rule.evidenceText`). Check that its rows don't change.

## Tests

- **`API/test/parser/table.test.ts`** (or the statewide parser test) on the 2026 page 18 fixture:
  - Grouse Statewide and Grouse Falconry each read "3 per day".
  - Raccoon & Opossum Private lands and Public lands each read "No limit".
  - The youth turkey row reads the youth note only.
  - Private Lands and WMAs turkey read the gobbler limits, without "This season does not apply to public lands".
  - Deer rows still all carry "12 per season, Statewide. No more than 10 may be antlerless".
- The same checks on the 2025 fixture (`API/test/fixtures/2025/page-018.json`).
- A pure test of the rule: one paragraph in a band goes to every row of it, and two paragraphs each go to their own rows.
- `npm run check` at the root, then start once on a database seeded before the change. Check that the Grouse and Turkey
  rows, and Allatoona's and West Point's Corps rows, read the new notes.
