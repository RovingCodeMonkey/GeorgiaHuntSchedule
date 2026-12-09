# Plan: "Add to my calendar" on the area page

<!-- plan
index: "Add to my calendar" on the area page
status: Todo
next: Build as `feat/area-ics`
mockups: no
-->

Status: **todo** (Dec 4, 2026). Split from the season calendar plan
([docs/history/2026-12-season-calendar](../history/2026-12-season-calendar/README.md), "Left out, and why") when the
calendar was built. Branch: `feat/area-ics`.

The season calendar groups hunts ("Duck opens at 121 areas"), which isn't useful as events in a phone's calendar. One
area's seasons are: a hunter who picks an area wants its openings next to everything else they have planned.

## What

- An **"Add to my calendar"** button on the area page's Seasons tab (`Web/src/pages/AreaPage.tsx`,
  `Web/src/components/area/`).
- It downloads an `.ics` file for the season shown: one **all-day event per hunt opening** at that area, titled
  "Deer · Archery opens: Allatoona WMA" (animal alone when the booklet names no weapon, as on the calendar).
- Description: the hunt's dates, specifications, notes, and the booklet page ("Georgia DNR regulations, p. 34").
  Always remind people to confirm dates with the official regulations.
- Undated hunts are left out; say so next to the button when there are any.
- Built in the browser from the hunts the page already has: no new endpoint.
- **"Add my Going hunts to my calendar"** (signed-in users, added Dec 5 now that marks exist): an item in the
  account menu, beside "Show hunts", downloads one `.ics` with an all-day event per hunt marked Going, for the **days on the
  mark** (`from`/`to` on `HuntMarkDto`) or the whole hunt when the mark has none. Titled "Going: Deer · Archery at
  Allatoona WMA". Built in the browser from `useMyMarks` plus the marked hunts (a search with `marked=going`, no new
  endpoint). Re-downloading replaces the events, because the `UID` stays the same per hunt and the file carries a
  higher `SEQUENCE` when the days changed.

## Rules to keep

- Nothing about the user leaves the device: the file is generated locally (DESIGN.md rule 1).
- The booklet stays the authority (rule 5): every event names its booklet page.
- RFC 5545: CRLF line endings, folded lines at 75 octets, escaped `,` `;` `\`, `DTSTART;VALUE=DATE` with an exclusive
  `DTEND` (the day after), a stable `UID` per hunt (hunt id plus a fixed domain).

## Tests

- Pure builder (`Web/src/area/ics.ts`), unit-tested: escaping, folding, all-day dates, the day after the end, UIDs.
- Component: the button's file name and the undated note; the Going file uses the mark's days, and the whole hunt
  without them.
- e2e: the download on phone and desktop.

## Docs to update in the PR

- `DESIGN.md` ("Area page", "Hunt marks"), root `CLAUDE.md` (area page and hunt marks sections).
- Move this plan to `docs/history/` and update [`docs/plans/README.md`](README.md).
