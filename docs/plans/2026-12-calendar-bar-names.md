# Plan: Calendar bar names for signed-in users

<!-- plan
index: Calendar bar names for signed-in users, and keyboard access to admin tables
status: Todo
next: Build as `fix/calendar-bar-names` (no migration)
mockups: no
-->

Status: **Todo** (Dec 22, 2026). Left by the [site review fixes](../history/2026-12-review-fixes.md). Claims no
migration and changes no layout.

## Why

The review fixes made every control's spoken name start with the words it shows, so voice control ("click Archery
· 138 areas") finds it (WCAG 2.5.3). The All hunts week bars and the month rail were fixed and are checked by axe in
`Web/e2e/a11y.spec.ts`. Two kinds of bar show only to signed-in users, so the spec never sees them, and they still
name themselves differently from what they show:

- **My hunts bars** (`MyHuntBar.tsx`, `myBarAccessibleName` in `Web/src/calendar/mine.ts`): they show
  "Archery · Allatoona WMA · Going · …" (`myBarLabel`) but are named "Deer · Archery at Allatoona WMA, Going, Monday,
  Sep 14 to …".
- **Friends' trip bars** (`FriendTripBar.tsx`): named "Join Sam’s trip: Deer · Archery at Piedmont NWR, …" while
  showing the trip's label.

## Changes

1. `myBarAccessibleName`: start with `myBarLabel(bar)`, then the animal and the days in full, the way
   `spanAccessibleName` does ("Archery · Allatoona WMA · Going · until Oct 16; Deer, Monday, Sep 14 to Wednesday,
   Sep 16, your days Sep 12–16").
2. Friends' trip bars: start with the visible label; keep "Join Sam’s trip" after it.
3. If a bar draws words inside it on desktop, draw them with CSS (`data-word`, as `SpanBar` does).
4. Update the tests that find these bars by name (`Web/test/calendar/mine.test.ts`, `Web/test/app/SearchPage.test.tsx`
   My hunts and friends tests, `Web/e2e/friends.spec.ts`, `Web/e2e/marks.spec.ts`).

5. **Admin tables:** the staff pages' `Table.ScrollContainer`s scroll sideways on a phone but can't be reached by
   keyboard. A theme default (`scrollAreaProps.viewportProps.tabIndex`) broke five staff e2e tests on phones
   (`Web/e2e/admin.spec.ts`: content and Apply buttons never showed), so give each table a native scroll box with
   `tabIndex={0}` as the area page does (`type="native"`), and run `admin.spec.ts` on phone.

## Tests

- Add signed-in pages to `Web/e2e/a11y.spec.ts` on the staff e2e server (a seeded user with a Going mark and a
  friend's trip): the calendar's My hunts, Week and Month, phone and desktop, light and dark; and the admin Hunts,
  Audit and Public lands pages.
