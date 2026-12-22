# Plan: Google Maps and onX links on hunt cards

Status: **Done** (Dec 22, 2026), as `feat/map-quicklinks`, PR #164 (no migration).

> Historical record, kept for why the links point where they do. The current rules are in [DESIGN.md](../../DESIGN.md)
> (Hunt card) and [docs/architecture/web-features.md](../architecture/web-features.md) ("Outside map links").

## Why

Hunters plan a trip on this site, then drive there with Google Maps and scout the land in onX Hunt. Today they type
the place name into each app by hand. The area page has a Directions button that opens Google Maps, but the search
results don't. This plan gives each hunt card two links:

- **Google Maps:** driving directions to the land. They are built the same way as the area page's Directions
  (`directionsUrl` in `Web/src/area/seasons.ts`: `https://www.google.com/maps/dir/?api=1&destination=lat,lon`). The
  link names only the destination; the user's own location never goes into it.
- **onX:** the onX web map at the land, in the owner's format:
  `https://webmap.onxmaps.com/hunt/map/query/{lat},{lon},{zoom}/overview`, for example
  `https://webmap.onxmaps.com/hunt/map/query/32.409932,-83.776185,15.00/overview`.

The owner decided (Dec 21, 2026):

- The Google Maps link opens **driving directions**.
- The links go on **hunt cards only**, cluster cards included. Not in the map popup, on the area page or in the
  desktop table.
- Both links use the land's **access point where it is trusted**, by the same rule as the area page's Directions:
  - the locations-file point, when the land has no outline or the point lies within `ACCESS_MILES` (1 km) of it;
  - otherwise the map pin inside the outline.
- The onX zoom **fits the land's outline**. Lands without an outline open at zoom 15.

Hunts without a public land (statewide, zone and county rows) get no links.

## Branch

`feat/map-quicklinks`, in its own worktree from `origin/main`. No migration.

## Changes

### 1. API: one map target per land

In `API/src/infra/db/sqlite/public-land-store.ts`, add a store method `mapTargets(ids)` that returns
`Map<number, LandMapTarget>`. Declare it in `API/src/domain/stores.ts`:

```ts
/** Where links to outside map apps point for one land. */
export interface LandMapTarget {
  /** The access point where trusted, else the map pin. */
  readonly to: { readonly lat: number; readonly lon: number };
  /** West, south, east, north of all its polygon rows; null when it has none. */
  readonly bounds: readonly [number, number, number, number] | null;
}
```

- Build it beside `pointsSync`, from the same joined rows. Those rows already carry each geometry's bounding box
  (`minLat` to `maxLon`) and `source`.
  - The map pin comes from `interiorOf`.
  - The locations-file row (`CSV_SOURCE`) is the candidate access point.
  - The polygons come from `geometryCache()`, so no geometry is parsed per request.
- **One access rule for both places.** Move the access test out of `areaLand` (`API/src/services/public-lands.ts`)
  into a shared helper, `trustedAccess(point, polygons)`, which uses `distanceMiles` from `API/src/lib/geo.ts` and
  `ACCESS_MILES`. `areaLand` and `mapTargets` both call it, so the area page and the cards never disagree.

### 2. API: the hunt DTO

In `API/src/http/routes/hunts.ts`:

- `HuntDto` gains
  `land_map: { lat: number; lon: number; bounds: [number, number, number, number] | null } | null`.
  - `lat` and `lon` are the target's `to` point, rounded to 5 decimals (about 1 m), as `directionsUrl` does.
  - It is null when the hunt has no public land, or the land has no point.
- `huntSearchResponse` adds `stores.publicLands.mapTargets(landIds)` to its `Promise.all`, with the page's distinct
  `public_land_id`s. `toDto` takes the target as a new argument.
- **Other `toDto` callers.** Find every component that renders `HuntCard` (area page, invites, calendar day lists,
  marks). Each route whose hunts reach a card fills `land_map` the same way. Routes whose hunts never reach a card
  (the admin hunt list) pass null.

### 3. Web: the link addresses

Put the helpers in a new `Web/src/map/quicklinks.ts`:

- The Google link reuses `directionsUrl`.
- `onxUrl(target)` builds the onX link:
  - The centre is the middle of the bounds when there are bounds, else the `to` point.
  - The zoom is `fitZoom(bounds)`.
  - Format: `lat.toFixed(6),lon.toFixed(6),zoom.toFixed(2)`.
- `fitZoom(bounds)` gives the Web Mercator zoom that fits the bounds in a 360 × 560 px phone view with a 10% margin.
  It works out the zoom for the longitude span and for the projected latitude span, and takes the lower of the two.
  It clamps the result to 10–16, and returns 15 when there are no bounds.

### 4. Web: the cards

In `Web/src/components/results/HuntCard.tsx` and `ClusterCard.tsx`:

- In the bottom button row, after "Area page", add two links:
  - **Directions**, with `IconDirections` (as on the area page) and `aria-label="Directions in Google Maps"`;
  - **onX**, with `IconMap` and `aria-label="Open in onX Hunt"`.
- Both are `Button component="a"` with `variant="subtle"`, `size="compact-sm"`, `target="_blank"` and
  `rel="noreferrer"`.
- They show only when `hunt.land_map` is set. A cluster card uses its first hunt's target, because every hunt in it
  is at the same land.
- A click on either link must not also run the card's "Show on map". `isPlainCardClick`
  (`Web/src/components/results/cardClick.ts`) already ignores clicks on `a` elements; a test confirms it.
- The cards on the area page (`areaLink={false}`) keep both links. The page's own Directions button stays as it is.
- The line budget doesn't change: the links are buttons in the existing wrapping row, not data lines.

### 5. Offline and privacy

- `land_map` is public land data, so the offline copy of search results may keep it.
  `shouldDehydratePublicQuery` needs no change. The links themselves need a connection, which is expected.
- No user location goes into either link, and the search request doesn't change.

### 6. Docs

- `DESIGN.md`, hunt card section: the two links, when they show, and that they open outside the app.
  - Add a phone screenshot, `hunt-card-map-links-phone.png`, under `docs/design/screenshots/`, and name it there. It
    must stay under 1.25 MB.
- `docs/architecture/web-features.md`: the card links and the URL helpers.
- Wherever the `HuntDto` fields are described in `docs/architecture/` (likely `api-search-and-ranking.md`):
  `land_map`, and the shared access rule.

## Verification

- **API tests:**
  - `mapTargets` uses the locations-file point for a land with an outline and a point within 1 km of it.
  - It uses the map pin when that point is more than 1 km from the outline.
  - A land with only a point gets that point and null bounds.
  - A land with several polygons gets bounds that cover every piece.
  - `areaLand` still returns the same `access` (the existing area tests pass unchanged).
  - In the search response, hunts at a land carry `land_map` and statewide rows carry null.
- **Web tests:**
  - `onxUrl` and `fitZoom`:
    - the owner's example URL shape;
    - a small dove field opens at 16;
    - a large WMA opens at about 11–12;
    - a land with only a point opens at 15;
    - the centre comes from the bounds.
  - `HuntCard` shows both links with the right `href`s when `land_map` is set, and neither when it is null.
  - A click on either link doesn't call `onShowOnMap`.
- **Root checks:** `npm run check`, then `npm run test:e2e`.
  - Add to an existing card test that both links are present with `target="_blank"`.
  - The onX `href` must match
    `/webmap\.onxmaps\.com\/hunt\/map\/query\/-?\d+\.\d{6},-?\d+\.\d{6},\d+\.\d{2}\/overview/`.
- **By hand:**
  1. Run `npm run build`, then `npm start`.
  2. In a phone-sized window, open both links for a large WMA, a small dove field and a VPA without an outline.
  3. Check that onX frames each land, and that Google routes to the access road.
  4. On a real phone, check whether onX's web link opens the onX app, and note the result in the PR. This plan adds
     no app link of its own.

## How the build differed (Dec 22, 2026)

- **Bounds come from the stored boxes.** `mapTargets` reads the same joined rows as `pointsSync` (both now go through
  `shapeRowsSync` and `pinOf`), and takes each polygon row's `min_lat`…`max_lon` columns for the box. Only the
  access test uses the cached compiled geometries. `trustedAccess` takes compiled geometries; `areaLand` compiles its
  outline for it, as `distanceMiles` did before.
- **Only the search response fills `land_map`.** Every card in the app (search list, Both view, area page, calendar
  day list) shows hunts from `POST /api/hunts/search`, the one `toDto` caller besides the admin hunt list, which
  leaves it null. Invites and marks show no `HuntCard`.
- **One component for both cards.** `MapLinks` (`Web/src/components/results/MapLinks.tsx`) renders the two links;
  `googleMapsUrl` in `quicklinks.ts` is `directionsUrl`. Visible text is "Directions" and "onX", each with its
  icon; the `aria-label`s contain that text.
- **`fitZoom` uses 512 px tiles**, as web map libraries count zoom. A 0.12° × 0.1° WMA opens at about 10.9, a
  dove field at 16, a whole national forest at 10.
- **The e2e test uses the desktop Both view**, because the desktop List view is the table, which has no links.

## Not covered

- Links in the map popup, on the area page (beyond its existing Directions), in the desktop table, and in exports.
  The owner didn't choose these; add them later if asked.
- Apple Maps, or a choice of maps app.
