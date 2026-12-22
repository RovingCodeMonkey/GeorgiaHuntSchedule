# Plan: Accessibility checks for signed-in pages, and keyboard access to admin tables

<!-- plan
index: Accessibility checks for signed-in pages, and keyboard access to admin tables
status: Todo
next: Build as `fix/a11y-signed-in` (no migration)
mockups: no
-->

Status: **Todo** (Dec 22, 2026). Left by the [site review fixes](../history/2026-12-review-fixes.md). Claims no
migration and changes no layout.

## Why

The review fixes added `Web/e2e/a11y.spec.ts`, which runs axe on the public pages and the sign-in pages. Pages that
need an account are not checked, and the staff pages' wide tables can't be reached by keyboard.

- **Signed-in calendar.** [Open and plan hunts in place](2026-12-calendar-in-place/README.md) (PR #173) reworked My
  hunts: each row is now a label link plus a separate "Change days" bar whose visible word ("Going", "Join Sam") is
  inside its spoken name. That likely meets the name rule already, but nothing checks it.
- **Admin tables.** The staff pages' `Table.ScrollContainer`s scroll sideways on a phone but take no keyboard focus.
  A theme default (`scrollAreaProps.viewportProps.tabIndex`) broke five staff e2e tests on phones
  (`Web/e2e/admin.spec.ts`: content and Apply buttons never showed), so it was dropped.

## Changes

1. Add signed-in pages to `Web/e2e/a11y.spec.ts` on the staff e2e server: a seeded user with a Going and an
   Interested mark and a friend's trip. Check the calendar's All hunts with highlighted bars, My hunts (Week and Month),
   the account page and the Friends page, phone and desktop, light and dark.
2. Fix what it finds. If a My hunts or friend's trip control's spoken name doesn't contain its visible text, start the
   name with that text, the way `spanAccessibleName` does for week bars. Update the tests that find those controls by
   name (`Web/test/calendar/mine.test.ts`, `Web/test/app/SearchPage.test.tsx`, `Web/e2e/friends.spec.ts`,
   `Web/e2e/marks.spec.ts`).
3. Admin tables: give each staff table that scrolls sideways a native scroll box with `tabIndex={0}`
   (`Table.ScrollContainer type="native"`), as the area page does. Add the admin Hunts, Audit and Public lands pages to
   the axe spec, and run `admin.spec.ts` on phone.

## Tests

- The new axe cases, and `admin.spec.ts`, `friends.spec.ts` and `marks.spec.ts` on phone and desktop.
