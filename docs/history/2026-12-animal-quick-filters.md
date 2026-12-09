# Plan: animal quick filters in the header

Status: **done** (Dec 8, 2026), as `feat/animal-quick-filters` (PR #83). Agreed with the owner on Dec 7, 2026, and
revised on Dec 8, 2026 (see "Revision, Dec 8"); built after [animal groups](2026-12-animal-and-specialty-filters.md),
whose `animal_group` filter and group list it uses, and ["Open soon"](2026-12-open-soon.md), whose `when=soon` it
sets. The owner asked for the build on Dec 8 with the recommended answers to the open questions; "Review before the
build" and "How the build differed" are at the end.

> Historical record, kept for why the quick filters count their own search and start fresh. The current rules are in
> [DESIGN.md](../../DESIGN.md) (Header, Filters), the root [CLAUDE.md](../../CLAUDE.md) ("Quick filters") and
> [API/CLAUDE.md](../../API/CLAUDE.md) (search semantics, "Quick filters"); read those, not this, before changing them.

## Revision, Dec 8

The owner asked for two changes before this is built:

1. **Only buttons that find something:** a quick filter shows only when the search it opens would return at least one
   hunt. The first version disabled a button only when the season had none of its animals at all; in practice that
   left Turkey, say, showing all autumn with nothing open for months. The season-level `available` flag is replaced by
   a count over the button's own search (API step 2, Web step 3).
2. **"Open soon" instead of "This weekend":** each button sets `when=soon` (today and the next 14 days, `SOON_DAYS`),
   so the count above has a useful window too: a weekend often has nothing for Bear or Small game even in season.

Everything below is written for the revised version; the open questions are in the last section.

## Context

The commonest question is "what can I hunt soon, for X, on public land?". Answering it today takes about five taps:

- open the filters;
- pick the animal (or a dozen bird or small-game species);
- pick "Open soon";
- check the side.

The owner wants one-tap quick filters with icons for **Deer, Bear, Turkey, Migratory Birds and Small Game** in the
top bar. Each sets that animal or group, `when=soon` ("Open soon"), and the public-land side. A button whose search
would find nothing is not shown (Dec 8).

Owner's choices (Dec 7):

1. **Placement:**
   - On desktop (≥ 75em), the buttons go in the header bar.
   - Below that, they go in a scrollable row under the Public land / Statewide / Harvest switch. The phone header is
     already full.
2. **Start fresh:**
   - A quick filter works like "Clear all" and then applies the group, Open soon, Public land and the latest hunt
     year. (Dec 7 said This weekend; the owner changed it to Open soon on Dec 8.)
   - Only the view (list, map, both or calendar) is kept.
3. **Icons:**
   - Draw 4 small line SVGs in Tabler's style (24 px, 2 px stroke): bear, turkey, duck and squirrel.
   - Deer stays Tabler's `IconDeer`.
   - Every button also shows its name; colour and icon are never the only signal.
4. **Groups:** the [animal groups plan](2026-12-animal-and-specialty-filters.md) defines them.
   - Deer, Bear and Turkey are single animals (items of Big Game).
   - Migratory Birds and Small Game are that plan's groups, so these two buttons set `animal_group` and their
     results are clustered.
   - The owner's first answer here put furbearers and coyote in Small Game. The groups plan supersedes it:
     furbearers are the Trapping group, and Coyote, Feral Hog and Armadillo are ungrouped. Small Game is the profile's
     `smallGameAnimals`. If the [feral hogs plan](2026-12-feral-hogs.md) lands, Feral Hog stays off the bar unless
     the owner asks (open question 5).
5. **Only buttons with results** (Dec 8): a button is shown only when its search finds at least one hunt.
6. **Open soon** (Dec 8): the buttons set `when=soon`, not `when=weekend`.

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
2. **Counts per button: `POST /api/hunts/quick-filters/search`** (replaces the first version's
   `FilterOptions.quickFilters` with its season-level `available`, which is dropped).
   - **Body:** `HuntSearchSchema`, the same JSON the search sends. The Web sends the body a quick filter's search
     would send, minus the animal: latest season, `scope: 'public'`, `hide_specialty: true`, the Open soon window as
     `start_date`/`end_date`, and `marked` when the account's "Show hunts" isn't All. The API ignores `animal`,
     `animal_group`, `sort`, `limit` and `offset` in it. So the count matches the results the button opens, by
     construction: same filter code, same specialty rule, same marks.
   - **Why a body and not the server's date:** "Open soon" is relative to the user's local today (`todayIso`), as
     everywhere else in the search. Late evening in Georgia is already tomorrow in UTC; the server must not pick the
     window.
   - **Answer:** `{ quick_filters: [{ key, label, animal | group, icon, hunt_count }] }` in the profile's order,
     **every** entry, including those with 0. The Web decides what to hide (it keeps a pressed button, Web step 3), and
     an entry whose group the season doesn't have at all still comes back with 0. `icon` is the
     `AnimalIconKey` (`profile.animalIcons`), so the Web needs no lookup.
   - **Store:** add `countHunts(filter: HuntFilter): Promise<number>` to `HuntStore`, built on the same `WHERE` as
     `searchHunts` (a `COUNT(DISTINCT hunts.id)`; a hunt can list several animals, so per-animal counts can't be
     summed into a group's). The route runs it once per entry (five today) with `animals` set to the entry's animal,
     or the group's animals cut to the year (`withProfileGroups`, as the search does). Each is an indexed count on a
     few thousand rows; no cache is needed. A service function `quickFilterCounts(stores, input, profile, viewer)`
     in `services/hunt-search.ts` goes through `resolveFilter`, so `marked` without a session is a 401 as elsewhere.
   - **Pure helper** (`domain/quick-filters.ts`, unit-tested): `quickFilterAnimals(entry, groups)`, the animals an
     entry searches (null for a group the profile doesn't define, which the profile test rules out).
   - **Caching:** like the search, a POST with no HTTP cache; with `marked` the answer is `private, no-store`
     (the search's rule).

## Web

1. **Pure helpers** (`src/search/quickFilters.ts`, unit-tested):
   - `quickFilterSearch(entry, prev)` builds the new URL search.
     - It keeps only `view` (and `on`/`events` when the view is the calendar).
     - It sets `animal: [entry.animal]` or `animal_group: [entry.group]`, `when: 'soon'`, `scope: undefined`
       (public) and `season: undefined` (latest).
     - It passes through `compactSearch`. `rut` is dropped by the reset; the user can add it back for Deer.
   - `activeQuickFilter(search, entries)` returns the entry whose selection is exactly the URL's (one animal and no
     group, or one group and no animal), when `when === 'soon'` (an old `week` link already reads as `soon`) and the
     side is public, else null. It drives the pressed state (`aria-pressed`).
   - `quickFilterBody(today, latestSeason, marked)` builds the counts request: `toApiBody` of the search
     `quickFilterSearch` would produce with no animal, so the two can't drift. A test checks it equals the Bear
     button's body minus `animal` and `sort`.
   - `shownQuickFilters(entries, active)` keeps entries with `hunt_count > 0`, plus the active one whatever its count
     (so the pressed button never vanishes under the user, e.g. after switching "Show hunts" to Going).
2. **Icons** (`src/components/icons/AnimalIcons.tsx`): **already built** by the season calendar's week of bars.
   `ANIMAL_ICONS: Record<AnimalIconKey, …>` covers `deer`, `bear`, `turkey`, `duck`, `bird`, `squirrel`, `paw`,
   `hog` (the API's `AnimalIconKey`); its line icons (bear, turkey, duck, squirrel) take `size`, `stroke` and
   `className` and use `currentColor`. Reuse it: a quick filter's icon is `ANIMAL_ICONS[key]`, an unknown key `paw`.
3. **`QuickFilters` component** (`src/components/layout/QuickFilters.tsx`):
   - Mantine `Button` or `Chip`-style buttons, icon plus label, `role="group" aria-label="Quick filters"`.
   - The latest season comes from `useSeasons()` (the cached all-years filter options). The buttons and their counts
     come from `useQuickFilters()` (`src/api/queries.ts`): key `['hunts', 'quick-filters', body]`, so
     `refreshAfterWrite` (which refreshes `'hunts'`) re-reads it after a staff edit, and `dropPersonalQueries` drops it
     when the body has `marked`. `staleTime` 10 minutes. The body holds today's dates, so the key changes at local
     midnight and the next render fetches the new window.
   - **Loading:** the row keeps its height (`QUICK_BAR_HEIGHT`) and shows nothing until the counts arrive, so buttons
     never appear and then vanish. On desktop the header slot is simply empty meanwhile.
   - **Error:** show every button (the first version's behaviour, minus disabling). A broken count must not hide the
     shortcuts; the search itself still shows its own error.
   - **None to show:** on phones and tablets the row shows one muted line, "Nothing opens in the next 2 weeks", with
     a "Season calendar" link (`view=calendar`, public side), so the header height doesn't change. On desktop the
     header slot stays empty. (Open question 2.)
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
5. **Chips and results:** nothing new. The Date chip reads "Open soon", from `WHEN_LABELS`. The groups plan's group
   chip ("Small game"), its `AnimalPicker` (where the user can untick one species) and its clustered results cover the
   two group buttons.

## Docs

- **DESIGN.md:**
  - the Header section: quick filters, and where they sit per screen size;
  - the Filters section: what a quick filter sets (Open soon), that it starts fresh, and that a button shows only
    when its search finds a hunt (the active one always shows);
  - the layout table: the third row on phones and tablets;
  - new screenshots `quick-filters-phone.png` and `quick-filters-desktop.png`.
- **Root CLAUDE.md (Web):** `quickFilterSearch`, `activeQuickFilter`, `quickFilterBody`, `shownQuickFilters`,
  `useQuickFilters` (key `['hunts', 'quick-filters', body]`), `QuickFilters`, `AnimalIcons`, `QUICK_BAR_HEIGHT`.
- **API/CLAUDE.md:** `profile.quickFilters`, `POST /api/hunts/quick-filters/search`, `HuntStore.countHunts`.

## Verification

- **API unit tests:**
  - `quickFilterAnimals`: an animal entry, a group cut to the year's animals, the profile order kept;
  - every profile entry's `group` is one of `animalGroups`;
  - `countHunts` equals the search's `total` (unclustered) for the same filter, including a hunt listing two animals
    of one group (counted once), specialty hidden, and `marked`;
  - `POST /api/hunts/quick-filters/search` for the 2026 public side over an Open soon window in December: every entry
    in order with its `hunt_count`; an entry with nothing in the window (pick one from the seed, likely Turkey) is
    0; `animal` and `sort` in the body are ignored; `marked` signed out is a 401.
- **Web unit tests:**
  - `quickFilterSearch` keeps the view and drops weapon, location, specs, near, radius, sort, rut and season;
  - `activeQuickFilter` matches exact selections only (Deer plus Bear, or a group plus an animal, is none), and only
    with `when=soon`;
  - `quickFilterBody` equals the Bear button's search body minus `animal` and `sort`, and carries `marked`;
  - `shownQuickFilters` drops zero counts but keeps the active entry;
  - `SearchPage.test.tsx` (msw answers the counts with Turkey at 0): Turkey isn't shown; clicking "Bear" on a phone
    sets the URL to `animal=["Bear"]&when=soon` and the button is `aria-pressed`; clicking "Small game" sets
    `animal_group=["small-game"]`; with every count 0 the row shows "Nothing opens in the next 2 weeks"; with the
    counts failing every button shows.
- **e2e** (`search.spec.ts`, phone and desktop), with `page.clock.setFixedTime` on a December day (the browser
  otherwise uses the real clock): an animal with nothing open in that window isn't on the bar; click "Migratory birds".
  - The URL has `when=soon` and `animal_group=["migratory-birds"]`, with no `scope`.
  - The chip reads "Migratory birds".
  - The results list only bird hunts.
  - Take the screenshots.
- **Manual check:**
  - the desktop header at 1200, 1440 and 1920 px (no overflow), and the phone row scrolls;
  - dark mode shows the icons in `currentColor`;
  - Back after a quick filter restores the previous search;
  - every button shown finds at least one result (open each in turn), and the bar changes after local midnight.
- Run `npm run check` and `npm run test:e2e`, then open the PR.

## Open questions (with recommendations)

1. **Count against what?** The count uses the button's own search: latest hunt year, public side, Open soon from the
   user's local today, specialty hidden, and the account's "Show hunts" choice. **Recommended: keep it so**, so a
   shown button never opens an empty list. The alternative (ignore `marked`) would show buttons that open to "No
   marked hunts" for users who chose Going.
2. **When no button has results** (summer, before dove and squirrel open): **recommended:** on phones and tablets a
   muted "Nothing opens in the next 2 weeks" with a Season calendar link, keeping the row's height; on desktop, an
   empty slot. The alternative is to hide the phone row, which makes the page jump when the counts arrive.
3. **Statewide side:** the buttons always open the public side, and the counts are public-side only, also while the
   user is on the Statewide side. **Recommended: keep it so** (the bar's purpose is "public land soon"). Counting the
   statewide side as a fallback would make the buttons open a different side than they show.
4. **Hide or disable?** The owner asked to hide. **Recommended: hide**, keeping the pressed button. A disabled button
   would hold space and explain itself only in a tooltip phones can't show.
5. **Feral Hog button:** if the [feral hogs plan](2026-12-feral-hogs.md) lands, hogs are open somewhere most of the
   year, so a Hog button would rarely hide. **Recommended: not on the bar for now**; adding it later is one profile
   entry.

The owner took every recommendation (Dec 8).

**Later change (Dec 9):** the owner asked for the Feral hog button after all, right after Bear. It is one profile
entry; its count includes the hunts made by the hog rule (the search shows them once Feral Hog is the animal), so the
button rarely hides, as question 5 expected.

## Review before the build (Dec 8)

Checked against what had landed since the plan was revised:

- **Feral hogs** ([history](2026-12-feral-hogs.md)) landed first. Hog hunts made by DNR's rule are already left out of
  every public search unless Feral Hog is among the animals searched (`withProfileGroups` sets `hideHogRule`), so the
  counts, which go through the same function, never count them. No Hog button (question 5).
- **Recommended sort** ([history](2026-12-recommended-sort.md)) is the default for Deer, Bear and Turkey. The reset
  drops `sort`, so those buttons open on Recommended; the counts body leaves the sort out, and the API ignores it.
- **One animal per hunt row** (the booklet rule, "One row per animal and per date range"): a group's count is a plain
  `COUNT(*)` over the hunts of any of its animals, not `COUNT(DISTINCT …)` as the plan assumed.
- **Group icons:** the profile's `animalIcons` already lists the group labels (the calendar's group bars use them), so
  a group entry's icon is looked up by its label: Migratory birds `duck`, Small game `squirrel`.

## How the build differed

- **Entries in the filter options too:** the plan's "if the counts fail, show every button" needs the list without
  counts, but the counts response was the only place listing them. `GET /api/hunts/filters` adds `quickFilters` (the
  entries, no counts), read from the all-years options the page already loads; the counts are matched to them by key.
  `shownQuickFilters` takes the entries, the counts (or `null` on error) and the pressed entry.
- **Wording:** "Nothing open in the next 2 weeks." rather than "Nothing opens…": the counts include hunts already open
  (the overlap rule), so "opens" would be wrong when a season runs on.
- **`quickFilterBody`** builds the body from the same fresh search as `quickFilterSearch` (no search point: without a
  radius it never narrows the results), and a test checks it equals the Bear button's body minus `animal` and `sort`.
- **Header slot:** the buttons sit between the title and the year picker, `xs` pills 32 px tall; below 90em icon only
  with a tooltip and `aria-label`. The phone and tablet row's pills are 40 px tall in the 48 px row. The harvest page
  shows the bar with nothing pressed (`current={null}`).
- **e2e day:** the test runs on Dec 14, not any December day: the 2026 booklet data has a Turkey row at Cochrans Creek
  WMA on Nov 18–21 and Dec 9–12 (its source text reads "Buck Only", so probably a misread deer listing worth checking),
  which puts a Turkey button on the bar in those windows. The desktop run also checks the header at 1200 px (icon
  only, no overflow), and both check that Back undoes the quick filter.
- **Not checked by hand:** dark mode and the midnight change were not looked at in a browser; the icons use
  `currentColor` like the calendar's, and the query key holds the day's dates.

Tests: API `test/domain/quick-filters.test.ts` and `test/http/quick-filters.test.ts` (order and icons, counts equal to
the search's total for the same body, specialty, side and undated, ignored animal and sort, 401 for `marked`, the
filter options' entries); Web `test/search/quickFilters.test.ts`, `SearchPage.test.tsx` (phone row: Turkey hidden,
Bear and Small game clicks, the all-zero line, every button on error), `marks.test.tsx` (counts carry `marked`); e2e
`search.spec.ts` (Migratory birds, phone and desktop).
