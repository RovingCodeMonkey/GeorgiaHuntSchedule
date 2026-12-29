# Map

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

- **Base maps:** Streets / Topo / Satellite switch.
- Areas drawn as their outlines (a light fill and an edge, coloured by location type), with a collapsible legend (closed until its **Legend** button is pressed, so it hides none of the state) that adds
  "Area boundary" when any is drawn. Maps also provide **"Locate me"** and **"Fit results"** controls. Zoomed out, clustered points sit on top of the outlines; past the cluster zoom, an
  area with an outline shows only its outline. Areas without a published outline stay points, and so do sub-area tracts
  whose only outline is their parent WMA's whole shape (their point lies inside it). Hovering an outline thickens its
  edge; clicking it opens the area's popup where you clicked (an area's pin can be off screen, in another of its
  pieces; the popup adds a target line, "Archery only area", for an archery-only area). Dots are small (5 px across
  statewide, 7 px as the clusters break up, back down to 5 px close in) with a thin white ring, and clusters 28 to 44 px
  across, so they don't bury the outlines and roads; each dot still takes a tap 28 px across. The map credits the
  outlines' publishers (Georgia DNR, US Fish and
  Wildlife Service, US Department of Defense, USGS PAD-US). Screenshot:
  `map-outline-phone.png`.
- **Area names on the map:** as the clusters break up, each area in the results is named inside its outline ("Rich
  Mountain WMA"), once in each of its bigger pieces (a lake's or a national forest's separate tracts each carry the
  name, so a piece far from its pin is still named), in its type colour darkened for contrast with a white halo (white text on a halo of that colour in
  dark mode and on satellite imagery; 4.5:1 either way). The type word stays: colour alone isn't enough for everyone.
  A trailing note in brackets is dropped ("(Outside of WMAS)"), and long names wrap.
  - **Fades as the area fills the map:** a name fades in between zoom 9 and 9.5 and fades out as its piece grows from
    about 300 to 600 px across (never before zoom 10.5), so it names small areas and is gone by the time a hunter has
    zoomed in to read the ground. A big WMA keeps its name further out than a small one, and a small tract keeps its
    name after its land's big block has lost its own; zooming back out brings names back.
  - **Never crowded:** where names would overlap, the bigger piece's name wins; a faded name gives its room to the
    next.
  - The hovered area, or the one a card focused in the Both view, keeps all its names one zoom step past its smallest
    named piece's.
  - **Close in, the name follows the edge:** from zoom 11.5 to 12.5, as the biggest areas lose the name inside them,
    each outline gets its area's name in small type beside its edge, repeated where
    the edge is straight enough to read it (at some zooms a jagged edge has none). So a corner of a big
    WMA still says whose it is, and the ground inside stays clear. Same colours and halo; the names inside win the room.
    Screenshots: `map-edge-label-desktop.png`, `map-edge-label-phone.png`.
  - **The area under the mouse** is also named at the bottom left of the map, with its type badge, level with the
    legend's foot. Not on a phone or after a tap, and not while a popup is open or a location is being picked. It is
    only for the eye (`aria-hidden`): the list and popup say the same. Screenshot: `map-readout-desktop.png`.
  - Areas drawn as a dot (no outline) get their name beside the dot, fading out between zoom 14 and 15.
  - Names take no clicks (a click reaches the shape below) and sit under the dots, clusters and popup. They repeat
    what the list and popup say, so nothing is only on the map. The street map's own park names stay.
  - Screenshots: `map-labels-desktop.png` (WMAs around Ellijay at zoom 10), `map-labels-phone.png` (one WMA),
    `map-piece-popup-phone.png` (Allatoona Lake's pieces each named, and the popup opened on a piece far from its pin).
- Popup per area, with its land flag as a line ("✦ New: First open to hunting in 2026–27.", when the search covers
  one hunt year), its rut line (deer areas: the dates searched when both ends are set, else each part's peak
  week), "Show these hunts", which filters the list to that public land and its sub-areas, and
  "Area page".
- The view fits the results (their outlines too) whenever they change, and once the map has loaded.
- **Both view:** clicking a card (or its "Show on map") flies the map to that area: it fits the area's outline and
  thickens its edge, or, for an area without one, zooms past clustering to its dot and rings it. No popup opens, and
  nothing goes in the URL. A click elsewhere on the map, or results without that area, clear the highlight.
  - **Hovering a card** (mouse only; a tap is a click) marks its area where it already is, without moving the map:
    its outline's edge thickens and its name lasts as when hovered on the map, and its dot gets a light ring while it
    shows (zoomed out, or an area without an outline). Leaving the card clears it. Screenshot:
    `map-card-preview-desktop.png` (Rich Mountain WMA's card under the mouse).
- Search-point marker and a radius ring.
- A note counting the hunts whose area has no map position (not linked to a mapped public land), so aren't drawn: "N hunts without a map position are in the list only".
- Once the latest hunt year is over ([Between seasons](header-and-layout.md#between-seasons)), a label at the top left reads "Last season's
  areas, 2026–27".

## County map (Statewide side)

- Every Georgia county, coloured by the layer picked in the legend's **"Map shows"** select:
  - **Deer zones** (the default): each county in its zone's **booklet colour** (Yellow, Magenta, Orange, Green, Cyan, Gray).
  - **Bear zones**: Northern (blue), Central (orange), Southern (purple). The booklet gives these as county lists, not colours.
  - **County-list hunts** (Extended Archery Counties, Dog-Deer Permit Counties): the listed counties in one orange.
  - **Peak rut week** (last in the list, from `GET /api/rut`): counties by rut zone, R1 (mid–late October, cream) to
    R6 (December, dark rust); low-sample counties are **hatched**, with a hatched "Less certain (few records)" legend
    entry. Legend rows: "R3 · Nov 3–9 · 53 counties". Nothing is faded (it isn't a hunt layer). A county's popup
    gives its peak week and zone, "Less certain" where it applies, and the five stage dates for the hunt year; no
    "Show these hunts" (the rut filter is Public land only). Screenshot: `rut-map-desktop.png`.
  - **Bears taken by county** and **Gobblers by county** (after the rut, from `GET /api/county-harvest?animal=`):
    counties by DNR harvest level, the same dots as the bear and turkey lines (Rare cream to High dark rust). The legend
    names the unit ("Bears per 100 sq mi per year, five-season average"), then each level with its range and county count
    ("High · 10 or more · 5 counties"), grey "Reported only as zone totals" for bear (DNR reports bears outside north
    Georgia only by zone), and "County-wide, private land included; never a chance of success. Source ↗". A county's
    popup gives its level, "about 24 bears a year · 20.1 bears per 100 sq mi per year", each season or spring, and the
    county-wide note; no "Show these hunts". Nothing is faded and the CWD outline isn't drawn (it isn't a hunt
    layer). Screenshots: `bear-map-desktop.png`, `turkey-map-phone.png`.
  - These colours are fixed because they carry meaning, like the location-type colours.
- **CWD Management Area** (from `GET /api/county-notices`): a dashed dark-amber outline around its counties on every
  layer but bear zones (CWD rules are for deer), with a legend entry "CWD Management Area · DNR rules ↗". An outline,
  not a hatch, so it reads over every fill, the rut layer's hatch included. Each hunt and area in it also carries the
  notice, so the map isn't the only place to learn it.
- Without a choice, the map shows the layer that the Location filter points at (picking "Northern Zone (Bear)" shows bear zones), else deer zones.
- Areas with no hunt matching the other filters are faded; counties outside every area of the layer are barely tinted. Counts ignore the Location and County filters, so picking one area doesn't zero the others.
- Hovering outlines a whole zone, or one county on county-list layers. Areas picked in the Location filter, narrowed by the County filter, stay outlined.
- Clicking a county opens a popup: the area's hunt name ("Zone Cyan", "Northern Zone (Bear)"), the county, the hunt count, and "Show these hunts", which returns to the list or Both view.
  - On a zone layer it sets Location to the zone: its hunts cover every county in it.
  - On a county-list layer it sets Location and **County** ("Jefferson County" chip), because each of those hunts lists its own counties and dates. The popup counts that county's hunts.
  - A county outside every area of the layer says so ("Not in the bear zones") and offers no button.
- Legend: the "Map shows" select, then a collapsible swatch legend (collapsed by default on phones) showing each area's colour and hunt count. County names appear from zoom 7.
- **Keyboard and screen readers:** the counties themselves can't take focus (a MapLibre canvas). Every choice the map offers is also in the filters: the **Location** filter lists each zone and county-list hunt, and the "Map shows" select is a native select. Keep it that way: never add something that only the map can do. (Every county's peak rut week is also in "About the rut map", and each area's stage dates are on its area page; a
  public land's county harvest levels are in its hunts' bear and turkey details and on its area page.)
- A year with no layers shows grey counties and "No zone map for this hunt year".

## Corners and popups

The map attribution collapses below 62em, and MapLibre opens it expanded across the bottom. The scale sits in the bottom-right corner above the attribution, and the legend sits just above both (its height is measured, so it moves down when the attribution shrinks), keeping North Georgia, at the top of the map, clear. Map popups open on whichever side of the point has room, so one near the top edge opens downward.

Screenshots:

- the phone map corners, legend open above the scale and attribution: `map-corners-phone.png`;
- a county popup near the top edge of the phone map, opening downward: `map-popup-top-phone.png`;
- Statewide county map (deer zones) on a phone and on a desktop: `zones-phone.png`, `zones-desktop.png`;
- phone map with the legend open: `map-phone.png`;
- desktop map: `map-desktop.png`;
- desktop map in dark mode: `dark-map-desktop.png`;

## Where things live

| Area                   | Files                                                        |
| ---------------------- | ------------------------------------------------------------ |
| Map                    | `Web/src/components/map/HuntMap.tsx`, `Web/src/map/`         |
| County map (Statewide) | `Web/src/components/map/ZoneMap.tsx`, `Web/src/map/zones.ts` |
