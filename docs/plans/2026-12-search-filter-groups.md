# Plan: Specialty and Hunt specifics filters

Status: **Todo** (Dec 8, 2026). Branch: `feat/search-filter-groups`.

The search's one **Specifications** multi-select is replaced by two groups: **Specialty** (opt-in, hidden by default)
and **Hunt specifics** (narrowing, as today). **"Not Specified"** stops being a filter choice. Search filters only:
the specification badges on cards, table rows and area season rows stay exactly as they are.

## 1. What exists today

- **Web:** `FilterPanel` (`Web/src/components/filters/FilterPanel.tsx`) shows `MultiFilter label="Specifications"`
  ("Hunts must have all selected"), fed by `filterOptions.specifications`: every canonical tag the year and side
  have, including Sign-in Required, Either-Sex…, State Season, Dates Not Published.
  - URL: `specification` (tag names, `Web/src/search/schema.ts`), one of `LIST_FILTERS`, so it is copied into the
    body by `toApiBody` (`src/search/request.ts`), shown by `ActiveChips`, counted by `activeFilterCount`,
    reconciled on a year change (`src/search/season.ts`) and carried over by `ScopeSwitch`.
  - Weapon and Animal pickers list every value the year has, so **"Not Specified"** shows in Weapon (2,744 of the
    2026 hunts: mostly turkey and small game where the booklet names no weapon) and in Animal (8 hunts).
- **API:** `specification` in `SearchFields` (`API/src/domain/hunt-search.ts`) is matched against
  `SPECIFICATION_TAGS` (`API/src/domain/vocabulary.ts`) and becomes `HuntFilter.specifications`. The SQLite query
  (`API/src/infra/db/sqlite/hunt-query.ts`, "ALL listed specifications") keeps hunts whose
  `hunt_specifications` include **every** value. Every public search route uses `PublicSearchFields`: search,
  locations, names (zone counts), calendar and export.
- **Data (2026 seed):** Quota 347, Youth 126, Specialty 62, Mobility-Impaired 13 hunts; 480 hunts carry at least
  one of them, and 76 carry two (72 are Quota + Youth). Hunt specifics: Bonus 120, Antler Restricted 82, Buck Only
  95, Antlerless Only 4 (all deer), Archery Only Area 66 (many animals), Dog Hunting 15 (deer 13, bear 2).
- **PDF legend:** the booklet's icons are glyphs in an icon font. The parser decodes them by glyph
  (`defaultLegend` in `API/src/config/profiles/georgia.ts`): `C` Youth, `Q` Quota, `HC` Specialty, `W`
  Mobility-Impaired, `b` Bonus, `a` Archery Only Area, `Q` (another font) Antler Restricted, `s` Sign-in, `l` Hunt
  & Learn. No icon artwork is in the repo; the app shows text badges only.

## 2. What changes for the hunter

### Specialty (opt-in, any of)

A chip group named **Specialty**, after Weapon:

| Chip              | Tag(s) matched      | Colour (Mantine) | Icon (fallback, Tabler) |
| ----------------- | ------------------- | ---------------- | ----------------------- |
| Quota             | `Quota`             | indigo           | `IconTicket`            |
| Youth             | `Youth`             | teal             | `IconMoodKid`           |
| Specialty         | `Specialty`         | pink             | `IconStar`              |
| Mobility Impaired | `Mobility-Impaired` | cyan             | `IconWheelchair`        |

- **Default: none picked, and these hunts are left out of the results**, the map, zone counts, the calendar and
  the export. A help line under the chips says so: "Quota, youth, specialty and mobility-impaired hunts are hidden
  unless you pick them."
- Picking chips **adds** those hunts back: a hunt shows when it has no specialty tag, **or** it has **any** picked
  tag (OR within the group). Picking Quota shows regular hunts plus quota hunts, including Quota + Youth ones.
- Colours were picked to stay clear of the location-type colours (green, blue, orange, grape, red; DESIGN.md
  rule 2), the rut's cream-to-rust and the CWD yellow. Each chip has its name as text, so colour is never the only
  signal (rule 7). Each chip is `variant="outline"` with the colour on its border, check and icon, and a filled
  tint once picked; check contrast in dark mode.
- The chips show only for tags the year and side have (`filterOptions.specifications`), so the Statewide side shows
  Quota, Youth and Mobility Impaired (two hunts between them) and no Specialty.

### Hunt specifics (all of)

A chip group named **Hunt specifics**, after Specialty, with the help line "Hunts must have all selected" (as today):

| Chip              | Tag                 | Shown when        | Icon                      |
| ----------------- | ------------------- | ----------------- | ------------------------- |
| Bonus             | `Bonus`             | Deer is in Animal | none                      |
| Antler Restricted | `Antler Restricted` | Deer is in Animal | yes (`IconDeer` fallback) |
| Antlerless Only   | `Antlerless Only`   | Deer is in Animal | none                      |
| Buck Only         | `Buck Only`         | Deer is in Animal | none                      |
| Archery Only      | `Archery Only Area` | always            | yes (`IconBow` fallback)  |
| Dog Hunting       | `Dog Hunting`       | always            | none                      |

- Neutral colour (the accent, like the rut chips' frame); only the two named chips carry an icon.
- The four deer chips follow the **Deer rut** pattern: shown only while Deer is in Animal; removing Deer drops them
  from the URL (`withoutStaleSpecifics`, run inside `useSearchController().update` like `withoutStaleRut`), and a
  link carrying them without Deer opens without them. With other animals picked too, the help line adds "Only deer
  hunts are shown while a deer choice is picked" (that is what AND means here, as with the rut).
- Unlike rut, these work on **both** sides (Buck Only and Antlerless Only exist on Statewide too).
- Chips again only for tags the year and side have.

### Everything else

- **No longer filterable:** Sign-in Required, Either-Sex (and its Last Day variants), Antlerless Last Day, Bear
  Only, Veteran, Hunt & Learn, Night Hunting Only, Shooting Hours End at Noon, State Season, Dates Not Published.
  Their badges stay on the results. (See open question 2 on Veteran and Hunt & Learn.)
- **"Not Specified"** is dropped from the **Weapon** and **Animal** pickers. Hunts with it still show while that
  filter is empty (open question 3 asks whether they should also match a picked weapon).
- **Active chips:** Specialty picks read "Also: Quota"; Hunt specifics read their chip label ("Archery Only", not
  the tag). Both use the group's icon and, for Specialty, its colour dot. "Clear all" and "Reset all filters" clear
  both groups, which hides specialty hunts again.
- **Empty state:** when nothing matches and specialty hunts are hidden, add a one-tap fix "Include specialty hunts"
  (all four picked) beside "Show any dates", if the hidden ones would match (the API can say how many: see 3.3).
- Order in the panel: Location type, Location, Animal, Deer rut, Weapon, **Specialty**, **Hunt specifics**, When,
  Distance.

## 3. Changes

### 3.1 Shared vocabulary (`API/src/domain/vocabulary.ts`)

```ts
/** Opt-in hunts: hidden from the public search unless picked (any of). */
export const SPECIALTY_TAGS = [
  "Quota",
  "Youth",
  "Specialty",
  "Mobility-Impaired",
] as const;
/** Narrowing choices: a hunt must have all picked. The deer ones apply only with Deer. */
export const HUNT_SPECIFIC_TAGS = [
  "Bonus",
  "Antler Restricted",
  "Antlerless Only",
  "Buck Only",
  "Archery Only Area",
  "Dog Hunting",
] as const;
export const DEER_ONLY_SPECIFIC_TAGS = [
  "Bonus",
  "Antler Restricted",
  "Antlerless Only",
  "Buck Only",
] as const;
```

Both `satisfies readonly SpecificationTag[]`, exported through `@ga-hunts/api/vocabulary` so Web never repeats
them.

### 3.2 API search (`API/src/domain/hunt-search.ts`, `stores.ts`, `sqlite/hunt-query.ts`)

- `PublicSearchFields` gains:
  - `hide_specialty` (flag): leave out hunts carrying a `SPECIALTY_TAGS` tag, except those in `specialty`.
  - `specialty` (multi, canonical against `SPECIALTY_TAGS`; a value outside it is a 400 like today's bad tags).
    Without `hide_specialty` it is ignored.
  - The rule is **explicit, not a server default**, so the area page's hunt list (`areaHuntsBody`), the staff
    hunt list and any other caller keep seeing every hunt. Only the search page sends it.
- `specification` keeps its AND meaning. On the public routes it is checked against `HUNT_SPECIFIC_TAGS` (staff
  `AdminHuntSearchSchema` keeps every tag). A deer-only value with no Deer in `animal` is dropped, not refused, so
  an old link still loads (the Web drops it first anyway).
- `HuntFilter` gains `specialty?: { readonly hide: true; readonly except: readonly string[] }`.
- SQL in the shared filter builder (so search, locations, names, calendar and export all follow):

  ```sql
  NOT EXISTS (select 1 from hunt_specifications hs join specifications s on s.id = hs.specification_id
              where hs.hunt_id = hunts.id and lower(s.name) in (:specialty))
  OR EXISTS  (… and lower(s.name) in (:picked))          -- only when something is picked
  ```

  Index check: `hunt_specifications` has the `(hunt_id, specification_id)` primary key, so both sub-queries are
  index lookups.

- `filterOptions` leaves `Not Specified` out of `weaponTypes` and `animals` for the public sides (`scope` given);
  staff options keep it. Better here than in the Web: the year reconcile then drops it from old links for free.
- `rpc.ts` types flow to the Web automatically; no hand-written types.

### 3.3 Hidden-hunt count (for the empty state)

`POST /api/hunts/search` returns `hidden_specialty: number` when `hide_specialty` is set: how many hunts the same
filters would add with every specialty tag picked (one extra `count(*)` without the specialty clause, minus the
total). Optional: build it last, and skip it if the count query costs too much on the 1000-row area searches.

### 3.4 Web URL and request (`Web/src/search/`)

- `schema.ts`: `specialty: z.array(z.enum(SPECIALTY_TAGS))` and `specification: z.array(z.enum(HUNT_SPECIFIC_TAGS))`,
  each `.optional().catch(undefined)`; add `specialty` to `LIST_FILTERS` (it then gets chips, counting, reconcile,
  scope carry-over for free). Use the tag names in the URL (`specialty=Mobility-Impaired`), as `specification`
  already does, so links stay readable and the API needs no mapping.
- **Old links:** `specification=Quota` (or Youth, Specialty, Mobility-Impaired) used to mean "only quota hunts". A
  `migrateSpecifications(search)` step in the route's search validation moves those values to `specialty`, so the
  hunts the link was about still show (plus regular hunts). Other old values (Sign-in Required, …) drop out
  through `.catch`, filtered value by value (`z.array(z.string())` then keep the known ones, so one stale value
  doesn't drop the whole list).
- `request.ts` (`toApiBody`): always `hide_specialty: true` plus `specialty` when picked; `specification` without the
  deer-only values when Deer isn't in `animal` (`specificsFilterAvailable`, beside `rutFilterAvailable`).
- `src/search/specifics.ts` (new, pure, unit-tested): `SPECIALTY_CHIPS` and `SPECIFIC_CHIPS` (tag, label, colour,
  icon key), `visibleSpecifics(search, options)`, `withoutStaleSpecifics(search)`, `chipLabel(tag)`.

### 3.5 Web components (`Web/src/components/filters/`)

- `SpecialtyFilter.tsx` and `HuntSpecificsFilter.tsx`: `Chip.Group multiple` in a `Stack role="group"
aria-labelledby={useId()}` with the heading as text, like `RutFilter`. Keep the tag order fixed whatever order
  they were tapped in. Chips are large enough to tap outdoors (rule 6).
- `FilterPanel.tsx`: replace the Specifications `MultiFilter` with the two groups.
- `ActiveChips.tsx`: labels and icons from `specifics.ts`.
- `src/components/filters/HuntIcons.tsx`: one `HuntTagIcon` (tag → icon component), so the extracted icons (3.6) or
  the Tabler ones are swapped in one place.
- Empty state (`ResultsPane` / `EmptyState` use): the "Include specialty hunts" fix.

### 3.6 Icons: from the booklet if we can, Tabler otherwise

Nobody in the repo has the icon artwork yet; the PDF is in `API/data/` on the workstation.

1. **Try the booklet's own icons.** Pull the embedded icon font out of the 2026 booklet (`mutool extract` or
   `fontTools` on the legend page's icon font), convert the six glyphs (`Q`, `C`, `HC`, `W` in the quota/youth
   font; `Q` in the antler font; `a`) to SVG paths, and commit them as a small React icon set in
   `Web/src/components/filters/icons/` (24×24 viewBox, `currentColor`, `aria-hidden`). DNR publishes the booklet
   for the public; still check the font's embedded licence/copyright fields before committing, and if it names a
   commercial foundry, use step 2 instead.
2. **Fallback, close in meaning:** Tabler (already a dependency, v3.55): Quota `IconTicket`, Youth `IconMoodKid`,
   Specialty `IconStar`, Mobility Impaired `IconWheelchair` (the booklet's `W` glyph is very likely the wheelchair
   symbol, and the area page already uses it for ADA access), Antler Restricted `IconDeer`, Archery Only `IconBow`.

Anthony to compare the result against the booklet's legend page ("HOW TO READ A HUNT LISTING") before merging.

### 3.7 Docs

- `DESIGN.md` "Filters": replace the Specifications line with the two groups, the default exclusion, the deer-only
  rule and the colours; add the Specialty colours beside rule 2's list of colours that carry meaning; replace the
  `dark-filters-phone.png` screenshot.
- Root `CLAUDE.md` Web architecture: a bullet for `src/search/specifics.ts` and the two filter components;
  `API/CLAUDE.md` if it describes the search fields.
- This plan moves to `docs/history/` when the PR merges (see `docs/plans/README.md`).

## 4. Tests

- **API** (`API/test/infra/db/hunt-search.test.ts` and the route tests): `hide_specialty` alone drops all four
  kinds; `specialty=[Quota]` brings back Quota and Quota + Youth hunts but not Youth-only ones; `specification`
  ANDs as before; deer-only specifics without Deer are ignored; names, locations, calendar and export follow;
  `filterOptions` without Not Specified on public sides, with it for staff; `hidden_specialty` count.
- **Web unit:** `specifics.ts` (visibility, stale-drop, labels), `request.ts` (body always has `hide_specialty`),
  schema migration of old `specification` values, `season.ts` reconcile with `specialty`, `ActiveChips` labels.
- **Component:** the two groups render, deer chips appear and disappear with Deer, chips keep order, accessible
  names ("Specialty" group, "Quota" chip).
- **e2e** (phone + desktop): default search has no quota hunt; picking Quota shows some; Buck Only with Deer
  narrows; removing Deer drops it; an old `?specification=Quota` link shows quota hunts. Update any test that
  picked a specification through the old multi-select.
- `npm run check` and `npm run test:e2e` before the PR.

## 5. Build order

One PR (`feat/search-filter-groups`), in these commits:

1. Vocabulary lists and API search fields, SQL, options without Not Specified, tests.
2. Web schema, migration, request body, `specifics.ts`, tests.
3. The two filter components with Tabler icons, `ActiveChips`, `FilterPanel`.
4. Booklet icons (3.6 step 1), if the extraction works and the licence allows; else stay on Tabler.
5. Empty-state fix and `hidden_specialty` (optional).
6. DESIGN.md, CLAUDE.md, screenshots, e2e.

## 6. Open questions for Anthony

1. **Overlapping tags.** 72 hunts are both Quota and Youth. This plan shows a hunt when **any** of its specialty
   tags is picked (your "OR"), so picking only Quota shows Quota + Youth hunts too. The stricter reading is "show it
   only when **every** specialty tag it has is picked" (Quota alone would then hide youth quota hunts). Recommended:
   any, as written.
2. **Veteran (1 hunt) and Hunt & Learn (11 hunts)** are also restricted hunts but weren't in your list. Recommended:
   leave them visible and unfilterable for now; add them to Specialty later if they get in the way.
3. **Hunts with no weapon named** (Not Specified: most WMA turkey hunts, for example) don't match when someone
   picks Archery or Firearms. Recommended: leave that as is in this change, since it changes results rather than
   the filter list, and decide separately.
4. **Statewide side:** two statewide hunts carry these tags (the youth and mobility-impaired turkey weekend, and the
   alligator quota hunt), so they will be hidden there by default too. Recommended: yes, consistent with the public
   side.
