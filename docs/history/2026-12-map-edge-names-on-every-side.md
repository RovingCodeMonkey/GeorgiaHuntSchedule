# Plan: A name on every straight side of an area's edge

Status: **Done** (Dec 25, 2026), on `feat/map-edge-sides` (no migration, Web only).

> Historical record, kept for the reasoning. The current rules are in [the map's screen file](../design/screens/map.md)
> and [Web features](../architecture/web-features.md) (Edge names).

Left over from [edge names and the hover readout](2026-12-map-edge-labels-and-hover.md).

## How the build differed

- **Thresholds:** corners sharper than `30°`, drift beyond `35°` from a run's starting bearing, cumulative bend above
  `45°` (matching MapLibre's `text-max-angle`), and a `200 m` minimum run length. At zoom 16 (~2 m/px at 33° N) a
  100 px name still needs ~200 m of edge, and raising the floor from `80 m` cut the generated `LineString` count by ~51%
  (`54,728` → `26,976` runs across all 196 unsimplified outlines in `API/seed/land-shapes.geojson`; `18.9 ms` vs.
  `40.8 ms` on desktop Node, and faster on the API's simplified outlines).

## Why

Close in, an area's name follows its outline's edge. MapLibre tries fixed places along the line and skips one where the
name would bend too much. An outline of short sides can have every try fall on a bend, so no name shows until the next
zoom level: Blanton Creek WMA has none between zoom 12 and 13, though its north side has room. The area under a mouse is
named in the corner, but a phone has only a tap.

## What to change (Web only)

- `Web/src/map/labels.ts`: a pure helper that cuts each result's outline into its nearly straight runs, as lines carrying
  the land's name and type.
- A source of its own for them, and `edgeLabelLayer` on it with `symbol-placement: 'line-center'`: one name in the middle
  of each run that has room. Tiles cut long runs, so those repeat by themselves.
- Compute it once per search result (memoized like `namedOutlines`), and measure the time for all outlines on a phone.

## How to test it

- Unit tests for the runs: a square, a shoreline, a ring that starts in the middle of a side.
- `e2e/map-labels.spec.ts`: Blanton Creek's north side is named at zoom 12.5.
- By eye: Allatoona and Lake Seminole at zooms 12 to 15, for too many names as well as too few.
