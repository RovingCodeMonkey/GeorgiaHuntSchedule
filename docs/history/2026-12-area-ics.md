# Plan: "Add to my calendar" on the area page

Status: **Done** (Dec 17, 2026), as `feat/area-ics` (no database migration, no new endpoint). Split on Dec 4 from the
season calendar plan ([docs/history/2026-12-season-calendar](2026-12-season-calendar/README.md), "Left out, and why")
when the calendar was built.

> Historical record, kept for why the calendar files work the way they do. The current rules are in
> [DESIGN.md](../../DESIGN.md) ("Hunt marks", "Area page", "My hunts") and
> [docs/architecture/web-features.md](../architecture/web-features.md); read those, not this, before changing them.

## How the build differed

- **One builder, `Web/src/calendar/ics.ts`,** for all three buttons, as the plan's later bullet said (its Tests section
  still named `Web/src/area/ics.ts`). It holds the RFC 5545 writing (`buildCalendar`, `escapeText`, `foldLine`) and the
  two event lists (`areaOpenings`, `goingEvents`).
- **The area page's events carry `SEQUENCE:0`.** A hunt has no "last changed" time the page could use, so a newer file
  updates an opening by its fixed `UID` alone (`hunt-<id>-opens@calendar.ga-hunts`). Going events take theirs from the
  mark's `updated_at` (seconds since 2026-01-01, so it fits the field) and a `UID` per hunt and range index
  (`going-<id>-<n>@calendar.ga-hunts`).
- **The booklet page reads "Georgia DNR regulations booklet, PDF page 34",** the page number the hunt cards already use,
  rather than "p. 34" (the PDF's page, not the printed one).
- **The Going file covers every hunt year** the user has Going hunts in, from both the account menu and My season;
  its search (`marks: ['going']`, those years, no scope) finds only the booklet pages. A rule-made feral hog hunt
  marked Going still gets its event but no page, since the search leaves rule-made hunts out unless Feral Hog is
  searched. If the search fails (offline), nothing is saved and a message says so, so no event goes out without its
  page.
- **The account menu item and My season's button are disabled without Going hunts;** undated Going hunts are left out
  without a note (the calendar's own note already counts them).
- **e2e covers the area page's file** on phone and desktop; the Going file is covered by component tests (account menu
  and My season), not e2e.

The season calendar groups hunts ("Duck opens at 121 areas"), which isn't useful as events in a phone's calendar. One
area's seasons are: a hunter who picks an area wants its openings next to everything else they have planned.

## What

- An **"Add to my calendar"** button on the area page's Seasons tab (`Web/src/pages/AreaPage.tsx`,
  `Web/src/components/area/`), built from the visible seasons list (excluding rule-made feral hog hunts shown
  separately in `AreaFeralHogs`, and respecting hidden Ignored hunts unless "Show ignored" is toggled): one **all-day
  event per hunt opening** at that area, titled "Deer · Archery opens: Allatoona WMA" (animal alone when the booklet
  names no weapon, as on the calendar).
- Description: the hunt's dates, specifications, notes, and the booklet page ("Georgia DNR regulations, p. 34").
  Always remind people to confirm dates with the official regulations.
- Undated hunts are left out; say so next to the button when there are any.
- Built in the browser from the hunts the page already has: no new endpoint.
- **"Add my Going hunts to my calendar"** (signed-in users, added Dec 5 now that marks exist): an item in the
  account menu, beside "My marks", downloads one `.ics` with all-day events for hunts marked Going — one `VEVENT` per
  `DayRange` in `days: readonly DayRange[] | null` on `HuntMarkDto`, or one for the whole hunt when `days === null`.
  Titled "Going: Deer · Archery at Allatoona WMA". Built in the browser from `useMyMarks` plus the marked hunts (a
  search with `marks=going`, no new endpoint). Re-downloading replaces the events because the `UID` is deterministic per
  hunt + range (e.g., hunt id + range index/start date so multi-range marks do not collide) and `SEQUENCE` is derived
  deterministically (for example from `updated_at`, since `.ics` is generated statelessly in the browser).
- **"Export .ics" in My season** (added Dec 17, 2026, left out of the
  [calendar redesign](2026-12-calendar-planner-redesign.md) so the builder is written once): a button at
  the foot of the calendar's My season panel (`Web/src/components/calendar/MySeasonPanel.tsx`), signed in only, that
  downloads the same Going-hunts file as the account menu item. Its events come straight from the marks the panel
  already has (`HuntMarkDto` carries place, animal, weapon and dates); only the booklet page needs the marked hunts'
  search. Put the RFC 5545 builder in `Web/src/calendar/ics.ts` (shared by the area page, the account menu and My
  season) rather than `Web/src/area/`.

## Rules to keep

- Nothing about the user leaves the device: the file is generated locally (DESIGN.md rule 1).
- The booklet stays the authority (rule 5): every event names its booklet page.
- RFC 5545: CRLF line endings, folded lines at 75 octets, escaped `,` `;` `\`, `DTSTART;VALUE=DATE` with an exclusive
  `DTEND` (the day after), and a deterministic `UID` per hunt + day range (plus a fixed domain).

## Tests

- Pure builder (`Web/src/area/ics.ts`), unit-tested: escaping, folding, all-day dates, the day after the end,
  multi-range `days` emitting one `VEVENT` per range, and deterministic `UID` / `SEQUENCE`.
- Component: the button's file name, visible-season scoping (Ignored / feral hog rules), and the undated note; the
  Going file emits one `VEVENT` per `DayRange` when `days` is set, and the whole hunt when `days` is `null`.
- e2e: the download on phone and desktop.

## Docs to update in the PR

- [DESIGN.md](../../DESIGN.md) ("Area page", "Hunt marks"),
  [docs/architecture/web-features.md](../architecture/web-features.md) (area page and hunt marks sections).
- Move this plan to `docs/history/` and update [`docs/plans/README.md`](../plans/README.md).
