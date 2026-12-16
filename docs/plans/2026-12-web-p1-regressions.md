# Plan: Fix P1 web, map overlay, and offline mode regressions

<!-- plan
index: Fix P1 web, map overlay, and offline mode regressions
status: Todo
next: Build as `fix/web-p1-regressions` (no migration)
mockups: no
-->

Status: **Todo** (Dec 16, 2026). Branch: `fix/web-p1-regressions`.

Post-merge inspection of PRs #111, #113, and #114 on `origin/main` (`fd8493b`) uncovered concrete regressions and gaps in offline field mode, collapsible filter headings, mobile map viewport sizing, map overlay positioning, GPS error reporting, and missed auth/account query error states. None require a database migration.

---

## 1. Offline field mode & cache hygiene

### 1.1 Persist anonymous Deer, Bear, and Turkey (`Recommended`) searches offline

- `Web/src/app/queryPersist.ts` currently rejects every query containing a `recommended` sort (`hasRecommendedBody`), so signed-out hunters get zero offline caching for Georgia's top 3 game species (whose default sort — and Quick Filters — use `Recommended`).
- Add an explicit viewer scope (`'anon' | 'signed-in'`, derived from whether a user is signed in) to search, locations, and quick-filters query keys in `Web/src/api/queries.ts` (and `Web/src/marks/useMarks.ts`).
- Update `shouldDehydratePublicQuery` in `Web/src/app/queryPersist.ts` to allow `recommended`-sorted queries when `'anon'`, while still excluding all signed-in `recommended` searches and any query carrying `marks`.

### 1.2 Handle `fetchStatus === 'paused'` cleanly when offline without cache

- Under TanStack Query's default `networkMode: 'online'`, uncached queries started offline enter `status: 'pending', fetchStatus: 'paused'` (`isLoading: false, error: null`), causing `ResultsPane`, `HarvestPage`, and `CalendarPane` to render blank and `AreaPage` / `LoginPage` to spin indefinitely.
- Add a shared `isPausedWithoutData(query)` helper and reusable `OfflineUnavailableState` (`EmptyState` explaining _"You're offline and this view wasn't saved yet."_ with a Retry button once back online) and wire it into `Web/src/components/results/ResultsPane.tsx`, `Web/src/pages/HarvestPage.tsx`, `Web/src/components/calendar/CalendarPane.tsx`, `Web/src/pages/AreaPage.tsx`, and `Web/src/pages/auth/LoginPage.tsx`.

### 1.3 Service Worker `NetworkOnly` & privacy cleanup

- `Web/vite.config.ts`: match exact `/api/me` (`url.pathname === '/api/me' || url.pathname.startsWith('/api/me/')`) and `/api/auth-config` in the `NetworkOnly` runtime caching rule (currently `/api/me/` misses `GET /api/me`).
- `Web/src/main.tsx` / `Web/src/app/providers.ts`: scope 7-day `gcTime` to public persisted queries (`shouldDehydratePublicQuery`) rather than applying a 7-day `gcTime` globally to `admin` and `account` queries.
- `Web/src/marks/useMarks.ts` (`dropPersonalQueries`): also evict `['admin']` and `['account']` on user switch or session expiry.
- `Web/src/pages/SearchPage.tsx` (`onClearLocation`): evict cached `['hunts', ...]` and `['locations', ...]` queries carrying `lat`/`lon` so cleared GPS coordinates do not remain in IndexedDB for 7 days.

---

## 2. Remove duplicate visible headings in `CollapsibleFilter`

- `Web/src/components/filters/FilterPanel.tsx` renders visible labels (`Location type`, `Specialty`, `Hunt specifics`) inside `CollapsibleFilter`, while `MultiFilter.tsx`, `SpecialtyFilter.tsx`, and `HuntSpecificsFilter.tsx` render identical visible headings immediately below them.
- Add an optional `hideLabel?: boolean` prop to `Web/src/components/filters/MultiFilter.tsx`, `Web/src/components/filters/SpecialtyFilter.tsx`, and `Web/src/components/filters/HuntSpecificsFilter.tsx` (preserving `aria-label` so accessible names and existing tests stay intact), and pass `hideLabel` inside `CollapsibleFilter`.

---

## 3. Fix mobile Map viewport overflow & map overlay collisions

- **Prevent 100dvh overflow with `.quickRow` and `OfflineBanner`:** Replace hardcoded `height: calc(100dvh - var(--app-shell-header-height, 60px))` in `Web/src/pages/SearchPage.module.css` and `Web/src/pages/AreaPage.module.css` with a flex-column layout inside `AppShell.Main` (`flex: 1; min-height: 0` on `.fullMap` / `.split`), keeping bottom map scale and attributions inside the viewport.
- **Unify top-left overlays into a non-overlapping stack:** Consolidate `.topLeft` (`BasemapSwitch` + `Fit results` + `Locate me`), `.banner` (error / picking / unmapped / no-zone-map / GPS feedback), and `.mapBack` (`BackToCalendar`) inside a single top-left flex-column overlay container (`gap: 6px; right: 56px; pointer-events: none` wrapper with `pointer-events: auto` children) in `Web/src/components/map/HuntMap.tsx`, `Web/src/components/map/ZoneMap.tsx`, `Web/src/components/map/HuntMap.module.css`, and `Web/src/pages/SearchPage.module.css`. That eliminates wrapping overlaps in 1200–1360 px desktop Split view and the `top: 90px` banner-vs-legend collision on `<= 48em` phones (especially `ZoneMap`'s `"Map shows"` select + `Legend` button).

---

## 4. Error & GPS feedback + targeted PR #113 / #114 polish

- **GPS error feedback on `HuntMap` (`Web/src/components/map/HuntMap.tsx`):** Show `GEO_MESSAGES[geoStatus]` in the top-left overlay stack on `'denied' | 'unavailable' | 'timeout' | 'unsupported'` (dismissible) and disable `"Locate me"` when `'unsupported'`.
- **Missed query error states:** Render `QueryErrorAlert` with retry for `me.error` / `accounts.error` in `Web/src/components/calendar/MyHuntsPane.tsx`, `Web/src/pages/account/AccountPage.tsx`, `Web/src/pages/auth/SetPasswordPage.tsx`, and `Web/src/pages/auth/RegisterPage.tsx`.
- **Sync `BasemapSwitch` with transient `useBasemapFallback`:** Expose effective fallback state (or reset transient fallback when the user clicks `BasemapSwitch`) in `Web/src/map/useBasemapFallback.ts` and `Web/src/components/map/BasemapSwitch.tsx` so `"Streets"` does not stay highlighted while USGS Topo is active.
- **Reset `page` on quick-filter toggle-off:** In `Web/src/search/quickFilters.ts` (`clearQuickFilterSearch`), set `page: undefined` so toggling off a quick filter from page 2+ returns to page 1 cleanly.
- **Sticky drawer CTA edge padding:** Add matching negative horizontal/bottom margins (`marginInline: calc(var(--mantine-spacing-md) * -1); marginBottom: calc(var(--mantine-spacing-md) * -1); paddingInline: var(--mantine-spacing-md)`) to `.drawerCta` in `Web/src/components/layout/layout.module.css` so scrolled controls cannot peek below the sticky button in Mantine `Drawer.Body`.
- **`AreaMap` & fullscreen polish:** Pass `(min-width: 62em), true, { getInitialValueInEffect: false }` in `Web/src/components/area/AreaMap.tsx`; center initial view on `land.access` when `land.point` and `bounds` are absent; add `env(safe-area-inset-top)` padding, body scroll lock, and `role="dialog"` / `aria-modal` to `.expandedMap` in `Web/src/pages/AreaPage.tsx` and `Web/src/pages/AreaPage.module.css`.
- **Suppress `"Not Specified"` consistently:** Update `hogSeasonLines` (`Web/src/hogs/hogs.ts`) to use `huntTitle(s)` and `huntLabel` (`Web/src/harvest/labels.ts`) to omit `row.weaponType` when `isUnspecifiedWeapon(row.weaponType)`.

---

## 5. Verification

- **Unit & component tests (`Web/test/`):**
  - `Web/test/app/queryPersist.test.ts`: anonymous `recommended` searches persist, signed-in `recommended` searches are excluded, and private/admin queries keep short `gcTime`.
  - Filter panel test asserting each collapsible section renders only one visible heading and preserves accessible names.
  - Tests for `MyHuntsPane`, `AccountPage`, `SetPasswordPage`, `HuntMap` GPS error feedback, `clearQuickFilterSearch` page reset, `useBasemapFallback` reset on explicit basemap selection, and `hogSeasonLines`/`huntLabel` omitting `"Not Specified"`.
- **Playwright E2E (`Web/e2e/offline.spec.ts` + layout assertions):**
  - Extend `offline.spec.ts` to verify default Deer search (`Recommended` sort) loads offline and uncached offline views show the offline-unavailable empty state instead of a blank screen or endless spinner.
  - Verify mobile map height fits within `100dvh` and top-left map overlays do not collide with `BasemapSwitch` or `ZoneMap` legend at 1200 px Split and phone widths.
- Run `npm run check` and `npm run test:e2e`.
