# Plan: Shorter search filters, and "only quota" or "only youth"

Status: **Done** (Dec 22, 2026), as `feat/search-filter-rows`, PR #165 (no migration).

> Historical record, kept for why the filter panel is one line per section and how "Only these" works. The current
> rules are in [DESIGN.md](../../../DESIGN.md) ("Filters", the results' empty states),
> [docs/architecture/web-features.md](../../architecture/web-features.md) (`FilterPanel`, `specialty_only`) and
> [docs/architecture/api-search-and-ranking.md](../../architecture/api-search-and-ranking.md) (`only_specialty`).

## How the build differed from the plan

- **The line's accessible name** is an `aria-label` ("Deer rut, Peak breeding"): the name computed from the line's
  parts came out as "Deer rut,Peak breeding" or "Deer rut , Peak breeding" depending on the elements, so the label
  is set outright. The visible summary is still cut with "…".
- **"Location not found"** shows only while there is no location: a point set on the map after a failed attempt is
  what the line reports.
- **Within** is a radio group of chips, named "Within"; the Specialty hunts switch is a `SegmentedControl` named
  "Show the kinds picked".
- **`test/setup.ts`** resets the remembered sections after each test, since the UI store outlives a test.
- The plan's per-file test list was followed, except `infra/db/hunt-search.test.ts`: the store clause is covered
  through `http/hunts.test.ts` (the app runs on an in-memory SQLite store), including any-of counting a hunt with
  both kinds once.

## Why

The owner's two asks:

- **The filters are too long.** Deer rut and the location controls take most of the panel. They should collapse, as
  Location type and Hunt specifics do.
- **There is no way to see only quota hunts, or only youth hunts.** Specialty hunts are hidden by default, which is right
  and stays. But picking Quota adds quota hunts to the regular ones: with Deer, 493 hunts become 578, and the 85 quota
  hunts are lost among them.

The owner approved designs **1A** (every section is one line) and **2B** (pick the kinds, then "Only these") on Dec 22, 2026.

| Design  | Mockup                                             |
| ------- | -------------------------------------------------- |
| Desktop | [FiltersDesktop.html](mockups/FiltersDesktop.html) |
| Phone   | [FiltersPhone.html](mockups/FiltersPhone.html)     |

Open them in a browser: sections, chips and the switch work, and the counts follow the Specialty hunts choice (not the
other filters). The hunts are real 2026–27 deer hunts. The mockups leave out the site header and the table's Rut column,
and their Weapon, Location and Location type lists don't open. None of those change.

## Branch

`feat/search-filter-rows`, in its own worktree from `origin/main`. Two commits, in the order of the sections below, so
each can be reviewed alone.

## 1. Every section is one line

Files: `Web/src/components/filters/` (`FilterPanel.tsx`, `DistanceFilter.tsx`), `Web/src/components/rut/RutFilter.tsx`,
`Web/src/state/ui.ts`, new `Web/src/search/filterSummary.ts`.

### Order

**Animal** and **When** stay open at the top. Under them, one line each: Deer rut (when it applies, as now), Distance from
me, Weapon, Location, Location type, Specialty hunts, Hunt specifics. My marks (signed in), Reset all filters and the map
credits stay at the bottom, unchanged.

- Deer rut moves below When, so that all the one-line sections sit together.
- What hides a section today still hides it: no rut without Deer or on Statewide, no distance on Statewide, no When on the
  calendar, no Specialty hunts or Hunt specifics when the year has none.

### The line

`CollapsibleFilter` gets a `summary` in place of `activeCount`: what is picked, in the accent colour, or a grey default.
The line is at least 44 px tall. A long summary is cut with "…" and never wraps.

| Section          | Nothing picked | Picked, for example                                    |
| ---------------- | -------------- | ------------------------------------------------------ |
| Deer rut         | Any stage      | Peak breeding, Post-rut                                |
| Distance from me | Not set        | Within 50 mi; "Any distance" with a location only      |
| Weapon           | All            | Archery, Firearms                                      |
| Location         | All            | Ossabaw Island WMA, or "3 picked" for more than one    |
| Location type    | All            | WMA, State Park                                        |
| Specialty hunts  | Hidden         | "Also quota" or "Only quota, youth"                    |
| Hunt specifics   | Any            | Buck only, New area (booklet tags and land flags both) |

- Build the texts in `filterSummary.ts`, pure and unit-tested. Reuse the labels the active chips use.
- Location also counts the map's "Show these hunts" picks (`public_land`, `county`). Today they show only as chips above
  the results.
- The summary is inside the button, so a screen reader hears "Deer rut, Peak breeding, collapsed".

### Which sections are open

- All start closed, picks or not, because the line already says what is picked. Today a section with a pick starts open.
- Sections the user opens stay open on that device: `filterSections` in `useUiStore`, a list of section keys, persisted.
  Add it to `partialize`, and drop unknown keys in `merge`, as for `accent`. It never goes in the URL or on the account.

### Inside Distance from me

- **Use my location** and **Set on map** sit side by side.
- **Within** becomes chips (Any, 10, 25, 50, 100, 250 mi, from `RADIUS_CHOICES`) in place of the drop-down. It shows only
  once there is a location; before that, one help line says to set it.
- Clear, the source text with its accuracy, and "Include my approximate location when sharing a link" stay.
- **Don't hide a problem.** The page can look for the location by itself (`useAutoLocate`), so an error may arrive while
  the section is closed. The line then reads "Location not found", and the message shows when it is opened.

## 2. Only quota, only youth

### Behaviour

- The section is called **Specialty hunts**. Its chips stay as they are, but the "Specialty" kind reads **Other
  specialty**, because "Specialty" inside "Specialty hunts" says nothing. The badge on hunts keeps the booklet's word.
- Nothing picked: these hunts are hidden, as today.
- Once a kind is picked, a two-way switch shows under the chips:
  - **With regular hunts** (the default, today's behaviour): "Regular hunts, plus the kinds picked."
  - **Only these:** "Just the kinds picked, no regular hunts."
- Several kinds mean any of them, in both choices. "Only these" with Quota and Youth finds 106 deer hunts: the 85 quota
  hunts, the 29 youth hunts, less the 8 that are both.
- Removing the last kind drops "Only these" too, so the next pick starts with regular hunts again.
- It works in every view (list, map, calendar, both), on Statewide, and in the export, because they share one request
  body.

### API

Files: `API/src/domain/hunt-search.ts`, `API/src/domain/stores.ts`, `API/src/infra/db/sqlite/hunt-query.ts`,
`API/src/services/hunt-search.ts`, `API/src/domain/saved-search.ts`.

- New flag `only_specialty` in `PublicSearchFields`. It needs `hide_specialty` and at least one `specialty`; otherwise it is
  a 400, so a mistake can't quietly return everything.
- The store's filter becomes `specialty: { except, only }`. With `only`, the clause is `hasTag(picked)` without the
  `or(plain, …)`. The index on `hunt_specifications(specification_id, hunt_id)` already serves it.
- `hiddenSpecialtyCount` returns 0 with `only`. It counts what the search finds without the clause, which would now include
  regular hunts and make the empty state wrong.
- `SavedSearchSchema` is strict: add `specialty_only: z.boolean().optional()`, or saving such a search is a 400.

### Web

Files: `Web/src/search/` (`schema.ts`, `specifics.ts`, `request.ts`, `saved.ts`, `season.ts`),
`Web/src/components/filters/` (`SpecialtyFilter.tsx`, `ActiveChips.tsx`), `Web/src/components/results/ResultsPane.tsx`.

- New URL key `specialty_only`, true or absent. `searchSchema`'s transform drops it when `specialty` is empty, after
  `migrateSpecifications`. That one place covers a hand-edited link, a removed chip, and a year change that drops the last
  kind (`reconcileWithOptions`).
- `toApiBody` sends `only_specialty` only together with a `specialty` value.
- Save it on the account: `SAVED_KEY_TABLE` gets `specialty_only: true`.
- **Chips above the results.** With regular hunts: "Also: Quota", one chip per kind, as today. Only these: one chip, "Only:
  Quota, youth"; removing it clears the kinds and goes back to hidden.
- **Nothing found with Only these:** the empty state offers **Show regular hunts too**, which drops `specialty_only`. The
  "Include specialty hunts (N)" button doesn't show there.
- The help text in that other empty state says "hidden unless picked under Specialty": change it to "Specialty hunts".
- A quick filter and Clear all start fresh, so they drop it, as they drop the kinds.

### Compatibility

- Links and saved searches with `specialty=Quota` keep today's meaning: with regular hunts.
- Old `specification=Quota` links still become "Also: Quota". They once meant "only", but they have opened this way since
  the Specialty filter shipped, so this plan leaves them.
- No migration: a saved search is stored as JSON.

## Not included

The owner did not pick designs 1B (one "Where" section) and 2A (Hide, Include, Only). They are not follow-ups. They remain
on the [design canvas](https://claude.ai/artifact/CsQhy2cHfecMLzMibr3C3j) (private to the owner). The Harvest page's
filters don't change.

## Tests

**API** (`API/test/`): `infra/db/hunt-search.test.ts`: only Quota; only Quota or Youth, a hunt with both counted once; with
Deer, dates and Statewide. `http/hunts.test.ts`: the flag without a kind is a 400; `hidden_specialty` is 0 with it; the
export and the map follow it. The saved search accepts `specialty_only`.

**Web unit and component** (`Web/test/`):

- `filterSummary`: every row of the table above, long lists and the location error.
- `search/request.test.ts`, `specifics.test.ts`, `season.test.ts`: the flag is sent only with a kind, and dropped with the
  last one, by hand-edited link, chip and year change.
- `app/SearchPage.test.tsx`: sections start closed with their summary; an opened one is open after a reload; the switch
  shows only with a kind; "Only: Quota, youth" removes both; the empty state's button. Existing tests that use the rut
  chips, distance, Weapon or Location must open the section first, and the group is now named "Specialty hunts".
- `components/a11y.test.tsx`: the panel with sections closed and open.

**E2E** (`Web/e2e/`): `filters.spec.ts`: pick Quota, then Only these; every hunt shown has the Quota badge, and the link
opens the same search. `search.spec.ts` ("Use my location", Location type) and `rut.spec.ts` open their sections first.
Name buttons exactly: `/Location/` also matches "Location type". Run both sizes, and check by eye at 320 px, in dark mode
and by keyboard.

## Docs to update in the same PR

- `DESIGN.md`: the filters' order, the lines and their summaries, distance, Specialty hunts, the empty states, and the
  pictures of the filters that change (`specialty-filters-phone.png`, `dark-filters-phone.png` and the desktop ones with
  the sidebar).
- `docs/architecture/web-features.md`: the `FilterPanel` order, `filterSummary.ts`, `filterSections`, `specialty_only`.
- `docs/architecture/api-search-and-ranking.md`: `only_specialty`.
- [The Help page plan](../../plans/2026-12-help-page.md): its Specialty hunts section should answer "How do I see only quota
  hunts?". Correct it, or the page if it is built by then.

## Done when

- With Deer picked, a signed-in user sees every filter's line at 1440 × 900 without scrolling the panel.
- Quota, then Only these, shows only quota hunts in the list, on the map, in the calendar and in the export. The same goes
  for Youth.
- Nothing picked still hides specialty hunts.
- `npm run check` and `npm run test:e2e` pass.
