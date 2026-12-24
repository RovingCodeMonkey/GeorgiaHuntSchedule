# Plan: lands whose counties disagree with their outline

<!-- plan
index: Lands whose counties disagree with their outline
status: Todo
next: The owner decides which counties to correct (the two lists below), then build as `fix/land-counties`
mockups: no
build: Opus, medium
gemini: Orchestrator (Neon)
-->

Status: **Todo** (Dec 24, 2026). Found while checking the counties of the [hunt seed drift](../history/2026-12-hunt-seed-drift.md)
fix. Claims no migration.

## Why

A land's counties decide its zones, the "nearby harvest", the rut dates and the county notices, and since the seed drift
fix they are also written on its hunts. For lands from the owner's locations file they come from that file
(`API/data/ga-locations-2026.csv`), which was collected by hand. Compared with DNR's outline of the same land and the
Census county lines, some differ.

## 1. The file and the outline disagree

| Land                                                         | What the outline says                           |
| ------------------------------------------------------------ | ----------------------------------------------- |
| Oliver Bridge WMA                                            | 99% Bulloch; the file has Screven and Effingham |
| Rogers WMA                                                   | Wayne; the file has Tattnall                    |
| Scotland Road VPA                                            | Laurens; the file has Telfair                   |
| Townsend WMA (Buck Island)                                   | Long; the file has McIntosh                     |
| Ocmulgee WMA (Gum Swamp Creek)                               | Bleckley; the file has Pulaski                  |
| Fishing Creek WMA                                            | also Lincoln (57%)                              |
| Echeconnee Creek                                             | also Houston (43%)                              |
| Little Satilla, Lola Tract VPA, Flat Tub, Treat Mountain VPA | Pierce and Brantley; Lanier; Coffee; Polk       |
| Rayonier Corridor, Richmond Hill                             | Long; McIntosh                                  |

The list isn't complete. The build measures every land again (`countiesCovered`) and prints the differences for the owner.
Neither side is always right: an outline can be an older tract, and DNR's own area page may name the counties.

## 2. Chattahoochee National Forest has no counties

"East of I-75" and "West of I-75" have none in the file. Cut at I-75, the outline covers:

- **East:** Banks, Dawson, Fannin, Gilmer, Habersham, Lumpkin, Murray, Rabun, Stephens, Towns, Union, White.
- **West:** Chattooga, Floyd, Gordon, Walker, Whitfield.

Filling them also gives both lands rut dates, harvest figures and zones, so look at those pages before and after.

## What to change

1. Print every land whose file counties and outline differ, with the share of the land in each county.
2. The owner picks, per land. Correct the CSV, then run `npm run import-locations`, `npm run import-lands` and
   `npm run relink-lands`. A land whose deer zone changes also needs each year's booklet imported again, because relinking
   leaves the dates alone. Commit the seeds.
3. **Databases that already exist:** start-up never changes a land it already holds (`addSeedLands`), so the corrected
   counties reach only new databases and the hunts. Either correct those lands in the admin area too, or let the seed
   update a land staff never edited. This also covers Okefenokee's three hunt units, corrected in the seed by the drift
   fix.

## How to test it

`test/services/locations.test.ts` already checks that each committed hunt carries its land's counties. Load the new seeds
over a database made from `main`'s: only counties change, and every hunt keeps its id.
