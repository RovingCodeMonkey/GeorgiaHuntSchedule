# Plan: name labels on the map's area shapes

Status: **Done** (Dec 16, 2026), as PR #PR_NUMBER (`feat/area-labels`).

> Historical record, kept for why the search map's area names fade as they do. The current rules are in
> [DESIGN.md](../../DESIGN.md) ("Map", "Area names on the map"),
> [docs/architecture/web-features.md](../architecture/web-features.md) ("Area name labels") and
> [docs/architecture/api-domain-features.md](../architecture/api-domain-features.md) (`GET /api/public-lands/outlines`);
> read those, not this, before changing them.
>
> **Answers to section 9 (owner, Dec 16):** 1. start with the 200–400 px fade and tune on screenshots; 2. keep the type
> word; 3. label dot-only areas beside the dot; 4. the hovered or focused area keeps its name one step longer; 5. leave
> the street map's own park names. Question 6 (neighbouring areas on the area page's map) was not taken up.
>
> **How the build differed from this plan:**
>
> - **A fixed set of label layers.** The plan made one layer per bucket the results used. react-map-gl adds a newly
>   mounted layer on top of the others, so buckets coming and going with the results would have reshuffled which names
>   win collisions. Every bucket from 10.5 to 16 (12 layers), the dots' layer and two emphasis layers (outlined and
>   dot) are always mounted, each with `beforeId` the cluster layer, smallest lands first. `labelLayers` takes no
>   `fitZooms`.
> - **Buckets round to the nearest half step** (`fadeBucket`), so a name fades within a quarter step of its own
>   `fit_zoom`. The biggest lands' window (bucket 10.5) is short: fading in meets fading out at 9.83 (opacity 0.67; 0.5 at zoom 10),
>   and `fadeStops` adds that corner.
> - **`labelPoint` scales longitudes** by the cosine of the part's latitude before polylabel, so "deepest inside" is
>   measured on the ground. `fit_zoom` uses the box's larger side (width or Mercator height): 8.9 to 15.5 over the 196
>   committed outlines, median 12.1 (the plan's 8.3–15.4 used the width alone). All 196 labels lie inside their
>   outlines; working them out takes about 60 ms, once per cached payload.
> - **`data-map-zoom`** joined `data-visible-labels` on the map, so the e2e test steps the zoom without reading
>   MapLibre's state.
> - `labelFeatures(outlines, results)` needs no `outlined` list: a result land without an outline is a dot.
> - The phone screenshot shows the name (`map-labels-phone.png`); the faded state stays in `test-results/` only.

On the search map, each area's outline carries its name ("Cohutta WMA") inside the shape. The name shows while the
area is small on screen, where it helps find and tell areas apart, and fades away as the hunter zooms in on it, so it
never sits over the trails, roads and contours they came to look at. It works for every area with a drawn outline,
whatever its type, automatically covering newly added outlines and Corps hunting areas with no extra step.

## 1. What exists today

- **Library:** MapLibre GL (`maplibre-gl`) through `react-map-gl/maplibre`, lazy-loaded. Labels are MapLibre `symbol`
  layers; the fonts come from OpenFreeMap's glyph server (`GLYPHS_URL`, `LABEL_FONT = ['Noto Sans Regular']` in
  `Web/src/map/basemaps.ts`). The USGS Topo and Imagery styles have no glyphs of their own, so they set `GLYPHS_URL`
  too. Text already works on all three base maps: cluster counts (`hunt-clusters-count`) and county names on the zone
  map (`zone-county-names`, from zoom 7).
- **How shapes are drawn** (`HuntMap`, `Web/src/components/map/HuntMap.tsx`; layers in `Web/src/map/layers.ts`):
  - `useLandOutlines()` reads `GET /api/public-lands/outlines` once (key `['public-land', 'outlines']`,
    `staleTime: Infinity`): one `MultiPolygon` per land, properties `public_land_id` and `location_type` only, no name.
    Built by `landOutlines()` in `API/src/services/public-lands.ts` from `PublicLandStore.mapOutlines()`; `parent`
    guesses are left out (those tracts stay points).
  - `outlineLayers(shown, hovered)` draws the results' lands: fill (type colour, 0.18 opacity), a 1.5 px edge, and a
    3.5 px edge on the hovered or focused land.
  - Points cluster up to zoom 9 (`CLUSTER_MAX_ZOOM`); from zoom 10 (`OUTLINE_ZOOM`) an outlined land loses its dot
    (`locationLayers(outlined)`), lands without an outline keep theirs (`hunt-points-bare`).
  - The search's map points (`HuntLocationFeature`) carry each land's `name`; the outlines don't.
- **The area page map** (`AreaMap`) draws one land, and the page's heading already names it.
- **Data today** (`API/seed/land-shapes.geojson`): **196 outlines** total (**188** non-`parent` outlines shown on the
  search map; 8 `parent` omitted), every one a MultiPolygon; **98** have more than one part (**90** among the 188 map
  outlines, up to **229 parts** at Lake Seminole WMA). The longest name is 66 characters ("Altamaha WMA— Buffalo Swamp,
  Lewis Island, and McGowan Lake Tracts"). The zoom at which a land spans about 400 px ranges from 8.3 (the national
  forest east of I-75) to 15.4 (Albany Nursery WMA), median 12.2.
- **Nothing labels the areas now.** The street base map labels some parks and forests from OpenStreetMap, under their
  own names and not always the WMA's.

## 2. What changes for the hunter

- Past the cluster zoom, each area in the results shows its name centred inside its shape, in the area's type colour
  (darkened for contrast) with a halo, so it reads on streets, topo and satellite.
- **Fades with zoom, per area:** a name is fully visible while its area is small to medium on screen, and fades to
  nothing over about one zoom step as the area grows to fill much of the map. A big WMA keeps its name longer as you
  zoom out; a small one keeps it until you are closer. Zooming back out brings the names back.
- **Never crowded:** where names would overlap, the bigger area's name wins and the others wait until there is room
  (MapLibre's label collision). Names wrap onto two or three lines rather than run long.
- **Out of the way:** names don't take clicks; a click on a name opens the area's popup as a click on its shape does
  today. They sit under the clusters, the search-point marker and the popup.
- **Areas without an outline** (the dots that stay past zoom 10): the same name, beside the dot instead of over it,
  with the same fade (see section 3.6 and open question 3).
- **Phones and desktops alike.** The labels only draw what the list, popup and area page already say, so DESIGN.md's
  rule that the map never holds something only the map can do still holds.

## 3. Design choices (with the reasoning)

### 3.1 One label point per land, worked out by the API

MapLibre can label a polygon layer directly, but it places a label in every part of a MultiPolygon, and again in every
tile a part crosses. With 90+ multi-part map lands that means scattered, repeated names. Instead, each outline gets one
anchor: the "pole of inaccessibility" (the point deepest inside the shape, via the `polylabel` package) of its
largest part by area. That point is always inside the shape, unlike a centroid, which falls outside a crescent or a
river-corridor WMA.

The API works it out once per outline in `cachedLandOutlinesPayload(stores)` (`API/src/services/public-lands.ts`), which
already caches the GeoJSON payload, serialized JSON, and ETag in a `WeakMap` keyed by `stores.publicLands.mapOutlines()`
reference equality (invalidated automatically on geometry or outline changes). So every client gets the same point, the
Web needs no geometry code, and 196 shapes add zero per-request cost after cache warm-up.

### 3.2 A fade window tied to each land's size

Each label point also carries `fit_zoom`: the zoom at which the land's largest part spans `FIT_PIXELS` (400 px) across,
worked out from its bounding box at its latitude. The label's opacity, at zoom `z` for a land with `fit_zoom = F`:

| Zoom           | Opacity                  |
| -------------- | ------------------------ |
| below 9.5      | 0 (clusters still show)  |
| 9.5 to 10      | fades in                 |
| 10 to `F − 1`  | 1                        |
| `F − 1` to `F` | fades out                |
| `F` and closer | 0, and the label is gone |

So the name goes as the area passes about 200 px across and is gone by 400 px, about when it fills a phone's map.
These numbers are constants in one place (`LABEL_FADE` in `Web/src/map/labels.ts`) and are tuned by eye during the
build on a phone and a desktop (open question 1).

A land with `F` under 10.5 (the national forest east of I-75) gets `F = 10.5`, so its name still shows at zoom 10.

### 3.3 Faded labels must leave the collision space too

`text-opacity` only hides a label: a label at opacity 0 still blocks its neighbours' names. So the label layer is
split into buckets of half a zoom step by `fit_zoom` (about 12 layers today), each with `maxzoom = F` for its bucket.
Past its window a land's label isn't drawn at all, and freed space goes to the next name. Because MapLibre zoom
`interpolate` expressions require literal numeric stops (data-driven `['get', 'fit_zoom']` outputs are not valid inside
a `['zoom']` interpolation step), each bucket layer carries its own fade expression with **per-bucket literal zoom
stops** (fading in from `9.5` to `10`, solid through `F - 1`, and fading out cleanly to `F`).

### 3.4 Look

- Font: `Noto Sans Bold` from the same glyph server (falls back to `LABEL_FONT` if OpenFreeMap doesn't serve it; check
  during the build), 12 px at zoom 10 to 14 px at zoom 13. `text-max-width` 8 ems so long names wrap;
  `text-letter-spacing` 0.02.
- Colour: the type colour from `LOCATION_TYPE_COLORS`, darkened (`labelColor(type, scheme, basemap)`, pure) so it
  passes 4.5:1 against its halo. Light streets and topo: dark type colour, white halo 1.5 px. Dark mode and
  satellite (in either scheme, since the imagery is dark): white text, a halo in the darkened type colour.
- The name as the search gives it, with one clean-up (`labelName`, pure): drop a trailing parenthetical such as
  "(Outside of WMAS)". The type word ("WMA", "PFA") stays (open question 2).
- `symbol-sort-key`: bigger lands first (lower `fit_zoom`), so they win collisions.
- `text-padding` 4 px so names keep a little air from each other.

### 3.5 Which lands, and hover and focus

- Labels follow the outlines: only the results' lands (the same `shown` list as `outlineLayers`), on the public-land
  side's `HuntMap`. A filter change relabels with the shapes.
- The hovered land, and the land a card focused in the Both view, keep their label at opacity 1 until `F + 1`
  instead of `F`, so pointing at a big area while zoomed in still names it (open question 4). Its label moves to one
  extra layer of its own (`maxzoom = F + 1`), and the bucket layers leave it out. Touch devices have no
  hover, so this mostly helps desktop.

### 3.6 Lands without an outline

Lands with only a dot past zoom 10 (no published outline, or a tract whose only outline is its parent WMA's) get their
name to the right of the dot (`text-anchor: left`, `text-offset` [1, 0]), with a fixed `fit_zoom` of 13, so it fades
between zoom 12 and 13 as the surroundings fill in. Their anchor is the dot itself, so nothing new is needed from the
API. Recommended, but it adds names where there is no shape to read them against (open question 3).

### 3.7 Not in this plan

- **The area page map:** the page's heading names the area and the map shows only that land. No label.
- **The zone map** (statewide side): it already names counties.
- **Hiding the base map's own park names** where ours repeat them: the OpenFreeMap style is remote and loaded as a
  URL, so turning its layers off means editing it after load (`setLayoutProperty` by layer id). Look at screenshots
  first; do it only if the doubles look bad (open question 5).

## 4. API changes

- `domain/land-outlines.ts` or `services/public-lands.ts`: `labelPoint(geometry)` (largest part by area with
  `@turf/area`, then `polylabel` with a precision of 0.0005°) and `fitZoom(geometry)` (bounding box of the largest
  part, Web Mercator, `FIT_PIXELS = 400`, one decimal). Both pure, both unit-tested.
- `landOutlines()` adds to each feature's properties `label: [lon, lat]` and `fit_zoom: number`. `LandMapFeature`'s
  type grows with them; it reaches the Web through `rpc.ts` as today. Nothing else in the response changes. The
  response grows by about 5 KB raw.
- New dependencies: `polylabel` (Mapbox, ISC, no install scripts) and `@turf/area` (same family as the turf packages
  already used).
- No database change and no migration: the points are computed once into the cached response returned by
  `cachedLandOutlinesPayload(stores)`, so staff shape edits and seed loads automatically invalidate the cache and pick up
  new label points.

## 5. Web changes

- `Web/src/map/labels.ts` (new, pure):
  - `LABELS_SOURCE`, `LABEL_LAYER_PREFIX`, `LABEL_FADE` (the window constants).
  - `labelFeatures(outlines, results, outlined)`: a FeatureCollection of Points, one per result land: the outline's
    `label` and `fit_zoom` for outlined lands, the search point with `fit_zoom` 13 and `bare: true` for the others,
    each with `public_land_id`, `name` (`labelName`) and `location_type`.
  - `labelOpacity(zoom, fitZoom)`: the TS twin of the fade, for tests and `data-visible-labels`.
  - `labelLayers({ fitZooms, emphasised, scheme, basemap })`: the bucketed `symbol` layers (section 3.3), each with a
    per-bucket literal zoom-stop opacity expression built from `LABEL_FADE` and that bucket's fade-out `F`.
  - `labelName(name)`, `labelColor(type, scheme, basemap)`.
- `HuntMap`: a `Source id={LABELS_SOURCE}` with the label layers, added after the outline layers and before the
  location layers, so clusters and dots stay on top. `interactiveLayerIds` unchanged (labels take no clicks).
  `countRendered` also sets `data-visible-labels` (lands whose label is drawn with `labelOpacity > 0` at the current
  zoom) for e2e tests.
- `layers.ts`: nothing moves; `colorFor` and `LOCATION_TYPE_COLORS` are reused, so any location type gets its colour in
  one place.

## 6. Docs

- [DESIGN.md](../../DESIGN.md) Map section: the labels, the fade, collisions, the dot labels; screenshots `map-labels-desktop.png`
  (zoom 10 over north Georgia, several names) and `map-labels-phone.png` (one WMA, zoomed until its name has gone).
- [docs/architecture/web-features.md](../architecture/web-features.md) (and [CLAUDE.md](../../CLAUDE.md)): `labels.ts`, the
  outlines' `label` and `fit_zoom`, the bucketed layers and why, `data-visible-labels`.
- [docs/architecture/api-domain-features.md](../architecture/api-domain-features.md): the outlines response's two new
  properties and where they are cached.

## 7. Tests

- **API unit:** `labelPoint` lies inside the shape for every committed outline (`@turf/boolean-point-in-polygon`, a
  loop over `land-shapes.geojson`), including a crescent-shaped fixture where the centroid falls outside;
  `fitZoom` for a known box; `landOutlines()` returns both properties.
- **Web unit:** `labelOpacity` at the window's edges; `labelLayers` gives each bucket the right `maxzoom`, and its
  per-bucket opacity expression, evaluated with `@maplibre/maplibre-gl-style-spec`'s `createExpression` at a range of
  zooms, matches the bucket `LABEL_FADE` curve; `labelFeatures` (outlined, bare, not in the results); `labelName`;
  `labelColor` contrast for every type, scheme and base map.
- **e2e (phone and desktop):** at zoom 10 over a known WMA, `data-visible-labels` includes it; zoomed in past its
  `fit_zoom`, it doesn't; a click on the name opens the popup. Screenshots for DESIGN.md.

## 8. Build order

One PR, `feat/area-labels`: API properties and tests first, then `labels.ts`, then `HuntMap`, then docs and
screenshots. It needs nothing from other plans; all outlines already committed (DNR, federal, and Corps lakes) receive
labels automatically.

## 9. Open questions for Anthony

1. **Fade timing:** names fade out as the area grows from about 200 px to 400 px across. Earlier (gone at 200 px)
   or later (kept until it fills the map)? I'd start with 200–400 px and tune on screenshots.
2. **Type word:** keep "WMA" / "PFA" in the label ("Cohutta WMA"), or show just "Cohutta" and let the colour say the
   type? I'd keep it: colour alone isn't enough for everyone.
3. **Dot-only areas:** label them beside the dot too (recommended), or only shapes?
4. **Hover and focus:** keep the hovered or focused area's name a little longer while zoomed in (recommended), or
   fade every name the same way?
5. **The base map's own park names:** leave them, or hide the street map's park and forest labels where ours repeat
   them? I'd leave them unless the screenshots show doubles.
6. **Area page:** no label there (the heading names it). Do you want the neighbouring areas drawn and named on the
   area page's map instead? That would be a separate plan.
