# Plan: Corps of Engineers hunting areas and rule checks

<!-- plan
index: Corps hunting areas and rule checks
status: Parked
next: Owner gets Allatoona's other 3 maps, W.F. George's and Hartwell's; decides on West Point's print map
mockups: no
-->

Status: **Parked** (Dec 15, 2026): Allatoona's eight maps are in; the rest waits on maps only the owner can get, and
on the owner's choice for West Point. Split off the area maps and Corps lands plan when its last step merged
([history](../history/2026-12-area-outlines-and-corps-lands.md), sections 5.3 and 5.5).

## Why

A Corps lake's outline is worked out from federal maps when we lack its hunting maps: the project's land minus the
lake, its recreation areas and DNR's WMAs (`basis: 'corps'`). The area page says so, and that only the project's
designated hunting areas are open. Where a permit covers only those areas, hunters need the areas themselves:

- **Allatoona Lake**: 11 designated areas, mailed with the $25 permit (recreation.gov).
- **Walter F. George Lake**: 8 designated areas, with the $20 permit (recreation.gov).
- **Hartwell Lake**: the named archery areas (Hartwell Dam Quarry and others), on the project's hunting page.
- **West Point Lake**: one project hunting map, areas coloured by the weapons allowed.

The Corps rules (`seed/corps-lands.json`) carry an `as_of` date, and README asks staff to review them each fall.
Nothing watches them, because the projects' pages answered 403 to automated requests in December 2026.

## Done (Dec 15)

- `npm run import-corps-maps` traces a project's hunting areas off its GeoPDF maps into
  `seed/corps-hunting-areas.geojson`; the outline build makes them the land's outline (`basis: 'corps-areas'`) and
  its marked areas (kind `hunting`, or `archery`). See API `CLAUDE.md`, "Corps hunting areas".
- **Allatoona**: 8 of its 11 areas, from the maps on the project's Hunting page (Webster's Overlook, Mill Creek, South
  Bethany, Vineyard Mountain, Big Oaks, Bartow Beach Rd, Clark Creek, Kellogg Creek). Each lies 94–100 % inside the
  Corps land worked out from federal maps, which checks the georeferencing.
- **West Point**: its permit ($25, the Project Management Office) and rules, from the map's regulations, are in
  `corps-lands.json`. Its areas are not: the map is a print raster without coordinates.

## What to do

1. **Allatoona's other three areas.** The permit lists 11; the rules name "Macedonia", which has no map on the
   project's page. Get the missing maps (the permit's PDF) and run `import-corps-maps` with all of them.
2. **W.F. George and Hartwell.** Get each project's hunting maps. A GeoPDF (`/VP` and `/Measure` in the page
   dictionary) goes through `import-corps-maps`, which may need a new legend label or title pattern
   (`services/corps-maps.ts`). Hartwell lies across Georgia and South Carolina: keep the Georgia side.
3. **West Point: owner's choice.** Its map has no georeferencing and about 50 m pixels. Either
   - trace it by hand-picked control points (the dam, county lines, the lake's shore in our outline): about 100 m
     accuracy, which must be said on the area page; or
   - ask the project for a GeoPDF or shapefile; or
   - leave the worked-out outline, which already says only the project's areas are open.

   Its areas carry weapon classes (shotguns, primitive weapons and rimfire; bows, primitive weapons and shotguns;
   bows only with shotguns outside deer season; bows only), which would need designations per class.
4. **A rule check**, only if recreation.gov's permit pages can be read politely: a conditional GET at `DNR_WEB_RPM`
   with a generic User-Agent. It would be a probe on the `corps-lands` source's daily check that leaves a note when a
   page changes, as the rut and bear checks do. Nothing is staged automatically.

## Tests

- Items 1–3 are data: run `import-corps-maps --dry-run` and check the acres against the project's figures, then each
  land's area page by eye (`GET /api/public-lands/:id` gives `outlineSource.basis: 'corps-areas'` and the areas).
- A new map layout gets a case in `test/infra/pdf/geo-raster.test.ts` (built by `test/helpers/geo-pdf.ts`).
- Item 4 follows `test/services/data-checks.test.ts` (fake probes: unchanged page, changed page, 403 back-off).
