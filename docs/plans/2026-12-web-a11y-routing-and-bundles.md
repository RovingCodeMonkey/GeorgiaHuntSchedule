# Plan: Improve web accessibility, routing, and MapLibre splitting

<!-- plan
index: Improve web accessibility, routing, and MapLibre splitting
status: Todo
next: Build as `fix/web-a11y-routing-and-bundles` (no migration)
mockups: no
-->

Status: **Todo** (Dec 16, 2026). Branch: `fix/web-a11y-routing-and-bundles` (no database migration).

## Problem & Goals

Code review and production bundle inspection on `main` (`9eb7db6`) identified accessibility gaps for touch/reduced-motion users, incomplete route fallbacks and document titles, and an oversized MapLibre asset group:

- **Touch-inaccessible timeline and rut tooltips (`Web/src/components/area/AreaRut.tsx`, `Web/src/components/area/SeasonTimeline.tsx`):** Both components wrap `<span role="img" tabIndex={0}>` bands/bars in Mantine's `<Tooltip label={...} withArrow>`. Unlike `FriendBubbles.tsx` (which uses interactive `<Popover>` triggers), default `<Tooltip>` relies on hover/focus and does not open cleanly on touch tap on phones/tablets.
- **No `prefers-reduced-motion` handling (`Web/src/styles.css`, `Web/src/components/map/`):** Searching `Web/src` finds zero `prefers-reduced-motion` media queries or `matchMedia` checks, so smooth CSS transitions and MapLibre `flyTo` / `fitBounds` animations always animate even when OS reduced motion is enabled.
- **Incomplete document titles across routes (`Web/src/pages/`):** `useDocumentTitle` is wired in `SearchPage.tsx`, `AreaPage.tsx`, `HarvestPage.tsx`, and `FriendsPage.tsx`, but omitted on `AccountPage.tsx`, `/login`, `/register`, `/forgot-password`, `/set-password`, and `/admin/*` routes.
- **Missing router pending and 404 fallbacks (`Web/src/app/router.tsx`):** `createRootRouteWithContext` configures `errorComponent: ErrorScreen` without `defaultPendingComponent` or `defaultNotFoundComponent`, leaving lazy route chunks without a pending indicator and unknown URLs without a recovery screen.
- **MapLibre (`1.1 MB`) coupled into `BasemapSwitch-*.js` (`Web/vite.config.ts`, `Web/src/map/setup.ts`):** `vite.config.ts` splits `react`, `mantine`, and `tanstack`, leaving `maplibre-gl` (`1,132 kB` unsplit JS) emitted inside `BasemapSwitch-*.js`, so unrelated UI edits to shared map chrome bust the `1.1 MB` browser cache entry.
- **Invite-mode sign-in discovery (`Web/src/components/layout/AccountMenu.tsx`, `Web/src/components/layout/SettingsMenu.tsx`):** Under `DESIGN.md` rule 8, `AccountMenu.tsx` returns `null` when `config.signupMode === 'invite'`. Invited hunters or staff visiting `/admin` are redirected via `/login`, while regular bookmarks offer no secondary cue unless they navigate directly to `/login`.

## Changes to make

Files: `Web/src/components/area/AreaRut.tsx`, `Web/src/components/area/SeasonTimeline.tsx`, `Web/src/styles.css`, `Web/src/components/map/HuntMap.tsx`, `Web/src/components/map/AreaMap.tsx`, `Web/src/components/map/ZoneMap.tsx`, `Web/src/pages/account/AccountPage.tsx`, `Web/src/pages/auth/*`, `Web/src/pages/admin/AdminLayout.tsx`, `Web/src/app/router.tsx`, `Web/vite.config.ts`, `Web/src/components/layout/SettingsMenu.tsx`

1. **Touch-operable bar details (`AreaRut.tsx`, `SeasonTimeline.tsx`):** Switch `<Tooltip>` triggers on timeline/rut bars from `<span>` hover-only targets to focusable `<button>` or touch-enabled `<Popover>` / Mantine `events={{ hover: true, focus: true, touch: true }}` controls with clear focus rings, so touch and keyboard users can inspect exact date ranges on any screen.
2. **Reduced-motion baseline (`Web/src/styles.css` + map helpers):**
   - Add a `@media (prefers-reduced-motion: reduce)` rule in `Web/src/styles.css` disabling non-essential transitions and smooth scrolling.
   - Add a tiny shared `prefersReducedMotion()` helper used by `HuntMap`, `AreaMap`, and `ZoneMap` so `flyTo`, `easeTo`, and `fitBounds` pass `duration: 0` / `animate: false` when reduced motion is active.
3. **Complete route `<title>` updates (`useDocumentTitle`):** Add route-accurate `useDocumentTitle(...)` calls across `AccountPage.tsx`, `LoginPage.tsx`, `RegisterPage.tsx`, `ForgotPasswordPage.tsx`, `SetPasswordPage.tsx`, and `AdminLayout.tsx` (section-aware title).
4. **Router `defaultPendingComponent` & `defaultNotFoundComponent` (`Web/src/app/router.tsx`):** Add a clean Mantine `defaultPendingComponent` (centered loader inside page shell geometry) and a `defaultNotFoundComponent` offering links back to `/`, Search, and Calendar.
5. **Isolate `maplibre` vendor chunk (`Web/vite.config.ts`):** Keeping the explicit `Web/vite.config.ts` (`L112–113`) invariant that lazy dependencies (`map`, date pickers, auth) stay lazy rather than being pulled into the initial load, add a dedicated `maplibre` group in `build.rolldownOptions.output.codeSplitting.groups` (matching `node_modules/maplibre-gl/`) while keeping `Web/src/map/setup.ts` dynamically imported only from lazy map components (`SearchPage.tsx`, `AreaPage.tsx`), so the `1.1 MB` MapLibre bundle caches independently of `BasemapSwitch` UI code without eager loading.
6. **Review invite-only sign-in entry ergonomics (`DESIGN.md` rule 8, `SettingsMenu.tsx`):** Confirm whether `DESIGN.md` rule 8 stays strict (public header completely clean, `/login` reached via invite email and `/admin` redirect) or permits a secondary muted `"Sign in"` item inside `SettingsMenu.tsx` for invite-only deployments; update copy and `DESIGN.md` rule 8 accordingly before changing visible chrome.

## Compatibility & coordination

- Client-only routing, accessibility, CSS, and Vite bundling changes; no API contract or database migration changes.
- Verify `Web/test/` unit tests continue passing offline service-worker precache assumptions (`vite.config.ts` PWA manifest / asset chunk patterns).

## Verification & docs

- Run `npm run check` and `npm run build`, confirming `Web/dist/assets/` emits a dedicated `maplibre-*.js` chunk, `Web/dist/index.html` and the main entry bundle contain no eager import or `<link rel="modulepreload">` for `maplibre-*.js` on list-only `/` loads, and entry chunks remain lean.
- Add React Testing Library / unit tests for `defaultNotFoundComponent`, `useDocumentTitle` on account/auth/admin routes, and reduced-motion helper behavior.
- Run `npm run test:e2e`, including keyboard navigation on `/area/$id` timeline bars and unmatched 404 route recovery.
- Update [`DESIGN.md`](../../DESIGN.md) and [`docs/architecture/web-features.md`](../architecture/web-features.md) if rule 8 or route fallbacks change, move this plan to `docs/history/`, and run `npm run plans`.
