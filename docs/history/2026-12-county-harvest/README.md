# Plan: harvest around an area (county bear harvest, and what else DNR publishes)

Status: **done** (Dec 5, 2026), as PR #40 (step 7, CWD notice, `feat/cwd-notice`), PR #41 (step 1, bear data,
`feat/bear-harvest-data`), PR #42 (step 2, bear API and Web, `feat/bear-harvest-web`), PR #43 (step 3, turkey data,
`feat/turkey-harvest-data`), PR #44 (step 4, turkey API and Web, `feat/turkey-harvest-web`), PR #45 (step 5, county
map layers, `feat/county-harvest-map`), PR #46 (step 9, WMA amenities, `feat/wma-amenities`) and PR #47 (step 8,
acorn survey, and step 6, docs and this move, `feat/acorn-survey`). Deer by county stays parked (section 3); the
filters in section 9, item 10, were not built.

> Historical record, kept for why harvest around an area works as it does. The current rules are in
> [DESIGN.md](../../../DESIGN.md) ("Results", "County map", "Area page"), the root [CLAUDE.md](../../../CLAUDE.md)
> ("CWD notice", "Bear and turkey harvest around an area", "Acorn survey", "Map") and
> [API/CLAUDE.md](../../../API/CLAUDE.md) ("County notices", "Harvest around an area", "DNR property info", "Acorn
> survey"). Each build step below has "As built" notes where the build differed from the plan.

Hunters asked: "Given the counties a public land lies in, what are my chances of getting a bear there? And is there
similar data for other animals?" This plan lists what Georgia DNR publishes by county (and, it turns out, by WMA), says
which sources are worth loading, and shows how they would look.

Mockups: [`mockups/HarvestNearbyPhone.html`](mockups/HarvestNearbyPhone.html) (screenshot:
[`mockups/HarvestNearbyPhone.png`](mockups/HarvestNearbyPhone.png)). Read the plan over the mockups where they differ.

Every rule in [DESIGN.md](../../../DESIGN.md#rules-a-design-must-keep) applies, rule 9 most of all: figures are DNR's,
labelled as such, never dressed up as a probability.

## 1. The short answer

- **Bear: yes, for north Georgia.** DNR's yearly _North Georgia Black Bear Harvest Summary_ (PDF) lists legal bear
  harvest **by county** (about 40 counties) and **by WMA**, 2009–2025. Central and south Georgia get only a zone total.
  Dividing a county's harvest by its area gives **bears taken per 100 square miles**, which ranks counties fairly
  (White, Lumpkin, Murray, Dawson and Gilmer lead). An area shows the level of each county it lies in.
- **It is not a chance of success.** DNR publishes no bear hunter counts by county, so there is no "harvest ÷ hunters"
  to compute. What we can honestly show is how many bears are taken around the area, relative to other counties. The UI
  says "Bears taken nearby", never "odds" or a percentage.
- **Deer and turkey: better than expected.** DNR's Game Check dashboards are backed by public ArcGIS layers (the same
  host our WMA harvest import already uses) with **harvest per square mile by county, every season since 2016, updated
  daily**, and also **per WMA**. Turkey has a **poults-per-hen** brood survey by region too.
- **Hog, small game, waterfowl, dove:** nothing usable by county or area (section 3). Two seasonal outlooks are worth a
  later look: the north Georgia **mast survey** (acorns by WMA route, good for bear) and the **dove field forecast**.

**Decided (Anthony, Dec 5):** build bear first (it's what was asked, and it fills the gap where our WMA check-in history
is thin: most bear on WMAs is taken on sign-in hunts with no check-in totals), then turkey (we have no turkey history at
all today). **Deer by county is parked**; its research stays in section 3 for later. Every average covers the **last
five seasons**. Whether a figure shows as a number or a level depends on how much it can be trusted (section 10).

## 2. Bear

### The source

Georgia DNR Wildlife Resources Division, [Harvest Summaries](https://georgiawildlife.com/harvest-summaries), "North
Georgia Bear Harvest Summaries": one PDF per year, 2009 to 2025
([2025](https://georgiawildlife.com/sites/default/files/wrd/pdf/harvest-summaries/bear/Harvest%20Summary%202025%20Graph.pdf),
[2024](https://georgiawildlife.com/sites/default/files/wrd/pdf/harvest-summaries/bear/2024%20N%20GA%20Harvest%20Summary.ed_.pdf),
[2023](https://georgiawildlife.com/sites/default/files/wrd/pdf/harvest-summaries/bear/2023%20N%20GA%20Harvest%20Summary.pdf),
older at `NorthGA_BearHarvestSummary_YYYY.pdf`). Each has:

- a **county table** for the Northern Bear Zone and its edges: legal female, legal male, illegal, total harvest,
  roadkill and total mortality;
- a **WMA table**: the same columns per WMA (Cohutta, Chestatee, Chattahoochee, Blue Ridge, Dawson Forest…);
- totals by sex, weapon and weight, and a 1979–present chart of North, Central, South and statewide harvest.

Bear harvest swings hard with the acorn crop (2024: 497 legal in the north, 2025: 326), so one season says little.
**Use a five-season average.**

Central (Bibb, Bleckley, Houston, Twiggs) and South (Okefenokee: Brantley, Camden, Charlton, Clinch, Echols, Lanier,
Lowndes, Ware) appear only as zone totals in that chart (2025: Central 7, South 157). DNR's population figures are
also by population, not county: about 3,000 bears in the north, about 300 in central Georgia and about 800 in the south
([Strategic Management Plan for Black Bears 2019–2028](https://gadnrle.org/sites/default/files/wrd/pdf/management/Bear%20Strategic%20Management%20Plan.pdf);
[bear info](https://georgiawildlife.com/bear-info), zones from the booklet as in `API/seed/bear-zones-2026.json`).

**Format:** PDF only. The text layer loses empty cells, so a row like `Bartow 1 3 1 5 1 6` can't be split into columns
mechanically; the totals row (`142 184 1 6 333 11 27 4 375` in 2025) checks a hand transcription. Bear isn't in the
Game Check ArcGIS layers (section 3). So the build transcribes the PDFs into a seed JSON by hand, five seasons to start,
one more each year (like the rut table). About 40 rows a year.

### What counts

- **Legal harvest** (female + male), not illegal kills or roadkill: hunters want what hunters took.
- **Per 100 square miles of county**, averaged over the latest five seasons with a summary. County areas come from
  `seed/ga-counties.geojson` (computed once at seed time).
- A county in the table with no row is 0; a county that isn't in the table at all (outside the north) is "no county
  figures", not 0.

Worked from the 2024 and 2025 PDFs (two seasons only, so illustrative; the build uses five):

| County    | Sq mi | 2024 | 2025 | Per 100 sq mi a year | Level    |
| --------- | ----- | ---- | ---- | -------------------- | -------- |
| White     | 242   | 59   | 39   | 20.2                 | High     |
| Lumpkin   | 286   | 51   | 49   | 17.5                 | High     |
| Murray    | 346   | 71   | 50   | 17.5                 | High     |
| Dawson    | 214   | 29   | 32   | 14.3                 | High     |
| Gilmer    | 433   | 76   | 29   | 12.1                 | High     |
| Rabun     | 376   | 42   | 22   | 8.5                  | Moderate |
| Towns     | 173   | 24   | 5    | 8.4                  | Moderate |
| Habersham | 279   | 26   | 19   | 8.1                  | Moderate |
| Pickens   | 232   | 22   | 14   | 7.7                  | Moderate |
| Union     | 329   | 33   | 15   | 7.3                  | Moderate |
| Fannin    | 391   | 31   | 26   | 7.3                  | Moderate |
| Stephens  | 184   | 9    | 4    | 3.5                  | Low      |
| Cherokee  | 434   | 10   | 10   | 2.3                  | Low      |
| Bartow    | 468   | 8    | 5    | 1.4                  | Low      |
| Gordon    | 358   | 5    | 4    | 1.3                  | Low      |
| Walker    | 447   | 6    | 5    | 1.2                  | Low      |
| Floyd     | 519   | 0    | 1    | 0.1                  | Rare     |
| Polk      | 313   | 0    | 0    | 0                    | Rare     |

2024 counts are "total harvest" as the PDF prints them; the build uses legal only, which moves a few counties by one or
two bears.

### Levels

Four levels, fixed thresholds on bears per 100 sq mi a year (five-season average), so a county's level doesn't move
because another county changed:

| Level    | Per 100 sq mi | Meaning on screen                       |
| -------- | ------------- | --------------------------------------- |
| High     | ≥ 10          | "Among the most bears taken in Georgia" |
| Moderate | 5 – 10        | "Bears taken regularly"                 |
| Low      | 1 – 5         | "A few bears taken most years"          |
| Rare     | < 1           | "Bears seldom taken"                    |

The thresholds live in one constant (`BEAR_LEVELS` in `API/src/domain/county-harvest.ts`). Re-check them against the
five-season figures when the seed is built; the aim is roughly a third of bear-zone counties at Low or Rare.

### Areas and their counties

Same pattern as the rut plan: **an area's figure is the set of its counties' figures, shown part by part, never
averaged**, because `public_land_counties` lists every county a land touches and we don't know how much of the land is
in each (that waits for boundary polygons, as in the rut plan's "Later").

Checked against the 2026 locations file: 40 places have bear hunts at a public land, 37 in the Northern Zone, Dixon
Memorial WMA and Lola Tract VPA in the Southern Zone, and none in the Central Zone. Examples:

| Area                     | Counties (level)                                | Shown as        |
| ------------------------ | ----------------------------------------------- | --------------- |
| Chestatee WMA            | Lumpkin (High), Union (Moderate), White (High)  | Moderate – High |
| Cohutta WMA              | Murray (High), Fannin (Moderate), Gilmer (High) | Moderate – High |
| Warwoman WMA             | Rabun (Moderate)                                | Moderate        |
| Allatoona WMA            | Bartow (Low), Cherokee (Low)                    | Low             |
| Crockford-Pigeon Mtn WMA | Walker (Low)                                    | Low             |
| J. L. Lester WMA         | Polk (Rare)                                     | Rare            |
| Dixon Memorial WMA       | Ware, Brantley (Southern Zone)                  | Zone total only |

The headline is the **range** of its counties' levels; the detail lists each county. For the Southern and Central
zones, the area shows the zone's five-season average instead of a level ("Southern Zone: about 147 bears taken a year,
2021–2025; DNR doesn't report this zone by county"; from the PDF's chart: 136, 173, 175, 95, 157).

### The WMA table is better where it exists

The same PDF reports bears **on the WMA itself** (Cohutta 50 in 2024 and 35 in 2025; Chestatee 22 and 25;
Chattahoochee 32 and 20). That is area-specific, which county figures are not. So for a WMA in the table, the area's
bear panel leads with "Bears taken on this WMA" (five seasons, as reported) and the county levels follow as context.
WMA names map to public lands with the existing `harvest.areaAliases` matching in the Georgia profile.

Our existing check-in history (`harvest_stats`, from the WMA hunt summaries) has bear counts only for the few
check-station hunts. Keep both; label each with its source.

### Where it shows (bear hunts only)

- **Hunt card and desktop table:** bear hunts at a public land get one line, "Bears taken nearby: Moderate – High",
  with a ⓘ that opens the detail (each county, its level and five-season average, the WMA figures when present, the
  source note). Desktop table: a **Bears nearby** column, shown only while Bear is in the Animal filter, sortable by the
  highest county level. Text plus colour, never colour alone (rule 7).
- **Area page, Harvest tab, Bear:** a "Bear harvest around this area" panel above the existing table: the WMA's own
  bear figures (when DNR lists it) and each county's bar of bears per 100 sq mi against the High / Moderate / Low
  marks.
- **Statewide county map:** a "Map shows" choice **Bear harvest by county** colouring the bear zone counties by level,
  with a legend and the same source note. That is where statewide bear hunts (zone hunts) get it.
- **No search filter in the first build.** Sorting the table is enough to find the high-bear areas; a "Bears nearby:
  High" filter can follow if asked.
- Never on deer or other hunts at the same land (the user's own rule).

## 3. What else DNR publishes, by species

All checked Dec 5, 2026. "By area" means figures tied to a WMA or other public land.

| Species                        | By county                                                     | By area                                                                 | Years            | Format                            | Hunter success?                      | Worth adding               |
| ------------------------------ | ------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------- | --------------------------------- | ------------------------------------ | -------------------------- |
| Bear                           | North GA counties (harvest, sex, roadkill)                    | North GA WMAs (harvest)                                                 | 2009–2025        | PDF, yearly                       | No                                   | **Yes**                    |
| Deer                           | All 159: harvest, bucks, does, per sq mi, compliance-adjusted | WMAs via Game Check (undercounts, below); check-in hunts already loaded | 2016–2026, daily | ArcGIS feature layer              | Only check-in hunts (already loaded) | **Parked** (decided Dec 5) |
| Turkey                         | All 159: gobblers, gobblers per sq mi                         | **WMAs: gobblers, gobblers per sq mi**                                  | 2016–2026        | ArcGIS feature layer              | No                                   | **Yes**                    |
| Turkey broods                  | 5 physiographic regions: hens, poults, poults per hen         | No                                                                      | 2019–2026        | ArcGIS feature layer              | —                                    | Yes, small                 |
| Feral hog                      | Agency removal ("hogs controlled"), mostly empty              | No                                                                      | Calendar yrs     | ArcGIS feature layer              | No                                   | No                         |
| Quail, woodcock                | No                                                            | WMA hunter reports (hours, coveys seen, birds)                          | Recent           | ArcGIS layer with personal fields | Per party                            | Later, with care           |
| Dove                           | No                                                            | Field planting forecast (Good/Fair/Poor per field)                      | Current yr       | Web page table                    | No                                   | Later                      |
| Waterfowl, small game          | No (USFWS harvest survey is statewide only)                   | No                                                                      | —                | —                                 | No                                   | No                         |
| Alligator                      | 9 alligator zones, harvest and success                        | No                                                                      | 2009–2024        | PDF, yearly                       | Per zone                             | No (few hunts)             |
| Mast (bear, deer, turkey food) | 3 north GA ecoregions                                         | 25 survey routes, mostly WMAs (Good/Fair/Poor)                          | Yearly           | PDF                               | —                                    | Later, bear                |

### Deer

[Deer Harvest Map dashboard](https://gadnrwrd.maps.arcgis.com/apps/dashboards/a8c09f55918b41e7af6e54abf1dc3a1c) is
backed by `services6.arcgis.com/9QlSLDqa0P1cHLhu/.../DeerHarvestReports/FeatureServer`, public and queryable:

- **Layer 0 `CountySummary`:** one row per county per season: `CountyName`, `SeasonYear` (the season's start year: the
  2026 rows hold harvests from Sep 12 to Dec 3, 2026), `AreaSqMi`, `DeerCount`, `BuckCount`, `DoeCount`,
  `DeerPerSqMile`, and `AdjustedBuck` / `AdjustedDoe` / `AdjustedTotal` (Game Check counts divided by DNR's
  compliance rates `MaleCompRate`, `FemaleCompRate`). Jones County 2025: 1,471 reported, 1,982 adjusted, 3.7 per sq mi.
- **Layer 1 `DeerHarvestBoundaries`:** per WMA (`PropName`, `Tract_Name`) per season, deer count, bucks, does, per sq
  mi.
- **Table 2 `DeerHarvest_Joined`:** one row per harvest record with date, county, **land type (Private Land / Public
  Land (WMA))**, weapon and sex. So the public-land share of a county's harvest can be computed.

Caveat found while checking: the WMA layer **undercounts quota hunts**. Cedar Creek WMA 2025 shows 93 deer in Game
Check, while the WMA hunt summaries we already load show 356 and 372 on its two either-sex firearms hunts alone. Deer
checked at a check station evidently aren't all in Game Check under the WMA. So for deer at a WMA, **our check-in
history stays the headline**; the county figure is context ("Deer taken per sq mi in Jasper County: 4.2, statewide
median 3.1"), and the WMA Game Check figure only helps where no check-in hunt exists (archery-only areas, VPAs, state
parks), labelled "reported through Game Check".

### Turkey

[Turkey Harvest Map dashboard](https://gadnrwrd.maps.arcgis.com/apps/dashboards/6b454d3ca57044848222998c06412b9b),
backed by `.../Turkey_Harvest_Update_Layers/FeatureServer`:

- **Layer 0** per county per spring: `Gobblers`, `TurkeyPerSqMi`, `GM_Region`, `Physio_Region` (2026 statewide total
  12,635; top counties per sq mi Polk 0.81, Floyd 0.72, Jasper 0.66).
- **Layer 1** per WMA per spring: `PropName`, `Gobblers`, `TurkeyPerSqMile` (169 rows in 2025; Berry College 23
  gobblers, Blue Ridge 19, Cohutta 18 but only 0.12 per sq mi on 145 sq mi).
- `Year` is the spring, which belongs to the hunt year that started the previous fall (spring 2026 = hunt year 2025).

We have **no turkey history at all today** (WMA hunt summaries are deer and bear), and turkey hunts are 201 WMA rows,
so this is the biggest gain after bear, and it's area-specific.

**Brood survey** (`Public_Turkey_Poult_Summary`): poults per hen for five physiographic regions (Ridge and Valley, Blue
Ridge, Piedmont, Upper Coastal Plain, Lower Coastal Plain; codes 1–5, matched to counties by the county layer's
`Physio_Region`). DNR uses it as the outlook for the spring two years on. A one-line "Brood survey 2024: 1.9 poults per
hen in the Piedmont (good)" on turkey hunts is cheap once the county layer is loaded.

### Others, and why not

- **Feral hog** (`Feral_Hog_Control_Summary_gdb`): hogs removed by DNR and county task forces, mostly null, not hunting.
  Hogs on WMAs are taken alongside other seasons. Nothing useful.
- **Quail** (`GA_DNR_Quail_Harvest_view`): WMA quail hunters' reports (hours, coveys seen, birds). Area-specific and
  interesting (coveys per hour), but the public layer also exposes hunters' names and phone numbers. If we ever use it,
  query only the aggregate fields, store only per-WMA totals, and ask DNR first. Parked.
- **Dove** ([dove page](https://georgiawildlife.com/hunting/dove)): a planting forecast per field, not harvest; DNR says
  it is "not a reflection of the number of birds". Could be a note on dove hunts each September. Parked.
- **Waterfowl and small game:** Georgia publishes nothing by county or WMA (the federal harvest survey is statewide).
- **Alligator:** results per alligator zone, but the booklet lists only seven alligator hunt rows. Not worth it.
- **Mast survey** ([2025 north Georgia acorn and hickory survey](https://gadnr.org/sites/default/files/wrd/pdf/hunting/Mast%20Survey%20Public%202025.pdf)):
  Good/Fair/Poor per route at 25 sites, mostly WMAs (Allatoona, Blue Ridge, Chattahoochee, Cohutta…). Bears and deer
  follow the acorns, so "2026 acorns on this WMA: white oak Good, red oak Fair" on north Georgia bear hunts is a strong
  follow-up to the bear build. Hand-transcribed once a year, like the bear PDF.

### More sources checked (Anthony asked, Dec 5)

A second pass over every DNR ArcGIS service (385 of them) and the federal and outside sources hunters use. None gives a
success rate by area; three are worth a place in the app.

| Source                                                                                                                                                                           | What it has                                                                                                        | Use                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CWD Management Area** ([georgiawildlife.com/CWD](https://georgiawildlife.com/CWD), updated Nov 13, 2026)                                                                       | Counties under chronic wasting disease rules: Atkinson, Lanier, Berrien, Lowndes, Coffee, Cook                     | **Worth adding, small.** A "CWD area: carcass and testing rules apply" note on deer hunts at lands in those counties, linking to DNR. A rule, not a success figure, so no "County-wide" label is needed, but the county list changes during a season: staff-editable. |
| **North Georgia mast survey** (section 3)                                                                                                                                        | Acorn and hickory ratings per WMA route                                                                            | **Worth adding** after bear (already step 7).                                                                                                                                                                                                                         |
| **`WMA_HuntingOpportunities`** (DNR ArcGIS)                                                                                                                                      | Per WMA: camping, ADA access, boat ramp, DNR's page URL, a hunting-opportunities summary per fiscal year           | **Worth adding to the area page** (amenities and the DNR link), not a harvest figure.                                                                                                                                                                                 |
| `Deer_Harvest_by_Locality_Totals` (DNR ArcGIS)                                                                                                                                   | One season per county: share of deer taken by in-county, out-of-county and out-of-state hunters (Jones: 28% local) | A hunting-pressure hint for deer. Parked with deer.                                                                                                                                                                                                                   |
| `DeerPermitHarvest` (DNR ArcGIS)                                                                                                                                                 | Crop-damage permit deer per county per year                                                                        | Private farmland only. No.                                                                                                                                                                                                                                            |
| Turkey Annual Population Report ([FY2023](https://georgiawildlife.com/sites/default/files/wrd/pdf/harvest-summaries/turkey/Turkey%20Annual%20Population%20Report%20-FY2023.pdf)) | Turkeys seen per hour (0.53) and gobblers heard per hour (0.37) from cooperator hunters                            | Statewide only, no public/private split. No.                                                                                                                                                                                                                          |
| Ruffed grouse survey routes and priority map (DNR ArcGIS)                                                                                                                        | Route points and priority habitat, no counts published                                                             | No.                                                                                                                                                                                                                                                                   |
| Urban wildlife conflict log (DNR ArcGIS)                                                                                                                                         | Nuisance calls by county and species, bears included                                                               | Measures bears near people, not where they're hunted. No.                                                                                                                                                                                                             |
| National wildlife refuges (e.g. [Piedmont NWR](https://www.fws.gov/sites/default/files/documents/2026-08/piedmont_hunt_2026-27-revised-aug-26.pdf))                              | Quotas (Piedmont: 1,250 deer permits, 300 spring turkey), no published results                                     | No results to show.                                                                                                                                                                                                                                                   |
| **eBird** (Cornell Lab), [API terms](https://www.birds.cornell.edu/home/ebird-api-terms-of-use/)                                                                                 | Recent sightings of ducks, geese, doves, woodcock at hotspots, many of them WMAs                                   | The only area-level signal for **waterfowl and dove**. Parked: the API is licensed for **non-commercial use only**, needs a key and an eBird credit. Revisit only if the site stays free and non-commercial.                                                          |
| Data with personal details: CWD test results (phone digits), depredation permits (names), quail survey (names, phones)                                                           | —                                                                                                                  | Never load.                                                                                                                                                                                                                                                           |

## 4. Data model (SQLite, Drizzle)

One migration (the next free number when it is built: `0013`–`0015` are taken), **create-only**, as the rut plan
requires: no change to existing tables, check the generated SQL for `__new_`. Every new table also gets the admin
plan's `load_id` column (FK to `data_loads`, no cascade), and name matching reads staff `place_aliases` on top of the
profile's `harvest.areaAliases` (see [Admin updates for every data source](../../plans/2026-12-admin-data-sources.md),
section 4).

```ts
/** A published harvest source (bear PDF, Game Check deer, Game Check turkey…). */
export const harvestSources = sqliteTable("harvest_sources", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(), // "ga-bear-pdf", "ga-gamecheck-deer", "ga-gamecheck-turkey"
  name: text("name").notNull(),
  url: text("url").notNull(),
  importedAt: text("imported_at").notNull(),
});

/** One county's harvest of one animal in one hunt year, as a source reports it. */
export const countyHarvest = sqliteTable(
  "county_harvest",
  {
    sourceId: integer("source_id")
      .notNull()
      .references(() => harvestSources.id, { onDelete: "cascade" }),
    countyId: integer("county_id")
      .notNull()
      .references(() => counties.id), // no cascade, as county_rut
    seasonStartYear: integer("season_start_year").notNull(),
    animal: text("animal").notNull(), // "Bear", "Deer", "Turkey"
    harvested: integer("harvested").notNull(),
    male: integer("male"),
    female: integer("female"),
    /** Compliance-adjusted total where the source gives one (deer). */
    adjusted: real("adjusted"),
    /** Harvested on public land, where the source splits it (deer records). */
    publicLand: integer("public_land"),
  },
  (t) => [
    primaryKey({
      columns: [t.sourceId, t.countyId, t.seasonStartYear, t.animal],
    }),
    index("county_harvest_county_idx").on(t.countyId),
  ],
);

/** One public land's harvest of one animal in one hunt year from a non-check-in source (bear PDF WMA table, Game Check). */
export const landHarvest = sqliteTable(
  "land_harvest",
  {
    sourceId: integer("source_id")
      .notNull()
      .references(() => harvestSources.id, { onDelete: "cascade" }),
    publicLandId: integer("public_land_id")
      .notNull()
      .references(() => publicLands.id, { onDelete: "cascade" }),
    seasonStartYear: integer("season_start_year").notNull(),
    animal: text("animal").notNull(),
    harvested: integer("harvested").notNull(),
    /** Square miles DNR used, for "per sq mi" (Game Check layers give it). */
    areaSqMi: real("area_sq_mi"),
    sourceName: text("source_name").notNull(), // the WMA as the source spells it
  },
  (t) => [
    primaryKey({
      columns: [t.sourceId, t.publicLandId, t.seasonStartYear, t.animal],
    }),
  ],
);
```

- **County area** is a column on nothing: computed from `seed/ga-counties.geojson` once at start-up (`countyAreas()`,
  cached), so all sources divide by the same number. Bear and turkey levels come from it.
- **Hunt year everywhere.** Bear PDF year and deer `SeasonYear` are the start year; turkey `Year` (spring) is start
  year + 1, converted on import.
- `land_harvest` cascades with its land, unlike `county_harvest`, because a deleted land's figures mean nothing.
- `harvest_stats` (check-in results) stays as is; this is a separate kind of figure with its own label.
- The lookup merge moves `county_harvest` rows like `county_rut` and `zone_map_counties`.

**Seeds.** `API/seed/bear-harvest-ga.json` (hand-transcribed, per year: counties and WMAs, with the totals row for the
check), and `API/seed/county-harvest-YYYY.json` per hunt year written by the importer (like `harvest-YYYY.json`), so a
fresh clone needs no network.

## 5. Import

Every source here also gets an admin way in (fetch, upload with preview, or form) with history and restore: see
[Admin updates for every data source](../../plans/2026-12-admin-data-sources.md). Its build steps go in the same PRs as steps
1, 3, 7, 8 and 9 below.

- **Bear:** the admin plan's grid form: the checker finds a new PDF, the grid is prefilled from its text, and staff
  check and apply it. The committed history is transcribed once and checked against the subtotal row in a unit test
  (`bear-harvest-ga.test.ts`: every year's county legal F+M equals the printed subtotals).
- **Turkey:** an ArcGIS adapter in the admin plan's framework queries the turkey services (county layer, WMA layer,
  brood survey), at the same slow rate as `import-harvest` (`HARVEST_STATS_RPM`). WMA names go through `place_aliases`
  and `harvest.areaAliases`; unmatched names show in the preview, where staff pick an alias. Staff fetch, preview and
  apply it on the Data sources page (permission `data`); a CLI wrapper uses the same adapter and writes the seed file. If deer is picked up later, the same command adds the deer county layer and the
  per-record table grouped by county and `HarvestLandType` (`groupByFieldsForStatistics`, ~300 rows); the `adjusted`
  and `public_land` columns are there for it and stay null until then.
- The current season is partial (Game Check updates daily); averages use **completed seasons only**, and a running
  season shows as "so far" if shown at all.

## 6. API

All additive.

- `HuntDto.nearby_harvest` (bear hunts at a public land, then turkey hunts; null otherwise):
  `{ animal, level_range: [low, high] | null, counties: [{ name, per_100_sq_mi, level, seasons }], land: { harvested_avg, seasons, source } | null, zone_note: string | null }`.
  Computed per land per animal once per request (a few dozen lands), from a small in-memory cache rebuilt after
  imports.
- `GET /api/public-lands/:id/nearby-harvest?animal=Bear`: the area page panel (per county per season, the WMA rows).
- `GET /api/county-harvest?animal=Bear&season=`: per-county figures and levels for the Statewide map layer (ETag).
- Sort key `nearby_harvest` (highest county level, then the land's own average) on the search, for the table column.
- No new filter in the first build.
- Document "nearby harvest" in API/CLAUDE.md beside the harvest history rules, including "never a success rate".

## 7. Web, and what it looks like

See the mockup. Wording rules, all following rule 9:

- Always name the source and the unit: "Bears taken per 100 sq mi, Lumpkin County, 2021–2025 average (DNR North Georgia
  bear harvest summaries)".
- County figures always say **"nearby"** or **"in the county"**, never "at this area".
- **Every figure that isn't counted on the land itself carries an info label** (decided by Anthony, Dec 5): county
  levels and numbers, zone totals, and the brood survey. Wherever one shows (card, table cell, detail, area page, map
  popup), a small **"ⓘ County-wide"** label (or **"ⓘ Zone-wide"**, **"ⓘ Region-wide"**) sits beside it, a tooltip on
  desktop and a tap on phones, with this text:

  > Counted across the whole county, private land included, not on this public land. In some counties most of the
  > harvest is on private land, and the public land may see much less. This area lies in these counties; how much of
  > it is in each isn't known.

  The label is visible text, not only an icon, so it reads without opening it (rule 7). Figures counted on the land
  itself (DNR's WMA table for bear, Game Check WMA rows for turkey) say **"on this WMA"** and have no such label.

- Where a source gives the public share, the detail says it: DNR's 2024 north Georgia bear summary put **33.7% of the
  bear harvest on WMAs**, so the detail adds "In north Georgia about a third of bears are taken on WMAs (2024)". The
  plan's parked deer data has the split per county (`HarvestLandType`) if deer is picked up.
- Levels are words with a coloured dot, never a percentage or "odds".

Screens:

1. **Card line (bear hunt):** under the existing history line: `Bears taken nearby: Moderate – High ⓘ`. On a WMA in
   the bear table: `Bears taken on this WMA: 30 a year (2021–25) ⓘ`, with the county line in the detail.
2. **Detail sheet (ⓘ, phone bottom sheet / desktop popover):** each county with level dot, bears per 100 sq mi and a
   five-season sparkline; the WMA's own row when present; the source note and a link to the DNR PDF.
3. **Area page, Harvest tab, Bear:** "Bear harvest around this area" panel above the check-in table.
4. **Statewide map:** "Map shows: Bear harvest by county".
5. **Turkey card line (step 3):** on a WMA with enough reports, a number: `Gobblers reported on this WMA: about 19 a
spring ⓘ`. With fewer than five a spring: `A few gobblers reported on this WMA ⓘ`, then the county level. With no
   WMA figures: `Gobblers taken nearby: Moderate ⓘ`, from its counties. Turkey hunts only.
6. **Turkey detail and Harvest tab:** the WMA's gobblers per spring (five springs), per sq mi only where the rules in
   section 10 allow it, each county's gobblers per sq mi and level, and the brood survey line ("Brood survey 2026, Blue
   Ridge: 1.7 poults per hen"). The Harvest tab's animal control gains **Turkey**.
7. **Deer:** nothing new (parked).

## 8. Also planned: CWD notice, acorn survey, WMA amenities

Added at Anthony's request (Dec 5) from the second pass over sources (section 3). None is a harvest figure, so the
"County-wide" label doesn't apply; each names its source. Each is its own PR with its own create-only migration (next
free number), checked for `__new_` like the rest.

### 8.1 CWD Management Area notice (deer hunts)

DNR's [CWD page](https://georgiawildlife.com/CWD) lists the counties of the **CWD Management Area** (CMA): the county of
each positive deer and every county touching a 5-mile radius around it. As of Nov 13, 2026: **Atkinson, Lanier, Berrien,
Lowndes, Coffee, Cook**. Coffee and Cook were added during this season, so the list must be editable without a release.

- **Data:** `county_notices` (`id`, `kind` = `cwd`, `county_id` → `counties`, no cascade; `since` date; `source_url`),
  seeded from `API/seed/county-notices.json`. Staff edit it through the admin plan's CWD form (Data sources page,
  permission `data`, with load history and restore); the checker hashes DNR's CWD page and stages a suggested list
  when it changes. `kind` leaves room for other county-wide rules later.
- **API:** `HuntDto.notices: [{ kind, counties }]` for **deer** hunts whose land (or zone) has a county in the CMA;
  `PublicLandDto.notices` the same; `GET /api/county-notices` for the map.
- **Web:**
  - Card and table: a warning badge **"CWD area"** with text, beside the location. Tap or hover: "Part of this area is in
    Georgia's Chronic Wasting Disease Management Area (Lowndes County). Carcass transport and testing rules apply.
    DNR's CWD rules ↗".
  - Area page: the same as a banner above the Seasons tab, deer only.
  - Statewide side: a deer zone hunt whose zone includes a CMA county gets the badge ("Part of this zone…"); the county
    map gets a hatched **CWD Management Area** overlay with a legend entry.
  - The badge is a rule notice, not an estimate: no ⓘ County-wide label, and it is never hidden by "Show hunts".
- **Lands affected today** (2026 locations file): the build lists them in a unit test, so a county change shows up as
  a diff.
- **As built** (step 7, migration `0017_county_notices`):
  - DNR's page (checked Dec 5) dates only the Nov 13 addition of Coffee and Cook, so `since` is nullable; the seed
    also keeps the page's `as_of` date.
  - Start-up **replaces a kind's counties whenever they differ from the seed file**: until the admin form exists, a
    release is how the list changes. The CWD form and page check stay in the admin plan (step 5 there).
  - **Statewide** deer hunts carry the badge too ("This hunt includes Georgia's CWD Management Area (…)"): they cover
    every county. Zone hunts take their zone's counties from that hunt year's zone maps; county-list hunts their own.
  - The badge sits before the location-type badge on cards and under the type line in the table, not as a card data
    line, so it doesn't take one of the two lines.
  - The area page banner is under the summary, on every tab, when the land has deer hunts in the hunt year shown.
  - On the county map, a **dashed outline** instead of a hatch: the rut layer already hatches low-sample counties,
    and an outline reads over every fill. Shown on every layer but bear zones.
  - Lands in the CMA in the 2026 locations file: Grand Bay WMA (Lanier, Lowndes), Lola Tract VPA (Lowndes), Paradise
    PFA (Berrien), Sparks Cut Off VPA (Cook).

### 8.2 North Georgia acorn survey (bear hunts, area page)

DNR rates acorns and hickory nuts **Good / Fair / Poor** on 25 north Georgia routes each September, most of them on a
WMA, plus three ecoregions and a north Georgia total
([2025](https://gadnr.org/sites/default/files/wrd/pdf/hunting/Mast%20Survey%20Public%202025.pdf),
[2024](https://gadnrle.org/sites/default/files/wrd/pdf/hunting/Mast%20Summary%20Public.pdf)). Columns: white oak, red
oak, chestnut oak, total oak, hickory. The PDF gives no method or thresholds, so the app shows the ratings as DNR words
them and nothing more.

Bears feed on acorns in the fall, and the bear harvest moves with the crop: north Georgia hunters took 497 bears in 2024
(total oak Fair) and 326 in 2025 (Good). The app shows both numbers side by side and leaves the reading to the hunter;
it doesn't claim a rule.

- **Routes to lands:** a hand-kept table. Most route names are WMAs (Allatoona, Berry College, Blue Ridge, Chattahoochee,
  Coopers Creek, Coosawattee, Crockford/Pigeon Mountain, Dawson Forest, Johns Mountain, Lake Russell, Rich Mountain,
  Sheffield, Swallow Creek, Warwoman, Wilson Shoals); some WMAs have two routes (Chestatee: Dicks Creek and Neels Gap;
  Cohutta: Watson Gap and West Cowpen; Lake Burton: Highway and Wildcat; Coleman River: Road and Patterson Gap). **To
  confirm before the build:** Burnt Mountain and Blue Ridge Lake (which WMA, if any). A land with no route shows its
  ecoregion, labelled "ⓘ Region-wide".
- **Data:** `mast_surveys` (`season_start_year`, `route`, `ecoregion`, five ratings, `source_url`) and
  `mast_route_lands` (`route`, `public_land_id` cascade). Seeded from `API/seed/mast-ga.json`, transcribed by hand each
  September (2024 and 2025 to start). One row per route a year.
- **Web:**
  - Bear hunt card: `Acorns this fall: Good (DNR survey, Sep 2025) ⓘ` from the land's route(s), total oak; two routes
    show both ("Good · Fair"). Only in the hunt year the survey belongs to.
  - Area page, Seasons tab, for north Georgia lands with a route: an **Acorns this fall** row with all five ratings per
    route and last year's for comparison. Shown for every animal there (deer and turkey use acorns too), since it's a
    plain DNR survey result.
  - Words plus a colour, never colour alone.

### 8.3 WMA amenities and DNR's page (area page)

DNR's `WMA_HuntingOpportunities` layer (same ArcGIS host) has, per property: **Camping** (Y/N), **ADA** accessible,
**Boat ramp**, DNR's property page (`ShowcaseUR`), nearby lodging (`Accomodations`), property type (WMA, VPA, PFA,
leased), and a `Crosswalk` name that matches the booklet's spelling (Cedar Creek WMA, Cedar Grove VPA).

- **Data:** `public_land_dnr_info` (`public_land_id` PK, cascade; `camping`, `ada`, `boat_ramp` booleans; `dnr_url`,
  `lodging_url`, `fetched_at`, `load_id`). Filled by the admin plan's fetch adapter for this layer (matching on
  `Crosswalk`, then aliases; unmatched names show in the preview), with `API/seed/wma-info.json` written on apply.
  The checker notices when the layer changes.
- **API:** `PublicLandDto.dnr_info` (null when unmatched).
- **Web:** area page summary, under the counties: chips **Camping**, **ADA access**, **Boat ramp** (only the ones that
  are Y), then **DNR page ↗** and **Nearby lodging ↗** beside Directions. Nothing on cards in the first build; a "Has
  camping" filter can follow.
- The layer's free-text `HuntOppFY` season summaries are **not** loaded: the booklet is our source for seasons.

## 9. Build order (one PR each)

1. **Bear data:** transcribe the 2021–2025 north Georgia bear PDFs (counties and WMAs) into
   `API/seed/bear-harvest-ga.json` with the sum test; migration `NNNN_area_harvest` (next free number); `domain/county-harvest.ts`
   (`BEAR_LEVELS`, levels, county areas, area range; unit tests on Chestatee, Allatoona, Dixon Memorial); seed loading;
   lookup merge.

   **As built** (`feat/bear-harvest-data`, migration `0018_bear_harvest`):
   - DNR never published 2021 or 2022 summaries (both URLs 404). The seed has 2019, 2020, 2023, 2024 and 2025.
   - The 2019 county table leaves out bears taken on WMAs (`county_table: "outside-wmas"`), so 2019 isn't stored as
     county totals. County averages use the four seasons with full tables (2020, 2023–2025) until a fifth arrives.
     The WMA table covers all five seasons.
   - Zone totals for 2019–2025 come from the 2025 PDF's chart (Southern Zone 2021–2025: 136, 173, 175, 95, 157).
   - Tables: `harvest_sources` (the parsed seed kept as JSON, so start-up reloads only on change), `county_harvest`,
     `land_harvest`, `region_harvest`. The `animal` column is ready for turkey.
   - WMA names: 31 of 33 match a public land, "Rich Mt" through a new `harvest.areaAliases` entry. Pine Log and
     Otting Tract have no public land in the 2026 locations data and are skipped (logged at start-up).
   - Levels with the committed data: Chestatee Moderate – High, Warwoman Moderate, Allatoona Low, J. L. Lester Rare,
     Dixon Memorial zone total only, as the table above. **Cohutta reads Low – High**, not Moderate – High: Fannin
     averages 4.97 bears per 100 sq mi over the four seasons, just under Moderate.

2. **Bear API and Web:** `nearby_harvest` on bear hunts, area endpoint, card line, detail sheet, table column, area page
   panel. Unit and e2e tests (bear hunt shows it; deer hunt at the same WMA doesn't).

   **As built** (`feat/bear-harvest-web`, migration `0019_county_areas`):
   - County areas are a table (`county_areas`), filled at start-up from the outlines, not an in-memory cache: the
     search's sort runs in the store, which has no seed folder.
   - No separate area endpoint: `PublicLandDto.nearbyHarvest` carries the same `NearbyHarvest` as `HuntDto.nearby_harvest`
     (`level_range`, `counties`, `land`, `zone` as `{ region, per_year, seasons }` rather than a note string, `source`).
     The Web words the zone line.
   - No sparkline in the detail: each county lists its seasons as numbers ("2025: 49 · 2024: 50 …").
   - The WMA's own figure has no "County-wide" label; its detail button reads "ⓘ More".
   - The share of bears taken on WMAs (section 7) isn't shown yet: the API doesn't send the subtotals.
   - The map popup has no bear line; the Statewide bear layer is step 5.

3. **Turkey data:** ArcGIS importer for the turkey county and WMA layers and the brood survey (deer left out),
   `TURKEY_LEVELS` and the WMA confidence rules (section 10) with unit tests, seed files for the last five springs plus
   one each year.
   **As built** (`feat/turkey-harvest-data`, migration `0020_turkey_harvest`):
   - `npm run import-turkey -- --spring=YYYY` reads the county layer, the WMA layer and that summer's brood survey
     (three requests a spring, at `HARVEST_STATS_RPM`) and writes one seed file per spring
     (`seed/turkey-spring-YYYY.json`), springs 2022–2026 to start (hunt years 2021–2025). It runs from the CLI; the
     admin Data sources page is the admin plan's.
   - The check-in importer's polite request loop moved to a shared `ArcgisClient`.
   - Rows go in `county_harvest` and `land_harvest` (animal `Turkey`, the WMA's area from DNR), the brood survey in
     `turkey_broods`, counties' physiographic regions in `county_regions` (codes 1–5: Ridge and Valley, Blue Ridge,
     Piedmont, Upper Coastal Plain, Lower Coastal Plain, checked against Walker, Rabun, Jones and Ware).
   - Game Check WMA names: aliases added for B. F. Grant, Di-Lane and J. L. Lester. Clarks Hill and Ohoopee Dunes are
     two lands each in our data, so they stay unmatched with the state parks and VPAs that have no public land.
   - `TURKEY_LEVELS` and `turkeyWmaFigure` (the decision 10 rules) are in `domain/county-harvest.ts` with unit tests
     (Berry College, Cohutta, Broad River). Over springs 2022–2026 the provisional thresholds put 25 counties at High,
     56 Moderate, 57 Low and 21 Rare (a snapshot test shows the spread when a spring is added).
4. **Turkey API and Web:** `nearby_harvest` on turkey hunts, card line, detail, Harvest tab Turkey choice.
   **As built** (`feat/turkey-harvest-web`, no migration):
   - `HuntDto.nearby_harvest` is a union told apart by `animal` (`NearbyBearHarvest` | `NearbyTurkeyHarvest`);
     `PublicLandDto.nearbyHarvest` became `{ bear, turkey }`. Turkey figures carry springs (calendar years), not hunt
     years, so the Web never converts.
   - Card line as section 7 (feather icon): "Gobblers reported on this WMA: about 22 a spring (springs 2022–26)" at
     Cohutta; "A few gobblers reported on this WMA; nearby: ● Low – Moderate" below five a spring; else "Gobblers taken
     nearby: ● Level". Cohutta shows why the WMA figure leads: 0.15 gobblers per sq mi on the WMA, 0.37–0.39 in its
     three counties (all High).
   - The brood survey sits in the detail and the Harvest tab under a "Region-wide" label: the region's latest summer
     and its five-year average ("Blue Ridge, 2026: 1.7 poults per hen (5-year average 1.6)"), with DNR's reading (an
     outlook for two springs later). No "good"/"poor" word: DNR publishes no thresholds.
   - The table column is named after the animals picked: "Bears nearby", "Gobblers nearby", or "Harvest nearby" with
     both; the sort ranks bear and turkey by the same level-then-count value.
   - The Harvest tab's Turkey choice shows only the panel: DNR publishes no turkey check-ins.
5. **Statewide map layers:** bear by county, then turkey per sq mi.
   **As built** (`feat/county-harvest-map`, no migration):
   - `GET /api/county-harvest?animal=Bear|Turkey` without `season`: the layers show the same five-season averages and
     levels as the hunts' details, so a year picker would only confuse. Each county carries its years for the popup.
   - "Map shows" gains **Bears taken by county** and **Gobblers by county**, after Peak rut week. Levels use the bear
     and turkey lines' dots; bear's other counties are grey, "Reported only as zone totals". With the committed data:
     bear 5 High, 5 Moderate, 5 Low, 26 Rare of 41 counties; turkey 25 / 56 / 57 / 21 of 159.
   - No CWD outline and no fading on these layers; the popup has no "Show these hunts" (county figures aren't hunts).
6. **Docs:** DESIGN.md (results, area page, county map, rule 9 extended to "nearby" figures), CLAUDE.md files, move
   this plan to `docs/history/`.
   **As built:** each step's PR kept the docs current; `feat/acorn-survey` moved this plan to `docs/history/`.
7. **CWD notice** (section 8.1). Independent of the steps above and small; worth doing first while deer season is
   open.
8. **Acorn survey** (section 8.2), after the bear steps.
   **As built** (`feat/acorn-survey`, migration `0022_acorn_survey`):
   - Only DNR's 2026 survey is loaded (PDF dated 09/08/26, linked from georgiawildlife.com/bear-info). The 2024 and
     2025 PDFs linked above are gone (404), and DNR's page keeps only the latest. A Georgia-wide history exists only
     on a third-party site (bield.app) whose ratings are "Estimated from regional patterns", with inconsistent source
     credits and all rights reserved, so it isn't used. `seed/mast-ga.json` takes one survey per year from now on.
   - Owner's decision (Dec 5): Burnt Mountain and Blue Ridge Lake are **regions** that may hold WMAs, not WMAs. They
     link automatically, as **nearby routes**, to the WMAs whose areas overlap. Without region boundaries, overlap means
     sharing a county (the route table's `counties`: Blue Ridge Lake → Fannin, Burnt Mountain → Pickens). Blue Ridge
     Lake reaches Blue Ridge, Cohutta, Coopers Creek and Rich Mountain WMAs. No WMA in our data lists Pickens, so
     Burnt Mountain shows on none yet.
   - Lake Burton and Coleman River WMAs (four routes) have no public land in the locations data, so they show nowhere.
     Johns Mountain matches "John's Mountain WMA".
   - No ecoregion fallback for lands without a route: placing a land in an ecoregion needs the EPA level III polygons
     (DNR's map is a PDF). The ecoregions and the north Georgia total show as **Region-wide** rows in the area panel
     instead.
     **Later built** (`feat/acorn-ecoregions`, migration `0023_land_ecoregions`): DNR's ecoregion map is EPA's own
     (Griffith, Omernik et al., 2001), and EPA publishes the boundaries as public-domain GIS data, so neither tracing
     the PDF nor the LLM was needed. `seed/ga-ecoregions.geojson` (EPA Level IV, converted once by
     `scripts/ecoregions-to-geojson.mjs`) places each land at start-up. Owner's choices (Dec 5): the Piedmont counts as
     DNR's Upper Piedmont only in Level IV 45a (Southern Inner Piedmont), and 68 (Lookout and Pigeon Mountain) takes
     the Ridge and Valley rating. Some points in the locations data are in the wrong county (Swallow Creek and Rich
     Mountain sit near Rome), and 30 lands have none, so a point outside the land's own counties is ignored and the
     counties' ecoregion is used when they all agree. On the dev data that places 30 lands in a surveyed ecoregion
     (Blue Ridge 11, Ridge and Valley 10, Upper Piedmont 9). Allatoona WMA's point is in EPA's Blue Ridge (66g), so
     its panel marks Blue Ridge as its region; its own route still leads.
   - Storage is two tables, not one: `mast_ratings` (routes, ecoregions and the total, per hunt year) and
     `mast_route_lands` (`own` | `nearby`), with the seed's stored copy in `harvest_sources` like the bear source.
   - The card line uses total oak, the land's own routes first ("Poor · Good" for Cohutta's two routes). It comes after
     the bear line, so on most bear cards it sits in Details. The area panel puts Total oak first, so it stays on screen
     on phones.
   - The wording names no rule ("Bears, deer and turkeys feed on acorns in the fall"). Last year's ratings show only
     once there are two surveys.
9. **WMA amenities** (section 8.3), any time.
   **As built** (`feat/wma-amenities`, migration `0021_public_land_dnr_info`):
   - The admin framework isn't built, so the data comes like the turkey springs: `npm run import-wma-info` (one
     polite request through `ArcgisClient`) writes `API/seed/wma-info.json`, and start-up reloads the file whenever it
     differs from the stored copy (`seedWmaInfo`). No `load_id` or `fetched_at` column: the stored seed copy in
     `harvest_sources` carries the fetch time. The admin plan's adapter can call the same `importWmaInfo` later.
   - Matching: `Crosswalk` first, then DNR's name, through `matchWmaNames` (the same resolver and aliases as the
     bear and turkey tables; one alias added, "Doerun Pitcher Plant Bog WMA"). 149 of DNR's 181 property rows match 143
     public lands; the other 32 are state parks, VPAs and a hatchery with no public land in the locations data (the CLI
     lists them). Several rows on one land add up their flags and keep the first row's links.
   - The DTO field is `PublicLandDto.dnrInfo` (camelCase, like `nearbyHarvest`), with `source_names`.
   - Area page: "Georgia DNR lists:" with outline chips (icon + word, sentence case) and the two links, one row under
     the season count, above Directions; nothing when DNR doesn't list the area. Links are http(s) only (the schema
     refuses others; georgiawildlife.com links become https).
10. Later, if wanted: a "Bears nearby" filter; a "Has camping" filter; deer by county (parked, section 3).

## 10. Decisions (Anthony, Dec 5)

- **Average over the last five seasons** with figures (bear: 2021–2025 fall seasons; turkey: the last five completed
  springs). A season still running is never in an average.
- **Turkey after bear; deer by county parked.** The deer research (section 3) stays for later.
- **Number or level: decided by how much the figure can be trusted** (Anthony left it to the plan). The rule: a
  figure counted **on the area itself, with enough of it to be steady**, shows as a number; a **county** figure, or a
  small count, shows as a level or a plain phrase. The numbers are always in the detail.

| Figure                                   | How sure                                                                                                        | On the card                                    | In the detail                       |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ----------------------------------- |
| Bear, on the WMA (DNR's WMA table)       | Counted on the WMA, but swings with acorns (Cohutta 50 then 35). Five-season average is steady enough           | **Number**, "about 24 a year"                  | Each season                         |
| Bear, by county                          | Whole county, not the area; we don't know how much of the land is in each county; 0–76 a year, swings with mast | **Level** (High … Rare), range across counties | Per 100 sq mi per county, seasons   |
| Turkey, on the WMA, ≥ 5 a spring average | Counted on the WMA through Game Check (hunter-reported land type)                                               | **Number**, "about 19 a spring"                | Each spring; per sq mi (rule below) |
| Turkey, on the WMA, < 5 a spring         | 1–4 birds; one hunter more or less changes it by half                                                           | "A few gobblers reported", then county level   | Each spring                         |
| Turkey, WMA with no rows                 | Nothing reported (67 of 169 WMA rows in spring 2025)                                                            | County **level**                               | Counties                            |
| Turkey, by county                        | Steady counts (median 59 gobblers a county), but whole county, and "0.17 per sq mi" means little to a hunter    | **Level**                                      | Per sq mi per county, springs       |
| Turkey brood survey                      | Five regions, one figure each a year                                                                            | Not on the card                                | Number, "1.7 poults per hen"        |

- **WMA per sq mi** shows only when the WMA averages at least 10 gobblers a spring **and** covers at least 5 sq mi. In
  spring 2025 only 25 of 169 WMA rows reached 10 gobblers and 91 cover under 5 sq mi, where one bird swings the rate
  (Broad River: 4 gobblers on 0.67 sq mi reads as 5.97 per sq mi, ten times Polk County's).
- **Turkey county levels**, gobblers per sq mi a spring, five-spring average, provisional from spring 2025's spread
  (median 0.17, 75th percentile 0.24, 90th 0.40, max 0.78 in Polk): **High** ≥ 0.30, **Moderate** 0.17–0.30, **Low**
  0.08–0.17, **Rare** < 0.08. Fixed in `TURKEY_LEVELS`; re-check against the five-spring figures when the seed is
  built.
- Bear levels stay as in section 2.
- **County-based figures are labelled "ⓘ County-wide"** with the private-land note (section 7), wherever they show.

## Sources

- Georgia DNR WRD, [Harvest Summaries](https://georgiawildlife.com/harvest-summaries) (bear, deer, turkey, alligator)
- [North Georgia Black Bear Harvest Summary 2025](https://georgiawildlife.com/sites/default/files/wrd/pdf/harvest-summaries/bear/Harvest%20Summary%202025%20Graph.pdf),
  [2024](https://georgiawildlife.com/sites/default/files/wrd/pdf/harvest-summaries/bear/2024%20N%20GA%20Harvest%20Summary.ed_.pdf),
  [2023](https://georgiawildlife.com/sites/default/files/wrd/pdf/harvest-summaries/bear/2023%20N%20GA%20Harvest%20Summary.pdf)
- [Strategic Management Plan for Black Bears in Georgia 2019–2028](https://gadnrle.org/sites/default/files/wrd/pdf/management/Bear%20Strategic%20Management%20Plan.pdf);
  [Georgia DNR bear info](https://georgiawildlife.com/bear-info)
- Game Check results ([Hunter's Toolbox](https://gamecheckresults.gooutdoorsgeorgia.com)),
  [Deer Harvest Map](https://gadnrwrd.maps.arcgis.com/apps/dashboards/a8c09f55918b41e7af6e54abf1dc3a1c),
  [Turkey Harvest Map](https://gadnrwrd.maps.arcgis.com/apps/dashboards/6b454d3ca57044848222998c06412b9b),
  [WMA Harvest Counts](https://gadnrwrd.maps.arcgis.com/apps/dashboards/2ff479b38e4c4f2894fe1b8c5a53e4b2) (the source we
  already import)
- ArcGIS services (Georgia DNR WRD organisation): `DeerHarvestReports`, `Turkey_Harvest_Update_Layers`,
  `Public_Turkey_Poult_Summary`, `Feral_Hog_Control_Summary_gdb`, `GA_DNR_Quail_Harvest_view` at
  [services6.arcgis.com/9QlSLDqa0P1cHLhu](https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services)
- [2025 North Georgia Oak Acorn and Hickory Nut Survey](https://gadnr.org/sites/default/files/wrd/pdf/hunting/Mast%20Survey%20Public%202025.pdf)
- [Dove fields](https://georgiawildlife.com/hunting/dove)
