# Plan: Corps of Engineers hunting areas and rule checks

<!-- plan
index: Corps hunting areas and rule checks
status: Parked
next: Owner gets Allatoona's last 2 maps and W.F. George's 8th; then the rule check
mockups: no
build: later: Opus, medium
gemini: later: Orchestrator (Neon)
-->

Status: **Parked** (Dec 15, 2026): the maps the owner found are in (Allatoona 9 of 11, West Point, Hartwell's Quarry,
Thurmond and Russell from ArcGIS, W.F. George's three Georgia areas); the rest waits on maps only the owner can get.
Split off the area maps and Corps lands plan when its last step merged
([history](../history/2026-12-area-outlines-and-corps-lands.md), sections 5.3 and 5.5).

## Why

A Corps lake's outline is worked out from federal maps when we lack its hunting maps: the project's land minus the
lake, its recreation areas and DNR's WMAs (`basis: 'corps'`). Where a permit covers only the project's designated
areas, hunters need the areas themselves:

- **Allatoona Lake**: 11 designated areas, mailed with the $25 permit (recreation.gov).
- **Walter F. George Lake**: 8 designated areas, with the $20 permit (recreation.gov).
- **Hartwell Lake**: the named archery areas (Hartwell Dam Quarry and others), on the project's hunting page.
- **West Point Lake**: one project hunting map, areas coloured by the weapons allowed.

The Corps rules (`seed/corps-lands.json`) carry an `as_of` date, and README asks staff to review them each fall.
Nothing watches them, because the projects' pages answered 403 to automated requests in December 2026.

## Done (Dec 15)

- `npm run import-corps-maps -- --maps <folder>` reads every source in `seed/corps-map-sources.json` into
  `seed/corps-hunting-areas.geojson`, Georgia's pieces only: GeoPDFs (`geopdf`), maps without coordinates fitted by
  hand (`fit`: control points, then fill colours or an outline's colour) and the Savannah District's ArcGIS layers
  (`layer`). The outline build makes a land's `outline` areas its outline (`basis: 'corps-areas'`, or `'corps-approx'`
  when any was fitted by hand, which the area page calls approximate) and every area one of its marked areas. A land
  whose map marks only exceptions (Russell) keeps its worked-out outline, adds the areas its map opens, and names the
  rest. See [docs/architecture/api-domain-features.md](../architecture/api-domain-features.md) ("Corps hunting areas").
- **Allatoona**: 9 of its 11 areas (Webster's Overlook, Mill Creek, South Bethany, Vineyard Mountain, Big Oaks,
  Bartow Beach Rd, Clark Creek, Kellogg Creek, Etowah River).
- **West Point**: the print map fitted to the Corps' reservoir outline (owner: "close enough is good enough"), its
  four weapon classes as four areas, Georgia's pieces only.
- **Hartwell**: the Quarry (410 acres, archery deer and turkey), from the scanned photo map; the district's layer of
  designated areas adds 8 acres on the Georgia side (the rest is South Carolina).
- **J. Strom Thurmond**: 26 Georgia areas and the archery-only areas from the district's ArcGIS layers (the owner's
  link); its rules now say only the designated areas are open.
- **Richard B. Russell**: its whole rim is open; the district's hunting map adds the no-hunting places and Beaverly
  Park (archery only).
- **Walter F. George**: Hannahatchee South, Hannahatchee Creek and Gravel Point, from the photo maps (their printed
  acres and centre coordinates); the other four are in Alabama.

## What to do

1. **Allatoona's last two areas.** The permit lists 11; the rules name "Macedonia", which has no map on the
   project's page. Get the missing maps (the permit's PDF), add a `geopdf` source each, and run `import-corps-maps`.
2. **W.F. George's eighth area**, if it is in Georgia: the owner's maps cover seven. A photo map with printed acres
   and coordinates gets a `fit` source like the others (scale from the acres, the printed coordinates at the area's
   centre).
3. **A rule check**, only if recreation.gov's permit pages can be read politely: a conditional GET at `DNR_WEB_RPM`
   with a generic User-Agent. It would be a probe on the `corps-lands` source's daily check that leaves a note when a
   page changes, as the rut and bear checks do. Nothing is staged automatically. The ArcGIS layers could be watched
   the same way (`dataLastEdit`), leaving a note to run `import-corps-maps`.

## Tests

- Items 1–2 are data: run `import-corps-maps --dry-run` and check the acres against the project's figures, then each
  land's area page by eye (`GET /api/public-lands/:id` gives `outlineSource.basis` and the areas).
- A new map layout gets a case in `test/infra/pdf/geo-raster.test.ts` (built by `test/helpers/geo-pdf.ts`) or
  `test/services/corps-maps.test.ts`.
- Item 3 follows `test/services/data-checks.test.ts` (fake probes: unchanged page, changed page, 403 back-off). Keep
  the honest `ga-hunts-data-check/1.0` User-Agent rather than mimicking a browser (matching
  `2026-12-land-change-press-releases.md`). When unblocked, build with `Opus, medium` / `Orchestrator (Neon)`.
