# Plan: harvest results map and export

<!-- plan
index: Harvest map and export
status: Parked
next: Only if users ask for them
mockups: no
build: later: Opus, medium
gemini: later: Orchestrator (Neon)
-->

Status: **parked** (Dec 3, 2026). These are possible follow-ups to the harvest results page (`/harvest`, PR #4).
They were cut from the first version, because the table and filters already answer "where did hunting go well".
Pick them up only if users ask for them.

Both follow the harvest page's rules (DESIGN.md rule 9):

- show figures as DNR reported them, with no averaging;
- call the hunter count "check-ins";
- show "—" when nobody checked in.

## 1. Map view, coloured by success

**What it shows.** A **Table | Map** switch on the harvest page, stored in the URL as `view=table|map` (absent =
table). The map has one dot per area, coloured by that area's success rate for the rows that pass the current filters.

- **Success per area** is pooled: Σ harvest ÷ Σ check-ins over the area's matching rows. This is the same maths as
  the page's Success tile (`summarise` in `Web/src/harvest/rows.ts`).
- **Colour scale:** a sequential scale of 5 steps from low to high success, plus a grey dot for areas nobody checked
  in to ("—"). Use the `dataviz` guidance when picking the colours. They must not clash with the location-type
  colours (DESIGN.md rule 2), and the legend must give each step's range.
- **Dot size** could scale with check-ins, so a 100% rate from 3 hunters doesn't stand out like one from 300.
  Decide when building it.
- **Popup:** area name, check-ins, harvest (bucks · does for deer), success, and "Show these rows" (sets the Area
  filter and returns to the table). Add "Area page" (the area page exists since PR #6).
- **Not drawn:** places without a public land (some parks and tracts, which have only a `locationName`) have no point.
  Add a note like the search map's: "N areas without a map position are in the table only".
- **Accessibility:** colour is never the only signal. The popup and the table carry the same figures, and the legend
  states the ranges in text.

**Data.** The map needs a point for each public land.

- **Recommended:** add `lat`/`lon` to `HarvestStatDto`, taken from the land's point in `public_land_geometries`. This
  is one join in `SqliteHarvestStatStore.list()`, and the Web builds the GeoJSON itself from the filtered rows.
- **Alternative:** have the Web use `GET /api/public-lands/:id` (from the area page) for each point. That is too many
  requests for 140 areas, so only consider it if that endpoint gains a list form.

**Code.**

- Reuse the search map's pieces:
  - `react-map-gl/maplibre`, lazy-loaded;
  - the basemap switch and attributions;
  - the worker URL setup;
  - the dark-mode styles.
- New pure helpers, unit-tested:
  - `Web/src/harvest/map.ts`: rows → GeoJSON with pooled totals per area;
  - the colour-step function.
- New component `Web/src/components/harvest/HarvestMap.tsx`. It exposes `data-rendered-points` for e2e, as `HuntMap`
  does.
- Desktop could offer **Both** (table beside map), as the search does. Phones get Table | Map only.

**Tests.** Unit tests for the GeoJSON and colour steps. An e2e test that switches to the map, waits on
`data-rendered-points`, opens a popup and follows "Show these rows". Screenshots: `harvest-map-phone.png` and
`harvest-map-desktop.png`.

## 2. CSV / Excel export

**What it gives.** An **Export** menu on the harvest page, the same as on the search page (CSV and Excel). It
downloads every row that matches the current filters, not just the page shown, in the current sort order.

**API.** Add `GET /api/harvest-stats/export?season=&animal=&weapon=&public_land=&location_name=&hunt_type=&sort=&format=csv|xlsx`.

- Lists use repeated keys, the same as the search.
- Filtering and sorting must match the Web's `filterRows` / `sortRows` exactly. Either move those rules into a shared
  pure module, or port them to the API service with tests that use the same cases.
- **Columns:**
  - Season;
  - Area, Location type;
  - Animal, Weapon, Hunt type (tags);
  - Start, End (blank = whole season);
  - Hunter check-ins, Bucks, Does, Total;
  - Success (a number; blank when nobody checked in);
  - DNR label (`sourceHunt`);
  - In our booklet (yes/no, only for seasons with a booklet).
- **Excel:** a second "About" sheet holding the source note:
  - the data is DNR's WMA Hunt Summaries;
  - the hunter count is check-ins;
  - success is harvest ÷ check-ins, so it can pass 100% on bonus hunts.
- **Safety:** every cell goes through `csvSafe`, because DNR text reaches the file. Apply `EXPORTS_PER_MINUTE`, as
  for `/api/hunts/export`.

**Refactor needed.** `API/src/services/export.ts` is typed to `HuntRecord` (`HUNT_RECORD_COLUMNS`, `toRow`). Make
`toCsv` / `toXlsx` generic over a column list:

- each column is `{ header, width, value(row) }`;
- the hunt export becomes one column list, and the harvest export another.

Keep the hunt export's output byte-identical: compare against a saved CSV in the tests.

**Web.**

- Add `harvestExportUrl(state, format)` in `Web/src/api/queries.ts`, built with `api['harvest-stats'].export.$url`.
- Add an Export menu in the harvest results header, the same as `ResultsPane`'s (an icon button on phones).

**Tests.**

- API: columns, filters, sort, `csvSafe`, rate limit.
- Web: the link carries the filters.
- e2e: the CSV link's query string, as `search.spec.ts` checks it today.

## Docs to update when either is built

- `docs/design/screens/harvest.md`: the harvest page's view switch, map legend and Export menu.
- `Web/AGENTS.md`: the new `view` param and the map helpers.
- `API/AGENTS.md`: the export endpoint and the generic export columns.
- This file: mark it done.

## Notes from the Dec 23 review

- If unparked (`Opus, medium` / `Orchestrator (Neon)`), target `/hunt/georgia/harvest` (from PR #191) and the
  worker-thread exporter (`API/src/domain/hunt-export.ts` / `API/src/services/hunt-export.ts`) rather than synchronous
  request-thread Excel export.
