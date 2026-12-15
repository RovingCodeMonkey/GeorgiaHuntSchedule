# Plan: an area map for every place, and Corps of Engineers lands

> **Historical record** (December 2026). The current rules are in `API/CLAUDE.md` ("Land links", "Public lands",
> "Land outlines", "Corps of Engineers lakes"), the root `CLAUDE.md` and `DESIGN.md`.

Status: **Done** (Dec 15, 2026). Built in the owner's order: `fix/hunt-land-links` (step 1, PR #97),
`feat/dnr-boundary-outlines` (step 2, PR #98), `feat/land-outlines-source` (step 2b, PR #104), `feat/corps-lands`
(step 3, PR #105) and `feat/federal-outlines` (step 4). Step 5 (the GeoPDF reader) was not needed: after step 2 one
land lacked an outline, under the owner's threshold of 5 (question 3). The owner answered section 10 on Dec 9, 2026.

What is left needs maps or data from the owner's workstation or staff, so it moved to its own plans:
[Corps hunting areas and rule checks](../plans/2026-12-corps-hunting-areas.md) (section 5.5's "Left for later") and
[places still without a map of their own](../plans/2026-12-places-without-maps.md).

## How the build differed from the plan

- **Step 1:** the word-prefix match went entirely (section 4.1, "As built").
- **Step 2:** DNR's hunting map gave 164 lands their own outline; the 2018 layer stays a fallback (section 4.3).
- **Step 2b:** the `land-outlines` source stores the built files, not the raw layers (section 4.3).
- **Step 3:** Corps hunts count only days every zone of a lake is open, and migration `0035` (section 5.5).
- **Step 4:** refuges come from the Fish and Wildlife Service's own realty tracts, not PAD-US, and army posts from
  DoD's MIRTA, which PAD-US lacks; national forests "Outside of WMAs" got a basis of their own (section 4.4, "As
  built").

The owner asked two things:

1. **Why are so many places missing area maps?** Find outlines for as many places as possible, from the booklet
   PDFs, from Georgia DNR's ArcGIS maps (experience.arcgis.com), or both.
2. **US Army Corps of Engineers (USACE) lands are huntable too** (for example West Point Lake). Find their rules and
   their shapes, and add them to the map.

## 1. What is missing today (measured Dec 9, 2026 on the committed seeds)

There are three different gaps, and the first is the biggest.

| Gap                                             | Places | 2026 hunts | What the user sees                                                         |
| ----------------------------------------------- | -----: | ---------: | -------------------------------------------------------------------------- |
| **A. Booklet place with no public land at all** |     41 |        384 | No area page, no pin, no outline, no distance search                       |
| **B. Linked to the wrong land**                 |      6 |         73 | The area page and map of another place                                     |
| **C. A land with no outline of its own**        |     42 |          — | A pin only (13), its parent WMA's shape (27), or a cut national forest (2) |

Of the 148 lands we hold, 106 have an outline of their own. Counting gap A, about 106 of 189 places have a real
map: 56 %.

**A. No land** (`publicLandKey` null in `seed/hunts-2026.json`; 38–41 names in every hunt year):

- Federal: Banks Lake, Blackbeard Island, Eufaula, Harris Neck, Piedmont, Savannah and Wassaw NWRs; the three
  Okefenokee units; Cumberland Island NS; Fort Eisenhower; Fort Stewart & Hunter AAF; the Chattahoochee National
  Forest's unsplit listing (29 hunts); Hartwell / Russell / Thurmond (USACE); Lake Lanier's Buford Dam and Islands
  units.
- State parks: Balls Ferry, Don Carter, F.D. Roosevelt, Fort Yargo, Hard Labor Creek, Mistletoe, Panola Mountain,
  Red Top Mountain, Richard B. Russell, Standing Boy, Tugaloo.
- VPAs: Camp Thunder, Collins Road, Dupont Tract, London Farms, McEntire Road, Chattahoochee Fall Line WMA—VPA Tracts.
- Others: Chattahoochee Fall Line WMA—Almo, Ft. Perry, Hilliard (47 hunts), Otting Tract WMA, Upatoi Natural Area,
  Cordele Fish Hatchery, Evans County PFA, Indian Ford Farm Dove Fields.

**B. Wrong land** (the loose prefix match in `buildLocationIndex().find`, `services/locations.ts`):

| Booklet name                                                          | Linked to         | Hunts |
| --------------------------------------------------------------------- | ----------------- | ----: |
| Oconee National Forest (Outside of WMAS)                              | Oconee WMA        |    36 |
| Chattahoochee Fall Line WMA—Satellite Tracts                          | Chattahoochee WMA |    26 |
| Chattahoochee National Forest (Outside of WMAS) (East / West of I-75) | Chattahoochee WMA |     9 |
| Chattahoochee Bend State Park                                         | Chattahoochee WMA |     1 |
| Lake Seminole / W.F. George / … / Carters Lake (USACE)                | Lake Seminole WMA |     1 |

**C. No own outline** (`seed/land-shapes.geojson`): 13 with none (the seven VPAs, Perry Dove Field, Ceylon,
Cochrans Creek, Featherfield, Gaither, Little River WMAs); 27 showing their parent's outline as a guess (Clarks Hill
East/West, Sprewell Bluff East/West, Ohoopee Dunes North/South, Sandhills East/West, the Chattahoochee Fall Line,
Townsend, Bullard Creek, Altamaha, Oconee, Rum Creek, Redlands and West Point tracts, Tallulah Gorge, Walton, Rogers
dove fields); 2 national forest halves cut at I-75. The search map leaves the 27 guesses out entirely.

## 2. Why

1. **Lands come only from the owner's hand-made list.** `public_lands` is seeded once, from
   `data/ga-locations-2026.csv` (148 rows), and only when the table is empty (`seedPublicLandsIfEmpty`). A booklet
   place not in that file never becomes a land, so its hunts have `publicLandKey: null`. The file has almost no
   federal land, state parks or newer VPAs.
2. **The match is too loose.** `find` drops the last bracket, then tries a loose key, then a word prefix. "Oconee
   National Forest" starts with "Oconee", so it becomes Oconee WMA. The outline import already refuses prefix
   matches for this reason; the hunt link doesn't.
3. **The DNR outline layer is from 2018.** `GADNR_Managed_Lands` says "version dnr18b" and was last edited June 5, 2023. It has no WMA opened since (Ceylon, Cochrans Creek, Featherfield, Gaither, Little River), no VPAs, and no
   tracts or halves, which is why 27 lands borrow their parent's shape.
4. **PAD-US is only asked about lands we already hold.** It has every NWR, national forest, Corps lake and army post,
   but nothing asks for them because those places have no land row (reason 1).

The booklet PDF itself has **no area maps**; it is not a source of shapes. DNR's separate per-WMA map PDFs are
(section 4).

## 3. Sources checked

| Source                                                                                                                                                                                                                    | What it has                                                                                                                                                                                                                         | Edited       | Use                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------- |
| **DNR `WRD_WMA_Public` layer 14, Boundary** (services6.arcgis.com/9QlSLDqa0P1cHLhu; behind DNR's [Interactive Hunting Map](https://georgiawildlife.com/locations/hunting), Experience `bb61bc833d69436cbe9c6782111c91be`) | 222 polygons: `PropName`, `Tract_Name`, `Acres`, `WRD_managed` (GM, WCS, SP, FM, OTH), `Public_Map` (Yes/No). WMAs, VPAs, state parks, PFAs, hatcheries, and tracts                                                                 | Oct 1, 2026  | **New first source**                               |
| Same service, layer 16, Designated_Areas                                                                                                                                                                                  | ~470 polygons: `Name`, `Designation` (Archery Deer, No Hunting Zone, Out Area, Dog Training, Waterfowl Refuge, Marsh, Restricted Area…). Includes West Point's Dixie Creek and Glovers Creek areas and Rum Creek's Berry Creek area | Nov 24, 2026 | Sub-areas; later, no-hunting zones on the area map |
| Same service, layer 17, Dove_Fields                                                                                                                                                                                       | Dove field polygons by property                                                                                                                                                                                                     | —            | Dove fields (Perry, Rogers, Indian Ford)           |
| DNR `State_Parks_Boundary`                                                                                                                                                                                                | Park boundaries (`PropName`, `NR_Manager`)                                                                                                                                                                                          | Mar 31, 2025 | Fallback for parks                                 |
| DNR `GADNR_Managed_Lands` (current first source)                                                                                                                                                                          | 2018 lands, no tracts                                                                                                                                                                                                               | Jun 5, 2023  | Second, for anything layer 14 lacks                |
| USGS PAD-US 4.1 Fee (current second source)                                                                                                                                                                               | NWRs, national forests, NPS, DoD, and Corps "Recreation Area" fee land per lake (Allatoona 38,047 ac, West Point 22,863 ac, Thurmond 100,445 ac…)                                                                                   | 2024         | Federal lands                                      |
| USACE `usace_rez` (services7.arcgis.com/n1YM8pTrFmm7L4hs)                                                                                                                                                                 | Conservation pool of every Corps reservoir                                                                                                                                                                                          | Apr 2, 2024  | Cut the water out of Corps land                    |
| USACE `usace_recreation_areas`                                                                                                                                                                                            | Parks, campgrounds, day-use areas                                                                                                                                                                                                   | Jun 14, 2022 | Cut out no-hunting recreation areas                |
| **DNR per-WMA map PDFs** (georgiawildlife.com, e.g. `2021 Allatoona WMA Map Topo.pdf`)                                                                                                                                    | ArcGIS Pro exports with GeoPDF georeferencing (`/VP`, `/Measure`, `/GPTS` checked on the Allatoona map)                                                                                                                             | yearly-ish   | Last published fallback (section 4.3)              |
| Corps project hunting maps (recreation.gov permit pages, sam/sas.usace.army.mil)                                                                                                                                          | The designated hunting areas, as PDFs                                                                                                                                                                                               | yearly       | Staff trace or GeoPDF read (section 5)             |

`WRD_WMA_Public` carries no licence text, like the current layer. It is DNR's public hunting map, and we keep its
`Public_Map = No` rows out (Sparks Cut Off VPA, Mossy Creek State Park, Neyami, parts of Ceylon, Appling County Dove
Field VPA). See question 1.

## 4. Part 1: every booklet place gets a land and an outline

### 4.1 Links first (fixes gap B, part of A)

- `find` stops accepting a word prefix unless the prefix names a **land whose type matches** the booklet listing's
  `location_type` (a Federal Land listing never links to a WMA). Same rule as the outline import: profile aliases
  name the real cases instead ("Chattahoochee Fall Line WMA—Almo, Ft. Perry, Hilliard" → its three tracts' parent).
- The national forest's 2026 wording "(Outside of WMAS) (East of I-75)" is matched by dropping every trailing
  bracket that is a sub-area, not only the last, plus a profile alias for each half.
- A pure **relink** (`npm run relink-lands`) recomputes `publicLandKey` for every committed `hunts-YYYY.json` from its
  location names and our lands, and rewrites the seeds. No LLM and no PDFs, so it runs anywhere.
- Correction found while building it: start-up does **not** re-seed a changed hunt file (`seedMissingSeasons` only
  loads hunt years a database lacks). So start-up relinks the stored booklet rows once per `LAND_LINK_VERSION`
  (`syncHuntLandLinks`, like `HOG_RULE_VERSION`): only `origin='import'` rows, then the lands' animal lists, harvest
  links and the changed years' hog rows.
- As built (step 1): the prefix match is gone entirely rather than kept for same-type lands; a sub-area before a dash
  links to its land only when the types agree. The relink changed exactly the six wrong links of section 1 (2026:
  6 listings, 73 rows). "Chattahoochee Fall Line WMA—Almo, Ft. Perry, Hilliard" stays unlinked until step 2 adds
  its parent land. Four cross-type links are kept on purpose (renamed lands and a booklet label): Cochrans Creek
  VPA, Tallapoosa River WMA, Treat Mountain WMA, "Chattahoochee Fall Line WMA—Fort Perry Area".
- Tests: the six wrong links in section 1 as a fixture, plus "every listing of a public-land type in the four seeds
  resolves to a land of the same type, or to none".

### 4.2 Lands for every booklet place (fixes the rest of A)

- **`seed/public-lands.json` replaces the CSV as the list of lands** (name, type, counties, zones, access point,
  `source`: `owner` for the CSV's 148 rows, `dnr`, `pad-us`, `corps`, `staff`). Start-up **adds missing lands** by
  key every time (not only into an empty table), and never deletes or renames: staff edits win. The CSV stays as the
  owner's input to the generator; `import-locations` keeps working.
- `npm run import-lands` builds the file: every public-land booklet name (four hunt years) without a land gets one,
  named as the newest booklet spells it, with counties from the hunts or from the outline's overlap with
  `ga-counties.geojson`, zones from the zone maps, and type from the listing. It prints what it added and what it
  couldn't place.
- These lands are **not "New"** in the new-and-expanded plan: their hunts were in the booklet before. The relink
  runs over every hunt year at once, so the land's key appears in its first booklet year, and that plan's detection
  (first year a key appears) stays right.

### 4.3 Outlines from DNR's current layer (fixes most of C)

New source order in `buildLandOutlines`:

1. **DNR `WRD_WMA_Public` Boundary** (`dnr-wma`, label "Georgia DNR"). A land matches `PropName`, or `PropName` +
   `Tract_Name` for tracts ("TOWNSEND WMA" + "BUCK ISLAND" → Townsend WMA— Buck Island Tract; "SPREWELL BLUFF WMA" +
   "Sprewell Bluff East"). Several rows for one land are unioned. A WMA's own outline is the union of its rows.
   `Public_Map = No` rows are skipped.
2. **Designated_Areas and Dove_Fields** for sub-areas named there (West Point's Dixie Creek and Glovers Creek, Rum
   Creek's Berry Creek, the dove fields).
3. `GADNR_Managed_Lands` (2018) for whatever 1–2 lack.
4. PAD-US, as today, plus FWS and NPS for the federal lands of section 4.2 (section 4.4).
5. **DNR's map PDF**, read as a GeoPDF, for a land none of the above has (section 4.5).
6. Splits and parent guesses, as today, only if all of that fails.

What a dry run against the layer's 222 names says it fixes (names checked by hand, Dec 9):

- **All 13 lands without an outline** have a row: the 7 VPAs (Sparks Cut Off is `Public_Map = No`), Perry Dove Field,
  Ceylon, Cochrans Creek, Featherfield, Gaither, Little River.
- **About 20 of the 27 parent guesses** become own outlines: Clarks Hill East/West, Sprewell Bluff East/West, Ohoopee
  Dunes North/South, Sandhills East/West, the three Bullard Creek tracts, Chattahoochee Fall Line Almo / Fort Perry /
  Hilliard / Satellite / VPA Tracts, Townsend's tracts, Altamaha's Buffalo Swamp tract, Ocmulgee's Gum Swamp Creek,
  Rum Creek's Berry Creek, West Point's two areas, Tallulah Gorge WMA, Walton WMA.
- **Gap A places** the layer has: all 11 state parks (Standing Boy as "STANDING BOY CREEK WMA"), the 5 VPAs, Otting
  Tract, Upatoi Natural Area, Cordele Fish Hatchery, Evans County PFA, Rocky Mountain PFA.
- **Still missing** after the layer: Oconee WMA's Dan Denton Waterfowl Area and Rock Hawk Trails & Effigy, Redlands'
  Watsons Springs, Altamaha's Waterfowl Management Area, Rogers and Indian Ford dove fields (unless Dove_Fields has
  them), and Chattahoochee Fall Line's Blackjack Crossing. These go to steps 2, 5 and staff.

Sub-areas in brackets ("Rum Creek WMA (Youth Area)", "West Point WMA (Daniels Pond and Pond 1)") keep linking to the
land, as now. Drawing them is a later step (question 4).

**As built (step 2, Dec 9):** 172 of 173 lands have an outline: 164 their own from the hunting map, 1 from PAD-US
(Bond Swamp NWR), the forest's 2 halves, and 5 parent guesses (Altamaha's Waterfowl Management Area, Oconee's Dan
Denton and Rock Hawk, Redlands' Watsons Springs, and Blackjack Crossing, given the Almo tract by the profile). Sparks
Cut Off VPA has none (`Public_Map = No`). 262 designated areas on 78 lands. `parent` resolver matches are refused
like `prefix` ones (a tract name otherwise outlined its whole WMA), a land matched under a property and its single
tract keeps each polygon once, and `outlines.unions` outlines Chattahoochee Fall Line's "Almo, Ft. Perry, Hilliard".
`seed/public-lands.json` holds 173 lands (148 from the owner's file, its duplicate Ossabaw Island row counted once, and 25 added from DNR's map). The
2018 layer stays fetched as a fallback; Federal and Corps places stay unplaced for steps 3 and 4. The locations-file
points that lie outside their new outline (Gum Swamp Creek 11.4 mi, Altamaha's Buffalo Swamp tract 11.2 mi, Ohoopee
Dunes South 5.5 mi, and five under 2.1 mi) are for the owner to check; the outline wins for pins and distance.

The `import-land-shapes` command stays, with the new layer first. The admin data-sources framework gets a
**`land-outlines` source** (`ways: fetch, check`): the freshness probe reads layer 14's `dataLastEditDate` (the
same probe the turkey layer uses), "Check now" stages a load, and the preview lists lands gaining, changing (area
change over 5 %) or losing an outline. Staff shapes still win and nothing applies itself.

**As built (step 2b, Dec 15):** the `land-outlines` source (`services/data-sources/land-outlines.ts`) stores the
**built files** (outlines and designated areas together, `LandOutlinesLoadSchema`) as its input, not the raw layers,
so the seed rule works with the committed `land-shapes.geojson` and `land-areas.geojson`; the raw layers are
archived with the load. The input hash leaves out the sources' fetch times and versions (the hunting map's version
is the fetch date), so an unchanged map hashes the same. Start-up applies the files through `syncSeedLoads`
(`seedLandOutlines` and `seedLandAreas` are gone); a database already holding the committed files adopts them. The
check runs every 30 days and watches layers 14, 16 and 17, so a change to the designated areas or dove fields counts
too. The preview's rows are lands (Source, Source name, Outline, Shows, Area, Marked areas), with an area change
under 5 % read as unchanged; it warns about lands left without an outline, more than 10 outlines lost, and lands
where staff's shape or a hidden outline keeps the change from showing; no land outlined at all is an error. One load
writes two seed files, so a source may now name several (`seedFileLabels`; the seed route takes `?part=`).
`import-land-shapes` stages and applies a load the same way. Applying also works out the land ecoregions again
(they are read inside the outlines), so the acorn survey's region follows at once.

### 4.4 Federal lands

- **NWRs**: PAD-US Fee rows managed by FWS (already fetched). FWS's own "Approved Acquisition Boundaries" and
  "National Realty Tracts" are better where the refuge owns less than its boundary; the refuge's fee land is what
  is huntable. Okefenokee's three hunt units are not separate in either: they take the refuge outline as a `parent`
  guess until staff trace the units from the refuge hunt map.
- **Oconee National Forest (outside WMAs)**: PAD-US USFS rows **minus** the DNR WMAs inside it, the same for the
  Chattahoochee National Forest's two halves and its unsplit listing. Today the halves include the WMAs.
- **Cumberland Island NS** (NPS), **Fort Eisenhower**, **Fort Stewart & Hunter AAF** (DoD): PAD-US. The army posts
  only open training areas through iSportsman; the outline is the whole post with a note saying so.

**As built (step 4, `feat/federal-outlines`, Dec 15):** all 15 federal booklet places got a land and an outline.

- **Sources:** two more, between DNR's layers and PAD-US.
  - The Fish and Wildlife Service's National Realty Tracts (simplified; source `fws`). Only the refuge's own interest
    types count: owned, managed on another agency's land, and agreements. Easements and reserved rights are private
    land.
  - The Defense Department's MIRTA installations (source `dod`). PAD-US's Fee layer has no army post in Georgia.
  - PAD-US now also reads NPS land (Cumberland Island).
- **Refuges:** Eufaula NWR is not in PAD-US (Corps land the refuge manages). FWS has it, 11,042 acres, and the Walter
  F. George Corps land loses that part (3,535 → 2,218 acres). Bond Swamp NWR moved from PAD-US's 15,438 acres to
  the refuge's own 9,050.
- **Okefenokee:** the three hunt units take the refuge's outline as a `parent` guess (FWS draws no units). The
  search map leaves them out, as other guesses.
- **National forests:** a new basis, `outside`: the forest minus every other land's own outline
  (`outlines.outside`).
  - The Chattahoochee comes to 474,299 of its 751,615 acres; its I-75 halves are clipped from that shape (430,135 and
    44,164 acres, down from 688,459 and 64,871).
  - The Oconee comes to 42,020 of 116,196 acres.
- **Army posts and renames:**
  - The area page says only the training areas a post opens are huntable (iSportsman).
  - Fort Stewart and Hunter Army Airfield are two MIRTA sites joined by `outlines.aliases`.
  - "Fort Gordon" (2023) links to Fort Eisenhower (`landLinks.aliases`), so the land isn't flagged New for 2024.
- **Links:** `LAND_LINK_VERSION` 2026-12-15.2; 472 booklet rows over four hunt years moved from no land to these
  lands.
- **Feral hogs:** the owner's hog list gained the unsplit Chattahoochee forest land (both of its halves were on it).
- **Still unplaced:** the two combined Corps listings stay unlinked on purpose. Four DNR places no published map
  draws (Appling County Dove Field VPA, Charles B. Hensen VPA, Wayne State Farm VPA, Indian Ford Farm Dove Fields)
  went to [their own plan](../plans/2026-12-places-without-maps.md).

### 4.5 DNR's map PDFs (the "use the PDFs" part)

DNR publishes one map PDF per WMA, exported from ArcGIS Pro **with georeferencing**. That means the boundary's
vector path can be turned into longitude and latitude without tracing:

- `infra/pdf/geopdf.ts` reads the page's viewport `/VP` → `/Measure` (`GPTS` lat/lon, `LPTS` page fractions, the
  `PROJCS` WKT) and maps page points to WGS84 with `proj4` (already a devDependency).
- The boundary is the path drawn in the map's boundary style (a fixed stroke colour and width per map template,
  found from the legend once), read through the pdf.js operator list as `page-shapes.ts` already does for the deer
  zone map.
- Output goes into the same build as a source `dnr-map-pdf`, labelled "Georgia DNR (area map)", only for lands the
  layers lack. A shape that falls more than 1 km outside the land's counties is refused as a misread.
- The PDFs are on georgiawildlife.com (the sandbox reaches it), so this needs no local files. The importer
  downloads the PDF linked from each WMA's DNR page (`wma-info` already holds the page link).

Only worth building if the layers leave more than a handful of lands out (question 3).

## 5. Part 2: Corps of Engineers lands

### 5.1 What the rules are

Georgia's booklet lists the Corps lakes only as one-line entries pointing at each project (2026: two combined
listings, one hunt each, plus Lanier's two quota units). The real rules are the projects' own:

| Project                               | Permit                                                              | Rules in brief                                                                                                                                                                                                        |
| ------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **West Point Lake** (Mobile District) | $25 a season, by phone (706-645-2937), mailed with maps             | About 10,000 ac in Georgia and Alabama; state seasons; Corps weapon rules. West Point WMA (DNR's) is not covered                                                                                                      |
| **Allatoona Lake**                    | $25 a season, recreation.gov, about 500 a year, 11 designated areas | Only shaded map areas; **deer archery only**; shotgun #4 or smaller for small game and spring turkey; no firearms within 600 ft of developed areas; no night hunting, trapping or permanent stands. Not Allatoona WMA |
| **Walter F. George Lake**             | $20 a season, recreation.gov, about 500 a year, 8 designated areas  | No baiting; no dogs except waterfowl retrieval; no hunting within 300 ft of docks, roads, recreation areas; portable stands only                                                                                      |
| **Lake Seminole**                     | Some species need a permit                                          | Corps land and water open unless closed; Georgia tracts are Lake Seminole WMA                                                                                                                                         |
| **Carters Lake**, **G.W. Andrews**    | Varies; contact the project                                         | DNR's Carters Lake WMA covers much of Carters                                                                                                                                                                         |
| **Lake Lanier**                       | Quota, recreation.gov                                               | Archery deer only: Islands Unit (about 1,100 ac, nine zones) and Buford Dam Unit (611 ac), set dates                                                                                                                  |
| **Hartwell Lake** (Savannah District) | Free permit for Hartwell Dam Quarry                                 | Archery deer and turkey in named areas; small game outside those seasons; walk-in or boat-in                                                                                                                          |
| **Richard B. Russell Lake**           | —                                                                   | Corps land at least 300 ft from shore generally open; boundary painted orange                                                                                                                                         |
| **J. Strom Thurmond (Clarks Hill)**   | —                                                                   | See project; DNR's Clarks Hill WMA East/West are separate                                                                                                                                                             |

Sources: DNR's [federal area page](https://www.eregulations.com/georgia/hunting/federal-area-regulations) and
[special federal regulations](https://georgiawildlife.com/specialfederalregulations), and the recreation.gov permit
pages for [Allatoona](https://www.recreation.gov/permits/5161616) and
[W.F. George](https://www.recreation.gov/permits/5232323). These change each season, so the data carries an
`as_of` and a link, and the app says "check the project's rules" beside them.

### 5.2 How they become hunts

Like the feral hog rule: **hunts made by a rule**, not by staff typing each season.

- `seed/corps-lands.json` (profile-owned list, staff-editable later): per project, the land(s), the permit (cost,
  how to get it, link, quota), allowed animals and weapons per animal (Allatoona: Deer → Archery only; Turkey →
  Shotgun; small game → Shotgun), rules as short lines, contacts, `as_of`, and `follows` (Georgia's statewide or
  zone seasons for that county).
- Rebuild step (`rebuildCorpsHunts`, like `rebuildHogHunts`): for each project and hunt year, copy the matching
  county-zone/statewide seasons, filtered to the allowed weapons, as hunts with `origin` `corps-rule` and
  `HuntDto.corps_rule` (permit, `as_of`, link). They show "Corps permit needed" on cards and in Details, and are
  read-only in the admin hunt editor, as hog-rule hunts are. Lanier's two quota hunts stay the booklet's own rows.
- The booklet's two combined USACE listings link to **no** land (they name eight lakes); each lake's land page lists
  its rule-made hunts instead.
- A migration takes the next free number (0030 unless another plan lands first): `origin` gains `corps-rule`, and a
  small `corps_rules` table holds the applied file (or the file stays a seed read at rebuild, like hog rules; the
  build PR picks the one the hog rule used).

### 5.3 Shapes

One land per project in Georgia (Lanier keeps its two units). The outline is **derived**, `basis: corps-derived`:

1. PAD-US Fee land managed by USACE for the project ("West Point Recreation Area", already in the layer we fetch),
2. **minus** the reservoir's conservation pool (`usace_rez`), so the lake itself isn't hunting land,
3. **minus** DNR's WMAs on Corps land (West Point WMA, Allatoona WMA, Carters Lake WMA, Lake Seminole and W.F. George
   WMA tracts; they are their own lands with their own rules),
4. **minus** Corps recreation areas (`usace_recreation_areas`: parks, campgrounds, ramps, where hunting is closed).

The area page says what the shape is: "Corps land around the lake, worked out from federal maps. Only the project's
designated hunting areas are open: see its hunting map." with the project's link. For **Allatoona and W.F. George**,
whose permits cover designated areas only, staff upload the real areas (traced, or read with the GeoPDF reader of
section 4.5 if the Corps maps are GeoPDFs), and the staff shape wins as it does today. Those maps come with the
permit or from the project pages; recreation.gov's PDFs could not be fetched from the sandbox, so checking whether
they are GeoPDFs happens on the owner's workstation.

### 5.4 Search and map

- Corps lands are **Federal Land** on the public side; nothing new in the search filters.
- The zone and county of each project's land come from its outline (counties it overlaps), so rut, CWD, bear and
  turkey "nearby" figures work unchanged.
- DESIGN.md gains the Corps permit line and the derived-outline note.

### 5.5 As built (step 3, `feat/corps-lands`, Dec 15, 2026)

- **Lands and outlines** (first commit): ten Corps lands (`origin` `corps`, "<Lake> (USACE)") from PAD-US units named in
  the profile's `outlines.corps`; outline `basis` `corps`, built before the lands' own outlines are cut out:
  PAD-US units minus `usace_rez`, `usace_recreation_areas` and every other land's own outline, pieces under 10 acres
  dropped. Acres: Allatoona 19,037, G.W. Andrews 642, Hartwell 6,770, Thurmond 26,786, Seminole 4,870, Lanier 11,200,
  Russell 7,686, W.F. George 3,535, West Point 120 (DNR's West Point WMA covers the rest), Carters none (Carters Lake
  WMA covers it).
- **Rules**: `seed/corps-lands.json` is the `corps-lands` data source (a staff form), stored in `corps_projects`
  (migration `0035`, not `0030`: other plans landed first). Only what a project's published rules say: Allatoona
  (permit $25, deer archery only; hogs and coyotes archery during deer; turkey and small game shotgun only) and W.F.
  George (permit $20, deer with state weapons) from recreation.gov; Hartwell (deer and turkey archery in designated
  areas) and Russell (deer, turkey, squirrel, rabbit with state weapons) from DNR's federal pages; the other six have
  contacts and rules but no hunts (their rules don't name animals and weapons). The USACE district sites answered 403
  to automated requests.
- **Hunts**: `origin` `corps-rule`, made by `corpsRows` from the statewide-side seasons for the lake's counties.
  Changed from section 5.2 while building: where a lake spans deer zones (Allatoona reaches Cobb, in the Gray zone),
  **only days every zone is open count**, so no day shows open where part of the lake is closed; and an animal the
  booklet lists at the land that year gets no rule-made hunt (Lanier's quota deer). 20 hunts in 2026–27. The DTO is
  `HuntDto.corps` (`rule_made` marks the rule-made ones; booklet rows at a Corps lake get the permit line too) and
  `PublicLandDto.corps`. The id-keeping replace is shared with the hog rule (`replaceRuleHuntsTx`, now matched by
  animal too).
- **Web**: the permit line on cards and table rows, Details with the rules and links, the area page's Corps panel,
  "Corps rule" origin badge and filter (read-only), "Worked out" outline state, and the `CorpsForm`.
- **Left for later** (this plan stays open for them):
  - **Corps hunting areas**: Allatoona's 11 and W.F. George's 8 designated areas, and Hartwell's named areas, come
    with the permit or from the projects' maps. Staff upload them as shapes on each land (staff shape wins); this
    needs the maps from the owner's workstation (section 6).
  - **A freshness check for the Corps rules**: the projects' pages refused automated requests, so the daily check
    doesn't watch them; README asks staff to review the list each fall. Revisit if recreation.gov's permit pages
    can be read politely (`DNR_WEB_RPM`, conditional GET).

## 6. Where each step runs

| Step                                                     | Where                                                            | Why                                                    |
| -------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------ |
| `import-lands`, `import-land-shapes` with the new layers | Owner's workstation (cloud sessions here can't reach arcgis.com) | ArcGIS and PAD-US are web services                     |
| Relink                                                   | Anywhere                                                         | Reads only the committed seeds                         |
| DNR map PDFs (GeoPDF)                                    | Anywhere that reaches georgiawildlife.com                        | Downloaded by the importer                             |
| Corps hunting maps                                       | **Owner's workstation**                                          | Mailed with permits or on recreation.gov; staff upload |
| Booklet re-imports                                       | Not needed                                                       | The relink rewrites `publicLandKey` without extraction |

## 7. Admin

- Lands list: an Outline filter value for "Derived (Corps)" beside Published / Guessed / Staff / None, and a
  `source` column (owner, DNR, PAD-US, Corps, staff).
- Data sources: `land-outlines` (section 4.3) and, in the Corps PR, `corps-lands` (a form like the CWD list: edit a
  project's permit, weapons and rules; preview shows hunts gaining or losing).
- The lands added in section 4.2 can be renamed, merged or hidden by staff as any land.

## 8. Build steps (one PR each)

1. **`fix/hunt-land-links`**: stricter `find`, profile aliases, `relink-lands`, re-written seeds (fixes B; tests).
2. **`feat/dnr-boundary-outlines`**: `seed/public-lands.json` and `import-lands` (gap A lands from DNR's layer),
   `WRD_WMA_Public` as first outline source with tracts and designated areas (drawn on the area page with a legend),
   re-made `land-shapes.geojson`, new `land-areas.geojson`. Built: 165 of 173 lands with an outline of their own
   (from 106), see "As built" in section 4.3.
   2b. **`feat/land-outlines-source`**: the `land-outlines` data source of section 4.3 (fetch, the layer-14 freshness
   check, a preview of lands gaining, changing or losing an outline), split out of step 2 to keep it reviewable.
3. **`feat/corps-lands`**: the Corps lands, derived outlines, `corps-lands.json`, rule-made hunts, migration, Web
   permit line, admin form.
4. **`feat/federal-outlines`**: NWR, national forest (minus WMAs), NPS and army post lands and outlines.
5. Only if needed: **`feat/geopdf-outlines`** (section 4.5) for what is still missing.

Each PR updates `API/CLAUDE.md` ("Land outlines", "One public land"), `CLAUDE.md` and `DESIGN.md`, and the last
moves this plan to `docs/history/`.

## 9. Fit with the other plans

- **New and expanded public land**: lands added here are not new (section 4.2). Its detection should key on the
  first booklet year a land appears, which the relink keeps true; its acres re-extraction could use layer 14's
  `Acres` instead of the booklet header (worth checking in that build).
- **Admin data sources** (built): `land-outlines` and `corps-lands` are two more adapters; the checker gets the
  layer probe.
- **Feral hogs** (built): the Corps rule copies its pattern (`origin`, rebuild per hunt year, read-only rows). Hog
  hunts at Corps lands follow the hog rule only if the project allows hogs (Allatoona lists feral hog).
- **Booklet listing in hunt details**: unaffected; the Corps hunts show their rule lines instead of booklet text.
- **Raw source files in S3**: the new layers' raw GeoJSON goes in the archive bucket like the others.

## 10. Open questions for the owner

Answered Dec 9, 2026: (1) use `WRD_WMA_Public`, credited "Georgia DNR"; (2) links, DNR outlines, then Corps, then
federal; (3) the GeoPDF reader only if more than 5 lands still lack an outline after step 2; (4) yes, draw the
designated areas on the area page in this work (map layer and legend in step 2); (5) the derived Corps outline with
its note; (6) rule-made Corps hunts (`origin` `corps-rule`); (7) Georgia side only; (8) the whole post outline plus
an iSportsman note.

1. **Licence**: DNR's `WRD_WMA_Public` has no licence text (nor does the layer we use today). Use it as the public
   hunting map it is, credited "Georgia DNR", or ask DNR first?
2. **Order of work**: links fix (1) and DNR outlines (2) first, then Corps (4), then federal (3)? Or Corps first?
3. **GeoPDF reader**: build it only if step 2 leaves more than about 5 lands without an outline?
4. **Sub-areas and no-hunting zones**: draw Designated_Areas on the area page (archery-only blocks, out areas, no
   hunting zones, dog training areas)? It's useful but a new map layer and legend.
5. **Corps outlines**: is a derived "Corps land around the lake" outline good enough to show, with the note, until
   staff upload the designated areas? Or show only a pin until then?
6. **Corps hunts**: rule-made hunts from statewide seasons (section 5.2), or just a land page with the permit and
   rules and no hunts?
7. **Alabama side**: West Point and W.F. George straddle the line. Georgia only?
8. **Army posts**: list Fort Eisenhower and Fort Stewart with the whole post outline and an iSportsman note, or leave
   them as pins?
