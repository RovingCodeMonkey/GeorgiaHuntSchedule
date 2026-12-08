# Plan: animal quick filters in the header

Status: **Todo**. Agreed with the owner on Dec 7, 2026; build as `feat/animal-quick-filters`, after
[animal groups](../history/2026-12-animal-and-specialty-filters.md), whose `animal_group` filter and group list it uses.

## Context

The commonest question is "what can I hunt this weekend, for X, on public land?". Answering it today takes about five
taps:

- open the filters;
- pick the animal (or a dozen bird or small-game species);
- pick "This weekend";
- check the side.

The owner wants one-tap quick filters with icons for **Deer, Bear, Turkey, Migratory Birds and Small Game** in the
top bar. Each sets that animal or group, `when=weekend`, and the public-land side.

Owner's choices (Dec 7):

1. **Placement:**
   - On desktop (≥ 75em), the buttons go in the header bar.
   - Below that, they go in a scrollable row under the Public land / Statewide / Harvest switch. The phone header is
     already full.
2. **Start fresh:**
   - A quick filter works like "Clear all" and then applies the group, This weekend, Public land and the latest hunt
     year.
   - Only the view (list, map, both or calendar) is kept.
3. **Icons:**
   - Draw 4 small line SVGs in Tabler's style (24 px, 2 px stroke): bear, turkey, duck and squirrel.
   - Deer stays Tabler's `IconDeer`.
   - Every button also shows its name; colour and icon are never the only signal.
4. **Groups:** the [animal groups plan](../history/2026-12-animal-and-specialty-filters.md) defines them.
   - Deer, Bear and Turkey are single animals (items of Big Game).
   - Migratory Birds and Small Game are that plan's groups, so these two buttons set `animal_group` and their
     results are clustered.
   - The owner's first answer here put furbearers and coyote in Small Game. The groups plan supersedes it:
     furbearers are the Trapping group, and Coyote, Feral Hog and Armadillo are ungrouped. Small Game is the profile's
     `smallGameAnimals`.

## Branch

New worktree `animal-quick-filters`, branch `feat/animal-quick-filters`, from `origin/main`. Run `npm ci`.

## API: the button list lives in the profile

The Web must not hard-code Georgia's vocabulary. Matching, the group lists and `FilterOptions.animalGroups` come from
the animal groups plan; this plan adds only the list of buttons.

1. **Profile:** add `quickFilters` to `BookletProfile` (`API/src/config/profile.ts`, Georgia values in
   `config/profiles/georgia.ts`).
   - Each entry is `{ key, label, animal }` or `{ key, label, group }` (a key of `animalGroups`), in this order:
     - `deer` (animal Deer);
     - `bear` (animal Bear);
     - `turkey` (animal Turkey);
     - `migratory-birds` (group, "Migratory birds");
     - `small-game` (group, "Small game").
   - A profile test checks that every `group` names one of `animalGroups`.
2. **`FilterOptions.quickFilters`** (`domain/stores.ts`, filled where `GET /api/hunts/filters` answers):
   - Each entry carries `available`: false when that season and side have none of its animals (an animal not in
     `animals`, or a group whose `animalGroups` entry is empty). The Web disables that button.
   - It is computed in a small pure helper (`domain/quick-filters.ts`), unit-tested.

## Web

1. **Pure helpers** (`src/search/quickFilters.ts`, unit-tested):
   - `quickFilterSearch(entry, prev)` builds the new URL search.
     - It keeps only `view` (and `on`/`events` when the view is the calendar).
     - It sets `animal: [entry.animal]` or `animal_group: [entry.group]`, `when: 'weekend'`, `scope: undefined`
       (public) and `season: undefined` (latest).
     - It passes through `compactSearch`. `rut` is dropped by the reset; the user can add it back for Deer.
   - `activeQuickFilter(search, entries)` returns the entry whose selection is exactly the URL's (one animal and no
     group, or one group and no animal), when `when === 'weekend'` and the side is public, else null. It drives the
     pressed state (`aria-pressed`).
2. **Icons** (`src/components/icons/AnimalIcons.tsx`): **already built** by the season calendar's week of bars.
   `ANIMAL_ICONS: Record<AnimalIconKey, …>` covers `deer`, `bear`, `turkey`, `duck`, `bird`, `squirrel`, `paw`,
   `hog` (the API's `AnimalIconKey`); its line icons (bear, turkey, duck, squirrel) take `size`, `stroke` and
   `className` and use `currentColor`. Reuse it: a quick filter's icon is `ANIMAL_ICONS[key]`, an unknown key `paw`.
3. **`QuickFilters` component** (`src/components/layout/QuickFilters.tsx`):
   - Mantine `Button` or `Chip`-style buttons, icon plus label, `role="group" aria-label="Quick filters"`.
   - Groups come from `useFilterOptions(latestSeason, 'public')`. That is the default search's query, so it is usually
     cached; it reads `filterOptions.seasons` for the latest.
   - `variant="filled"` when active, `light` otherwise.
   - Clicking navigates to `/` with `quickFilterSearch`. On the search page that goes through the router's navigate
     (`replace: false`, so Back undoes it). From the Harvest page it navigates to the search, which is fine: the bar
     is in the shared header.
   - Desktop (in the header): icon plus label from about 90em; from 75 to 90em icon only, with a `Tooltip` and
     `aria-label`, so the header fits at 1200 px.
   - Row (< 75em): `ScrollArea` horizontal, icon plus label, tap targets ≥ 40 px, no wrap.
4. **Where it renders:**
   - `Header.tsx` takes an optional `quickFilters` node shown `visibleFrom` desktop (`useBreakpoints().isDesktop`),
     between the title and the year picker.
   - `FilteredPageShell.tsx` adds a third header row below the scope switch when not desktop. The header height
     becomes `HEADER_HEIGHT + SCOPE_BAR_HEIGHT + QUICK_BAR_HEIGHT` (new constant, about 48, in `sizes.ts`). The
     drawer and navbar offsets follow from the shell's header height; check `safeBottom` and the sticky table header.
   - Both `SearchPage` and `HarvestPage` get it through the shell. `AreaPage` (its own `AreaShell`) does not.
5. **Chips and results:** nothing new. The groups plan's group chip ("Small game"), its `AnimalPicker` (where the user
   can untick one species) and its clustered results cover the two group buttons.

## Docs

- **DESIGN.md:**
  - the Header section: quick filters, and where they sit per screen size;
  - the Filters section: what a quick filter sets, and that it starts fresh;
  - the layout table: the third row on phones and tablets;
  - new screenshots `quick-filters-phone.png` and `quick-filters-desktop.png`.
- **Root CLAUDE.md (Web):** `quickFilterSearch`, `activeQuickFilter`, `QuickFilters`, `AnimalIcons`,
  `QUICK_BAR_HEIGHT`, `FilterOptions.quickFilters`.
- **API/CLAUDE.md:** `profile.quickFilters`, `quickFilters` on `GET /api/hunts/filters`.

## Verification

- **API unit tests:**
  - the quick filter helper: `available` follows the season's animals and groups, the order is kept;
  - every profile entry's `group` is one of `animalGroups`;
  - `GET /api/hunts/filters` returns `quickFilters` for the public side of 2026.
- **Web unit tests:**
  - `quickFilterSearch` keeps the view and drops weapon, location, specs, near, radius, sort, rut and season;
  - `activeQuickFilter` matches exact selections only (Deer plus Bear, or a group plus an animal, is none);
  - `SearchPage.test.tsx`: clicking "Bear" on a phone sets the URL to `animal=["Bear"]&when=weekend` and the button
    is `aria-pressed`; clicking "Small game" sets `animal_group=["small-game"]`.
- **e2e** (`search.spec.ts`, phone and desktop): click "Migratory birds".
  - The URL has `when=weekend` and `animal_group=["migratory-birds"]`, with no `scope`.
  - The chip reads "Migratory birds".
  - The results list only bird hunts.
  - Take the screenshots.
- **Manual check:**
  - the desktop header at 1200, 1440 and 1920 px (no overflow), and the phone row scrolls;
  - dark mode shows the icons in `currentColor`;
  - Back after a quick filter restores the previous search.
- Run `npm run check` and `npm run test:e2e`, then open the PR.
