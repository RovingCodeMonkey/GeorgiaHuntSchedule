# Plan: drop the legacy `marked` search field

<!-- plan
index: Drop the legacy `marked` search field
status: Todo
next: A few days after PR #92 is live, build as `chore/drop-legacy-marked`
mockups: no
-->

Status: **todo** (Dec 9, 2026). Left from [the Ignored mark](../history/2026-12-ignore-hunts.md) (PR #92).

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
