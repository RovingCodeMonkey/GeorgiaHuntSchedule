# Web Features & Test Reference

Detailed per-feature architecture, components, pure domain helpers, MSW mocks, and Playwright test conventions for `Web/`. See [CLAUDE.md](../../CLAUDE.md) for durable rules, state/RPC principles, commands, and shared standards.

## Public Search & URL Mapping

- **URL to request mapping (`src/search/request.ts`, pure, unit-tested):**
  - Hunt year defaults to the latest season.
  - Dates come from `when` (`src/search/when.ts`): `now`, `weekend`, `soon` ("Open soon": today + `SOON_DAYS`, 14 days; legacy `week` reads as `soon`), `any`, or `dates` (`start_date`/`end_date`, either may be empty), evaluated relative to the user's local date. Without `when`: given dates imply `dates`; otherwise the latest season opens on `now`, older years on `any`, and "Clear all" sets `when=any`.
  - "Any distance" omits `radius_miles` so statewide/zone hunts stay in results (measured closest first, unmeasured last). Distance sort is dropped without a search point.
  - Raw `"Not Specified"` weapon values are omitted in `huntTitle()` / `clusterTitle()` (`src/search/format.ts`, `src/search/clusters.ts`) and rendered as `—` in `HuntsTable`.
  - `public_land` (ids) is set by map popup `"Show these hunts"` (covering linked sub-areas); labels come from `filterOptions.publicLands` (`src/search/options.ts`).
  - **Two sides (`scope`):** `public` | `statewide` (absent = `public`); filter options fetch per side (`useFilterOptions(season, scope)`). Statewide sends no search point; `ScopeSwitch` clears location filters only; "Clear all" keeps side.
  - URL updates run through `withPatch` / `compactSearch` (`src/search/url.ts`: merges patch, resets page to 1, drops empty keys). Shared links (`src/search/share.ts`) drop `radius_miles` and distance sort when `near` is omitted.
- **Recommended sort (`src/search/sort.ts`, pure):**
  - Preset `recommended` (`-recommended`, then `start_date`) is offered and selected by default (`defaultSort(hasLocation, recommendOk)`) when `recommendAvailable(search, options)` holds: public side, ≥ 1 animal searched (directly or via group, `selectedAnimals`), all in `filterOptions.recommendAnimals` (Deer, Bear, Turkey) from `useRecommendOptions` (`useAllFilterOptions`, `['filters', 'all']`).
  - `effectiveSort` drops `recommended` where inapplicable; picking Recommended while it is default drops `sort` from URL; `recommendHelp` describes animal-specific weighting; `dropPersonalQueries` clears searches sorted by `recommended` on sign-out/account switch.
- **Harvest history on results:** `HuntDto` adds `last_season`, `last_hunters`, `last_harvest`, `last_success`, `avg_success`, `avg_seasons`, `avg_first_season`. `HuntsTable` exposes sortable columns (`DESCENDING_FIRST` in `src/search/sort.ts`); cards add a summary line (`src/components/results/harvest.ts`); shared copy helpers live in `src/harvest/labels.ts`.
- **Card & shell ergonomics:**
  - `FilterPanel` order: **Animal → Deer rut (conditional) → When → Distance from me → Weapon → Location → collapsible Location type / Specialty / Hunt specifics** (showing active-count badges when collapsed).
  - Mobile filter drawer CTA (`"Show N hunts"`) stays sticky at the bottom (`.drawerCta` with safe-area padding).
  - `HuntCard` and `ClusterCard` link `hunt.location_name` to the Area page when `areaLink && hunt.public_land_id !== null`, and use `Button variant="subtle" size="compact-sm"` footer actions (`Details`, `Area page`, `Show on map`) for comfortable touch targets.
- **Animal groups, Specialty & Hunt specifics** (`src/search/animals.ts`, `specifics.ts`, `clusters.ts`; filters `AnimalPicker`, `SpecialtyFilter`, `HuntSpecificsFilter`, `HuntTagIcon` in `src/components/filters/`):
  - URL keys `animal_group`, `specialty`, and `specification` validate against `@ga-hunts/api/vocabulary`; `.transform(migrateSpecifications)` migrates legacy `specification=Quota` links to `specialty` and drops retired tags; all three are in `LIST_FILTERS`.
  - `selectedAnimals(search, groups)` drives `coversAnimal`, `rutFilterAvailable`, `deerSpecificsAvailable`, and `nearbyColumn`. `toApiBody` always sends `hide_specialty: true` (Area page's `areaHuntsBody` does not). `withoutStaleSpecifics` removes deer-only specifics when Deer is deselected.
  - Picked groups return `clusters` (`resultEntries(page)`, `ClusterCard`, expandable cluster rows in `HuntsTable`, `resultsCountLabel` `"12 results · 31 hunts"`, `ClusterMarkButton` + `useSetMarks`, `FriendBubbles`, `hidden_specialty` recovery CTA). Tags render via `TagBadges` / `SPECIALTY_CHIPS`.
- **Quick filters (`src/search/quickFilters.ts`, `src/components/layout/QuickFilters.tsx`):**
  - Driven by `filterOptions.quickFilters` and counts from `useQuickFilters(quickFilterBody(today, latest, marks))` (`['hunts', 'quick-filters', body]`, `POST /api/hunts/quick-filters/search`, following `marks` and midnight).
  - Tapping an already-pressed button toggles it off (`clearQuickFilterSearch`). `shownQuickFilters` hides zero-count buttons unless active or on error.
  - Desktop places quick filters inside `Header` (`placement="header"`, icon-only below `90em`); phones/tablets render them inside scrolling `<AppShell.Main>` above results (`placement="row"`) with a right-edge horizontal scroll fade, preserving mobile viewport height.

## Harvest results & Area pages

- **Harvest results page (`/harvest`, lazy, `src/pages/HarvestPage.tsx`):**
  - URL state `harvestSchema` (`src/harvest/schema.ts`); `useHarvestStats(season)` (`staleTime: Infinity`) + optional `compare` season; client-side filtering/sorting/paging/like-for-like totals in `src/harvest/rows.ts`; errors surfaced via `QueryErrorAlert` (`compareStats.error` included).
  - `PlaceLink` (`src/harvest/links.ts`) opens the Area page's Harvest tab or a `huntsHere` search. `ScopeSwitch` transfers animal (Deer/Bear), weapon, public land, and `season - 1` (`scope=harvest` never sent to API). `FilteredPageShell` (`src/components/layout/FilteredPageShell.tsx`, `sizes.ts`, `layout.module.css`) is shared with Search.
- **Area page (`/area/$publicLandId`, lazy, `src/pages/AreaPage.tsx`):**
  - URL state `areaSearchSchema` (`season`, `tab` = `seasons | harvest | notes`, `animal`, `AREA_ANIMALS`). `AreaView` is keyed by `id` (and `AreaMap` by `land.data.id`) so navigating between areas resets transient UI state.
  - Fetches `useAreaLand(id)`, `areaHuntsBody(id, season, marked)` (up to 1,000 hunts, including Ignored so hidden counts can be shown), `areaHogHuntsBody`, and lazily `useAreaHarvest` (Harvest tab) and `useLandBooklet` (Notes tab).
  - Pure helpers: `src/area/seasons.ts`, `timeline.ts`, `harvest.ts`, `rut.ts`, `outline.ts`, `areas.ts`, `dnr.ts`.
  - Layout: `Summary` displays the full untruncated area title, boundary source (`outlineNote`), `AreaZonesLegend`, `AreaCorps`, `AreaDnrInfo`, and `NoticeBanner`; `SeasonTimeline` lives inside `<Tabs.Panel value="seasons">`; `AreaSeasons` provides an inline `"Show all N upcoming seasons"` toggle and `TagBadges` on every `SeasonRow`; `AreaMap` plots `land.access` pin even over outlines and includes a mobile fullscreen expand toggle (`Escape` or button); `BookletExcerpt` linkifies phone numbers as `tel:`. `AreaShell` skips to `#main-content` and shows `OfflineBanner`.

## Season calendar & My hunts

`view=calendar`, `src/components/calendar/`:

- **`CalendarPane`:** Monday-first week (`on`, `weekOf` in `src/calendar/window.ts`), `events = open | close`, `useCalendarSpans` (`POST /api/hunts/calendar/search`, `toCalendarBody` in `src/calendar/spans.ts`). List query does not run in calendar view; Date filter hides while keeping URL keys.
- **Weapon colours (`src/calendar/weapons.ts`):** `WEAPON_COLORS` by `FilterOptions.weaponOrder`; `test/calendar/weapons.test.ts` checks deuteranopia/protanopia/tritanopia color distance (Machado 2009) and 4.5:1 contrast. Animal icons: `ANIMAL_ICONS` (`src/components/icons/AnimalIcons.tsx`).
- **Back to calendar (`src/state/calendarReturn.ts`):** stored in sessionStorage (`ga-hunts-calendar-return`, never URL) so clicking a bar/area link renders `BackToCalendar` over results and full map; cleared on `CalendarPane` mount, `reset`, quick filter, or `ScopeSwitch`.
- **My hunts (`cal=mine`, `period = week | month`, `mine = going | interested`):** renders user's Going and Interested marks from `useMyMarks()` (no API search, no Ignored marks, sidebar hidden via `filters={null}`). Pure helpers in `src/calendar/mine.ts` (`myMarks`, `myBars`, `nextPlanned`, `undatedNote`) and `window.ts` (`monthOf`, `stepMonth`, `holdsMonth`). Generic `WeekGrid` shared with `MyHuntsPane` / `MyHuntBar`.

## Domain Panels & Badges

- **Deer rut (`src/rut/rut.ts`, `src/components/rut/`):** uses API `rutStages` (`@ga-hunts/api/rut`). `RutFilter`, `AboutRutModal` (`useRut`), `RutLine`, `RutCell`, `RUT_COLORS` (always paired with stage name), and two-line card priority (`rutFiltered`). `withoutStaleRut` strips `rut` without Deer on public side.
- **CWD notice (`src/notices/notices.ts`, `src/components/notices/`):** `NoticeBadges`, `NoticeBanner`, `ZoneMap` `cwdLayer` (`useCountyNotices`, `src/map/notices.ts`).
- **Bear & turkey harvest (`src/nearby/nearby.ts`, `src/components/nearby/`):** `NearbyHarvestLine`, `NearbyHarvestDetail` (explicitly `"County-wide"` / `"Zone-wide"` / `"Region-wide"`, never chance of success), `AreaHarvest`, `LEVEL_COLORS`, `BEAR_LEVEL_MEANINGS`, `TURKEY_LEVEL_MEANINGS`.
- **Acorn survey (`src/mast/mast.ts`, `src/components/mast/Acorns.tsx`):** `AcornsLine`, `AreaAcorns` (`showsMast`, survey year only), `MAST_COLUMNS`, `MAST_RATING_COLORS`.
- **Feral hogs (`src/hogs/hogs.ts`):** `hogRuleLine`, `hogSeasonLines` in Details, `AreaFeralHogs` collapsed on Area page (`areaHogHuntsBody`), `"Feral hogs"` summary chip.
- **New & expanded land (`src/lands/changes.ts`):** `land_change` URL filter (`HuntSpecificsFilter`, `ActiveChips`), `LandChangeBadge`, `LandChangeDetail`, `AreaPage` summary & `expandedHarvestNote`, admin `LandChangesPage` (`src/admin/land-changes.ts`, `LandChangesTable`, `LandChangesSection`).
- **Booklet excerpt (`src/booklet/excerpt.ts`, `src/components/booklet/`):** `useHuntBooklet`, `useLandBooklet`, `HuntBooklet` (skeleton → typed `BookletExcerpt` highlighting current lines with `aria-current="true"`, icon legend badges, folded Directions, `tel:` links, `"Staff corrected this hunt…"` note, fallback `BookletLine`), `BookletButton` (table & season rows), `ClusterCard` `"Booklet text"` links, and `AreaBooklet`.
- **Corps of Engineers lakes (`src/corps/corps.ts`, `src/components/corps/CorpsProject.tsx`):** `CorpsLine`, `CorpsDetails`, `AreaCorps`.

## Hunt Marks & Friends

- **Hunt marks (`src/marks/`, `src/components/marks/`):** `useMyMarks` (`['marks']`), `useMarkLookup`, `MarkButton` (`markLook.tsx`), `useSetMark`/`useSetMarks` (optimistic with rollback toast, refreshes searches with `marks` on visibility change, Undo toast via `showIgnoredToast`).
  - **Day ranges (`src/marks/days.ts`):** `MarkDaysModal` + shared `DaysPicker` (`@mantine/dates`, lazy; quick picks First N days, Weekends, Clear; uses `@ga-hunts/api/days`). Ignored marks never hold days or invites.
  - **My marks choice:** `me.user.show_marks` (`useShowMarks`, `useSetShowMarks`, `useMarksParam`, `ShowMarksControl`, `MarkedChip`, `ShowAllHuntsButton`, `ShowIgnoredButton`). `useMarksOwner` (`src/app/Root.tsx`) invokes `dropPersonalQueries` when the signed-in user changes (`useMe()` loading stays `"unknown"`).
- **Friends (`src/friends/`, `src/pages/FriendsPage.tsx` lazy under `/signed-in`):** `useFriends`, `useFriendProfile`, `useFriendSearch` (mutation only, never cached), `useFriendActions`, `useHuntInvites`, `useInviteActions` (`InviteFriendsModal`, lazy, `@ga-hunts/api/invites`), `useFriendMarks` (`friendsByHunt`, `FriendBubbles`), `UserAvatar`, `FriendSettingsSection`.

## Maps, Basemaps & Navigation Chrome

- **Map (`HuntMap`, `ZoneMap`, `AreaMap`, `LandShapesMap`):**
  - Lazy-loaded via `React.lazy` (`src/map/setup.ts` loads MapLibre CSS and `maplibre-gl-worker.mjs?url`); pure helpers in `src/map/layers.ts`, `zones.ts`, `rut.ts`, `harvest.ts`, `basemaps.ts`.
  - `HuntMap`: draws outlines (`useLandOutlines`), switches dots → outlines at `OUTLINE_ZOOM` (10) while keeping unoutlined dots in `hunt-points-bare`, supports card/map focus (`HuntMapHandle.showLand`, `data-focused-land`), `"Locate me"` and `"Fit results"` map controls, collapsible `.legend` (default collapsed on `< 62em`), `.banner` clear of MapLibre attribution, and `QueryErrorAlert` with retry on map fetch errors.
  - **Area name labels (`src/map/labels.ts`, pure; `HuntMap`):** `labelFeatures(outlines, results)` gives one point per result land in the `land-labels` source: the outline's `label` (`[lon, lat]`, polylabel of its largest part, from the API) with `fade_zoom` = `fadeBucket(fit_zoom)` (nearest half step, clamped to `LABEL_FADE.minFit` 10.5 … `maxFit` 16), or, for a land without an outline, its dot with `bare: true` and `fade_zoom` = `bareFit` (13); `name` is `labelName` (a trailing bracketed note dropped). `labelOpacity(zoom, fadeZoom)` is the fade (in over `inStart` 9.5 → `inEnd` 10, out over `out` 1 step ending at `fade_zoom`). MapLibre can't read a feature property inside a zoom curve, so `labelLayers({ emphasised, scheme, basemap })` builds one `symbol` layer per bucket (`FADE_BUCKETS`) with literal stops (`fadeStops`) and `maxzoom` = the bucket, so a faded name leaves the collision space; then `land-label-bare` (anchored left of the dot) and two emphasis layers (`land-label-emphasis[-bare]`) for the hovered or focused land (`emphasisOf`), one step longer. The set is fixed, all mounted with `beforeId` the cluster layer (under dots and clusters), smallest lands first so the biggest are placed first and win collisions (also `symbol-sort-key` = `fit_zoom`). Labels are not in `interactiveLayerIds`. Colours: `labelColor(type, scheme, basemap)` (the type colour darkened until white reaches `LABEL_CONTRAST` 4.5:1; dark text on a white halo, or white on that colour in dark mode and on satellite), font `Noto Sans Bold` from OpenFreeMap's glyphs. `HuntMap` exposes `data-visible-labels` (ids of placed labels still showing, `visibleLabels`) and `data-map-zoom` once idle. Tests: `test/map/labels.test.ts` evaluates each layer's opacity with `@maplibre/maplibre-gl-style-spec`'s `createExpression`; `e2e/map-labels.spec.ts`.
  - `ZoneMap`: county layers + `"Peak rut week"` (`RUT_MAP_CHOICE` / `RUT_HATCH_IMAGE`), `"Bears taken by county"` / `"Gobblers by county"` (`useCountyHarvest`), CWD dashed overlay, collapsible legend on `< 62em`, and `QueryErrorAlert` with retry.
  - **Transient basemap fallback (`src/map/useBasemapFallback.ts`):** switches to USGS Topo only when the vector Streets style fails to load online; skips fallback when `!navigator.onLine`, keeps fallback local to the component session (never overwrites persisted `useUiStore.basemap`), and restores Streets automatically on `'online'`.
- **Shared page pieces & navigation:** `Section`, `QueryErrorAlert`, `EmptyState`, `SortableTh`, `useDocumentTitle`, `SkipLink` (`#main-content`), `scrollToTopSelectors` (`#results-list`).
- **Themes (`src/components/layout/SettingsMenu.tsx`, `src/app/themes.ts`):** Mantine color scheme (`mantine-color-scheme-value` + pre-paint `index.html` script), zustand accent, Warm paper neutral palette + `--app-page`, prebuilt dark/dimmed map styles (`mapStyleFor`), dark-mode contrast checks (`Web/test/app/themes.test.ts` + dark checkmark color on light swatches), and `%DEFAULT_THEME_COLOR%` / `useThemeColorMeta`.

## Offline Field Mode & PWA

- **Global offline banner (`src/components/layout/OfflineBanner.tsx`):** uses Mantine `useNetwork()` to render a `role="status"` alert across `FilteredPageShell`, `PageShell`, and `AreaShell`.
- **PWA manifest, icons & Service Worker:** `Web/public/{manifest.webmanifest,icon-192.png,icon-512.png,apple-touch-icon.png}` linked in `Web/index.html`; `vite-plugin-pwa` (`registerType: 'autoUpdate'`, `manifest: false`, `maximumFileSizeToCacheInBytes: 3 * 1024 * 1024`) in `Web/vite.config.ts` precaches the app shell and assets while keeping `/api/auth/*`, `/api/me/*`, and `/api/admin/*` strictly `NetworkOnly` (`navigateFallbackDenylist: [/^\/api\//]`).
- **Persisted public query cache (`src/app/queryPersist.ts`, `App.tsx`, `providers.ts`, `main.tsx`):** IndexedDB via `@tanstack/react-query-persist-client` + `idb-keyval` (`PERSIST_MAX_AGE` = 7 days, `PERSIST_BUSTER` tied to build-time `VITE_BUILD_ID` defined in `Web/vite.config.ts` / `Web/src/vite-env.d.ts`). `shouldDehydratePublicQuery` strictly allowlists public non-personalized keys (`filters`, `hunts`, `locations`, `names`, `public-land`, `hunt-booklet`, `harvest-stats`, `zone-map`, `rut`, `county-notices`, `county-harvest`) and excludes all personal/auth/admin queries (`me`, `marks`, `friends`, `friend-*`, `hunt-invites`, `admin`) plus searches carrying `marks` (`hasMarkedBody`) or `recommended` sort (`hasRecommendedBody`).

## Auth Client & Admin UI

- **Auth (`src/auth/`):** `meQuery` (`GET /api/me`, `refreshMe`), router guards (`signed-in` layout, `/admin` checks `staff`, `mfaEnrolled`, `mfaVerified`, session age < 12h), `safeRedirect`, lazy `src/auth/client.ts` (never in public chunks), `can()` via `@ga-hunts/api/permissions`, `@mantine/form` + Zod, `authErrorMessage`/`oauthErrorMessage`. `LoginPage` checks `me.error` before `!config?.enabled` so offline visitors see a retry alert instead of `"Signing in isn't available"`.
- **Admin UI (`src/pages/admin/`, `src/admin/`):** `src/admin/api.ts` (`['admin', …]` keys + `refreshAfterWrite`), optimistic `version`/409 handling, shared chrome (`AdminLayout` with `activeOptions={{ exact: true }}`), `PendingImportPanel`, Data sources (`DataSourcesPage`, `SourcePage`, `SourceFormPage` with `CwdForm`/`RutForm`/`MastForms`/`BearForm`/`CorpsForm`, `LoadPage`, `SourceBadgeView`, `useStage`), Land outlines (`outlineState` counting `corps-areas` as Published and `corps`/`corps-approx` as Worked out, hide/restore), Amenities (`AmenitiesSection`), Feral hogs (`FeralHogsSection`, read-only `hog-rule`/`corps-rule` hunts), and Land changes (`LandChangesPage`).

## Feature Test Setup (MSW & E2E Flows)

- **MSW handlers (`Web/test/msw/`):** `meHandler()` (`test/msw/auth.ts`: `meUser()`, `INVITE_CONFIG`, `accountHandlers()`), `marksHandlers(initial)`, `friendMarksHandler()`, `invitesHandlers()`, `quickFiltersHandler()` (`QUICK_FILTERS`), `landChangeHandlers()`, `bookletHandlers()`, `adminReadHandlers()` (`adminHunt()`). Put route overrides before default lists.
- **E2E flows (`Web/e2e/`):**
  - `e2e/admin.spec.ts`, `marks.spec.ts`, and `friends.spec.ts` run against the staff e2e API (`e2e/support/admin-server.ts`, `admin-env.ts`), invite accounts via CLI `user:invite` + compute TOTP (`e2e/support/accounts.ts`), send unique `X-Forwarded-For` per test, keep `HARVEST_STATS_URL=off` / `DATA_CHECKS=off`, and send `connection: close` on direct API checks.
  - `e2e/offline.spec.ts` loads public Search and an Area Notes tab, waits for Service Worker controller activation and IndexedDB query persistence, toggles `context.setOffline(true)`, and verifies reloads render cached Search, Area, Booklet excerpt, and `OfflineBanner`.
