# Plan: lands whose counties disagree with their outline

Status: **Done** (Dec 25, 2026), in one PR (no migration). Found while checking the counties of the
[hunt seed drift](2026-12-hunt-seed-drift.md) fix.

> Historical record, kept for the reasoning. The current rules are in
> [Public lands](../architecture/api-domain-features.md#public-lands).

## What the owner decided, and how the build differed

- **Measured again (Dec 25, 2026):** 196 of the 200 lands have an outline; 46 differed from the file. The committed county lines
  (`ga-counties.geojson`, 1:5,000,000) are up to a few hundred metres off along rivers and invented some differences, such as
  Rayonier Corridor in Long. The shares below use the Census Bureau's detailed lines (TIGERweb), checked against DNR's area pages
  and the booklet's acres.
- **The owner approved 23 corrections:**
  - Replaced: Oliver Bridge (Bulloch), Rogers (Wayne), Scotland Road VPA (Laurens), Townsend's Buck Island Tract (Long),
    Ocmulgee's Gum Swamp Creek (Bleckley).
  - Added: Lola Tract VPA (Lanier, 69%), Fishing Creek (Lincoln, 49%), Echeconnee Creek (Houston, 44%; Monroe removed), Treat Mountain
    VPA (Polk, 37%), Flat Tub (Coffee, 35%), Little Satilla (Pierce, 33%, and Brantley, 12%), Richmond Hill (McIntosh, 17%), John's
    Mountain (Whitfield, 13%; Chattooga removed), Lower Broad River (Lincoln, 5%).
  - Removed, because none of the land is there: Broad River (Elbert), Coosawattee (Gilmer), Germany Creek (Wilkes), Wilson Shoals
    (Habersham), Rayonier Corridor (Brantley, Charlton), Little River (Morgan), Big Hammock (Long).
  - Filled: both parts of the Chattahoochee National Forest, with the counties in section 2.
- **The other 23 stay as they are.** The outline's size doesn't fit the booklet's acres (Altamaha's Buffalo Swamp tracts, Lula Bridge,
  Bullard Creek's Bell Telephone, Montgomery and Ocmulgee tracts); DNR names only the file's county, or the share is small (Morgan Lake,
  Tallapoosa River VPA); about 1% or less differs (eight lands); or the outline is a larger land's or only part of the land (ten).
- **Every zone stays**, also John's Mountain's Green although Whitfield is in Zone Orange, so no booklet was imported again and no
  hunt date changed.
- **Databases that already exist** follow the file at their next start: `addSeedLands` now gives a land its counties from the file
  unless staff created or changed it (`version` above 1), and logs those it leaves. This also carries Okefenokee's three units.
- **What readers see:** rut dates and nearby harvest follow the new counties, the national forest has both for the first time, and
  Flat Tub now shows the CWD notice, because Coffee joined the management area on Nov 13, 2026.
- **Checked:** the new seeds loaded over a database made from `main`'s changed the counties of these 23 lands and their hunts, every
  hunt kept its id, and a second start changed nothing.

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
