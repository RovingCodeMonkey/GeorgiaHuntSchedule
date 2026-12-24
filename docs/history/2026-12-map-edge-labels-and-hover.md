# Plan: Boundary edge labels and desktop hover readout on the map

Status: **Done** (Dec 24, 2026), in one PR (no migration, Web only).

> Historical record, kept for the reasoning. The current rules are in [the map's screen file](../design/screens/map.md)
> and [Web features](../architecture/web-features.md) (Edge names, Hover readout).

## How the build differed

- **The edge names start at zoom 11.5, not 11.** They are invisible until 11.5 either way, and an invisible name still
  pushes the base map's road and town names away.
- **The names sit beside the edge, a place is tried every 100 px, not 320, and may bend by 45°, not 30.** On the edge, the line ran through the
  letters. At 320 px, Allatoona WMA's shoreline often got no name at all, because MapLibre skips a place that bends too much.
  An outline can still have none at some zooms: [a name on every straight side](../plans/2026-12-map-edge-names-on-every-side.md).
- **`LandNames` mounts the edge names**, not the outlines' source: they go under the names inside the areas, which must
  exist first, or MapLibre reports an error that the map takes for a base map that won't load.
- **A map that moves under a still mouse** (arrow keys, new results) looks up the area there again, or the readout would
  name one that has moved away.
- **The readout sits level with the legend's foot**, above the height of the attribution in the other corner, because the
  publishers' names can reach across a narrow map (the Both view).
- **Taps are told apart from the mouse** by time as well as by the media query: a laptop with a touchscreen has a fine
  pointer, and its browser sends mouse events after a tap.

## Why

PR #145 (`fix/map-labels-and-dots`) resolved the bulk of the map-label and dot-sizing issues: per-piece centroid
labels (`labelParts`), higher `FIT_PIXELS` (600), click-position popups (`selection.at`), and smaller zoom-scaled dots
over invisible 28 px hit targets.

Two small deep-zoom identification gaps remain:

1. **Off-centroid / deep-zoom edges lack a name.** Once zoomed past a piece's `fit_zoom` (or panned onto a corner or
   edge of a large WMA whose pole-of-inaccessibility anchor is offscreen), no area name appears on the map until you
   click.
2. **Hovering an outline doesn't guarantee a visible name on desktop.** Hovering thickens the border
   (`OUTLINE_HOVER_LAYER`) and extends interior centroid labels by `+1` zoom (`EMPHASIS_LABEL_LAYER`), which still
   leaves the area unnamed when the anchor is offscreen or zoomed past `fadeZoom + 1`.

## Changes

Web only, zero API change, zero database migration.

Files: `Web/src/map/labels.ts`, `Web/src/map/layers.ts`, `Web/src/components/map/HuntMap.tsx`,
`Web/src/components/map/HuntMap.module.css`

### 1. Boundary-following line labels at high zoom

- Keep `GET /api/public-lands/outlines` unchanged (`LandMapFeature.properties` remains
  `{ public_land_id, location_type, labels }`) so the outlines payload does not grow.
- In `HuntMap.tsx` (via a small pure helper in `Web/src/map/labels.ts` or `Web/src/map/layers.ts`), attach
  `name: labelName(land.properties.name)` onto outline features present in `byId` when building `outlineSource`.
- Add `OUTLINE_EDGE_LABEL_LAYER` on `OUTLINES_SOURCE`, filtered to `shown` lands, with:
  - `'symbol-placement': 'line'`
  - `'symbol-spacing': 320`
  - `'text-max-angle': 30`
  - `'text-size': 11`
  - `'text-field': ['get', 'name']`
  - `text-color` / `text-halo-color` reusing `labels.ts`'s `colorExpression` (`labelColor`, ≥ 4.5:1 halo contrast across
    light, dark, and satellite basemaps).
- Fade in smoothly as interior centroid labels begin fading out (`minzoom: LABEL_FADE.minFit - 0.5`, opacity
  `0 → 0.85` over zoom `11.5 → 12.5`), keeping interior trails clear while edges stay labelled.
- **Invariant:** Keep `OUTLINE_EDGE_LABEL_LAYER` **outside** `LABEL_LAYER_IDS` so `data-visible-labels` continues to
  track interior centroid fade-out and does not break the fade-out assertion in `Web/e2e/map-labels.spec.ts`. Expose a
  separate `data-visible-edge-labels` attribute on `HuntMap`'s root if needed for E2E verification.

### 2. Desktop hover readout pill

- When `hovered !== null` (set by `onMouseMove` on `OUTLINE_FILL_LAYER`, cleared on `onMouseLeave`) and neither a popup
  (`selection`) nor location picking (`picking`) is active, render a compact floating pill inside `HuntMap`'s `.root`
  showing the hovered land's name and its location-type badge (using `Web/src/map/typeBadge.ts` / `--type-badge-*`
  contrast-safe styles and Warm Paper CSS variables, never raw hex).
- Give the pill `pointer-events: none` and `aria-hidden="true"` — hover is purely visual reinforcement; every land
  remains accessible via the list and filters per [docs/design/screens/map.md](../design/screens/map.md).
- Position it so it never overlaps `topLeftStack`, `NavigationControl`, `ScaleControl`, `.legend`, or MapLibre's
  attribution (e.g. bottom-left above MapLibre's attribution/edge, hidden on touch/narrow viewports or only triggered
  by mouse hover).

## Compatibility & constraints

- Zero SQLite schema migration and zero API change.
- Preserves `DESIGN.md` rules 2 (location-type colours), 3 (map attributions), 6 (phone-first — hover pill does not
  clutter touch screens), and 7 (4.5:1 contrast, no map-only functionality).

## Verification & docs

- **Unit tests:** `Web/test/map/labels.test.ts` and `Web/test/map/layers.test.ts` covering the edge-label layer spec,
  contrast, and client-side outline name enrichment.
- **Playwright E2E:** Extend `Web/e2e/map-labels.spec.ts` to verify that edge labels appear after the interior
  centroid fades on a zoomed-in WMA edge (with the existing `data-visible-labels` fade-out check still passing) and
  that hovering an outline on desktop shows the hover readout pill with the area's name. Inspect light and dark
  screenshots on desktop and phone.
- Run `npm run check` and targeted `npm run test:e2e -- map-labels.spec.ts`.
- On merge: update [docs/design/screens/map.md](../design/screens/map.md) and
  [docs/architecture/web-features.md](../architecture/web-features.md), move this plan to `docs/history/`, and run
  `npm run plans`.

## Notes from the Dec 23 review

- Memoize client-side `name` enrichment on `(outlines, byId)` so it never re-runs on hover changes (pairs with Phase 0's
  `setFeatureState` hover refactor in [hot-path perf](../history/2026-12-hot-path-performance-and-pwa-hygiene.md)).
- Since that refactor the hovered land is state of `Web/src/components/map/LandNames.tsx`, not of `HuntMap`: put the
  readout pill beside it (or give the pill its own state the same way), so pointer moves still don't render the map.
- Guard the desktop hover pill with `@media (hover: hover) and (pointer: fine)` (and clear on touch) so tablet taps
  never leave a stuck pill, and check polygon interior-hole line labels visually on jagged river/multi-parcel WMAs.
