# Plan: a useful front page between seasons

<!-- plan
index: A useful front page between seasons
status: Todo
next: Show the owner designs for the off-season front page, then build as `feat/between-seasons`; must merge before the July launch
mockups: no
build: Opus, medium
gemini: Orchestrator (Neon)
-->

Status: **Todo** (Dec 22, 2026). Found by the [site review](../history/2026-12-site-review.md). The problem is
measured; the look isn't chosen. The owner sees designs before anything is added here about how it looks. Claims no
migration.

## Notes from the Dec 23 review

- Design together with item 8 ("A better first page of results") in
  [2026-12-design-open-questions.md](2026-12-design-open-questions.md).
- Keep `/hunt/georgia` SSR HTML (`analytics-and-seo` Part 2) and `season-pages` (Part 3) wording aligned.
- June 1 and Aug 14 need a new question: public answers never go stale by themselves, so a query that depends on the day has
  it in its key, from `useToday` (`Web/src/hooks/useToday.ts`).
- Verify Statewide tab behaviour in July and ensure a default remembered search doesn't hide the off-season view.

## Why

The public launch is planned for about July 2027. On that day the site would open on an empty page.

- "Open now" is the default search. On the committed 2026–27 data, **no public-land hunt is open from June 1, 2027**
  until the 2027 booklet is imported. DNR publishes the booklet in August.
- With the browser's date set to July 15, 2027, a first visit reads "Nothing open soon", then "0 hunts in
  2026–2027" and "No hunts match these filters. Try removing a filter…". No animal buttons show either, because each
  hides when its own search is empty.
- It happens again every summer, just when hunters start planning the fall.

| Day (2026–27 data) | Public-land hunts open |
| ------------------ | ---------------------- |
| Oct 20, 2026       | 1,088                  |
| Dec 22, 2026       | 1,952                  |
| Apr 5, 2027        | 176                    |
| May 25, 2027       | 146                    |
| Jun 5, 2027        | 0                      |
| Jul 15, 2027       | 0                      |

These counts include quota, youth and other specialty hunts, which the page hides by default, so it shows fewer.

## What must be true afterwards

- A first visit in June, July or early August never opens on "0 hunts" with advice to remove filters the visitor didn't
  set.
- The page says plainly that the season has ended, when the next booklet is expected, and what last season's dates
  were. Last season's dates are never shown as if they were the coming year's.
- Someone can still plan: last year's seasons, harvest results and area pages are one tap away.
- The animal buttons lead somewhere useful, or the page says why they are missing.
- A visitor who did set filters still gets today's empty message.

## To design first

1. The front page itself, phone and desktop, with last season's dates marked as past.
2. The calendar, which opens on an empty week.
3. The days between the booklet's import and the first opening day (August 14 this year), when "Open now" is still empty
   but the new dates are known. "What opens first" is the likely answer.

## Tests

- Web tests with the date fixed at June 5, July 15 and August 10, on data ending May 31: the off-season page shows,
  and not the empty message.
- The same dates after a newer year is loaded: the first openings show.
- A filter the visitor set that finds nothing still shows today's message.
- e2e: one spec with `page.clock.setFixedTime` in July, phone and desktop.
- **Docs:** `docs/design/screens/header-and-layout.md` (search page, empty states) and the [help page](2026-12-help-page.md)'s "When" section.
