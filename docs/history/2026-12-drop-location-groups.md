# Plan: drop `locationGroups` from the filter options

> **Historical record** (December 2026). It predates any later change to the filter options; the current shape is
> `FilterOptionsResponse` in `API/src/http/rpc.ts`.

Status: **Done** (PR #TBD, Dec 2026). Left over from `feat/location-alphabetical` (PR #90, merged Dec 9), which made
the search's Location filter one alphabetical list. Built on Dec 15, 2026, together with
[dropping `marked`](2026-12-drop-legacy-marked.md), as `chore/drop-legacy-fields`.

## How the build differed from the plan

- Built as planned. The store's test now checks that `locationNames` is distinct and sorted across location types,
  and that the options carry no `locationGroups`.
- PR #90 had merged six days earlier, so the compatibility note below (an old bundle shows an empty Location
  picker until reloaded) was accepted as is.

## Why

The Location picker was the only reader of `FilterOptions.locationGroups` (location names grouped by location type).
It now reads `locationNames` and sorts them itself (`locationPickerNames`, `Web/src/search/options.ts`). Nothing in
the Web or the API uses the groups any more, yet every `GET /api/hunts/filters` still runs a `SELECT DISTINCT` for them
and sends a second copy of every location name.

## What

1. **API**
   - `API/src/domain/stores.ts`: remove `locationGroups` from `StoredFilterOptions`.
   - `API/src/infra/db/sqlite/hunt-query.ts` (filter options): remove the `groups` query and the returned field.
   - `API/test/infra/db/hunt-search.test.ts`: drop the `locationGroups` expectation; keep (or add) one that
     `locationNames` is distinct and sorted.
2. **Web**
   - Remove `locationGroups` from the test fixtures that build `FilterOptions` (`test/app/AreaPage.test.tsx`,
     `HarvestPage.test.tsx`, `SearchPage.test.tsx`, `marks.test.tsx`, `rut.test.tsx`, `test/msw/admin.ts`,
     `test/search/season.test.ts`). The Web typecheck lists any left.
3. **Docs**: nothing current names the field (the 2026-12-01 extraction history mentions it; history isn't edited).

## Compatibility

A browser still running the Web bundle from before `feat/location-alphabetical` reads `locationGroups` with
`?? []`, so it would show an empty Location picker until reloaded. Ship this only after that PR has been deployed for a
while (or alongside it, accepting the one reload).

## Testing

`npm run check` (a Web typecheck failure means a reader was missed); `npm run test:e2e`.
