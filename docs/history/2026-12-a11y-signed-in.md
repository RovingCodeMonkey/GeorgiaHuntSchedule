# Plan: Accessibility checks for signed-in pages, and keyboard access to admin tables

Status: **Done** (Dec 22, 2026), as `fix/a11y-signed-in`, PR #175 (no migration). Left by the
[site review fixes](2026-12-review-fixes.md).

> Historical record, kept for why these fixes were made. The current rules are in [DESIGN.md](../../DESIGN.md)
> (rule 7, accent themes) and [docs/architecture/web-features.md](../architecture/web-features.md) (theme
> accessibility).

## How the build differed from the plan

- **Item 1:** two cases per scheme in `Web/e2e/a11y.spec.ts` on the staff e2e server. "Calendar with marks and a
  friend" invites two users, makes them friends through the API, marks a Going and an Interested hunt for one and a
  Going trip (on the same hunt and on one she hasn't marked) for the other, then checks All hunts, My hunts (Month
  and Week), Account and Friends. "Staff pages" signs in an admin with the authenticator app (`staffSignIn`, moved
  from `admin.spec.ts` to `Web/e2e/support/accounts.ts`) and checks Hunts, Change history and Public lands. Each case
  collects every page's findings and fails once, writing all of them to `axe.json`.
  - A body-less `POST` from the test (accepting the friend request) needs an `Origin` header: Hono's CSRF check
    reads a request with no content type as a form post.
- **Item 2:** the check found more than the plan expected, all fixed:
  - The month rail's "2✓" is now drawn by CSS (`data-word`), like the bars' cap words; its name says "2 going".
  - The pills on a highlighted bar ("✓ Going", "👥 Sam") ran into the label's text ("GoingArchery"); spaces now
    separate them. The "My hunts & friends this week" chip for a friend's trip is named by its visible text, then
    "join their trip". Day buttons are named "Mon 27 July: plans that day" and show "Mon 27".
  - Days from the next or last month in a week row faded to 2.7:1; they now use the dimmed text colour.
  - Area links inside My hunts bars and the season panel are underlined.
  - Colours: Mantine 9's light variant (shade 9 on shade 1) misses 4.5:1 for teal, lime, yellow and orange, and
    coloured text and outline buttons at the accent's shade miss it for red and other bright colours (the Account
    page's red "Delete account"). `lightSchemeTextColors` in `Web/src/app/themes.ts` darkens just those. Mantine's
    Badge picks filled text from the light-mode shade only, so dark mode kept white on light grey and green
    ("Off", "This device"); `filledContrastColors` gives every named colour a per-scheme black or white, used by
    the variant resolver and a `Badge` vars override.
  - The My hunts and friend trip bars' names already matched; no test names changed.
- **Item 3:** every staff table and the harvest page's table use `Table.ScrollContainer type="native"` with
  `tabIndex={0}`. The staff pages passed axe in both schemes once the light badge colour was fixed.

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
