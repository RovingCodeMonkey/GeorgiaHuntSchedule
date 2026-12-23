# Plan: places still without a map of their own

<!-- plan
index: Places still without a map of their own
status: Todo
next: Staff add Hensen and Wayne State Farm VPAs as lands; owner checks the eight access points
mockups: no
build: none
gemini: none
-->

Status: **Todo** (Dec 15, 2026). Split off the area maps and Corps lands plan when its last step merged
([history](../history/2026-12-area-outlines-and-corps-lands.md)). Every federal place now has a land and an outline;
what is left are places no published map draws. They need staff or the owner, not code.

## What is left (measured Dec 15, 2026 on the committed seeds)

| Place                                                                                                                  | Today                                                                                               | What fixes it                                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Charles B. Hensen VPA, Wayne State Farm VPA                                                                            | No land: no area page, pin or distance                                                              | Staff create each land in the admin area with its type, counties and an access point. Then `relink-lands`, or a `landLinks` alias if needed |
| Sparks Cut Off VPA                                                                                                     | A pin only: DNR keeps it off its public map (`Public_Map = No`)                                     | Staff upload a boundary if DNR shares one                                                                                                   |
| Okefenokee's Cowhouse, Pocket and Suwannee Canal units                                                                 | The whole refuge's outline, as a guess (left off the search map)                                    | Trace each unit from the refuge's hunt map and upload it as a staff shape                                                                   |
| Altamaha's Waterfowl Management Area, Oconee's Dan Denton and Rock Hawk, Redlands' Watsons Springs, Blackjack Crossing | Their WMA's (or a tract's) outline, as a guess                                                      | Trace from DNR's per-WMA map PDF, or wait for DNR's hunting map to draw them (the monthly check stages it)                                  |
| Carters Lake (USACE)                                                                                                   | No outline: Carters Lake WMA covers the Corps land                                                  | Nothing, unless the owner wants the WMA's outline shown there too                                                                           |
| Eight access points outside their outline                                                                              | Gum Swamp Creek 11.4 mi, Buffalo Swamp tract 11.2 mi, Ohoopee Dunes South 5.5 mi, five under 2.1 mi | The owner checks each point in the admin area. The outline already wins for pins and distance; Directions use a point only within 1 km      |

## Done since (Dec 18, 2026)

- **Appling County Dove Field VPA and Indian Ford Farm Dove Fields have lands.** DNR's own hunting points layer
  (`WRD_Hunting_Points`, the "Appling County Dove Field" and "Indian Ford Farms Dove Field" points) gives each an
  official access point. Both were added to the locations file (Appling and Toombs counties, Green zone, from the
  committed county and deer-zone seeds), then `npm run import-lands` and `npm run relink-lands` gave them lands and
  linked their 2023–2026 hunts. Neither has a published outline, so each shows as a pin.
- **Hensen and Wayne State Farm are in no DNR layer** (not in the hunting points, managed lands or conservation lands
  layers), so they still need staff. Hensen was last listed in 2023, Wayne State Farm in 2024.

## Notes

- The two combined Corps listings ("Hartwell Lake/ Richard B. Russell Lake/ …", "Lake Seminole/W.F. George Lake/ …")
  stay without a land on purpose: they name several lakes. Each lake's own land lists its rule-made hunts.
- A land staff create is never in `seed/public-lands.json` (origin `staff`), so a fresh clone lacks it. If the owner
  wants these in the committed data, add them to the locations file (`data/ga-locations-2026.csv`) and run
  `npm run import-lands` instead.

## Tests

None new: `import-lands --dry-run` lists the places still without a land, and `import-land-shapes` lists the lands
without an outline and the guesses.
