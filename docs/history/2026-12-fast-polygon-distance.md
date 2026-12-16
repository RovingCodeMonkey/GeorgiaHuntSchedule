# Plan: Fast polygon distance and spatial caching

Status: **Done** (Dec 16, 2026), as PR #PR_NUMBER (`perf/fast-polygon-distance`).

> Historical record, kept for why distance search uses its own compiled engine rather than Turf or SQLite `geopoly`.
> The current rules are in [docs/architecture/api-search-and-ranking.md](../architecture/api-search-and-ranking.md)
> ("Spatial search"), [docs/architecture/api-data-sources.md](../architecture/api-data-sources.md) ("Ecoregions") and
> [docs/architecture/api-domain-features.md](../architecture/api-domain-features.md)
> (`GET /api/public-lands/outlines`); read those, not this, before changing them.

## How the build differed

- **Near ties are measured exactly.** Taking only the flat nearest point and measuring it was off by up to 0.03 mi
  against Turf for points 200–250 miles away: flat degrees rank near-tied edges of a far part wrongly. Every segment
  within 1% of the flat nearest (plus about 0.07 mi) is now measured by haversine; the largest difference over every
  committed outline is 0.0013 mi.
- **Timings on the build machine (a slow laptop):** all 196 outlines in 3–6 ms (Turf about 600–900 ms; the plan's
  0.78 ms was the flat-only engine on a faster machine), within 50 miles of Atlanta about 0.6 ms, the cache built in
  about 8–13 ms on the first search.
- **The cache serves more than searches.** `geometries(id)` (the area page, staff's shapes, ecoregion seeding) reads it
  too: per-land GeoJSON parsing was 246 ms of each boot's ecoregion step.
- **Ecoregions use the compiled shapes.** The bounding-box filter alone took the step from about 580 to 400 ms; the
  remaining time was the cache miss above and Turf's point-in-polygon on big outlines. With `compiledContains` the
  step takes about 100 ms when anything changed. The fingerprint hashes outline row ids rather than coordinates (rows
  are `AUTOINCREMENT` and every rewrite inserts new ones), so an unchanged boot takes about 30 ms.
- **The outlines route's 304 moved into a middleware** (`revalidateOutlines`): a 304 returned by the handler itself
  made the RPC client's body type `unknown`, even with the 200 typed.
- `@turf/distance` and `@turf/point-to-polygon-distance` moved to devDependencies (only the tests use them);
  `@turf/helpers` was dropped.

After PRs #108 and #109 expanded `API/seed/land-shapes.geojson` to **2.61 MB** (196 public lands, 1,742 polygon parts, up to 229 parts per feature, **396 interior holes** across 33 lands, and **123,190 vertices**), empirical benchmarks against `origin/main` (`fd8493b`) show that distance search is now the single largest hot-path CPU bottleneck in the API:

- `landHits()` (`API/src/infra/db/sqlite/public-land-store.ts`) calling `@turf/point-to-polygon-distance` takes **874–934 ms warm** for an `"Any distance"` search (all 196 lands) and **497 ms warm** for 40 candidates within 50 miles of Atlanta. In desktop `Both` (split) view with location enabled, List and Map queries run concurrently (~1.8 s of synchronous Node.js event-loop work per filter change).
- On `"Any distance"` searches, `landHits()` still selects the 2.6 MB `geojson` TEXT column from SQLite on every request before hitting the `parsedGeometries` cache added in PR #112.
- On startup, `seedLandEcoregions()` (`API/src/services/mast.ts`) samples an 8×8 grid over every outlined land and linearly tests all 96 EPA ecoregion polygons without bounding-box pre-checks (~**476 ms** on every boot).
- Two small follow-ups from PRs #112 and #114 also belong in this API PR: `GET /api/public-lands/outlines` dropped its Hono RPC return type via `c.body(...)`, and `GET /` / `GET /index.html` miss `Cache-Control: no-cache` in `API/src/http/web.ts`.

## Why SQLite `geopoly` was evaluated and rejected

Live inspection of `better-sqlite3` (`13.2.0`) via `PRAGMA compile_options` confirms `ENABLE_GEOPOLY` is built in alongside `ENABLE_RTREE`. However, `geopoly` does not fit this workload:

1. **No distance function:** `pragma_function_list` exposes overlap/containment (`geopoly_contains_point`, `geopoly_overlap`, `geopoly_within`, `geopoly_area`, `geopoly_bbox`), not point-to-polygon distance. It cannot compute miles for `Nearest`, `distance_miles`, or `Recommended` closeness (`1 / (1 + miles / 60)`).
2. **No interior holes:** `geopoly` supports simple outer rings only; 33 lands have 396 interior holes (forest inholdings, Corps cutouts), requiring manual hole rows and `NOT EXISTS` subtraction.
3. **Planar 32-bit float degrees:** Coordinates suffer ~19% east–west aspect distortion at Georgia's latitude (~33°N), warping `geopoly_regular` circles unless projected/scaled manually.
4. **No boolean geometry ops:** Offline outline assembly (`API/src/services/land-outline-build.ts`) still requires `@turf/intersect` and `@turf/difference`.

**Chosen architecture:** Keep SQLite `R*Tree` as the durable DB spatial index and pair it with an in-memory compiled flat `Float64Array` distance engine in `API/src/lib/geo.ts` plus full cached geometry rows in `SqlitePublicLandStore`. Measured warm time across all 196 lands drops from **893 ms → 0.78 ms** (**~1,145× faster**), with ~19 ms one-time compile cost, ~2 MB memory footprint, exact hole handling, `< 0.001 mi` max error against Turf (with midpoint `cos(lat)`), zero new dependencies, and SQLite/Postgres portability.

---

## 1. Compiled polygon distance engine (`API/src/lib/geo.ts`)

- Export `CompiledGeometry`, `compileGeometry(geometry: LandGeometry): CompiledGeometry`, and `compiledDistanceMiles(lat: number, lon: number, compiled: CompiledGeometry, maxMiles?: number): number`.
- For each polygon part, precompute:
  - bounding box `[minLon, minLat, maxLon, maxLat]`, `midLat = (minLat + maxLat) / 2`;
  - flat `Float64Array` vertex pairs (`[lon0, lat0, lon1, lat1, ...]`) for `rings[0]` (outer ring) and `rings[1..]` (interior holes).
- In `compiledDistanceMiles`:
  - Prune polygon parts whose bounding-box lower-bound distance exceeds `min(bestD2, maxMilesBound2)`, keeping a small conservative margin on `maxMilesBound2` so boundary geometries near `radiusMiles` are never falsely skipped.
  - Only when `(lon, lat)` falls inside a part's bounding box, run ray-casting `pointInRing` on `rings[0]` and verify `(lon, lat)` is outside every hole `rings[1..]`; return `0` immediately if inside.
  - Otherwise scan segments in scaled `(dx * cosMidLat, dy)` space across outer and hole rings using `cosMidLat = Math.cos(((lat + part.midLat) / 2) * DEG_TO_RAD)` and compute exact Haversine (`EARTH_MILES = 3958.7613`) once on the winning closest point.
- Update `distanceMiles(lat, lon, geometry)` to use `compileGeometry` + `compiledDistanceMiles` (or accept a precompiled geometry), accelerating `areaLand()` (`API/src/services/public-lands.ts`) and `API/src/cli/import-land-shapes.ts` as well.

## 2. Cache full geometry rows in `SqlitePublicLandStore` (`API/src/infra/db/sqlite/public-land-store.ts`)

- Replace `parsedGeometries: Map<number, LandGeometry>` with an in-memory cache of active geometry rows (`{ id, landId, source, kind, geometry, compiled }[]` plus `Map<number, CachedGeometryRow>`), cleared by `invalidateGeometryCache()` (already triggered on land/geometry writes and wired from `SqliteLandOutlineStore` via `onGeometryChange` in `API/src/infra/db/index.ts`).
- Update `landHits()`:
  - When `radius === Infinity` (`"Any distance"`), iterate the cached in-memory array directly without querying SQLite `geojson` TEXT blobs on every request.
  - When `radius` is finite, query only `SELECT r.id FROM public_land_geometry_rtree r WHERE ...`, resolve each `id` from the cached map, and pass `radius` as `maxMiles` into `compiledDistanceMiles`.
- Change `mapOutlinesSync()` return type to `readonly LandMapOutline[]` so callers cannot accidentally mutate the cached array.

## 3. Speed up startup `seedLandEcoregions()` (`API/src/services/mast.ts`, `API/src/bootstrap.ts`)

- Precompute `[west, south, east, north]` bounding boxes for all 96 features in `ga-ecoregions.geojson` and filter by bbox before `booleanPointInPolygon` (cuts computation from ~476 ms to ~15 ms).
- Store a combined fingerprint of `land-shapes`, `ga-ecoregions`, and active land/geometry versions in `seed_files` so unchanged boots skip rewriting `land_ecoregions` completely while still refreshing whenever outlines, lands, or ecoregions change.

## 4. Restore Hono RPC type safety & weak ETag on `/api/public-lands/outlines`

- In `API/src/http/routes/public-lands.ts`: restore `TypedResponse<LandOutlinesResponse, 200, 'json'>` on `GET /api/public-lands/outlines` so `Web/src/api/queries.ts` regains strict compile-time RPC verification instead of `Promise<any>` from `c.body(...)`.
- In `API/src/services/public-lands.ts`: emit a weak ETag (`W/"..."`) from `cachedLandOutlinesPayload()` because `compress()` serves both gzip and identity representations for the same hash (`ifNoneMatchMatches` already strips `W/`).

## 5. Ensure `GET /` and `GET /index.html` send `Cache-Control: no-cache`

- In `API/src/http/web.ts`: add `'/'` and `'/index.html'` to `NO_CACHE_STATIC` so `serveStatic({ root })` sets `Cache-Control: no-cache` on root HTML requests (matching SPA fallback routes and ensuring browsers see new PWA shells promptly after deploys).

## 6. Verification

- **`API/test/lib/geo.test.ts`:** Cross-check `compiledDistanceMiles` against `@turf/point-to-polygon-distance` across all 196 real outlines in `API/seed/land-shapes.geojson` covering points inside polygons, inside interior holes, on/near boundaries, and 0–250 miles away (assert exact `0` inside polygons, positive distance inside holes, and max difference `< 0.005 mi`).
- **`API/test/infra/db/public-land-store.test.ts`:** Verify `landHits()` returns identical results with and without radius using the geometry cache and invalidates properly on geometry/outline updates.
- **`API/test/http/rpc-and-web.test.ts`:** Verify `GET /` and `GET /index.html` include `Cache-Control: no-cache`.
- Run `npm run check`.
