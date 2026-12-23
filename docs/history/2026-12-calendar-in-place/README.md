# Plan: Open and plan hunts in place on the Calendar

Status: **Done** (Dec 22, 2026), as `feat/calendar-in-place`, PR #173 (no migration and no API change).

> Historical record, kept for why calendar bars open in place and how My hunts' two targets work. The current rules
> are in [DESIGN.md](../../../DESIGN.md) ("Calendar") and
> [docs/architecture/web-features.md](../../architecture/web-features.md) ("Season calendar & My hunts").

## Why

The owner's two asks:

- **All hunts:** a bar that stacks many hunts opens a side window with the list. It should expand and collapse in place.
- **My hunts:** clicking a hunt's bar should open a calendar to change its days and switch between Interested and Going.
  Clicking the hunt's name should keep opening the area page.

The owner picked designs 1 to 4 from a set of eight (Dec 22, 2026). Only those four are planned here.

| Design                | Mockup                                               |
| --------------------- | ---------------------------------------------------- |
| 1. All hunts, desktop | [AllHuntsDesktop.html](mockups/AllHuntsDesktop.html) |
| 2. All hunts, phone   | [AllHuntsPhone.html](mockups/AllHuntsPhone.html)     |
| 3. My hunts, desktop  | [MyHuntsDesktop.html](mockups/MyHuntsDesktop.html)   |
| 4. My hunts, phone    | [MyHuntsPhone.html](mockups/MyHuntsPhone.html)       |

Open them in a browser: bars, stars, days and Save work. The hunts are real 2026–27 data; the friend "Sam" is made up.
The mockups leave out the site header, the filter sidebar and the animal icons, none of which change. The controls above
the bars also stay as they are.

## Branch

`feat/calendar-in-place`, in its own worktree from `origin/main`. Three commits, in the order of the sections below, so
each can be reviewed alone.

## 1. All hunts: bars expand in place

Files: `Web/src/components/calendar/` (`SpanBar.tsx`, `AllHuntsPane.tsx`, `CalendarDayDrawer.tsx`, `CalendarPane.tsx`,
`Calendar.module.css`), new `SpanHuntRows.tsx`, new `Web/src/state/calendarOpen.ts`.

### Behaviour

- The whole bar row stays one button. It toggles, with `aria-expanded` and `aria-controls` in place of
  `aria-haspopup="dialog"`, and a chevron before the label.
- The hunts show under the bar, inside the same `<li>`. Several bars can be open at once. A bar with one hunt works the
  same way.
- The label takes two lines: weapon and place, then what `spanEdges` and `spanEnds` say today. The words "Opens" and
  "Closes" also show inside bars on phones where they fit; the label keeps them there, so a narrow phone loses nothing.
- Signed out, bars expand too. The rows then have no star, Plan button or friends.

### The rows (`SpanHuntRows`)

Slim rows instead of `HuntCard`:

- **Desktop:** area name, counties, "until Oct 16", last season ("1,335 hunters · 151 deer", from `last_hunters` and
  `last_harvest`; blank without figures), then the star and Plan button.
- **Phones:** the name, then "until Oct 16 · Bartow, Cherokee" under it, with 44 px buttons.
- With a location set, the distance shows before the counties.
- The name links to the area page. A hunt without a public land shows its name as plain text.
- **Keep the warnings.** `NoticeBadges` and `LandChangeBadge` stay on the row, and so does `CorpsLine` when a permit is
  needed. The mockups don't draw these, but a hunter must not miss a closure because the card got smaller.
- `MarkButton` and `FriendBubbles` are reused unchanged, so Plan opens the full plan sheet.
- The booklet text, rut, acorn and nearby harvest lines are not on the row. The area page and **Open all in List** have
  them.

Around the rows, as in today's side window: ten at a time with **Show 10 more**, **Filter by area** over ten hunts, and
**Open all in List** (it still remembers the way back). Loading, error and offline states are the same components.

### The user's own hunts first

The first ten of 142 areas may not include the hunt the user is Going to, although the bar is ringed for it.

- When `spanHighlight` finds a Going or Interested hunt, run a second search: `spanHuntsBody` plus
  `marks: ['going', 'interested']`. Put those rows first and drop them from the main list by hunt id.
- If the body already has `marks` (My marks isn't the default), ask only for the marks in both lists, and skip the search
  when none are.
- A shown friend's Going trip on the bar keeps its line with **Join**, above the rows. Move that part of `PinnedPlans`
  into a shared component.

### Which bars are open

- Keep the open bars in memory, in `calendarOpen.ts`, so the browser's Back from an area page finds them still open.
  Nothing goes in the URL or storage.
- The key must include the animal. `spanKey` in `AllHuntsPane.tsx` leaves it out, because it is only unique inside one
  animal's section. Use the version in `CalendarDayDrawer.tsx`, exported from `Web/src/calendar/spans.ts`.
- Each closed bar runs no search. A bar's rows mount, and search, only when it opens.

### The side window that remains

A tap on a day, in All hunts' month or a My hunts day header, still opens `CalendarDayDrawer`. Remove only its `bar`
target. Its lists of one kind of hunt keep `HuntCard`. Share the search, paging and filter between `SpanHunts` and
`SpanHuntRows` in one hook rather than copying them.

## 2. My hunts: the bar opens its calendar

Files: `Web/src/components/calendar/` (`MyHuntBar.tsx`, `FriendTripBar.tsx`, `MyHuntsPane.tsx`, `MySeasonPanel.tsx`), new
`PlanPopover.tsx`, `Web/src/components/marks/` (`PlanHuntModal.tsx`, `DaysPicker.tsx`), new `usePlanForm.ts`.

### Two targets instead of one

`MyHuntBar` is one link today. Split the row:

- **Name:** a link where `myBarLink` points now (the area page, or the List for a hunt without a public land). Weapon and
  days go on a second line. "⚠ Overlap" and "w/ Sam" stay.
- **Bar:** a button named "Change days: Deer · Archery at Allatoona WMA, Going, …" (`myBarAccessibleName`). It shows
  "Going" or "Interested" and a small calendar icon where they fit. Solid and outlined stay as they are.
- The button covers only the bar's days, at least 44 px tall. A one-day bar on a 320 px phone is about 42 px wide: show
  only the icon, and let the button reach 44 px.

`FriendTripBar` splits the same way: the name links to the area page, and the dashed bar reads "Join Sam" and opens the
plan sheet as now. Animal headings stay, though the mockups leave them out.

### The small calendar (`PlanPopover`)

- **Desktop:** a Mantine `Popover` at the bar, about 340 px wide, that flips to stay on screen. **Up to 48em:** a bottom
  sheet, like the plan sheet. Lazy, because it needs `@mantine/dates`. One open at a time.
- **Contents:** the area's name (a link) with the hunt and its dates, **Interested | Going**, one month of the calendar,
  **Whole hunt** and **All weekends**, the picked days in words, the overlap warning, **Save**, and **Invite friends,
  more…**.
- The calendar opens on the month of the clicked bar. Days outside the hunt can't be picked; days booked on another Going
  hunt keep their amber bar.
- **Invite friends, more…** opens the full plan sheet with the unsaved choice and days. It has Ignore, Not marked, the
  other quick picks and invites.
- Escape, the close button or a click outside closes it without saving.
- A hunt without an end date shows only the Interested | Going choice.

Move the state and saving out of `PlanHuntModal` into `usePlanForm` (choice, days, booked days, overlap, limit, save), and
give `DaysPicker` a compact form (one month, two quick picks). Both surfaces then follow the same rules.

### Three things to get right

1. **Whole hunt handed to the full sheet.** `PlanHuntModal` reads `initialDays ?? markDays(mark)`, so passing `null` for
   "whole hunt" would bring back the days saved before. Pass every day of the hunt instead.
2. **Saving can remove the bar the popover hangs on.** Marks change at once, and a bar's key holds its first day. Close
   the popover first, then save. A failed save already puts the mark back and shows a message.
3. **Focus after saving.** Return it to the hunt's bar if it is still there, else to its first bar in the period, else to
   the period's heading.

### My season

- **Fix the cut-off buttons.** On desktop, "Plan" shows as "Pla" and "Pick days & go →" is cut short. The buttons shrink
  in `Row`: give them `flexShrink: 0`, shorten the second to **Pick days**, and do the same for the buttons in
  `PinnedPlans`.
- Names link to the area page.
- The "Shortlist" heading and "shortlisted" in the totals become "Interested", the word on the mark itself.

## 3. Small fixes to the week grid

Told to the owner with the designs; not drawn separately.

- **Gaps around animal headings:** `.sectionTitle` keeps the browser's default `h3` margin, so each folded animal takes
  about 66 px. Set `margin: 0`; the 44 px buttons stay.
- **Day header stays in view:** make `.header` sticky under the app header (`HEADER_HEIGHT + SCOPE_BAR_HEIGHT`), on the
  page background and above the bars. Open bars make the week longer, so the days would otherwise scroll away. In My
  hunts' month each week's header sticks only within its own week. Check that no parent's `overflow` stops it.

## Not included

- The owner did not pick designs 5 to 8: a month's day opening under its week, My hunts as one month grid, a busy week
  grouped by opens and closes, and a shorter phone header. They are not follow-ups. They remain on the
  [design canvas](https://claude.ai/artifact/PpofybgM5DLsne3GScYsY8) (private to the owner).
- Undated hunts are still only counted in a note.

## Tests

**Unit and component** (`Web/test/`):

- `app/SearchPage.test.tsx`: the tests that open a bar expect a dialog today (the week of bars, paging a busy bar, back to
  the calendar week). Change them to the expanded region. Add: two bars open at once; collapse; the same weapon and days
  under Deer and Bear open separately; open bars survive a trip to the area page; signed out has no star or Plan.
- A Going hunt outside the first ten comes first and only once. With My marks hiding Going hunts, it isn't fetched.
- A closure notice shows on a row.
- My hunts: the name links to the area page; the bar opens the calendar; Interested to Going, a changed day and Save send
  the right body; closing without Save sends nothing; "Whole hunt" then "more…" opens the sheet on the whole hunt; a failed
  save puts the bar back.
- `app/marks.test.tsx`: the plan sheet's tests pass unchanged after `usePlanForm` moves out.
- `components/a11y.test.tsx`: an open bar and the popover.

**E2E** (`Web/e2e/`): `calendar.spec.ts` opens a bar in place, loads ten more, collapses it and goes to the List and back.
`marks.spec.ts` "My hunts shows a Going hunt in two batches" finds bars as links; use the name for the link, and add
changing days from the bar. Run both sizes, and check by eye at 320 px, in dark mode and by keyboard.

## Docs to update in the same PR

- `DESIGN.md`, "Calendar": bars in All hunts, the drawer (days only), My hunts' two targets, My season. Replace
  `calendar-drawer-phone.png` with a picture of an open bar, and refresh the other calendar pictures that change.
- `docs/architecture/web-features.md`, "Season calendar & My hunts": the new components, `calendarOpen.ts`, `usePlanForm`.
- [The Help page plan](../../plans/2026-12-help-page.md) describes the drawer and what a bar means; correct it, or the page if it is
  built by then.

## Done when

- A bar in All hunts opens and closes in place on phones and desktops, and no bar opens the side window.
- In My hunts, days and Interested or Going change from the bar, and the name still opens the area page.
- `npm run check` and `npm run test:e2e` pass.

## How the build differed

- **Paging text:** "Show 10 more of 138" names the total, so the user knows how far the list goes.
- **A bar with ten hunts or fewer** shows "7 hunts at 7 areas" where the filter box would be.
- **The day's drawer** keeps `HuntCard` and shares `useSpanHunts` with the rows, but without the own-hunts-first search:
  a day's kinds are already short.
- **Labels in My hunts:** `myBarLabel` and `friendBarLabel` became `myBarDetail` and `friendBarDetail` (the second line
  only), because the name is now its own link. `planBarKey` names a bar for focus after saving (`data-plan-bar`).
- **The phone sheet** is built from Mantine's `Drawer.Root` parts, because `Drawer`'s `aria-label` lands on its root and
  not on the dialog.
- **The small calendar's close button** is named "Close without saving".
- **The a11y tests** cover the bar toggle and My hunts' two targets. The popover itself is covered in
  `SearchPage.test.tsx` (open, save, close without saving, hand-off, failed save), since it needs the whole pane.
- **Not checked by eye:** 320 px wide, dark mode. Keyboard use is covered by the tests (toggle, Enter on the bar, focus
  back after saving), not tried by hand.
