# Plan: hide the search filters

> **Historical record** (December 2026). The current rules are in [DESIGN.md](../../DESIGN.md), [CLAUDE.md](../../CLAUDE.md),
> and [docs/architecture/web-features.md](../architecture/web-features.md).

Status: **Done** (Dec 16, 2026). Built as `feat/hide-filters`.

## How the build differed from the plan

- Implemented all four open-question defaults from section 8: phone/tablet drawer unchanged, one shared `filtersHidden` preference across Search and Harvest, Filters toggle left of the title in `Header`, and remembered per device in `useUiStore` (`ga-hunts-ui`).
- Guarded `SearchPage`'s `Header` prop with `showFilterButton={!myHunts}` (since Calendar "My hunts" passes `filters={null}`), and set `id={FILTERS_PANEL_ID}` on both the desktop `AppShell.Navbar` and mobile `Drawer` (mutually exclusive at `isDesktop`).

Desktop users can hide the filters sidebar to give the results, table or map the full width, and bring it back with
one click. The active-filter count and the filter chips stay visible while it is hidden. The choice is remembered on
the device.

## 1. What exists today

- **Shell:** `FilteredPageShell` (`Web/src/components/layout/FilteredPageShell.tsx`) frames the search and harvest
  pages. On desktop (≥ 75em) the filters are a fixed 340 px `AppShell.Navbar` (`NAVBAR_WIDTH`) that can't be closed;
  on phones and tablets they are a `Drawer` that starts closed.
- **Filters button:** `Header` (`Web/src/components/layout/Header.tsx`) shows a `Burger` named "Filters", inside an
  `Indicator` with the active-filter count, only when `showFilterButton` is true. `HarvestPage` passes `!isDesktop`, and
  `SearchPage` passes `!isDesktop && !myHunts` (because Calendar "My hunts" sets `filters={null}` and hides the sidebar
  already). Each page holds the drawer's state (`useDisclosure` in `SearchPage.tsx` and `HarvestPage.tsx`).
- **Count:** `activeFilterCount` (`Web/src/search/useSearchState.ts`) on the search page; the harvest page adds its
  list lengths inline.
- **Summary already on screen:** `ActiveChips` sits above the results (`ResultsPane`) and the calendar
  (`CalendarPane`); `HarvestChips` above the harvest results. Each chip removes its filter and "Clear all" is there.
  So a hidden sidebar loses no way to see or remove a filter, only to add one.
- **Device preferences:** the zustand store (`Web/src/state/ui.ts`, persisted as `ga-hunts-ui` in localStorage)
  already keeps the base map, accent, location and share choice; `partialize` lists what is saved.
- Phones and tablets already hide the filters by default, so this is a desktop change.

## 2. What changes for the hunter

- **Desktop:** the header's Filters button (☰ with the count badge, as on phones) appears on desktop too, left of the
  title. Clicking it hides the sidebar; the results, table, calendar or split view widen to fill the space. Clicking
  again brings it back (at the top: the panel remounts).
  - Tooltip "Hide filters" / "Show filters"; the button has `aria-expanded` and `aria-controls` the sidebar.
  - The count badge shows how many filters are active while hidden; the chips above the results are unchanged.
- **Remembered** on this device: open the site tomorrow and the sidebar is still hidden. It is the same choice on
  the search and harvest pages (one shell, one preference).
- **Phones and tablets:** no change. The drawer still starts closed on every visit; the button now also reports
  `aria-expanded`.
- **Shared links:** unaffected. Hiding is not in the URL, so a link never hides the recipient's filters.

## 3. Design choices (with the reasoning)

1. **Device preference, not URL.** DESIGN.md rule 4 puts filters and view state in the URL so searches can be shared.
   Panel visibility is a layout preference of the person at the screen, like the base map and accent, and sending it
   to someone else would hide their filters without asking. So it goes in the zustand store, like `basemap`.
2. **Not on the account.** The [saved-search plan](../plans/2026-12-saved-search.md) keeps the search itself on the account.
   A sidebar that suits a wide monitor may not suit a laptop, so this stays per device. The two don't interact.
3. **Independent of the panel's contents.** The toggle lives in the shell and the header and knows nothing about
   which filters the panel holds, so the [animal groups, Specialty and Hunt specifics](2026-12-animal-and-specialty-filters.md)
   filters (built) reshaped the panel without touching it.
4. **Reuse the existing button and count.** One Filters button on every screen size is easier to learn than a second
   "collapse" control inside the sidebar, and the count badge already exists.
5. **Hide fully, no narrow rail.** A rail of icons would add visual clutter without clear icons per filter. The header
   button is the way back.

## 4. Web changes

1. **Store** (`Web/src/state/ui.ts`): add `filtersHidden: boolean` (default `false`) and `setFiltersHidden`, and
   include it in `partialize`. Old saved state without it falls back to the default through the existing `merge`.
2. **Hook** `useFilterPanel(isDesktop)` (new, `Web/src/components/layout/useFilterPanel.ts`): owns the drawer's
   `useDisclosure` and reads the store; returns `opened` (sidebar shown on desktop, drawer open elsewhere), `toggle`,
   `sidebarHidden`, `drawerOpen`, `closeDrawer`. Both pages replace their `useDisclosure` with it (the search page's
   "Set on map" calls `closeDrawer`).
3. **Shell** (`FilteredPageShell.tsx`): new optional `sidebarHidden` prop. Keep `navbar.collapsed.desktop` as
   `filters === null || Boolean(sidebarHidden)` so My hunts (`filters={null}`) always keeps the sidebar hidden, and omit
   the `AppShell.Navbar` when `sidebarHidden` is true. The navbar gets `id="filters-panel"` (exported constant) and
   `aria-label="Filters"`.
4. **Header** (`Header.tsx`): `HarvestPage` passes `showFilterButton` on every size; `SearchPage` guards
   `showFilterButton={!myHunts}` so My hunts hides it. Both pass `filtersOpen={panel.opened}`. The
   `Burger` gets `aria-expanded` and `aria-controls`, and a `Tooltip` around the `Indicator`.
5. **Fit checks:** the split view's grid (`SearchPage.module.css`) and the maps resize with their container
   (MapLibre watches it), so nothing else should need changing; check the sticky table header and the calendar's
   month grid at full width.
6. **Header width:** the button adds about 40 px on desktop; re-check 1200 px width with the desktop quick filters
   (`Web/src/components/layout/QuickFilters.tsx`) in place.

## 5. Docs

- [DESIGN.md](../../DESIGN.md): the screen-size table's Desktop row and the Header section.
- [docs/architecture/web-features.md](../architecture/web-features.md): `useFilterPanel`, `filtersHidden`, and
  `FilteredPageShell`'s `sidebarHidden`.

## 6. Tests

- **Unit/component** (`Web/test/app/SearchPage.test.tsx`, `Web/test/app/HarvestPage.test.tsx`): desktop sidebar toggle,
  `aria-expanded`/`aria-controls`, count badge & active chips preserved, `filtersHidden` persisted in `ga-hunts-ui`,
  and `!myHunts` guard.
- **E2E** (`Web/e2e/search.spec.ts`, desktop project): hide filters in List view, verify table widens, save
  `filters-hidden-desktop.png`, reload to confirm persistence, and show again.

## 7. Build order

One PR, `feat/hide-filters`: store and hook, shell and header, both pages, tests, docs, and the screenshot.

## 8. Decisions settled (Dec 16, 2026)

1. **Phones and tablets:** unchanged (drawer starts closed).
2. **One choice for both pages:** shared `filtersHidden` preference across Search and Harvest pages.
3. **Where the button sits:** left of the title in `Header` across all screen sizes (except My hunts).
4. **Remember per device:** stored in `useUiStore` (`ga-hunts-ui`), not on the account.
