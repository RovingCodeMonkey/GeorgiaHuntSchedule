# Plan: animal quick filters in the header

Status: **Todo**. Agreed with the owner on Dec 7, 2026; build as `feat/animal-quick-filters`.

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
4. **Groups** (seed spellings):
   - **Migratory Birds:** Dove, Waterfowl, Duck, Teal, Canada Goose, Snow Goose, White-Fronted Goose, Coot, Merganser,
     Rail, Gallinule, Sora, Snipe, Woodcock, Crow.
   - **Small Game:** Small Game, Squirrel, Rabbit, Quail, Grouse, Raccoon, Opossum, Fox, Bobcat, plus furbearers and
     coyote (Coyote, Mink, Muskrat, Otter, Skunk, Weasel, Beaver, Armadillo, Feral Hog).
   - Deer, Bear and Turkey are one animal each.

## Branch

New worktree `animal-quick-filters`, branch `feat/animal-quick-filters`, from `origin/main`. Run `npm ci`.

## API: the groups live in the profile and are served with the filter options

The Web must not hard-code Georgia's vocabulary.

1. **Profile:** add `quickFilters` to `BookletProfile` (`API/src/config/profile.ts`, Georgia values in
   `config/profiles/georgia.ts`).
   - Each entry is `{ key, label, animals }`, in this order:
     - `deer`;
     - `bear`;
     - `turkey`;
     - `migratory-birds` ("Migratory birds");
     - `small-game` ("Small game").
   - Small Game reuses `harvest.smallGameAnimals` plus the furbearer and coyote names, so that list isn't duplicated.
2. **`FilterOptions.animalGroups`** (`domain/stores.ts`, filled where `GET /api/hunts/filters` answers,
   `http/routes/hunts.ts:168`):
   - Each group is `{ key, label, animals }` with `animals` cut down to the ones that season and side really have
     (case-insensitive against `animals`). That keeps URLs short and every chip real.
   - A group left empty is still listed with `animals: []`; the Web disables its button.
   - It is computed in a small pure helper (`services/hunt-search.ts` or `domain/quick-filters.ts`), unit-tested.

## Web

1. **Pure helpers** (`src/search/quickFilters.ts`, unit-tested):
   - `quickFilterSearch(group, prev)` builds the new URL search.
     - It keeps only `view` (and `on`/`events` when the view is the calendar).
     - It sets `animal: group.animals`, `when: 'weekend'`, `scope: undefined` (public) and `season: undefined`
       (latest).
     - It passes through `compactSearch`. `rut` is dropped by the reset; the user can add it back for Deer.
   - `activeQuickFilter(search, groups)` returns the group whose animals equal the URL's `animal` set, when
     `when === 'weekend'` and the side is public, else null. It drives the pressed state (`aria-pressed`).
   - `groupOfAnimals(animals, groups)` returns a group when the selection equals one, for the chip.
2. **Icons** (`src/components/icons/AnimalIcons.tsx`):
   - `IconBear`, `IconTurkey`, `IconDuck`, `IconSquirrel` take Tabler's props (`size`, `stroke`, `color`) and use
     `currentColor`, so they follow the theme and dark mode.
   - `QUICK_FILTER_ICONS: Record<key, Icon>` maps `deer` to `IconDeer`. An unknown key falls back to `IconPaw`.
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
5. **Chips:**
   - `ActiveChips` shows an animal selection equal to a group as one chip ("Small game", removing it clears
     `animal`), not 17.
   - The Animal multi-select in the filter panel still lists each species, so the user can drop one.

## Docs

- **DESIGN.md:**
  - the Header section: quick filters, and where they sit per screen size;
  - the Filters section: what a quick filter sets, that it starts fresh, and the group chip;
  - the layout table: the third row on phones and tablets;
  - new screenshots `quick-filters-phone.png` and `quick-filters-desktop.png`.
- **Root CLAUDE.md (Web):** `quickFilterSearch`, `activeQuickFilter`, `QuickFilters`, `AnimalIcons`,
  `QUICK_BAR_HEIGHT`, `FilterOptions.animalGroups`.
- **API/CLAUDE.md:** `profile.quickFilters`, `animalGroups` on `GET /api/hunts/filters`.

## Verification

- **API unit tests:**
  - the group helper: intersects case-insensitively, keeps the order, lists empty groups;
  - `GET /api/hunts/filters` returns `animalGroups` for the public side of 2026, with Small Game holding only
    animals present.
- **Web unit tests:**
  - `quickFilterSearch` keeps the view and drops weapon, location, specs, near, radius, sort, rut and season;
  - `activeQuickFilter` and `groupOfAnimals` match exact sets only;
  - `SearchPage.test.tsx`: clicking "Bear" on a phone sets the URL to `animal=["Bear"]&when=weekend`, the button is
    `aria-pressed`, and a Small Game selection shows one chip.
- **e2e** (`search.spec.ts`, phone and desktop): click "Migratory birds".
  - The URL has `when=weekend` and the bird animals, with no `scope`.
  - The chip reads "Migratory birds".
  - The results list only bird hunts.
  - Take the screenshots.
- **Manual check:**
  - the desktop header at 1200, 1440 and 1920 px (no overflow), and the phone row scrolls;
  - dark mode shows the icons in `currentColor`;
  - Back after a quick filter restores the previous search.
- Run `npm run check` and `npm run test:e2e`, then open the PR.
