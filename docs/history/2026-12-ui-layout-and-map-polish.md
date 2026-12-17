# Plan: Polish UI layout, tables, and map overlays

Status: **Done** (Dec 17, 2026), as three stacked PRs (B on A, C on B), merged in that order: #127
(`fix/header-and-share-label`), #128 (`fix/hunts-table-columns`) and #129 (`fix/map-overlays-and-area-page`). No database
migration.

> Historical record, kept for why the header, results table, map corners and area page work the way they do. The
> current rules are in [DESIGN.md](../../DESIGN.md) ("Phones", "Results", "Map", "County map", "Area page") and
> [docs/architecture/web-features.md](../architecture/web-features.md); read those, not this, before changing them.

## How the build differed

- **PR A, `fix/header-and-share-label`: items 1 and 6.** Built (Dec 17, 2026).
  - The phone header fits 390px signed in or out: tighter phone padding and gaps, a 16px title, a 96px year picker
    with a slimmer chevron, and a slimmer view switch. `e2e/header.spec.ts` checks it.
  - The share item is "Share this search" on the search page and "Share this page" on harvest and area pages. Account,
    friends, sign-in and admin pages leave it out, since invitation and reset links carry one-time tokens; the plan
    had said "Share this page" there too.
  - With no animal picked and another group filling half the page, a note points to the animal filters and the
    Calendar (`crowdingGroup`); the sort is unchanged.
- **PR B, `fix/hunts-table-columns`: item 2.** Built (Dec 17, 2026).
  - One Dates column replaces Start and End; its header sorts by the first day.
  - Rut and the four harvest columns show only when a hunt on the page has a value, or the table is sorted by them.
    Animal also hides when every hunt on the page is the same animal, which the plan did not list: with Deer picked
    it was the column that kept the table from fitting 1280px.
  - `Table.ScrollContainer minWidth={1100}` is gone. The header row sticks under the app header; the table only
    scrolls sideways when it is still too wide (a `ResizeObserver` checks), and then its header scrolls with it.
  - To fit 1280px with the sidebar open, cells use 8px side padding, dates break after the dash, the rut text wraps,
    and a header's sort arrow drops under its label when space is short. `e2e/search.spec.ts` checks it.
  - The cells for Location and Specifications are capped at 230px, so that at 1440px Dates and Rut stay on one line.
- **PR C, `fix/map-overlays-and-area-page`: items 3, 4 and 5.** Built (Dec 17, 2026).
  - Popups on the hunt map and the county map no longer set `anchor`, so MapLibre opens them on the side with room.
    MapLibre's popup has no padding option. Auto-anchoring alone keeps a popup near the top edge inside the map
    (`e2e/map-overlays.spec.ts`), so no padding was added.
  - The scale moved to the bottom-right corner on all three maps (the area map too, which the plan didn't name).
    MapLibre stacks it above the attribution, so the two can't overlap. The legend sits just above that corner at a
    measured height (`useCornerInset`), not under the zoom buttons; it follows the compact attribution down when it
    collapses. This replaces both the fixed 36px offset on wide screens and the top placement on narrow ones.
  - The harvest legend reads "Bears per 100 sq mi per year" and "Gobblers per sq mi per spring". The same change
    went into the rate lines on popups and the nearby-harvest panel ("0.40 gobblers per sq mi per spring"), which
    the plan didn't list. Counts keep "a year" ("about 147 bears a year"), which reads fine.
  - The area map's expand toggle works on desktop too. It fills the window as the phone one does, rather than
    widening the split.
  - The season timeline shows on phones. Each row's name sits above its bar, and the first six rows show until
    "Show all N rows", because a stacked timeline of 20 rows ran past a full phone screen.

## Problem & Goals

Live UI review at `1280×800` (desktop) and `390×844` (phone) on `main` (`9eb7db6`) caught remaining layout crowding, horizontal table clipping, obscured map overlays, and rough copy across shared views:

- **Phone header crowding (`Web/src/components/layout/Header.tsx`):** The compact brand `<Title order={1} size="h4">` (`GA Hunts`) has `whiteSpace: 'nowrap'` inside a constrained flex `Group` (`minWidth: 0`) beside `SeasonSelect`, the `SegmentedControl` (`aria-label="View"`), `AccountMenu`, and `SettingsMenu`. On `390px` viewports, `GA Hunts` clips horizontally across Search, Map, and Calendar views.
- **`HuntsTable` clipping and sparse metrics (`Web/src/components/results/HuntsTable.tsx`):** Wrapping the table in `Table.ScrollContainer minWidth={1100}` (`Table stickyHeader`) pushes the rightmost columns (`Harvest`, `Success`, `Avg success`) out of the viewport in `Both` and narrow desktop layouts while breaking viewport-level `stickyHeader` behavior via the horizontal overflow container. Separate `Start` / `End` columns and unconditional `Rut` / harvest metric columns also show repeated `—` cells on small-game searches.
- **`HuntMap` / `ZoneMap` popup clipping and mobile corner collisions (`Web/src/components/map/HuntMap.tsx`, `HuntMap.module.css`, `ZoneMap.tsx`):**
  - `HuntMap.tsx` hardcodes `<Popup anchor="bottom" offset={12} ...>`, clipping popups for northern pins near the top edge of the canvas.
  - `ScaleControl` (`position="bottom-left"`) and corner attribution/controls overlap awkwardly on split (`Both`) and `390px` phone layouts (`DESIGN.md` rule 3 requires clear attribution).
  - `HuntMap.module.css` places `.legend { top: 90px; bottom: auto; }` under `@media (max-width: 62em)`, sitting across North Georgia on phone map views.
- **Awkward harvest legend wording (`Web/src/map/harvest.ts`, `Web/src/components/map/ZoneMap.tsx`):** `HarvestLegend` joins `{unitCaption(response.unit)}, five-... average`, producing phrases such as `"Gobblers per sq mi a spring, five-year average"`.
- **`AreaMap` desktop expand & phone `SeasonTimeline` omission (`Web/src/pages/AreaPage.tsx`, `Web/src/components/area/AreaMap.tsx`):** `AreaPage.tsx` passes `onToggleExpand` only when `!isDesktop`, leaving desktop users without fullscreen map inspection, and renders `{isTablet && <SeasonTimeline ... />}` so `< 48em` phones miss the full-year timeline chart.
- **Non-search share wording & default open-now small-game repetition (`Web/src/components/layout/SettingsMenu.tsx`, `Web/src/pages/SearchPage.tsx`, `Web/src/search/when.ts`):** `SettingsMenu.tsx` hardcodes `"Share this search"` even on `/area/$id`, `/harvest`, `/friends`, and `/account`; meanwhile default `/` (`when=now`) surfaces overlapping late-season small-game / migratory spans repetitively.

## Changes to make

Files: `Web/src/components/layout/Header.tsx`, `Web/src/components/layout/SettingsMenu.tsx`, `Web/src/components/results/HuntsTable.tsx`, `Web/src/components/map/HuntMap.tsx`, `Web/src/components/map/HuntMap.module.css`, `Web/src/components/map/ZoneMap.tsx`, `Web/src/map/harvest.ts`, `Web/src/pages/AreaPage.tsx`, `Web/src/components/area/AreaMap.tsx`, `Web/src/components/area/SeasonTimeline.tsx`, `Web/src/pages/SearchPage.tsx`

1. **Phone header spacing (`Header.tsx`):** Tighten padding/gaps below `48em` (or move secondary season selector spacing) and allow flex distribution so `GA Hunts` (`hiddenFrom="sm"`), `SeasonSelect`, and the `View` `SegmentedControl` never clip at `390px` while keeping `>= 44px` tap targets.
2. **`HuntsTable` column budget & sticky header (`HuntsTable.tsx`):**
   - Combine `Start` and `End` into a single `Dates` column.
   - Hide `Rut`, `Hunters`, `Harvest`, `Success`, and `Avg success` columns when none of the visible result rows carry data for them (keeping columns present whenever any row in the result set has values).
   - Drop or narrow `minWidth={1100}` on `Table.ScrollContainer` and restructure header stickiness so desktop `1280px` viewports show the active columns without horizontal trapping.
3. **`HuntMap` & `ZoneMap` overlays (`HuntMap.tsx`, `HuntMap.module.css`, `ZoneMap.tsx`):**
   - Remove the hardcoded `anchor="bottom"` on `HuntMap`'s `<Popup>` (allowing MapLibre automatic edge positioning) and apply viewport padding so top-edge pins open downward cleanly.
   - Reposition `ScaleControl` (`bottom-left` / `top-left`) and bottom-corner legends so attribution never collides on split or `390px` mobile screens.
   - Update `@media (max-width: 62em)` `.legend` positioning in `HuntMap.module.css` so North Georgia map geometry stays uncovered (anchor at bottom above attribution or make legend collapsible).
4. **Harvest legend phrasing (`Web/src/map/harvest.ts`, `ZoneMap.tsx`):** Change `"a spring"` / `"a year"` wording in `unitCaption` / `HarvestLegend` to crisp English (`"Gobblers per sq mi per spring"`, `"Bears per 100 sq mi per year"`).
5. **Area page desktop expand & phone timeline (`AreaPage.tsx`, `AreaMap.tsx`):**
   - Pass `onToggleExpand` to `AreaMap` on desktop as well as mobile/tablet.
   - Render a compact or collapsible `SeasonTimeline` below `48em` on `AreaPage.tsx` (matching `AreaRut`'s phone rendering) instead of omitting it completely on phones.
6. **Context-aware share label & default search clarity (`SettingsMenu.tsx`, `SearchPage.tsx`):**
   - Update `"Share this search"` in `SettingsMenu.tsx` to read contextually (e.g. `"Share this search"` on `/` and `"Share this page"` on `/area/$id`, `/harvest`, `/friends`, `/account`).
   - Review default `when=now` small-game / migratory repetition on `/` and ensure cluster/group summaries or helper links guide hunters cleanly toward `Calendar` or animal filters without changing `DESIGN.md` rule 9 sort transparency.

## Compatibility & coordination

- Client-only layout and copy updates; zero API schema or SQLite changes.
- Coordinate CSS changes in `HuntsTable.tsx`, `Header.tsx`, and `HuntMap.tsx` with the calendar redesign (shipped; `Web/src/components/calendar/Calendar.module.css`, see `docs/history/2026-12-calendar-planner-redesign.md`) so header breakpoints and results container styling remain compatible.
- Preserve dark-mode contrast fixes from `docs/history/2026-12-web-p1-regressions.md` (PR #121) and accessible control names (`DESIGN.md` rule 7).

## Verification & docs

- Web unit tests (`Web/test/`): update `harvest.ts`, `SettingsMenu`, and `HuntsTable` column/copy assertions.
- Playwright E2E (`Web/e2e/`): assert zero horizontal overflow at `390×844` on `Header` across views, verify desktop `1280×800` `HuntsTable` visibility, verify top-edge map popup stays within canvas bounds, verify phone Statewide legend does not occlude map controls/North Georgia bounds, and verify desktop `AreaMap` expand toggle and phone `SeasonTimeline`.
- Run `npm run check` and `npm run test:e2e`.
- Update [`DESIGN.md`](../../DESIGN.md) and [`docs/architecture/web-features.md`](../architecture/web-features.md) if any interaction rule changes, move this plan to `docs/history/`, and run `npm run plans`.
