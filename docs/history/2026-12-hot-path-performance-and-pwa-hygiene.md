# Hot-path API/map performance, PWA precache hygiene, and a11y polish

Status: **Done** (Dec 23, 2026), in one PR (no migration). Phase 0 #3.

> Historical record, kept for the reasoning. The current rules are in [Web features](../architecture/web-features.md)
> (Hover, Full-window map, the service worker) and [API search and ranking](../architecture/api-search-and-ranking.md)
> (Server cache).

## How the build differed

- **The readout for the browser tests is switched on by `navigator.webdriver`**, not by a build flag. A flag would have
  meant testing other files than the ones visitors get. One thing in it was not only for tests: the ring of a card's
  preview read the idle zoom, so the map still keeps whether it is past `OUTLINE_ZOOM`.
- **The names of the hovered area can't follow a feature state** (they last longer through their layers' filters and
  zoom limits). They moved, with the hover itself, into a small component (`LandNames`), so the map, its markers and its
  popup aren't rendered for a pointer move; only the name layers are, when the area under the pointer changes.
- **Species-irrelevant reads were mostly skipped already:** acorns, antlers and nearby harvest return before any query
  without their animal. Only the rut query ran for a page without deer.
- **Area pages stay in the searches part of the cache** and are only stored a visit earlier (`keepFirst`), so its size
  limit still holds. All 189 areas together are 0.9 MB of the 32 (the biggest 93 kB). A first answer took 16 ms and a
  kept one 6 (medians on the owner's computer).
- **The trips pages already had their own expand hook**, used by the invite page too. The shared one replaced it, and
  leaves an Escape inside a card over the map to that card.
- **Friends and trips also joined `ON_DEMAND_ADDRESSES`:** pages left out of the offline copy must open from the network,
  or an app one release behind would ask for files that are gone.
- **The sortable headers' tooltips** opened only under a mouse; they now open on keyboard focus and a tap as well.

## Why

The Dec 23 codebase audit found several low-risk, high-value performance and mobile UX fixes that benefit every current
user and clear the runway for `open-registration`, `map-edge-labels-and-hover`, and Trips Stage 2:

- `HuntMap.tsx` runs 3× `queryRenderedFeatures` + 5 `setState`s on every `idle`/`onSourceData` solely for Playwright
  test attributes, and triggers full React re-renders + layer-spec rebuilds on every pointer hover.
- `GET /api/me` performs 7–8 sequential DB awaits (reading `user_settings` twice and calling `georgiaToday()` three
  times); `searchResponse` invokes all 10 enrichment services even on 0 results; `GET /api/admin/imports/:id` loads all
  imports and runs `.find()` in JS; `GET /api/public-lands/:id` uses 2-hit admission despite ~200 bounded lands.
- `Web/vite.precache.ts` precaches signed-in-only chunks (`friends`, `trips`) on every anonymous visitor's phone, and
  `Web/vite.config.ts` omits `/api/trips` from explicit `NetworkOnly`.
- `HuntsTable.tsx` uses native HTML `title=` tooltips (unusable on touch/keyboard), and `TripPage` expands its map
  dialog without locking body scroll or restoring focus (unlike `AreaPage`).

## Changes

Files: `Web/src/components/map/HuntMap.tsx`, `Web/src/map/layers.ts`, `API/src/http/routes/auth.ts`,
`API/src/http/routes/hunts.ts`, `API/src/http/routes/admin/imports.ts`, `API/src/http/routes/public-lands.ts`,
`Web/vite.precache.ts`, `Web/vite.config.ts`, `Web/src/components/results/HuntsTable.tsx`,
`Web/src/pages/trips/TripPage.tsx`, `Web/src/pages/AreaPage.tsx`, new `Web/src/hooks/useFullscreenMapDialog.ts`

### 1. `HuntMap` production overhead

- Gate `countRendered()` behind a dev/E2E flag (`import.meta.env.VITE_E2E` or test mode / lazy query hook) so
  production pan/zoom incurs zero `queryRenderedFeatures` queries or test-only `setState` calls.
- Move outline hover highlighting to MapLibre `setFeatureState` and direct canvas cursor updates so pointer movement
  stops re-rendering `HuntMap` or rebuilding layer arrays (cleanly preparing for `map-edge-labels-and-hover`).

### 2. API hot-path cleanup

- Consolidate `GET /api/me` (`API/src/http/routes/auth.ts`) to read `user_settings` once and compute `georgiaToday()`
  once inside a single `userBootstrap` read.
- In `searchResponse` (`API/src/http/routes/hunts.ts`): short-circuit enrichment when `result.hunts.length === 0`, and
  skip species-irrelevant enrichments (`huntAcorns` for non-Bear, `huntRuts`/`huntAntlers` for non-Deer).
- Replace `listImports().find()` in `GET /api/admin/imports/:id` with a dedicated `getImport(id)` store method.
- Cache `GET /api/public-lands/:id` on first hit (bounded ~200 lands) instead of 2-hit admission.

### 3. PWA precache & mobile a11y

- In `Web/vite.precache.ts`: exclude `friends` (and `trips` until Trips Stage 2 offline check-ins intentionally opt in)
  from anonymous first-load precache.
- In `Web/vite.config.ts`: add `/api/trips` to the explicit `NetworkOnly` runtime rule.
- In `Web/src/components/results/HuntsTable.tsx`: replace native HTML `title=` tooltips on `<Table.Th>` with
  accessible Mantine `<Tooltip>`s.
- Extract a shared `useFullscreenMapDialog` hook (body-scroll lock, `Escape` handling, focus return to toggle button)
  used by both `AreaPage.tsx` and `TripPage.tsx`.

## Compatibility & constraints

- Zero database migration, zero breaking API response changes.
- Preserve Playwright `data-rendered-*` / `data-visible-labels` attributes when running E2E tests.
- Keep `DESIGN.md` rules 6 (phone-first) and 7 (accessible names/tooltips) and `bundle-budget` within limits.

## Verification & docs

- API unit tests covering `GET /api/me` bootstrap read, empty-result search short-circuit, `getImport(id)`, and
  `GET /api/public-lands/:id` first-hit caching.
- Web unit tests covering `useFullscreenMapDialog` (scroll lock, Escape, focus return), `HuntsTable` tooltips, and
  `HuntMap` feature-state hover; verify `vite.precache.ts` exclusions.
- Run `npm run check`, `npm run build`, `node scripts/bundle-budget.mjs`, and targeted Playwright specs
  (`map-labels.spec.ts`, `area-page.spec.ts`, `a11y.spec.ts`).
- Update `docs/architecture/web-features.md` and `docs/architecture/api-search-and-ranking.md`; move this plan to
  `docs/history/` on merge and run `npm run plans`.
