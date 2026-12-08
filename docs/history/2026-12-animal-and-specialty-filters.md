# Plan: animal groups, clustered results, and Specialty / Hunt specifics filters (combined)

Status: **done** (Dec 8, 2026), as `feat/animal-specialty-filters`.

> Historical record, kept for why animal groups, clustered results and the Specialty filter work as they do. The
> current rules are in [DESIGN.md](../../DESIGN.md) ("Filters", "Results", "Calendar"), the root
> [CLAUDE.md](../../CLAUDE.md) ("Animal groups, Specialty and Hunt specifics") and [API/CLAUDE.md](../../API/CLAUDE.md)
> (the search contract); read those, not this, before changing them. "How the build differed" is at the end.

## Context

Two Todo plans changed the same filter panel, the same search body and the same SQL filter builder:

- "Animal groups and clustered results" (Dec 7, PR #65): Big Game / Small Game / Trapping / Migratory Birds as
  selectable groups in the Animal filter (`animal_group`), and results clustered per place, group and date range
  when a group is picked.
- "Specialty and Hunt specifics filters" (Dec 8): the Specifications multi-select becomes **Specialty** (opt-in,
  hidden by default, any-of) and **Hunt specifics** (all-of, four deer-only chips); "Not Specified" leaves the Weapon
  and Animal pickers.

The owner asked to combine them, check the logic, and build them. One branch, one PR, several commits. This plan
replaces both (they are in git history before this branch).

Owner's answers to the Specialty plan's open questions (Dec 8):

1. A hunt shows when it has no specialty tag **or any** of its tags is picked (Quota alone shows Quota + Youth).
2. **Veteran and Hunt & Learn join Specialty** (six chips, hidden by default).
3. Hunts with no weapon named keep today's matching (no change).
4. Specialty hunts are hidden on the Statewide side too.

Earlier answers (Dec 7, animal groups) stand: groups as listed in that plan, Fox/Bobcat/Raccoon/Opossum in both Small
Game and Trapping, ungrouped animals at the bottom, a cluster's Mark button marks the whole cluster ("Mixed").

## Logic review: where the two plans meet, and the fix for each

1. **"Deer is in Animal"** (rut filter, the four deer-only specifics, `nearbyColumn`, harvest links) must count
   groups: Big Game contains Deer, Bear and Turkey. One helper, `selectedAnimals(search, groups)`, answers it in the
   Web; the API does the same after expanding groups. While the filter options are still loading (groups unknown),
   the stale-drops (`withoutStaleRut`, `withoutStaleSpecifics`) must **not** drop anything, or a Big Game link would
   lose its rut stage on first load.
2. **Server-side deer-only drop** happens after group expansion: deer-only specifics are dropped when the expanded
   animal set lacks Deer (an empty Animal filter also counts as "no Deer", matching the Web, where the chips only show
   with Deer).
3. **Group validation needs the profile**, but the Zod schemas are module constants with no profile. So the schema
   only takes `animal_group: multi`; the hunts service expands and validates it with `deps.profile`, and an unknown
   key is a 400 (the same `ValidationError` path as `rejectInvalid`).
4. **Clusters and specialty tags:** the cluster key includes the sorted tags, so Quota, Youth, Veteran… hunts never
   merge with regular ones; with specialty hidden they're simply absent. No extra rule.
5. **Hunt specifics AND + groups:** Buck Only with Big Game keeps only deer hunts, so Big Game clusters are deer only.
   The help line already says "Only deer hunts are shown while a deer choice is picked"; it shows whenever the
   effective animals include more than Deer.
6. **"Not Specified"** leaves the public Animal and Weapon options in the API, so the picker's ungrouped list loses it
   and the year reconcile drops it from old links. No group lists it.
7. **Year and side reconcile** (`season.ts`): `animal_group` keeps only groups with animals that year and side;
   `specialty` and `specification` keep only tags that year and side have.
8. **Paging:** clusters are built and paged on the server, so a cluster never splits across pages.
9. **Calendar:** its body comes from `allBody`, so it gets `animal_group`, `hide_specialty` and `specialty` with no
   extra work; it groups clustered animals under the group label. The area page sends none of them, so it keeps
   showing every hunt.
10. **Overlapping groups in the picker:** an item is checked when it is in `animal` or in any selected group.
    Unticking Fox while Small Game is selected replaces Small Game with its other items (Trapping, if selected,
    likewise).
11. **Old links:** `specification=Quota` (and Youth, Specialty, Mobility-Impaired, Veteran, Hunt & Learn) moves to
    `specialty`; other retired tags drop value by value.
12. **"Clear all"** drops `animal_group`, `specialty` and `specification` (specialty hunts hide again). Switching side
    keeps all three; the reconcile trims them.
13. **Trapping the weapon vs Trapping the group:** different filters (Weapon vs Animal); the group's label stays
    "Trapping".

## Branch and setup

- Worktree `animal-specialty-filters`, branch `feat/animal-specialty-filters` from `origin/main` (PR #65 had merged).
- This plan replaces both; README row "In progress". It moves to `docs/history/` as Done when the PR merges, with
  links fixed (the quick filters and saved search plans link to it).
- **Cluster key, decided while building:** the booklet's bag-limit notes are left out of the key. They often name one
  animal ("Raccoon: 1 daily"), which would split exactly the rows a cluster is for; each species' notes stay in the
  cluster's Details.

## API

1. **Vocabulary** (`API/src/domain/vocabulary.ts`, exported as `@ga-hunts/api/vocabulary`):
   - `SPECIALTY_TAGS = ['Quota', 'Youth', 'Specialty', 'Mobility-Impaired', 'Veteran', 'Hunt & Learn']`;
   - `HUNT_SPECIFIC_TAGS = ['Bonus', 'Antler Restricted', 'Antlerless Only', 'Buck Only', 'Archery Only Area',
'Dog Hunting']`;
   - `DEER_ONLY_SPECIFIC_TAGS` (the first four). All `satisfies readonly SpecificationTag[]`.
2. **Profile** (`config/profile.ts`, `config/profiles/georgia.ts`): `animalGroups: readonly AnimalGroup[]`
   (`{ key, label, animals }`, dropdown order: big-game, small-game, trapping, migratory-birds). Small Game reuses
   `listings.smallGameAnimals`. Profile test: keys unique, no "Not Specified".
3. **`domain/animal-groups.ts`** (pure): `resolveGroups(keys, profile)` → groups or unknown keys;
   `groupOfAnimal(animal, groups)` (first group in profile order wins); `animalGroupOptions(animals, groups)` (each
   group cut to the year's animals, case-insensitive).
4. **Search fields** (`domain/hunt-search.ts`): `PublicSearchFields` gains `animal_group` (multi), `hide_specialty`
   (flag), `specialty` (multi, `canonical` against `SPECIALTY_TAGS`). On public routes `specification` is checked
   against `HUNT_SPECIFIC_TAGS` (staff `AdminHuntSearchSchema` unchanged). `HuntSearchInput` carries
   `animalGroups` (raw keys).
5. **Expansion** (`services/hunt-search.ts`, beside `resolveFilter`): validate keys with the profile (400 on unknown),
   union the groups' animals into `filter.animals`, set `filter.clusterGroups`, drop deer-only specifics without Deer.
   Used by search, locations, names, calendar and export routes.
6. **`HuntFilter`** (`domain/stores.ts`) gains `specialty?: { hide: true; except: readonly string[] }` and
   `clusterGroups?: readonly AnimalGroup[]`.
7. **SQL** (`infra/db/sqlite/hunt-query.ts`, `conditions`): `NOT EXISTS (hunt tag in SPECIALTY) OR EXISTS (hunt tag in
except)`, both index lookups on `hunt_specifications`' primary key. Everything using `conditions` follows.
8. **Clusters** (`HuntStore.searchClusters`, when `clusterGroups` is set): one light query with the same `where` and
   `orderBy`, no limit, selecting id, animal and key fields plus a `group_concat` of sorted tag names; a TS fold in
   order (key: group, `location_type`+`location_name`, start, end, weapon, tags; a hunt
   whose animal is in no selected group is a cluster of one); page the clusters; load members with `toStoredHunts`.
9. **Response** (`http/routes/hunts.ts`): `HuntSearchResponse` gains optional `clusters: { group, label, hunt_ids }[]`
   and `hunt_total`; `total` counts clusters when clustering. Enrichment unchanged (per hunt). Optional
   `hidden_specialty` (one extra count with the specialty clause lifted, minus `hunt_total`/`total`), built last.
10. **Calendar** (`calendarEvents`): with `clusterGroups`, the fold's animal becomes the group label for animals in a
    selected group; `CalendarEventDto` gains `group` (key or null) and `animals`.
11. **Filter options** (`GET /api/hunts/filters`): add `animalGroups` (`animalGroupOptions`); for a given `scope`
    drop "Not Specified" from `animals` and `weaponTypes` (staff options keep it).

## Web

1. **URL** (`src/search/schema.ts`): `animal_group: list`; `specialty` and `specification` parsed value by value
   against the vocabulary lists; `migrateSpecifications` moves old specialty values from `specification` to
   `specialty`. `LIST_FILTERS` gains `animal_group`, `specialty` (chips, counting, reconcile, scope carry-over).
2. **Pure helpers, unit-tested:**
   - `src/search/animals.ts`: `selectedAnimals(search, groups)` (null while groups unknown), the picker selection
     rules (`pickGroup`, `unpickGroup`, `pickAnimal`, `unpickAnimal`), `pickerRows(options)`.
   - `src/search/specifics.ts`: `SPECIALTY_CHIPS` (six: Quota indigo `IconTicket`, Youth teal `IconMoodKid`,
     Specialty pink `IconStar`, Mobility Impaired cyan `IconWheelchair`, Veteran violet `IconMedal`, Hunt & Learn lime
     `IconSchool`), `SPECIFIC_CHIPS`, `visibleSpecifics`, `withoutStaleSpecifics`, `chipLabel`.
   - `rutFilterAvailable` / `withoutStaleRut`, `nearbyColumn` and `src/harvest/links.ts` take the effective animals.
     `useSearchController().update` gets the groups from the cached filter options of the current season and side.
3. **Request** (`src/search/request.ts`): `hide_specialty: true` always, `specialty` and `animal_group` when set,
   deer-only specifics only with Deer.
4. **Components** (`src/components/filters/`):
   - `AnimalPicker` (Mantine `Combobox` + `PillsInput`): group checkbox rows (checked / indeterminate) with indented
     items, ungrouped last, search keeps headers, pills per group and lone item, named "Animal".
   - `SpecialtyFilter`, `HuntSpecificsFilter` (`Chip.Group multiple`, like `RutFilter`), `HuntTagIcon`.
   - `FilterPanel` order: Location type, Location, Animal, Deer rut, Weapon, Specialty, Hunt specifics, When, Distance.
   - `ActiveChips`: group label, "Also: Quota", specifics labels.
5. **Results:**
   - `ResultsPane` builds entries from `data.clusters`; count "12 results · 31 hunts".
   - Cluster card (`HuntCard` with `members`): title "Small game: Squirrel, Raccoon, Opossum · Small Game Weapons";
     data lines only when all members share them; Details lists each species with its own lines and Mark button.
   - Cluster Mark (`MarkButton` with `hunts`): `useSetMark` per member, one toast, "Mixed" when they differ; "Set my
     days…" for all; "Invite friends…" per species only. `FriendBubbles` shows the union.
   - Table: one row per cluster, shared values or "—", expands to members.
   - Empty state: "Include specialty hunts" when hidden ones would match (`hidden_specialty`).
6. **Calendar rows** show the group label; `eventSearch` carries `animal_group` for a group row.
7. **Icons:** Tabler. Trying the booklet's icon font is optional and last; skipped if the tools or the font's
   licence don't allow it.

## Docs

DESIGN.md (Filters, Cards, Table, Calendar, colours of meaning, screenshots), root CLAUDE.md (Web architecture),
API/CLAUDE.md (search contract, profile, filter options, clusters), plans README and history.

## Verification

- **API:** `animal-groups.ts` (expansion, overlap, unknown key); search with `hide_specialty` (all six hidden;
  `specialty=[Quota]` brings Quota and Quota+Youth, not Youth-only); deer-only dropped without Deer and kept with
  Big Game; `searchClusters` (one cluster for three small-game rows, Quota/Youth apart, item-only cluster of one,
  paging counts clusters, sort by first member); calendar group rows; filter options (`animalGroups`, no Not
  Specified on public sides); HTTP: Alapaha River WMA small-game cluster has 3 members, bad group key 400.
- **Web unit/component:** selection rules, `selectedAnimals` feeding rut/specifics/nearby/harvest links, schema
  migration, reconcile, request body, chip labels, picker and chip groups (roles and names), cluster card and Mark
  button (msw).
- **e2e (phone + desktop):** pick Small Game in the picker → URL and Alapaha cluster card; mark it Going from "Mixed";
  untick Opossum → clusters split; default search has no quota hunt, picking Quota shows some; Buck Only with Deer
  narrows, removing Deer drops it; old `?specification=Quota` link shows quota hunts.
- `npm run check` after each commit; `npm run test:e2e` before the PR.

## Commits

1. docs: cherry-pick #65; combined plan (In progress).
2. API: vocabulary, profile groups, fields, expansion, specialty SQL, filter options, tests.
3. API: clusters, calendar groups, `hidden_specialty`, tests.
4. Web: schema, migration, helpers, request, reconcile, chips, tests.
5. Web: `AnimalPicker`, Specialty and Hunt specifics filters, `FilterPanel`, tests.
6. Web: cluster cards, table rows, cluster marks, calendar rows, empty state, tests.
7. Docs, e2e, screenshots; plan to history (Done).

## How the build differed

- **Commits:** the combined plan went in first (#65 had merged, so nothing was cherry-picked), then one API commit
  (both API steps), then the Web commits as planned.
- **Cluster key:** bag-limit notes left out (above). A hunt of an animal picked alone, or the only hunt of its kind,
  is a cluster of one and shows as a plain card.
- **`hidden_specialty`** is computed only when nothing matched (one extra search with the specialty clause lifted,
  limit 1), not on every search. "Include specialty hunts" picks only the Specialty tags the year and side have, so
  the year reconcile doesn't report the others as removed.
- **Groups still loading:** `toApiBody` doesn't know the groups, so it sends `rut_stage` whenever a group is picked;
  the API keeps only deer hunts for it, and the page drops a stale rut as soon as the filter options arrive.
- **Cluster cards are their own component** (`ClusterCard`), not `HuntCard` with members, and the cluster Mark button
  is `ClusterMarkButton` over a new `useSetMarks` (which `useSetMark` now wraps). In the table a cluster row shows "—"
  in the Rut and harvest-nearby columns (they differ by species); its expanded rows have them.
- **Calendar group rows** name their animals before the place ("Squirrel, Raccoon · at 12 areas").
- **Harvest links** (`src/harvest/links.ts`) were left alone: the harvest page takes Deer or Bear only, and a group
  doesn't carry over.
- **Icons:** Tabler; the booklet's icon font wasn't tried.
- **Accessibility:** Mantine's `Pill` hides its remove button from the accessibility tree (`aria-hidden`, no tab
  stop). That holds for the picker's pills (Backspace removes the last one, as in Mantine's own multi-selects) and for
  the existing active-filter chips; the e2e test finds the chip's button by its label. Left as a follow-up.
