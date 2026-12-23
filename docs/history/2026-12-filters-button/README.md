# Plan: a clearer Filters button

Status: **Done** (Dec 23, 2026), in one PR, #186 (no migration, no API change).

> Historical record, kept for the reasons behind the design. The current rules are in
> [Header and layout](../../design/screens/header-and-layout.md) and
> [Web features](../../architecture/web-features.md).

## How the build differed

- The count and the panel's state travel as one `FiltersControl` object, and the two DOM ids live in
  `components/layout/ids.ts`.
- The animals' names are chosen by measuring a hidden, inert copy of the named row, so they never depend on a window
  width.
- Only `filters-hidden-desktop.png` and the two quick filter screenshots were retaken.

## Why

Hiding and showing the filters works well, but the control doesn't say so (owner, Dec 22, 2026):

- It is a menu icon (☰) that turns into an × beside the site title, so it reads as a site menu, then as "close".
- The word "filters" is only in a tooltip, which phones don't have. The count on it reads as notifications.
- It sits in the title bar, away from the panel it controls.

The owner chose design C of three on the [design canvas](https://claude.ai/artifact/4fgikwLsTKercs9huAEVPm). A (a "Show filters" /
"Hide filters" button above the panel) and B (the panel folds to a strip) were not picked and are not follow-ups.

## The design

**Filters is the first button in the row of animals**, with a sliders icon, the word, and the number of active filters.
The panel also gets a heading with its own **Hide**.

![Desktop, filters showing](mockups/showing-desktop.webp)

![Desktop, filters hidden](mockups/hidden-desktop.webp)

![Phone](mockups/phone.webp)

The pictures are the site's real components with 2026–27 data. They replace the canvas where the two differ: after the
choice, the header buttons were tightened and the row moved to the left, next to the title, so everything fits (see
section 2).

| Screen           | Where                                         | What it does                                                        |
| ---------------- | --------------------------------------------- | ------------------------------------------------------------------- |
| Desktop (≥ 75em) | In the header, right after the title          | Hides or shows the panel. Filled while it shows, outlined otherwise |
| Phone and tablet | First in the animals row, always at its left  | Opens the drawer. Always outlined                                   |
| Panel (desktop)  | A 48 px heading: "Filters", the count, "Hide" | "Hide" does the same as the header button                           |

- The ☰/× button and its tooltip go. The title moves to the left edge.
- On phones and tablets the animals scroll sideways past Filters, which stays in place. The row still scrolls away with
  the results, so **Filters does too**. Today's ☰ stays on screen. This comes with the approved design; the canvas and
  the choice both said so.
- Nothing else changes: the remembered choice (`filtersHidden`), the drawer and its "Show 72 hunts" button, the chips,
  and no filters at all on My hunts.

## Branch

`feat/filters-button`, in its own worktree from `origin/main`. One PR. Build it before
[open registration](../../plans/2026-12-open-registration/README.md), whose Sign in button takes space in the same header.

## 1. The button and the panel heading

Files in `Web/src/components/layout/`: new `FiltersButton.tsx`, `Header.tsx`, `FilteredPageShell.tsx`, `useFilterPanel.ts`;
then `Web/src/pages/SearchPage.tsx` and `HarvestPage.tsx`.

- **`FiltersButton`** takes `open`, `count`, `onToggle` and `placement` (`header` or `row`, as `QuickFilters` does).
  - Icon `IconAdjustmentsHorizontal`, 18 px. Pill shape (`radius="xl"`), 32 px tall in the header and 40 px in the row,
    like the animals beside it.
  - `variant="filled"` in the header while the panel shows, else `default`. The count is a `Badge` (white on the filled
    button), left out at 0. A count of 10 or more must fit without being cut.
- **One source for the count and toggle.** `SearchPage` and `HarvestPage` pass them to `Header` today. The row's button
  and the panel heading need them too, so give all three the same object (`useFilterPanel`'s result plus the count), and
  work the count out once per page.
- **Not inside `QuickFilters`.** That component shows nothing until its counts arrive. Filters must show at once, and
  not move when the animals appear.
- **`Header`** loses `Burger`, `Indicator` and `Tooltip`. `showFilterButton` still decides whether Filters is there.
- **`FilteredPageShell`** puts Filters at the left of the `quickRow` box, outside the animals' scroll area, and the
  heading at the top of the sidebar, above its `ScrollArea`. The heading stays while the filters scroll. Check that the
  map credits at the bottom of the panel can still be reached.
- **"Nothing open in the next 2 weeks."** Beside Filters on a 390 px phone, this line pushes its **Season calendar** link
  off the screen. Shorten the row's text to "Nothing open soon." so the link shows.

### Keyboard and screen readers

- The button's name stays exactly **"Filters"** in every state, with `aria-expanded` and `aria-controls` as today. The
  count goes in a hidden description ("3 active"), so the badge doesn't change the name. The existing tests find the
  button by this name.
- The panel's button shows "Hide" and is named "Hide filters".
- Pressing "Hide" removes the button that has focus. Move focus to the header's Filters button.
- "Filters" in the panel is an `<h2>`. The sidebar's own `aria-label` stays.

## 2. Making the header fit

Filters is wider than ☰, and the header was already nearly full. With the first version, at 1440 px with a Sign in
button, the row covered the site title. These changes fixed it in a prototype:

- The title, the row and the tools line up from the left. The row takes the space between (`flex: 1; min-width: 0`)
  in place of floating in the middle.
- Header buttons get tighter: 10 px at the sides of an animal (7 px when icon only), 12 px at the sides of Filters, and
  6 px between icon and word. The phone and tablet row keeps its sizes.
- **The animals' names show when there is room for all of them**, in place of the fixed 90em rule. Measure the row
  (`useElementSize`) against the width the named buttons need. Otherwise they are icons with tooltips, as today. Filters
  always keeps its word.
  - The prototype guessed the needed width from the length of each name. Measure the real buttons instead, so another
    computer's font can't make them overlap.

What the prototype measured, with Windows' font widths:

| Window  | Signed out, 5 animals (now) | Signed in, 5 animals  | Sign in button, 6 animals (with Turkey) |
| ------- | --------------------------- | --------------------- | --------------------------------------- |
| 1200 px | Icons, 139 px to spare      | Icons, 93 px to spare | Icons, **7 px to spare**                |
| 1440 px | Names, 66 px to spare       | Names, 20 px to spare | Icons                                   |
| 1600 px | Names                       | Names                 | Names, 44 px to spare                   |

"Signed in" was measured with a stand-in the size of the avatar. 1200 px, the narrowest desktop, is the tight one:

![1200 px wide, with the Sign in button and all six animals](mockups/narrow-desktop.webp)

If it doesn't fit there on a real machine, narrow the year picker at that width. Don't drop the word "Filters".

## 3. Docs

- `docs/design/screens/header-and-layout.md`: the Filters button and Quick filters under Header, the "Filters" column of the screen sizes table, and
  "Phones" (the header row no longer holds the button). Retake `filters-hidden-desktop.png`, `quick-filters-phone.png` and
  `quick-filters-desktop.png`. Other screenshots show the old header too; retake them when their own screen next changes.
- `docs/architecture/web-features.md`: "Hideable filters" and the quick filters' 90em rule.
- The [help page plan](../../plans/2026-12-help-page.md) is built later and describes whatever is there; nothing to change in it.

## 4. Tests

- **Unit** (`Web/test/app/SearchPage.test.tsx`, `HarvestPage.test.tsx`): the existing hide and restore tests keep passing
  with the name "Filters". Add:
  - "Hide filters" in the panel hides it, is remembered, and moves focus to Filters;
  - Filters shows before the quick filter counts arrive, and when no animal has hunts;
  - the description says how many filters are active, and is absent at 0;
  - My hunts has no Filters button, in the header or the row.
- **E2E**:
  - `search.spec.ts`: the sidebar test drops its tooltip check and also hides from the panel.
  - `header.spec.ts`: a desktop fit test at 1200 and 1440 px, signed out and signed in, with every animal shown (answer
    the counts request with hunts for all six). Nothing overlaps the title or the year picker. Its phone tests stay.
  - Phone: Filters stays in view while the animals are scrolled sideways.
- **By hand:** light and dark, each accent colour, 200% zoom, List, Map, Both, Calendar and Harvest, and a 360 px phone.

## Starting point

The throwaway prototype is not production code: it holds all three designs behind a switch and skips the accessibility
rules above. Its patch is in the project's files, `filters-toggle/clearer-buttons/prototype.patch`.
