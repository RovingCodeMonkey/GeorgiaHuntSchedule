# Plan: Fix P1 web, map overlay, and offline mode regressions

> **Historical record** (December 2026). The current rules are in [DESIGN.md](../../DESIGN.md), [CLAUDE.md](../../CLAUDE.md),
> and [docs/architecture/web-features.md](../architecture/web-features.md).

Status: **Done** (Dec 16, 2026). Built as `fix/web-p1-regressions`.

Post-merge inspection of PRs #111, #113, and #114 on `origin/main` (`fd8493b`) uncovered concrete regressions and gaps in offline field mode, collapsible filter headings, mobile map viewport sizing, map overlay positioning, GPS error reporting, and missed auth/account query error states. None require a database migration.

## How the build differed from the plan

- **Safe offline/signed-in race prevention (`useViewerScope`):** Returning `{ scope: 'anon' | 'signed-in', ready: boolean }` waits for `/api/me` when online (`ready: false` while still reading any hydrated `'anon'` cache), while treating offline/paused/errored `/api/me` as `'anon'` (`ready: true`), preventing signed-in searches from ever firing under `'anon'` during cold reloads. Also applied `viewer.scope` uniformly to `useCalendarSpans` and `useHuntNames` in addition to `useHuntSearch`, `useHuntLocations`, and `useQuickFilters`.
- **Placeholder-aware offline detection (`isPausedWithoutData` in `src/api/queryState.ts`):** Treated `query.isPlaceholderData === true` alongside `data === undefined` when `fetchStatus === 'paused'` so switching filters/weeks offline to an uncached query shows `OfflineUnavailableState` instead of freezing stale placeholder results. Also handled `resolved.seasonsPaused` in `useSearchState` / `SearchPage` when offline with no cached `['filters', 'all']`, plus each tab/land layer in `AreaPage`.
- **All four `BasemapSwitch` callers & `AreaMap` access marker:** Synced `useBasemapFallback`'s `resetFallback` across `HuntMap`, `ZoneMap`, `AreaMap`, and admin `LandShapesMap`, and rendered the fallback access `<Marker>` when `AreaMap` centers on `land.access` (`point: null`, `outline: []`).
- **Native body overflow lock & phone banner width:** Used a saved/restored `document.body.style.overflow = 'hidden'` effect keyed on `isMapExpanded = !isDesktop && expandedMap` (since `@mantine/hooks` exports no scroll-lock hook), and added `max-width: calc(100% - 40px)` on `@media (max-width: 62em)` `.banner` so wide phone banners clear the collapsed Legend button at `top: 90px`.

---

## 1. Offline field mode & cache hygiene

### 1.1 Persist anonymous Deer, Bear, and Turkey (`Recommended`) searches offline

- `Web/src/app/queryPersist.ts` previously rejected every query containing a `recommended` sort (`hasRecommendedBody`), so signed-out hunters got zero offline caching for Georgia's top 3 game species.
- Added an explicit viewer scope (`'anon' | 'signed-in'`, derived from `useViewerScope`) to search, locations, names, calendar, and quick-filters query keys in `Web/src/api/queries.ts` (and `Web/src/marks/useMarks.ts`).
- Updated `shouldDehydratePublicQuery` in `Web/src/app/queryPersist.ts` to allow `recommended`-sorted queries when `'anon'`, while still excluding all signed-in or unscoped `recommended` searches and any query carrying `marks`.

### 1.2 Handle `fetchStatus === 'paused'` cleanly when offline without cache

- Added shared `isPausedWithoutData(query)` (`Web/src/api/queryState.ts`) and reusable `OfflineUnavailableState` (`Web/src/components/OfflineUnavailableState.tsx`) and wired them into `Web/src/search/useSearchState.ts`, `Web/src/pages/SearchPage.tsx`, `Web/src/components/results/ResultsPane.tsx`, `Web/src/pages/HarvestPage.tsx`, `Web/src/components/calendar/CalendarPane.tsx`, `Web/src/pages/AreaPage.tsx`, and `Web/src/pages/auth/LoginPage.tsx`.

### 1.3 Service Worker `NetworkOnly` & privacy cleanup

- `Web/vite.config.ts`: matched exact `/api/me` (`url.pathname === '/api/me' || url.pathname.startsWith('/api/me/')`) and `/api/auth-config` in the `NetworkOnly` runtime caching rule.
- `Web/src/main.tsx`, `Web/src/app/providers.ts`, and `Web/src/app/App.tsx`: scoped 7-day `gcTime` to public/`'anon'` query defaults (`PUBLIC_GC_QUERY_KEYS`) rather than globally applying 7-day `gcTime` to `admin` and `account` queries.
- `Web/src/marks/useMarks.ts` (`dropPersonalQueries`): evicts `['admin']`, `['account']`, and `'signed-in'` queries on user switch or session expiry while keeping `'anon'` offline caches.
- `Web/src/pages/SearchPage.tsx` (`onClearLocation`): evicts cached `['hunts', ...]` and `['locations', ...]` queries carrying `lat`/`lon` (`hasLocationBody`).

---

## 2. Remove duplicate visible headings in `CollapsibleFilter`

- Added optional `hideLabel?: boolean` prop to `Web/src/components/filters/MultiFilter.tsx`, `Web/src/components/filters/SpecialtyFilter.tsx`, and `Web/src/components/filters/HuntSpecificsFilter.tsx` (preserving `aria-label` so accessible names and tests stay intact), and passed `hideLabel` inside `CollapsibleFilter` (`Web/src/components/filters/FilterPanel.tsx`).

---

## 3. Fix mobile Map viewport overflow & map overlay collisions

- Replaced hardcoded `height: calc(100dvh - var(--app-shell-header-height, 60px))` on `.fullMap` and `.split` in `Web/src/pages/SearchPage.module.css` and `Web/src/pages/AreaPage.module.css` with an opt-in `.mainFill` flex-column layout on `AppShell.Main` (`fillViewport` in `FilteredPageShell.tsx` and `AreaPage.tsx`, `min-height: 0` on `.root` / `.fullMap` / `.split`).
- Consolidated `.topLeftRow` (`BasemapSwitch` + `Fit results` + `Locate me`), `{topLeftExtra}` (`BackToCalendar`), GPS alert, and `.banner` inside `.topLeftStack` (`pointer-events: none` wrapper with `pointer-events: auto` children) in `Web/src/components/map/HuntMap.tsx`, `Web/src/components/map/ZoneMap.tsx`, and `Web/src/components/map/HuntMap.module.css`.

---

## 4. Error & GPS feedback + targeted PR #113 / #114 polish

- Showed dismissible `GEO_MESSAGES[geoStatus]` alerts in `HuntMap` (`disabled={geoStatus === 'unsupported'}` on `"Locate me"`).
- Rendered `QueryErrorAlert` with retry for `me.error` / `accounts.error` in `MyHuntsPane.tsx`, `AccountPage.tsx`, `SetPasswordPage.tsx`, and `RegisterPage.tsx`.
- Exposed `resetFallback` from `useBasemapFallback.ts` and synced `BasemapSwitch.tsx` across `HuntMap`, `ZoneMap`, `AreaMap`, and `LandShapesMap`.
- Reset `page: undefined` in `clearQuickFilterSearch` (`Web/src/search/quickFilters.ts`).
- Matched `.drawerCta` negative inline/bottom margins and padding with `var(--mb-padding, var(--mantine-spacing-md))` in `Web/src/components/layout/layout.module.css`.
- Passed `true, { getInitialValueInEffect: false }` to `useMediaQuery` in `AreaMap.tsx`, centered initial view and marker on `land.access` when `land.point` and `bounds` are absent, and added safe-area top padding, body scroll lock, and `role="dialog"` / `aria-modal` on `.expandedMap` in `AreaPage.tsx` and `AreaPage.module.css`.
- Updated `hogSeasonLines` (`Web/src/hogs/hogs.ts`) to use `huntTitle(s)` and `huntLabel` (`Web/src/harvest/labels.ts`) to omit `row.weaponType` when `isUnspecifiedWeapon(row.weaponType)`.
