# Plan: P0 and P1 audit fixes (security, a11y, performance, UX, offline, docs)

> **Historical record** (December 2026). The current rules are in [DESIGN.md](../../DESIGN.md), [CLAUDE.md](../../CLAUDE.md),
> [API/CLAUDE.md](../../API/CLAUDE.md), and [docs/architecture/](../architecture/api-domain-features.md).

Status: **Done** (Dec 16, 2026). Built as PRs #110–#114 and `docs/plans-sync-and-claude-split` (Dec 2026).

A codebase, documentation, and UI/UX audit against `main` (`2f9986e`, PR #106) identified concrete P0 correctness/security/accessibility defects and high-impact P1 performance, mobile field usability, and documentation improvements. This plan grouped all P0 and P1 work into **6 small, independent pull requests**.

## How the build differed from the plan

- [2026-12-area-outlines-and-corps-lands.md](2026-12-area-outlines-and-corps-lands.md) was already archived during PRs #108 and #109 (`feat/federal-outlines` and `feat/corps-hunting-areas`) before PR 6 ran, bringing `land-shapes.geojson` to 196 outlines (188 non-`parent` map outlines).
- PRs #111 and #112 also stabilized pre-existing `<Collapse>` visibility timing flakes in `Web/test/app/AreaPage.test.tsx` and `Web/test/components/booklet.test.tsx` using `await waitFor(...)`.
- PR #114 tied `PERSIST_BUSTER` in `Web/src/app/queryPersist.ts` to build-time `import.meta.env.VITE_BUILD_ID` (`Web/src/vite-env.d.ts`, `Web/vite.config.ts`) and added `Cache-Control: no-cache` headers for `/sw.js`, `/registerSW.js`, and `/manifest.webmanifest` in `API/src/http/web.ts`.
- In PR 6 (`docs/plans-sync-and-claude-split`), this plan itself moved to `docs/history/` alongside updating the other docs and architecture specs.

## Decisions settled (Dec 15, 2026)

1. **HTTP booklet upload verification (PR 1):** `POST /api/admin/imports` runs `verifyExtraction()` by default and blocks failed booklets (`422`), with an optional override checkbox (`force`) when staff intentionally want to force a partial or test upload.
2. **Daily checker / rut PDF probe (PR 1):** `HttpSourceProbes` enforces HTTPS and blocks private/internal/loopback/link-local/metadata IP addresses (including across redirects) everywhere, and the `rut` PDF probe further restricts hostnames to Georgia DNR and UGA domains (`georgiawildlife.com`, `uga.edu`, `gadnr.org` and subdomains).
3. **Mobile quick filters and filter order (PR 4):** Move mobile `QuickFilters` out of fixed `AppShell.Header` into the scrolling content flow above results, and reorder `FilterPanel` around hunter workflow (`Animal → Deer rut → When → Distance from me → Weapon → Location → collapsible Location type / Specialty / Hunt specifics`).
4. **AI instruction files (PR 6):** Keep `CLAUDE.md` and `API/CLAUDE.md` concise (~15–20 KB each) and move detailed per-feature reference specs into topic files under `docs/architecture/`.
5. **AWS / S3 plan reconciliation (PR 6):** Standardize on S3 versioning ON, env var `SOURCE_ARCHIVE_BUCKET`, GitHub OIDC for `seed-sync.yml`, multi-file `seedFilesOf`, and persisting `SOURCE_ARCHIVE_DIR=/data/source-archive` on `/data`.

## Build order across PRs

- **Wave 1 (parallel, no file conflicts):** PR 1 (`fix/api-security-and-daily-checks`), PR 2 (`fix/web-a11y-and-error-states`), and PR 6 (`docs/plans-sync-and-claude-split`).
- **Wave 2:** PR 3 (`perf/api-search-indexes-and-cache`, after PR 1; adds migration `0037`) and PR 4 (`feat/web-ux-layout-and-area-fixes`, after PR 2).
- **Wave 3:** PR 5 (`feat/web-offline-field-mode`, after PR 4).

---

## 1. PR 1 — `fix/api-security-and-daily-checks` (PR #110, P0 Backend Correctness & Security)

Closes P0 backend security, auditability, and production-correctness bugs.

### 1.1 Fix broken scheduled `land-outlines` daily check & deduplicate `dataSourceDeps`

- `API/src/index.ts` omits `landOutlineSource` when constructing `dataSourceDeps` for `startCheckTimer`, silently disabling scheduled outline checks in production while manual "Check now" and `npm run data:check` work.
- Extract a single shared builder in `API/src/bootstrap.ts` (making `landOutlineSource` required in server/CLI wiring so TypeScript prevents future omissions) and use it from `API/src/index.ts`, `API/src/http/routes/admin/data.ts` (replacing the duplicated `sourceDeps(c)` block), and `API/src/cli/data-check.ts`.

### 1.2 Enforce `Cache-Control: no-store` on `/api/admin/*`

- Add a router-level middleware in `API/src/http/routes/admin/index.ts` alongside `requireStaff` setting `c.header('Cache-Control', 'no-store')` after `await next()`, matching `/api/auth/*` and `/api/me/*`.
- Assert `Cache-Control: no-store` across `/api/admin/*` in `API/test/http/admin-routes.test.ts`.

### 1.3 Restrict SSRF in `HttpSourceProbes` and the `rut` daily PDF check

- In `API/src/infra/data-checks/http-probes.ts`:
  - Require `https:` (reject `http:` and other schemes).
  - Resolve hostnames via `dns.lookup(..., { all: true })` and reject loopback (`127.0.0.0/8`, `::1`), RFC1918 (`10/8`, `172.16/12`, `192.168/16`), link-local / cloud metadata (`169.254.0.0/16`, `fe80::/10`), and unique-local IPv6 (`fc00::/7`) addresses.
  - Follow redirects manually (`redirect: 'manual'`, max 3 hops), re-validating every redirect target.
- In `API/src/services/data-sources/rut.ts`: restrict `source.pdf` probes to `georgiawildlife.com`, `uga.edu`, and `gadnr.org` (exact host or subdomain).

### 1.4 Verify and audit HTTP booklet uploads (`POST /api/admin/imports`)

- In `API/src/http/routes/admin/imports.ts` (and `Web/src/pages/admin/imports/`):
  - Run `verifyExtraction(result)` before `persistExtraction()`. When `report.passed` is `false` and `force` is not enabled, return `422` with the failed `checks` and `areas` summary so staff see what failed; add an optional "Import even if verification fails (partial/test PDF)" override checkbox (`force`) on the admin upload form.
  - Write an `audit_log` entry (`action: 'import.booklet'`, `entity: 'import'`, `entityId: String(summary.importId)`, acting staff `actorOf(c)`, season, row counts, PDF SHA-256, and whether `force` was used).

### 1.5 Harden `inviteFriend` SMTP error handling and `source-archive` temp writes

- In `API/src/infra/auth/index.ts` and `API/src/http/routes/friends.ts`: create the pending friendship before/independent of mail delivery and catch/log SMTP errors so `POST /api/me/friends/invite` never leaks account existence via a 500 response.
- In `API/src/infra/data/source-archive.ts`: write to a unique temp filename (`${path}.${process.pid}.${randomUUID()}.partial`) and remove it on error to eliminate concurrent write races.

---

## 2. PR 2 — `fix/web-a11y-and-error-states` (PR #111, P0 Frontend A11y, Contrast & Error States)

Fixes P0 accessibility barriers, dark-mode WCAG AA contrast failures, phone header wrapping, and silent/misleading API failures on poor rural connections.

### 2.1 Keyboard and screen-reader accessible active filter chips

- In `Web/src/components/filters/ActiveChips.tsx` and `Web/src/components/harvest/HarvestChips.tsx` (or via a shared `FilterChip` component): pass `'aria-hidden': false, tabIndex: 0` inside `removeButtonProps` (matching `Web/src/components/marks/ShowMarks.tsx`), so Tab navigation and screen readers reach every remove button.

### 2.2 Dark-mode WCAG AA contrast fixes

- `Web/src/components/area/AreaSeasons.tsx`: replace hardcoded `color="green.8"` on the "Open now" heading (~2.4:1 in dark mode) with theme-aware `light-dark(var(--mantine-color-green-8), var(--mantine-color-green-4))`, and assert contrast in `Web/test/app/themes.test.ts`.
- `Web/src/components/layout/SettingsMenu.tsx`: set the active accent checkmark icon color to `#1b1a17` in dark mode (shade 5 swatches such as Blaze orange `#ff922b` otherwise fail AA with white).

### 2.3 Header mobile wrap, View switcher a11y, Skip link & heading hierarchy

- `Web/src/components/layout/Header.tsx`:
  - Add `style={{ whiteSpace: 'nowrap' }}` to `"GA Hunts"` so it never wraps onto two lines on narrow phones.
  - Add `aria-label="View"` on the view `SegmentedControl`, and render `<VisuallyHidden hiddenFrom="md">{VIEW_LABELS[v].label}</VisuallyHidden>` inside each option label (removing `aria-label` from the generic `<Group>` div).
  - Avoid duplicate `<h1>` elements: demote the brand text in `PageShell.tsx` (and in `Header.tsx` on pages like `/harvest` that render their own `<h1>`) to `<Text component="span" fw={700}>`, and render a single responsive `<h1>` on SearchPage.
- Add a visually-hidden-until-focused **Skip to main content** link (`href="#main-content"`) as the first element in `FilteredPageShell.tsx`, `PageShell.tsx`, and `AreaPage.tsx` (`AreaShell`), targeting `id="main-content" tabIndex={-1}` on `<AppShell.Main>`.

### 2.4 Surface all silent API errors with `QueryErrorAlert` and Retry

- `Web/src/pages/SearchPage.tsx`, `Web/src/components/map/HuntMap.tsx`, `Web/src/components/map/ZoneMap.tsx`: pass and render errors with Retry for `locations`, `zoneMap`, `names`, `outlines`, `rut`, and `countyHarvest` instead of rendering a silent blank map.
- `Web/src/components/filters/FilterPanel.tsx`: accept `optionsError` + `onRetryOptions` and display an inline `QueryErrorAlert`.
- `Web/src/pages/AreaPage.tsx`: render `QueryErrorAlert` with Retry on `booklet.error` (with fallback note) and `hogHunts.error`.
- `Web/src/pages/HarvestPage.tsx`: surface `compareStats.error`.
- `Web/src/pages/auth/LoginPage.tsx`: check `me.error` before `!config?.enabled` so offline visitors see a network retry alert rather than _"Signing in isn't available on this site"_.

---

## 3. PR 3 — `perf/api-search-indexes-and-cache` (PR #112, P1 Backend Performance & Reliability)

Eliminates hot-path SQLite table scans, per-request GeoJSON parsing, and permanent Gemini model exhaustion.

### 3.1 Add missing SQLite indexes (migration `0037_search_indexes.sql`)

- Add indexes in `API/src/infra/db/sqlite/schema.ts` and `auth-schema.ts`, then generate migration `0037`:
  - `hunt_specifications(specification_id, hunt_id)` (used by default `hide_specialty=true` on every public search);
  - `hunts(season_start_year, animal_id, origin)` and `hunts(import_id)`;
  - `hunt_counties(county_id, hunt_id)` and `public_land_counties(county_id)`;
  - `audit_log(actor_user_id)` and `friendships(requested_by, status)`.
- In `API/src/infra/db/sqlite/client.ts`: add `PRAGMA temp_store = MEMORY;` on open and `PRAGMA optimize;` on close.

### 3.2 Optimize `-recommended` and `nearby_harvest` SQL queries

- In `API/src/infra/db/sqlite/hunt-query.ts`:
  - Pass `filter.animals` into `recommendedScore()` and `nearbyHarvestSort()` and skip `bearAreasIn(db)` / `turkeyAreasIn(db)` unless Bear or Turkey can appear in the result set.
  - Replace the 3 correlated `hunt_harvest_history` scalar subqueries with a single `LEFT JOIN hunt_harvest_history` on `hunts.id`.
  - Replace correlated `(SELECT value FROM json_each(?) WHERE key = ...)` lookups with `json_extract(?, '$."' || ... || '"')` so SQLite stops re-parsing JSON blobs per candidate row.

### 3.3 Cache parsed public-land geometries and `/api/public-lands/outlines`

- In `API/src/infra/db/sqlite/public-land-store.ts`: cache parsed GeoJSON geometry objects and `landsWithOutline()` in memory (invalidated on geometry/outline writes, alongside `this.pins`) so "Any distance" location searches avoid re-parsing ~1+ MB of MultiPolygons on every request.
- In `API/src/services/public-lands.ts` / `API/src/http/routes/public-lands.ts`: cache the built `LandOutlinesResponse` and its ETag in memory, invalidated on outline/geometry writes, making 304 revalidations near-instant.

### 3.4 Gemini exhaustion TTL, timeout & unit tests

- In `API/src/infra/llm/gemini.ts`:
  - Replace process-lifetime `this.exhausted: Set<string>` with `exhaustedUntil: Map<string, number>` (defaulting to 24h or parsed `Retry-After` on daily-quota 429) so a long-lived server recovers automatically without restart.
  - Add an `AbortSignal.timeout` on `generateContent` and fix the short-429 retry-loop edge case so it rotates cleanly instead of exiting silently.
  - Add unit tests in `API/test/infra/llm/gemini.test.ts`.

---

## 4. PR 4 — `feat/web-ux-layout-and-area-fixes` (PR #113, P1 Core Visual Polish & Mobile/Area UX)

Fixes visual defects seen in rendered screenshots and improves mobile and Area page usability.

### 4.1 Fix visual defects

- **Map unmapped banner vs. attribution overlap:** In `Web/src/components/map/HuntMap.module.css`, move `.banner` clear of bottom-right MapLibre attribution so DESIGN.md Rule 3 holds in Split view.
- **Suppress raw `"Not Specified"`:** Update `huntTitle()` in `Web/src/search/format.ts` to omit `· weapon_type` when `weapon_type === 'Not Specified'` (matching Calendar), and display `—` in `Web/src/components/results/HuntsTable.tsx` for `'Not Specified'`.

### 4.2 Fix `AreaPage` layout and usability

- In `Web/src/pages/AreaPage.tsx`:
  - Move `SeasonTimeline` inside `<Tabs.Panel value="seasons">` (matching `DESIGN.md`), keeping `Seasons | Harvest | Notes` tabs above the fold and out of the Harvest/Notes tabs.
  - Render the full, untruncated area name inside `Summary` so long tract names (`Redlands WMA—...`) are completely readable on phones.
- In `Web/src/components/area/AreaSeasons.tsx`: add an inline `"Show all N upcoming seasons"` toggle instead of hard-truncating at 6, and use `TagBadges` consistently on `SeasonRow`.
- In `Web/src/components/area/AreaMap.tsx` and `AreaPage.module.css`: plot `land.access` (parking/access pin) even when outlines exist, and add a full-screen expand toggle for the 200px mobile stacked map.
- In `Web/src/components/booklet/BookletExcerpt.tsx`: link phone numbers as clickable `tel:` links.

### 4.3 Mobile viewport, Quick Filters, Filter Panel & Card ergonomics

- `Web/src/components/layout/FilteredPageShell.tsx` and `QuickFilters.tsx`:
  - Move mobile `QuickFilters` out of fixed `AppShell.Header` into the scrolling content flow above results (reclaiming 48px of locked screen height).
  - Add a subtle right-edge horizontal scroll fade on phones and make tapping an already-pressed quick filter toggle it off.
  - Make the mobile filter drawer `"Show N hunts"` CTA **sticky at the bottom** (`position: sticky; bottom: 0` with surface background, top border, and safe-area padding).
- `Web/src/components/filters/FilterPanel.tsx`: reorder to **Animal → Deer rut (conditional) → When → Distance from me → Weapon → Location → collapsible Location type / Specialty / Hunt specifics** (with active-count badges when collapsed).
- `Web/src/components/results/HuntCard.tsx` and `ClusterCard.tsx`: make `hunt.location_name` link to the Area page when `areaLink && hunt.public_land_id !== null`, and enlarge footer actions (`Details`, `Area page`, `Show on map`) from `Anchor size="xs"` to `Button variant="subtle" size="compact-sm"` (36–40px touch targets on coarse pointers).
- `Web/src/components/map/HuntMap.tsx` and `ZoneMap.tsx`: make `.legend` collapsible (default collapsed on `< 62em` with a `"Legend"` toggle button), and add `"Locate me"` and `"Fit results"` buttons on `HuntMap`.

### 4.4 Docs & screenshots

- Update `DESIGN.md` to reflect the new filter order, scrolling mobile quick filters, collapsible map legend, and Area page improvements.
- Re-capture and refresh stale screenshots in `docs/design/screenshots/`.

---

## 5. PR 5 — `feat/web-offline-field-mode` (PR #114, P1 Offline & Rural Field Resilience)

Makes the site reliable for hunters outdoors in weak-signal or dead-zone WMAs.

### 5.1 Keep basemap fallback transient

- In `Web/src/map/useBasemapFallback.ts`: skip fallback when `!navigator.onLine` and keep fallback state local to the map session instead of overwriting persisted `useUiStore.basemap`, so returning online restores Streets automatically.

### 5.2 Global offline banner

- Extract `OfflineBanner` into a shared component rendered by `FilteredPageShell`, `AreaShell`, and `PageShell` (using an `online`/`offline` hook) so Map, Calendar, Area, and Harvest views all reflect offline status.

### 5.3 PWA manifest, icons & Service Worker

- Add `Web/public/manifest.webmanifest` and PNG app icons (`icon-192.png`, `icon-512.png`, `apple-touch-icon.png`) linked in `Web/index.html`.
- Configure `vite-plugin-pwa` (`registerType: 'autoUpdate'`) in `Web/vite.config.ts` to precache the app shell and hashed assets while keeping `/api/auth/*`, `/api/me/*`, and `/api/admin/*` strictly `NetworkOnly`.
- Update `API/src/http/web.ts` CSP (`manifest-src 'self'`) and add `Cache-Control: no-cache` for `/sw.js`, `/registerSW.js`, and `/manifest.webmanifest`.

### 5.4 Persisted public TanStack Query cache

- Configure `@tanstack/react-query-persist-client` + `idb-keyval` in `Web/src/app/App.tsx` / `Web/src/app/queryPersist.ts` with a 7-day `maxAge` and build-tied `VITE_BUILD_ID` buster.
- Restrict `shouldDehydratePublicQuery` strictly to public, non-personal query keys (`filters`, `hunts`, `locations`, `names` without `marks` or viewer-personalized `recommended`, `public-land`, `hunt-booklet`, `harvest-stats`, `zone-map`, `rut`, `county-notices`, `county-harvest`), explicitly excluding `me`, `marks`, `friends`, `friend-marks`, `hunt-invites`, and `admin`.

---

## 6. PR 6 — `docs/plans-sync-and-claude-split` (P1 Docs Hygiene & Plan Alignment)

Eliminates stale docs, archives merged plan sections, reconciles plan contradictions, and cuts auto-loaded `CLAUDE.md` context size.

### 6.1 Archive merged plan sections and refresh plan indices

- Split `docs/plans/2026-12-booklet-excerpt.md`: archive merged §1–8 (PR #103) to `docs/history/2026-12-booklet-excerpt.md` and keep §9 in `docs/plans/2026-12-booklet-page-picture.md`.
- Archive this plan to `docs/history/2026-12-p0-p1-remediation.md`.
- Fix `docs/history/README.md`, prune/rewrite the stale "Build order across plans" section in `docs/plans/README.md` (with current migration number `0037` / next free `0038`), and run `npm run plans`.

### 6.2 Fix stale or conflicting specs in remaining Todo plans

- Update `docs/plans/2026-12-saved-search.md`, `2026-12-area-ics.md`, `2026-12-hide-filters.md`, `2026-12-aws-deployment.md`, `2026-12-source-archive-s3.md`, `2026-12-area-labels.md`, and `2026-12-corps-hunting-areas.md`.

### 6.3 Slim `CLAUDE.md` and `API/CLAUDE.md` and fix stale docs

- Extract encyclopedic per-feature reference specs out of `CLAUDE.md` and `API/CLAUDE.md` into focused files under `docs/architecture/` (`api-search-and-ranking.md`, `api-data-sources.md`, `api-auth-and-social.md`, `api-domain-features.md`, `web-features.md`), keeping durable rules, commands, git workflow, testing notes, and links in the two `CLAUDE.md` files.
- Fix stale notes in `README.md`, `DESIGN.md`, and `API/src/infra/db/sqlite/schema.ts` comments.
