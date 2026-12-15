# Plan: drop the legacy `marked` search field

> **Historical record** (December 2026). It predates any later change to the search's mark filter; the current rule
> is `marks` under "Search API semantics" in [API/CLAUDE.md](../../API/CLAUDE.md).

Status: **Done** (PR #102, Dec 2026). Left from [the Ignored mark](2026-12-ignore-hunts.md) (PR #92). Built on Dec 15,
2026, together with [dropping `locationGroups`](2026-12-drop-location-groups.md), as `chore/drop-legacy-fields`.

## How the build differed from the plan

- Built as planned: `marked` is gone from `PublicSearchFields` (the calendar's schema extends it, so it went too),
  `markViews` reads only `marks`, and `LEGACY_MARKED` / `legacyMarked` and the API/CLAUDE.md sentence are removed.
- The plan missed two places:
  - `API/test/http/me-marks.test.ts` also checked that `?marked=going` without a session is a 401. Once the field is
    stripped that request would get a 200, so the check was removed (the `marks=going` one beside it stays).
  - Two comments still named `marked`: `quickFilterCounts` (`API/src/services/hunt-search.ts`) and `useQuickFilters`
    (`Web/src/api/queries.ts`). Both now say `marks`.
- The test that read the retired field now checks the opposite: a body with only `marked` gets every hunt, as the
  plan's step 4 said it would.

## Context

PR #92 replaced the search field `marked` (`interested` | `going` | `both`) with `marks` (any of `MARK_VIEWS`). The API
still reads `marked` (`LEGACY_MARKED`, `legacyMarked` in `API/src/domain/marks.ts`; `markViews` in
`API/src/domain/hunt-search.ts`), so a browser tab opened before the deploy keeps working until it reloads. The Web
never sends it.

## Steps

Once a release with PR #92 has been live for a few days (any open tab has reloaded by then):

1. Remove `marked` from `PublicSearchFields` and the calendar input (`API/src/domain/hunt-search.ts`); `markViews`
   keeps only `marks`.
2. Remove `LEGACY_MARKED` and `legacyMarked` (`API/src/domain/marks.ts`) and the check
   that reads it (`API/test/http/me-marks.test.ts`, "The retired `marked` still reads").
3. Remove the `marked` sentence from `API/CLAUDE.md` (search semantics, `marks`).
4. `npm run check`. A request that still sends `marked` then gets every hunt it would without the field (Zod strips
   unknown keys), which is safe.

Build as `chore/drop-legacy-marked`; one small PR.
