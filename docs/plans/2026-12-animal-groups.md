# Plan: animal groups in the Animal filter, and clustered results

Status: **Todo**. Agreed with the owner on Dec 7, 2026; build as `feat/animal-groups`, before the
[quick filters](2026-12-animal-quick-filters.md).

## Context

The Animal filter is a flat multi-select of about 40 names (`FilterPanel.tsx:61`, `MultiFilter` → Mantine
`MultiSelect`). Picking "small game" today means ticking a dozen species. Because the booklet has one row per animal
per date range, results repeat too. Alapaha River WMA shows Squirrel, Raccoon and Opossum as three cards with the same
dates and weapon, and six waterfowl cards per window. Grouping 2026 public land by place, group, dates and weapon would
show **2,605 entries instead of 4,769**.

The owner wants:

- **Parent groups** in the Animal dropdown, each selectable as a whole or item by item: Big Game, Small Game,
  Trapping, Migratory Birds.
- **Clustering:** when searching by a parent group, results are clustered **per WMA per group per date range**.

Owner's choices (Dec 7):

1. **Groups** (seed spellings):
   - **Big Game:** Deer, Bear, Turkey.
   - **Small Game:** Small Game, Squirrel, Rabbit, Quail, Grouse, Fox, Bobcat, Raccoon, Opossum (the profile's
     `smallGameAnimals`).
   - **Trapping (furbearers):** Furbearers, Mink, Muskrat, Otter, Beaver, Skunk, Weasel, Fox, Bobcat, Raccoon,
     Opossum.
     - In the data, trapping is a _weapon_ on 9 Statewide rows; this group is the animals.
     - Fox, Bobcat, Raccoon and Opossum are in both Small Game and Trapping.
   - **Migratory Birds:** Dove, Waterfowl, Duck, Teal, Canada Goose, Snow Goose, White-Fronted Goose, Coot, Merganser,
     Rail, Gallinule, Sora, Snipe, Woodcock, Crow.
   - **Ungrouped**, listed after the groups as plain items: Coyote, Feral Hog, Alligator, Armadillo, Not Specified,
     and any animal a new booklet adds.
2. **A cluster's Mark button marks every hunt in it** (same status and days). It reads "Mixed" when they differ.
   Details lists each species, so one can still be marked on its own.

This comes before the [quick filters plan](2026-12-animal-quick-filters.md). That plan is revised afterwards to use
these groups (Big Game items Deer, Bear and Turkey; groups Migratory Birds and Small Game), and its own group lists
are dropped.

## URL and API contract

- **New list param `animal_group`:** group keys `big-game`, `small-game`, `trapping`, `migratory-birds`.
  - It is ANY-matched together with `animal`. A hunt matches when its animal is in a selected group **or** is a
    selected item.
  - Only `animal_group` turns clustering on, so ticking Deer and Turkey one by one keeps today's per-hunt results.
  - Old links with only `animal` behave as today.
- **Groups live in the profile** (`API/src/config/profiles/georgia.ts`): `animalGroups: { key, label, animals }[]` in
  dropdown order.
  - Small Game reuses `harvest.smallGameAnimals`.
  - A pure `domain/animal-groups.ts` has `groupAnimals(keys, profile)` (expand to names) and
    `clusterGroupOf(animal, selectedKeys, profile)`. An animal in two selected groups goes to the first in profile
    order, so Small Game wins over Trapping.
- **Search schema** (`domain/hunt-search.ts`): `animal_group: multi`, checked with `canonical` against the profile's
  keys. An unknown key is a 400, like `location_type`.
  - `toSearchInput` expands the groups into `HuntFilter.animals` (the union with `animal`) and keeps
    `HuntFilter.animalGroups` for clustering.
  - It applies to search, locations, names, calendar and export, which all match the same hunts.
- **`FilterOptions.animalGroups`** (`domain/stores.ts:335`, `filterOptions` in `hunt-query.ts:399`): each group with
  only the animals that season and side have (case-insensitive). The Web builds the dropdown from it, so the Web never
  hard-codes Georgia's names.

## API: clustered search

When `animal_group` is set, `POST /api/hunts/search` (and `GET /api/hunts`) returns clusters.

- **Key:**
  - cluster group (`clusterGroupOf`, or none for a hunt matched only as an item);
  - `public_land_id` (or `location_type` plus `location_name` without one);
  - `start_date`, `end_date`, `weapon_type`;
  - sorted specifications;
  - `bag_limit_notes`.

  So a cluster joins rows that differ only in animal (and booklet text). Quota and Youth hunts stay apart. Hunts
  matched only as items are clusters of one.

- **How (`HuntStore.searchClusters`, `infra/db/sqlite/hunt-query.ts`):**
  1. One light query: the same `where` and `orderBy` as `searchHunts`, **without** limit or offset, selecting only
     id, animal and the key fields. Each hunt's sorted tags come from one `group_concat` subquery (allowed inside the
     SQLite folder).
  2. Fold in TS, in order: a cluster sits where its first member sorts, so every sort key still works (by the best
     member). This is the calendar's pattern (`calendarSpanRows` in `hunt-query.ts` folding with `calendarSpans` in `domain/calendar.ts`).
  3. Take the page of clusters (`limit` and `offset` count clusters), then load their members with the existing
     `toStoredHunts` (counties, tags, history batched).

  About 5k light rows at most, so it is cheap.

- **Response:**
  - `HuntSearchResponse` gains optional `clusters: { group: string | null, label: string | null, hunt_ids: number[] }[]`
    (page order) and `hunt_total`.
  - `total` counts clusters when clustering, so the Web pager needs no change.
  - `hunts` holds the page's member hunts, enriched as today (rut, notices, nearby, acorns per hunt id).
  - Without `animal_group`, `clusters` is absent and the response is unchanged.
- **Calendar** (`calendarSpans`, a week of bars since PR for `feat/calendar-week-bars`): when `animal_group` is set, a
  span's animal becomes the group's label for clustered animals ("Small game · Small Game Weapons") and its `icon` the
  group's, with `animals` listed, folded before `orderSpans`. So the week shows one bar, not six. The bar's link carries
  `animal_group`.
- **Unchanged:**
  - Export stays one row per hunt (the full detail).
  - The map stays one point per land; its popup already lists the animals.

## Web

1. **`AnimalPicker`** (`src/components/filters/AnimalPicker.tsx`), replacing the Animal `MultiFilter`. It is built on
   Mantine `Combobox` and `PillsInput`, because `MultiSelect` can't select a group.
   - **Rows:** each group header is a checkbox row (checked when the group is selected, indeterminate when some of its
     items are), with its items indented below as checkbox rows. Ungrouped animals come last.
   - **Search:** typing filters items and keeps their group header.
   - **Keyboard:** arrow and Enter navigation, as Combobox gives.
   - **Pills:** one per selected group ("Small game") and per lone item.
   - **Selection rules** (pure, in `src/search/animals.ts`, unit-tested):
     - **Tick a group:** it is added to `animal_group`, and its items are removed from `animal`.
     - **Untick an item of a selected group:** the group is replaced by its remaining items in `animal` (no longer a
       group, so no clustering).
     - **Tick an item:** it is added to `animal`. Ticking every item one by one does **not** turn into the group:
       clustering stays an explicit choice.
     - **Untick a group:** it and its items are removed.
   - It is accessible: the combobox is named "Animal", and group rows are named "Small game (all)".
2. **URL** (`src/search/schema.ts`): `animal_group: list` in `LIST_FILTERS`.
   - `toApiBody` sends it.
   - `ActiveChips` shows a group chip ("Small game"); removing it removes the group.
   - "Clear all" drops it. Switching side keeps it, as with Animal.
   - Things that read `search.animal` must also count groups:
     - the rut filter (`rutFilterAvailable` / `withoutStaleRut`: Deer via Big Game);
     - `nearbyColumn` (Bear and Turkey via Big Game);
     - harvest links (`src/harvest/links.ts`), which keep Deer or Bear.

     A helper `selectedAnimals(search, groups)` returns the effective names.
3. **Results** (`ResultsPane.tsx`): with `data.clusters`, render one entry per cluster.
   - **A cluster of one:** today's `HuntCard` or table row.
   - **A cluster of several:** `HuntCard` with a `cluster` prop.
     - Title: "Small game: Squirrel, Raccoon, Opossum · Small Game Weapons".
     - The usual dates, specs and location.
     - Data lines only when every member has the same line (Small and Migratory have none).
     - Details lists each species with its own data lines, booklet text and its own Mark button.
   - **The Mark button marks the whole cluster** (`useSetMark` for each member, optimistic, one toast). It shows the
     shared status, else "Mixed".
     - "Set my days…" applies to all members (same dates by the key).
     - "Invite friends…" is offered per species in Details only. Invites are per hunt, and sending one for each member
       would quickly hit the 30-an-hour limit.
   - **`FriendBubbles`** shows the union of the members' friends.
   - **Table:** one row per cluster. The Animal cell lists the animals. The Rut, Nearby and harvest cells show the
     value when every member shares it, else "—". The row expands to its members.
   - **Count:** "12 results · 31 hunts" when clustered (`total`, `hunt_total`).
4. **Calendar bars** show the group label under the group's heading. The bar's link (`spanSearch`) carries `animal_group`.

## Docs

- **DESIGN.md:**
  - Filters (`:77`): the Animal picker with groups and the selection rules;
  - the Card and Table sections: clustered entries, the Mark behaviour, Details per species;
  - Calendar: group rows;
  - a new screenshot of the picker and of a clustered card.
- **API/CLAUDE.md:** the "Search API semantics" contract (`animal_group`, clustering, `total` counting clusters),
  `profile.animalGroups`, `FilterOptions.animalGroups`, `searchClusters`.
- **Root CLAUDE.md (Web):** `AnimalPicker`, `src/search/animals.ts`, cluster rendering, the cluster `MarkButton`.
- **Quick filters plan:** a note that it follows this one and uses `animal_group`.

## Verification

- **API unit tests:**
  - `domain/animal-groups.ts`: expansion, overlap goes to the first group, unknown key;
  - `searchClusters` on a small fixture with three small-game rows on the same dates (one cluster), a Quota and a
    Youth quail row (two clusters), and an item-only Deer row (a cluster of one);
  - paging counts clusters;
  - the sort follows the first member;
  - no `animal_group` gives the unchanged response.
- **API HTTP tests:** `animal_group=small-game` on the seeded 2026 data. Alapaha River WMA's Aug 15 small-game entry
  has 3 member ids. A bad key is a 400. `GET /api/hunts/filters` includes `animalGroups`.
- **Web unit tests:**
  - the selection rules in `src/search/animals.ts`;
  - `selectedAnimals` feeding the rut filter and the nearby column;
  - `SearchPage.test.tsx`: picking "Small game (all)" puts `animal_group` in the URL and request, and shows one card
    per cluster with the species list;
  - the Mark button marks every member (msw marks handler).
- **e2e** (`search.spec.ts`, phone and desktop):
  - pick Small Game in the picker, check the URL, that the Alapaha River cluster card lists Squirrel, Raccoon and
    Opossum, and that "Mixed" changes to Going after marking;
  - untick Opossum and see the clusters split back into hunts.
- `npm run check`, `npm run test:e2e`.

## Order

One branch, `feat/animal-groups`, in two commits. First the API and the picker (`animal_group`, matching, options),
then clustering (API, cards, table, calendar, marks). The quick filters plan follows.

## With the Specialty and Hunt specifics filters plan

[That plan](2026-12-search-filter-groups.md) can land before or after this one. Whichever comes second adjusts:

- Its four deer-only chips ("shown only while Deer is in Animal", `withoutStaleSpecifics`) read `selectedAnimals`, so
  Big Game counts as Deer, as the rut filter does here.
- It drops "Not Specified" from the Animal picker; then the ungrouped list here loses it too.
- Specialty hunts hidden by default stay hidden inside clusters as well: the cluster query uses the same `where`.
  Quota and Youth already stay in their own clusters through the key.
