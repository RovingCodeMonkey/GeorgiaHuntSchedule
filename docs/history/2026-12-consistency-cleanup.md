# Plan: consistency cleanup after the harvest and area pages

Status: **done** (Dec 4, 2026). Items 1–2 merged as PR #10; 3, 4 and 7 as PR #14
(`refactor/shared-states-and-labels`); 6 as PR #15 (`refactor/api-tidy`); 5 as PR #16 (`refactor/map-setup`).

> Historical record, kept for why the shared page shell, error and empty states, harvest labels and map set-up exist.
> The current rules are in the root and API `CLAUDE.md` files ("Shared page pieces", "Map", "One public land"); read
> those, not this, before changing them.
>
> **How the build differed from this plan:** two points of item 2 were left on purpose (no
> `useUrlStateController`; `harvestFromSearch` still writes `season`), as item 2 explains. The tests listed at the end
> were all added.

Found by a read-only architecture audit after PRs #4 and #6. None of these is a bug a
user sees today; they are duplication and drift that make the next page (the season calendar) harder to build the
same way. The small bugs the audit found are fixed separately (`fix/area-harvest-review`).

Do them as two or three `refactor/…` PRs, each behaviour-neutral, with `npm run check` and `npm run test:e2e`. The
first two items help the calendar most, so do them before or with it.

## 1. One filtered-page shell (Web): done in PR #10

`HarvestPage.tsx` copies `SearchPage.tsx`'s shell almost line for line: header and scope-bar heights, the AppShell with
a 340px navbar from `lg`, the scope bar, and the filters Drawer with its "Show N" button. It even imports
`SearchPage.module.css`. `HEADER_HEIGHT = 60` is declared in four files.

- Extract `components/layout/FilteredPageShell.tsx` (header, scope bar, sidebar or drawer, main) and a shared
  `layout.module.css` (`safeBottom`, `scopeBar`, `split`). `AreaPage.module.css` repeats `.safeBottom` too.
- Share one `HEADER_HEIGHT`.
- Extract `SeasonSelect` (the year picker, with full labels on wide screens and short ones on phones) from
  `Header.tsx`, and use it on the area page.

## 2. URL state helpers (Web): done in PR #10, with two exceptions

PR #10 added `compactSearch` / `withPatch` (`search/url.ts`), `PagerRow`, the shared `DEFAULT_PAGE_SIZE` and
`searchFromHarvest(state, scope)`. Two points were left on purpose:

- No `useUrlStateController(route)`: the search and harvest pages each keep small `update` / `reset` callbacks over
  `withPatch`, because their resets keep different fields. Revisit if a third page needs the same.
- `harvestFromSearch` still writes `season` even when it is the latest: the link then names the season it opens, and
  the e2e tests expect `season=2025`. Change it only together with those tests.

The original findings:

- `HarvestPage.tsx`'s `compact()` copies `search/useSearchState.ts` (cast included), and its `update`/`reset`
  callbacks copy `useSearchController`. Export one `compactSearch<T>` and a `useUrlStateController(route)`.
- `DEFAULT_PAGE_SIZE = 25` is declared again in `HarvestPage.tsx`; the pager block copies `ResultsPane.tsx`. Reuse
  the constant from `search/request.ts` and extract `PagerRow`.
- `harvestFromSearch` always writes `season`, even the latest, which breaks "latest means absent" and caches the
  same season under two keys. Leave it out when it's the latest.
- The rule that the Statewide side drops land filters lives in `HarvestPage.tsx`; move it into
  `searchFromHarvest(state, scope)` in `harvest/links.ts`, where it is tested.

## 3. Shared error and empty states (Web): done in `refactor/shared-states-and-labels`

- Error alerts differ: `ResultsPane` shows the message, the request id and "Try again"; `HarvestPage` has no request
  id; the area page has neither, and only `ResultsPane` shows the offline note. Add one
  `components/QueryErrorAlert.tsx` (`error`, `onRetry`) and use it on all three pages.
- Empty states are written three ways (`HarvestPage`'s local `EmptyState`, the area page's `NotFound`, inline in
  `ResultsPane`). Add `components/EmptyState.tsx`.
- No page sets `document.title`, so a shared area link's tab says "Georgia Hunting Seasons". Add `useDocumentTitle`
  (area name, "Harvest results", the search).

## 4. Harvest labels in one place (Web): done in `refactor/shared-states-and-labels`

- `percentLabel` lives in `components/results/harvest.ts` but is used by the harvest components; move it with the
  other wording to `harvest/labels.ts` (or `search/format.ts`).
- `gameNoun` is written twice; "bucks · does" three times (`HarvestCard`, `HarvestTiles`, `AreaHarvest`); "hunter(s)"
  is pluralised by hand instead of `countLabel`; the source note is near-identical in `HarvestPage` and
  `AreaHarvest`. Put each in `harvest/labels.ts`.
- `HarvestTable` copies `HuntsTable`'s sortable header and borrows its CSS module. Extract `SortableTh` (and add
  `aria-sort` to `HuntsTable` on the way). `AreaHarvest` repeats `HarvestTable`'s row cells: extract
  `HarvestRowCells`.
- `area/schema.ts` and `area/harvest.ts` write `['Deer', 'Bear']` instead of `HARVEST_ANIMALS`; `PlaceLink`'s search
  type is written out instead of `Pick<AreaSearch, …>`.
- Small repeats: "animal · weapon" (`huntTitle` vs `HuntCard`), the `'ddd MMM D'` format, `countiesLabel` sitting
  untested in `AreaPage.tsx`.
- `harvest/labels.ts` has no unit tests; add them.

## 5. Shared map setup (Web): done in `refactor/map-setup`

Four maps (`HuntMap`, `ZoneMap`, `AreaMap`, admin `LandShapesMap`) each repeat `setWorkerUrl`, the basemap
`SegmentedControl` (with an `as Basemap[]` cast) and the fallback to Topo when the style fails. They have drifted:

- `ZoneMap` lacks the `!isStyleLoaded()` guard, so any tile error swaps the base map.
- `LandShapesMap` has no switch, fallback, scale or attribution setting.
- Three bounds helpers exist (`AreaMap`'s `outlineBounds`, `LandShapesMap`'s and `map/layers.ts`'s `boundsOf`).

Add `map/setup.ts` (worker), a `BasemapSwitch` component, a `useBasemapFallback(mapRef)` hook and one tested
`geometryBounds` in `map/layers.ts`.

## 6. API tidying: done in `refactor/api-tidy`

- `GET /api/public-lands/:id` builds its DTO in the route from three store calls; move it to
  `services/public-lands.ts`, as `hunts.ts` does.
- The public route imports `IdParamSchema` from `domain/admin.ts`; move the schema to a neutral domain module.
- `HarvestStat.locationType` is `string | null`; use `LocationType | null` like `PublicLandDto`.

## 7. Accessibility and small things: done in `refactor/shared-states-and-labels`

(`PageShell.tsx` now uses `AnchorLink`, done in PR #10.)

- `aria-label` on plain `div`s (`HarvestTiles`, `HarvestChips`, the older `ActiveChips`) is ignored by screen readers:
  add `role="group"`.
- `ScopeSwitch` is labelled "Hunts to search" but now holds Harvest too; rename it.
- Section labels mix `aria-label` and `aria-labelledby` with fixed ids; use `aria-labelledby` with `useId()`.
- `PageShell.tsx` uses `Anchor component={Link}`, which CLAUDE.md rules out; use `AnchorLink`.
- `admin/api.ts` hand-writes a `LandShapes` type with a cast; type it from `rpc.ts`.
- `usePublicLand` (public) shares a name with the admin hook of a different type; rename it `useAreaLand`.

## Tests to add on the way

- Page tests for error states (a failed land or harvest request, Try again), the area page's Back and year picker.
- API: `GET /api/public-lands/:id` drops point shapes from `outline` and keeps polygons.
- e2e: the area page's Notes tab and "Hunts in the search".
