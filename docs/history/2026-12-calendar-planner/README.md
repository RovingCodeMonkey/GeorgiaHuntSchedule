# Plan: the calendar as a hunt planner

> **Historical record** (December 2026). It predates any later change to the calendar or to hunt marks; current
> rules are in [DESIGN.md](../../../DESIGN.md) ("Calendar", "My hunts", hunt marks), [CLAUDE.md](../../../CLAUDE.md)
> and [API/CLAUDE.md](../../../API/CLAUDE.md).

Status: **Done** (PRs #94, #95 and the `feat/calendar-my-hunts` PR, Dec 2026). Asked for by the owner on Dec 8, 2026;
the owner answered the questions in section 1 the same day. Built as three PRs, in order:
`feat/calendar-monday-areas-back` (#94), `feat/mark-day-ranges` (#95), `feat/calendar-my-hunts`.
Mockups: [phone](mockups/CalendarPlannerPhone.html), [desktop](mockups/CalendarPlannerDesktop.html).

## How the build differed from the plan

- **PR A** (#94) built sections 2–4 as planned.
- **PR B** (#95):
  - Day summaries stop at six runs, then "+N more" (`SUMMARY_RUNS`): a season's weekends filled the days dialog's
    "Picked" line.
  - The invite email lists every range ("on Sep 12–16, Sep 19 and Sep 30 – Oct 2, 2026", `inviteDaysPhrase`).
  - The invite dialog reuses `DaysPicker`, limited to the sender's days (`allowed`).
- **PR C** (My hunts):
  - `HuntMarkDto` gained `location_type` and the animal's `icon` (`profile.animalIcons`). Section 6 assumed the marks
    already carried enough: the headings need the icon, and a hunt without a land opens the List on its own side
    (statewide or public), which needs the location type.
  - A bar's label leaves out the animal (its heading says it, as on All hunts): "Archery · Allatoona WMA · Going ·
    your days Sep 12–16". There are no cap words inside My hunts' bars; the label carries the ends.
  - The quick filters step aside too, not only the sidebar, the filters button and the chips: they set filters My
    hunts ignores.
  - A week or month with nothing offers **Next planned: Sat, Sep 19**, as All hunts offers the next opening.
  - The List's way back reads **Back to My hunts · September 2026** (or the week) for a My hunts search.
  - `WeekGrid` became generic (`GridSection<T>`, `itemKey`, `renderItem`, `dimDay`, `empty`) rather than taking
    two kinds of bars.
  - **A bug fixed on the way:** `useMarksOwner` read `/api/me` still loading as "signed out", so the user's first
    answer looked like a user change and dropped the marked searches just started. The area page's seasons then
    stayed a skeleton on a fresh load with "Show hunts" on Going (the intermittent "1 season" e2e failure), and My
    hunts' `['marks']` was at the same risk. Loading now counts as unknown.

## 1. Context

Today's calendar (`view=calendar`, PR #74, [history](../../history/2026-12-calendar-week-bars.md), DESIGN.md
"Calendar") is a Sunday-to-Saturday week of bars. Each bar groups hunts ("Deer · Archery · 138 areas") and names its
areas only when there are five or fewer, joined by commas. It answers "what is open this week?", but not "what am I
doing?".

The owner asked for five changes (Dec 8, 2026), so the calendar helps a hunter plan their hunts:

1. Weeks run **Monday to Sunday**.
2. **Going days in several batches**, for example the first 5 days and then every weekend of the hunt.
3. A grouped bar **lists its areas one per line**, for readability.
4. **My hunts**: only Interested and Going hunts, as a **week or a month**. A mark with days shows only those days.
5. A List opened from the calendar has **Back to calendar**, which returns to the same week and search.

### Owner's choices (Dec 8, 2026)

The owner took every recommendation:

1. **Area lines:** up to 5 lines under the bar, then "▸ 133 more areas" expands the rest in place. Each line links to
   that area's hunts on the bar's days.
2. **My hunts ignores the search filters:** only the hunt year and a Both / Going / Interested switch apply. A
   forgotten filter can't hide a planned hunt.
3. **Days picker:** tap days on a calendar, plus quick picks ("First N days", "Weekends", "Clear"). Stored as ranges
   (consecutive days merge).
4. **Month view:** the month's weeks stacked, each a Monday-to-Sunday strip (the week view's component), on every
   screen size.

### Build order

| PR  | Branch                            | Items   | Needs                                      |
| --- | --------------------------------- | ------- | ------------------------------------------ |
| A   | `feat/calendar-monday-areas-back` | 1, 3, 5 | nothing                                    |
| B   | `feat/mark-day-ranges`            | 2       | nothing (migration `0030`)                 |
| C   | `feat/calendar-my-hunts`          | 4       | B's day lists and `HuntMarkDto` hunt dates |

Each PR runs `npm run check` and `npm run test:e2e`, and keeps DESIGN.md and both CLAUDE.md files current for its
part (section 7). PR C moves this plan to `docs/history/`.

## 2. Monday-first weeks (PR A)

- `Web/src/calendar/window.ts` `weekOf`: `start = day.subtract((day.day() + 6) % 7, 'day')`. Nothing else computes
  the week's start; `step`, `holdsDay`, `rangeTitle` and `dayHeading` follow. An old link's `on` still opens the week
  holding that day.
- Comments and docs that say "Sunday first": `spans.ts` (`spanColumns`), `CalendarPane.tsx`, `WeekGrid.tsx`,
  `schema.ts` (`on`), DESIGN.md "Calendar", root CLAUDE.md, API/CLAUDE.md ("the Web sends a Monday-to-Sunday week").
  The API takes any window of 1–7 days, so its code doesn't change.
- Unchanged: `when=weekend` (`src/search/when.ts`), and Mantine's date pickers (already Monday first).
- Tests: `test/calendar/window.test.ts` (Sep 10, 2026 → Sep 7–13; the year end Dec 28 – Jan 3), `spans.test.ts`
  ("Monday = 1"), the calendar cases in `test/app/SearchPage.test.tsx`, and `e2e/calendar.spec.ts` (clock Sep 10 →
  "Sep 7 – 13").

## 3. Areas one per line (PR A)

### API

- `domain/calendar.ts`: `names` is always the full sorted list (`readonly string[]`, never null);
  `CALENDAR_NAMED_AREAS` leaves the API. `CalendarSpanDto.names` follows (`http/routes/hunts.ts`).
- Size: the busiest week (Dec 6: 76 bars, Deer · Archery about 140 names) is tens of KB before gzip. Acceptable.
- `orderSpans`'s name tie-break is unchanged.
- Tests: `test/domain/calendar.test.ts`, the calendar shape in `test/http/hunts.test.ts`.

### Web

- `AREA_LINES = 5` (`src/calendar/spans.ts`): how many lines show before the toggle.
- `spanPlace` becomes the title's place only: the area's name when the bar has one area, else "138 areas". A group's
  animals still come first ("Squirrel, Raccoon · 12 areas").
- New `spanAreaSearch(span, name)`: `spanSearch(span)` plus `location_name: [name]`. `spanSearch` itself still adds
  the names only when there are `AREA_LINES` or fewer (URL length), as today.
- `SpanBar` becomes a list item holding:
  - the bar row: the link to all its hunts, with today's accessible name;
  - a list of area links, the first 5;
  - a `Button variant="subtle"` "▸ 133 more areas" / "▾ Fewer areas" (`aria-expanded`; local state, not in the URL).
  - No link sits inside another.
- A one-area bar shows no list: its name is in the title.
- Layout:
  - Phones and tablets: the title line, the bar, then the area lines indented under it (small text; each line at
    least 44px tall to tap).
  - Desktop: the label column holds the title and the area lines; the bar sits on the title's row.

```
Desktop                     Mon 7  Tue 8  Wed 9  Thu 10 Fri 11 Sat 12 Sun 13
 🦌 Deer
   Archery · 138 areas      ‹━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  since Sep 12 · until Oct 16
     Allatoona WMA
     Berry College WMA
     Big Lazer Creek WMA
     Blanton Creek WMA
     Buck Shoals WMA
     ▸ 133 more areas
   Archery · Rum Creek WMA                         ┣━━━━━━━━━━━━━━━━━━━━━━━━━━┫  Opens Wed · Closes Sun
```

## 4. Back to calendar (PR A)

A bar's link replaces the animal, weapon, area and dates of the search, so today only the browser's Back returns.

- `src/state/calendarReturn.ts`: a small zustand store persisted to **sessionStorage** (per tab, survives a reload,
  never in the URL): `{ search: SearchState | null, set, clear }`.
- Every calendar link (a bar and its area lines; My hunts bars in PR C) calls `set(currentSearch)` on click.
- Cleared when the calendar shows again (`CalendarPane` on mount), by "Clear all" (`reset`), a quick filter and
  `ScopeSwitch`.
- Where: the `ResultsPane` header (`components/results/ResultsPane.tsx`), before the count, while `view` isn't
  `calendar` and a search is saved: `ButtonLink` (`src/components/ButtonLink.tsx`), `variant="light"`,
  `IconArrowLeft`, "Back to calendar · Sep 7 – 13", `search={saved}`. It pushes a history entry, with the week and
  the filters exactly as left. In the phone Map view (no `ResultsPane`) the same button sits at the map's top left.
- Pure helper `returnLabel(saved)` (uses `rangeTitle`).
- Tests: a component test (bar click → the List shows the button → click → the URL equals the saved calendar search,
  with `on`, `events` and `animal`; "Clear all" drops it) and an e2e step in `calendar.spec.ts`.

## 5. Going days in several batches (PR B)

### API

- Migration `0030_mark_day_ranges` (the next free number; `npm run db:generate`, then add the copy statements to the new, unapplied file):
  - `hunt_mark_days (user_id, hunt_id, from_date, to_date)`, primary key `(user_id, hunt_id, from_date)`, foreign
    key `(user_id, hunt_id)` → `hunt_marks`, on delete cascade;
  - `hunt_invite_days (invite_id, from_date, to_date)`, primary key `(invite_id, from_date)`, cascading;
  - `INSERT … SELECT` the existing `from_date`/`to_date` pairs into them, then drop those columns from `hunt_marks`
    and `hunt_invites`.
- `domain/mark-days.ts` (pure; exported to the Web as `@ga-hunts/api/days`, like `@ga-hunts/api/invites`):
  - `DayRange { from, to }` and `MAX_DAY_RANGES = 60` (a season's weekends are about 22);
  - `normalizeDays`: sort, merge ranges that overlap or touch;
  - `daysWithin(ranges, start, end)`;
  - `fitDays(ranges, start, end)`: the read-time clamp. Ranges still inside the hunt stay; none left means the whole
    hunt (null), as `markDay()` does for one range today;
  - `intersectDays(a, b)`, for invites.
- `PUT /api/me/marks/:huntId { status, days?: DayRange[] | null }` (`HuntMarkBodySchema`: at most 60 ranges, each
  `from ≤ to`; normalized before storing). Absent keeps the stored days; null clears them. The body's and DTOs'
  `from`/`to` go: the Web ships with the API.
- `HuntMarkDto.days: DayRange[] | null`, plus `start_date` and `end_date` (the hunt's, for My hunts). `FriendMarkDto`,
  `HuntInviteDto` and the invite body take `days` the same way.
- `hunt-mark-store.ts`: `writeMark` replaces the mark's day rows. The SQL clamp `markDay()` gives way to `fitDays` in
  TS after one batch read of the day rows (`marksOf`; friends' marks in `friend-store.ts`; `inviteDay` in
  `hunt-invite-store.ts`).
- Invites:
  - send: the days must lie within the sender's days, range by range (`daysWithin`);
  - narrowing one's Going days: `fitInvites` keeps `intersectDays(invite days ?? hunt, own days)`; nothing left
    withdraws the invite;
  - accept: `writeMark` with the invite's ranges;
  - the email lists the ranges (`daysSummary`).
- Merged hunts: `moveMarks` and `moveInvites` move the day rows and keep only the ranges that fit the kept hunt.
- Tests: `test/infra/db/hunt-marks.test.ts` (normalized on save, clamped per range, the cap), `hunt-invites.test.ts`
  (narrowing a Going mark of several ranges), `test/http/me-marks.test.ts`, `me-friends.test.ts`, `me-invites.test.ts`,
  and a migration test (an old `from`/`to` mark reads as one range).

### Web: the days picker

`src/components/marks/MarkDaysModal.tsx` (still lazy, with `@mantine/dates`):

```
 Your days: Deer · Archery, Allatoona WMA            Sep 12 – Oct 16
 Quick picks: [First [5] days] [Weekends] [Clear]
      September 2026              October 2026          (2 months from 48em, 1 on phones)
  Mo Tu We Th Fr Sa Su        Mo Tu We Th Fr Sa Su
                  ■  ■                    ■  ■  ·  ■  ■
   ■  ■  ■  ·  ·  ■  ■         ·  ·  ·  ·  ·  ■  ■
   ·  ·  ·  ·  ·  ■  ■         ...
 Picked: 9 days · Sep 12–16, Sep 19–20, Sep 26–27
                                   [Whole hunt]  [Save days]
```

- Mantine `DatePicker type="multiple"` (`value: string[]`), `minDate`/`maxDate` the hunt's: each tap toggles a day.
- Quick picks add to what is picked: **First N days** (`NumberInput` 1–14, default 5), **Weekends** (every Saturday
  and Sunday of the hunt), **Clear**.
- Picking every day of the hunt saves as the whole hunt (sends null).
- Pure helpers in `src/marks/days.ts`: `firstDays(start, end, n)`, `weekendDays(start, end)`, `rangesOf(days)`
  (through `normalizeDays`), `daysOf(ranges)`, `dayCount`, `daysSummary(ranges, max)` ("Sep 12–16, 19–20, 26–27", then
  "+2 more" past `max`), reusing `daysLabel` (`src/search/format.ts`).
- Labels: `markLabel` gives "Going · Sep 12–16" for one range, "Going · 9 days" for several. The menu and Details show
  `daysSummary`. `MarkDays` becomes `readonly DayRange[]`; `markDays(mark)` returns `mark.days`.
- Callers:
  - `MarkButton`;
  - `ClusterMarkButton` (days agree only when every hunt has the same ranges);
  - `InviteFriendsModal` (the same picker; days outside the sender's ranges disabled with `excludeDate`);
  - `useSetMark` / `useSetMarks` (`days?: DayRange[] | null`).
- `src/rut/rut.ts` `rutWindow`: Going days become a list of ranges; a stage shows when it overlaps any of them.
- `src/friends/friendMarks.ts` `friendDaysLabel` uses `daysSummary(days, 2)`.
- Tests: `test/marks/days.test.ts` (new), `test/app/marks.test.tsx` (First 5 days + Weekends → "Going · 9 days", the
  ranges sent), `test/rut/rut.test.ts`, `test/friends/friendMarks.test.ts`, the invite tests; `test/msw/*` fixtures
  use `days`; `e2e/marks.spec.ts` adds a step with several batches; `e2e/friends.spec.ts`'s days step follows.

## 6. My hunts: a week or a month (PR C)

### URL (`src/search/schema.ts`, each `.catch(undefined)`)

| Key      | Values                  | Absent    |
| -------- | ----------------------- | --------- |
| `cal`    | `mine`                  | all hunts |
| `period` | `week` \| `month`       | week      |
| `mine`   | `going` \| `interested` | both      |

`on` keeps picking the week, or the month holding that day. `period` and `mine` apply only with `cal=mine`. "Clear
all" and quick filters keep the three with the calendar view (`useSearchState.ts` `reset`, `quickFilters.ts`).

### Behaviour

- **Toolbar:** a first row **All hunts | My hunts**. In My hunts, **Week | Month** and **Both | Going | Interested**
  take the place of All | Opens | Closes; ‹ › step a week or a month; the heading is "Sep 7 – 13, 2026" or
  "September 2026"; **This week** / **This month**.
- **Filters step aside:** no sidebar, no drawer button and no active chips while My hunts shows; the header's hunt
  year still applies.
- **Signed out:** `EmptyState` "Sign in to plan your hunts" with a `ButtonLink` to `/login?redirect=` (through
  `safeRedirect`).
- **Data:** no search and no `/calendar/search` call. `useMyMarks()` (`['marks']`, already cached and refreshed by
  every mark write), cut to the hunt year.
- **One bar per hunt and range**, not grouped: the mark's days when set, else the hunt's dates, clipped to each week.
  - Label: "Deer · Archery · Allatoona WMA", the status, and the ends ("your days Sep 12–16", or "until Oct 16").
  - Colour by weapon, as now (rule 2). **Going is solid, Interested outlined**, and the label always says which
    (rule 7).
  - Under a heading per animal (`ANIMAL_ICONS`), as the week view.
- **A bar links** to the area page's Seasons tab (`/area/$publicLandId`, `season`) when the hunt has a land, else to
  the List (its location name, animal, weapon and days). Both set the calendar return (section 4); the area page's
  Back already returns.
- **Month:** the month's weeks (4–6) stacked, each a strip with its own day header; days outside the month dimmed; a
  week with nothing shows one thin "Nothing planned" row. Same on every screen size.
- **Empty:** "No Going or Interested hunts in this hunt year", with a link to the search. Marked hunts without
  published dates are counted in a note ("2 marked hunts have no dates yet").

```
Phone, My hunts · Month                     [All hunts | My hunts]
 ‹  September 2026  ›   [This month]        [Week | Month] [Both | Going | Interested]
  Mo 7  Tu 8  We 9  Th 10 Fr 11 Sa 12 Su 13
  🦌 Deer · Archery · Allatoona WMA · Going · your days Sep 12–16
                                ┣━━━━━━━━━━━
  Mo 14 Tu 15 We 16 Th 17 Fr 18 Sa 19 Su 20
  🦌 Deer · Archery · Allatoona WMA · Going
  ━━━━━━━━━━━━━━━━┫            ┣━━━━━━━━━━┫
  🐻 Bear · Archery · Cohutta WMA · Interested
  ┌┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄›
```

### Code

- `src/calendar/window.ts`: `monthOf(on)` → `{ month, weeks: CalendarRange[] }` (Monday first), `stepMonth`,
  `monthTitle`, `holdsMonth`.
- `src/calendar/mine.ts` (pure): `myBars(marks, season, show, range)` → `MyBar { mark, from, to, opens, closes,
daysSet }`, sorted by first day then title; `myBarsByAnimal`, `myBarLabel`, `myBarAccessibleName`, `myBarLink`.
- Components (`src/components/calendar/`): `CalendarPane` gains the mode switch; `MyHuntsPane` (toolbar and states);
  `WeekGrid` takes its rows generically, with `MyHuntBar` reusing `SpanBar`'s CSS (`.bar`, `.opens`, `.closes`, plus
  an `.interested` outline); `MonthStack` (the weeks).
- Tests: `test/calendar/mine.test.ts`, `window.test.ts` (months across the year end, February, six-week months),
  My hunts in `SearchPage.test.tsx` (signed out, week, month, Going only, a bar's link), and an e2e test: mark a hunt
  with two batches, open My hunts by month, see the bars in the right weeks, follow one and come back.

## 7. Docs (each PR its own part)

- **DESIGN.md:** "Calendar" (Monday first, area lines, Back to calendar, My hunts week and month); the hunt marks
  section (several batches, the picker, labels); "Where things live"; screenshots `calendar-phone.png` and
  `calendar-desktop.png` retaken, plus a new `calendar-mine-month-phone.png`.
- **Root CLAUDE.md:** the season calendar bullet (`weekOf` Monday first, `AREA_LINES`, `spanAreaSearch`,
  `calendarReturn`, My hunts' URL keys and `mine.ts`) and the hunt marks bullet (`days`, `src/marks/days.ts`,
  `@ga-hunts/api/days`).
- **API/CLAUDE.md:** the calendar's `names` always in full; account data, invites and friends' marks with day ranges,
  migration `0030`, the `fitDays` clamp.

## 8. Verification

- Each PR: `npm run check` (in PR B a Web typecheck failure shows the DTO change until the Web follows), then
  `npm run test:e2e`.
- By hand (`npm start` in the worktree, phone and desktop widths):
  - the week starts on Monday;
  - a 138-area bar shows 5 lines and expands; an area line opens the List for that area on the bar's days;
  - Back to calendar returns to the same week, events and filters, also after a reload;
  - mark a hunt Going with "First 5 days" plus "Weekends": the label reads "Going · N days";
  - My hunts by week and by month shows only those days, Interested outlined; signed out shows the sign-in prompt.
- Migration: on a copy of a database with a one-range mark, start-up reads it as one range.
