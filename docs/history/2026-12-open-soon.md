# Plan: "Next 7 days" becomes "Open soon" (14 days)

Status: **Done** (PR #PR_NUMBER, Dec 2026). Asked for by the owner on Dec 7, 2026; built as `feat/open-soon`.

> Historical record, kept for why the chip is called "Open soon" and reaches 14 days. The current rules are in
> [DESIGN.md](../../DESIGN.md) (Filters → When) and the root [CLAUDE.md](../../CLAUDE.md) (URL to request mapping).

## Context

The search's **When** filter (`DateFilter`, `src/components/filters/DateFilter.tsx`) has quick chips for Open now,
This weekend, **Next 7 days**, Any time and Pick dates. The owner wants "Next 7 days" renamed **Open soon** and its
window widened from 7 to 14 days: a week is too short to plan a trip around draw results, leave and travel.

Today the chip is the URL value `when=week`, and `dateWindow('week', today)` (`src/search/when.ts`) sends
`start_date = today`, `end_date = today + 7 days`. The API is not involved: it only sees the dates, so nothing
changes there.

## Decisions

1. **Label:** "Open soon" in sentence case, like the other chips ("Open now", "This weekend"). Owner's choice
   (Dec 7): keep the casing consistent.
2. **Window:** today through today + 14 days, the same shape as today's "today + 7". A hunt matches when it is open
   on any day in that window (unchanged rule).
3. **URL value:** rename `week` to `soon`, since `week` would no longer describe it. Old links and bookmarks with
   `when=week` keep working: the schema reads `week` as `soon`. Nothing writes `week` any more.
4. **Active-filter chip:** "Open in the next 14 days" (was "Open in the next 7 days"), so the chip says what "soon"
   means. The description line under the chips already shows the actual dates (`windowLabel`).
5. **One constant:** `SOON_DAYS = 14` in `src/search/when.ts`, used by the window and the chip label, so a later
   change is one line.

## Changes

Web only.

- `src/search/schema.ts`
  - `WHENS = ['now', 'weekend', 'soon', 'any', 'dates']` (same order, so the chip stays in the same place).
  - `when`: `z.preprocess((v) => (v === 'week' ? 'soon' : v), z.enum(WHENS).optional()).catch(undefined)`, with a
    comment that `week` is the old "Next 7 days".
- `src/search/when.ts`
  - `SOON_DAYS = 14`.
  - `WHEN_LABELS.soon = 'Open soon'`.
  - `dateWindow`: `case 'soon'` returns `{ start: today, end: today + SOON_DAYS }`; update the doc comment.
  - `whenChipLabel`: `case 'soon'` returns `Open in the next ${SOON_DAYS} days`.
- `src/components/filters/DateFilter.tsx`: doc comment says "open soon (next 14 days)".
- Nothing else reads `'week'` as a `When` (the calendar's `'week'` is its own `CalendarSpan`, unrelated). The
  animal quick filters plan sets `when=weekend` and is unaffected.

## Tests

- `test/search/when.test.ts`: `dateWindow('soon', '2026-12-28')` is `2026-12-28` to `2027-01-11` (across New
  Year); `whenChipLabel('soon', …)` is "Open in the next 14 days".
- `test/search/request.test.ts`
  - `toApiBody({ when: 'soon' }, today 2026-12-01)` sends `start_date 2026-12-01`, `end_date 2026-12-15`.
  - `searchSchema.parse({ when: 'week' }).when` is `soon`; `soon` stays `soon`; an unknown value is unset.
- `npm run check`. Add one e2e step to `e2e/search.spec.ts`: click "Open soon" and expect `when=soon` in the URL.
  Run `npm run test:e2e`.

## Docs (same PR)

- `DESIGN.md`, Filters → When: "**Open soon** (the next 14 days)" in place of "Next 7 days".
- `CLAUDE.md`, URL to request mapping: `soon` ("Open soon": today + 14 days; an old link's `week` reads as `soon`).
- When it merges, move this plan to `docs/history/` as usual.

## How the build differed

Built as planned. The e2e step also checks the description line's dates ("Wed, Oct 14 – Wed, Oct 28" on the test's
fixed Wednesday), and the plan moved to `docs/history/` in the same PR.
