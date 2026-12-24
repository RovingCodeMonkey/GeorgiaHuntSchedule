# Plan: committed hunt seeds no longer match a fresh re-import

Status: **Done** (Dec 24, 2026), in one PR (no migration). Phase 2 #10. Found while building `fix/statewide-bag-notes`,
which changed only the statewide notes and left everything below for this plan.

> Historical record, kept for the reasoning. The current rules are in
> [Land links and Public lands](../architecture/api-domain-features.md#land-links).

## How the build differed

- **The cause was the relinking command, not an old export.** When places were linked to lands added later,
  `npm run relink-lands` set the land and left the counties. It now sets both, and only the 2023 rows below still needed
  a re-import. No Gemini request was needed.
- **The filled counties are right, except Okefenokee's.** They were worked out again from the official outlines and the
  Census county lines. The refuge's three hunt units had all three of its counties. They now have their own, from the
  Fish and Wildlife Service's 2026-2027 hunting brochure (`outlines.unitCounties`).
- **Some counties were wrong, not empty,** and are corrected: Chattahoochee Bend State Park had Towns, Union and White.
- **Rows:** only 2023 still differed. The booklet (pages 25 and 63) agrees with the re-import: Camp Thunder VPA's
  season follows Zone Green, to January 14, and so do Chattahoochee Fall Line WMA's VPA tracts, whose extra row for the
  other zones merges away. The 2025 and 2026 rows no longer differ.
- **The two Oconee excerpt links** pointed at hunts no seed holds. Dropping them is right.
- **More causes of drift are fixed:** the export wrote excerpts in another order than `extract-booklet`, the start
  after a re-import put the committed file's older excerpts back, an import could keep counties Gemini guessed for a
  place, and a stored hunt that start-up moved to another land kept the old land's counties.
- **Who reads a hunt's counties:** the county search and the Statewide map's filter look only at statewide hunts, and
  notices, rut dates and acorns go by the land. So no search starts matching more hunts.
- **Checked:** rebuilt twice with the same result; loaded over a database made from the old seeds (13,314 hunts to
  13,313, every other id kept, and a further start changes nothing).
- **Left for later:** [lands whose counties disagree with their outline](../plans/2026-12-land-counties-check.md) and
  ["Archery & Primitive" deer hunts stored as firearms hunts](../plans/2026-12-archery-primitive-label.md).

## What differs

To rebuild the seeds: seed a fresh database from the committed seeds, run `npm run verify-booklets -- --no-llm` (2026
also needs the LLM for two listings), then run `npm run db:seed -- --export`. On `main` (b8d1744, before the
statewide notes fix), the result differs from the committed seeds as follows (measured Dec 22, 2026):

| Seed year | What changes                                                                                                                                                                                          |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| All four  | `counties` filled where the seed has `[]`: 253 rows (2023), 205 (2024), 212 (2025), 454 (2026). For example, Otting Tract WMA gets `["Chattooga"]` and Balls Ferry State Park gets `["Wilkinson"]`    |
| 2023      | Camp Thunder VPA archery deer ends Jan 14, 2024, not Jan 15. One Chattahoochee Fall Line WMA (VPA Tracts) archery deer row (Oct 21 – Jan 15) is merged away, and 3 of its rows change specs and notes |
| 2025      | Two Chattahoochee Fall Line WMA (Almo, Ft. Perry, Hilliard) dove rows (Sept. 6 and Sept. 13) change their specs and source text                                                                       |
| 2026      | Richard B. Russell State Park firearms deer (Dec 1–2) and Piedmont NWR firearms deer (Oct 17–18) change their specs and source text                                                                   |

`npm run extract-booklet` also drops one link from the 2023 and 2024 excerpt seeds (`links`): an Oconee National
Forest (Outside of WMAs) (Archery & Primitive) firearms deer row. It does this even on a database loaded from the
committed seeds.

## Why (what is known)

- **Counties:** a re-import takes counties from the public lands held in the database (`buildLocationIndex` in
  `API/src/services/import-booklet.ts`). The committed seeds were most likely exported from a database whose lands
  had no counties yet. Check this first: if the filled counties are right, the seeds simply need re-exporting.
- **The rows:** each needs a look at its booklet listing. They may be parser fixes since the last export, or
  regressions. The 2023 merge comes from the re-import rule (`absorbHunts`).

## Fix

1. For each row above, compare the booklet page with the committed row and the re-imported one. Fix the parser
   where the re-import is wrong.
2. Decide whether filled counties are right for these lands. Check that the county-list search and the Statewide
   map's county filter don't start matching land hunts they shouldn't.
3. Re-export all four years in their own PR, and diff them as the API rules require.
4. The hunt-seed hash reload takes the new seeds to existing databases (`seed_files` key `hunts-YYYY`).

## Notes from the Dec 23 review

- Pulled into **Phase 2 (before the July 2027 launch)** so historical seed reloads cannot shift or merge `hunt_id`s
  after live users create marks and trips.
- Check downstream `counties` consumers (`huntNotices`, `huntRuts`, `huntAcorns`), not only county search and the
  Statewide map.
- Include the dropped 2023/2024 Oconee NF `extract-booklet` excerpt link in the Fix steps.
