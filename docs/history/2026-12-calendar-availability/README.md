# Plan: Availability tab on the Calendar

Status: **Done** (Dec 22, 2026), as `feat/calendar-availability`, PR #178 (migration `0041_free_days.sql`).

> Historical record, kept for why Availability works as it does and how its counts match the List. The current rules are
> in [DESIGN.md](../../../DESIGN.md) ("Calendar", "Availability") and
> [docs/architecture/](../../architecture/web-features.md) ("Season calendar, My hunts & Availability", "Account data",
> "Runs of days").

## Why

The owner, planning a season, wants to mark the days they can hunt and then see what is open on them. Their example:
December 24, 2026 to January 3, 2027, deer.

Today the date filter holds one range at a time, nothing remembers it, and it doesn't know which of those days are
already booked. In the 2026 data, 129 public-land deer hunts are open on some day of the example, and 1,931 hunts for any
animal.

## Owner's decisions (Dec 22, 2026)

- **A third tab, All hunts | My hunts | Availability.** The user picks when they can hunt there, and sees the days they
  have already booked.
- **It follows the calendar's existing design.** Two earlier versions were turned down for not matching it: a separate
  date screen, and a "My free dates" button on the All hunts month. Don't bring either back.
- **The hunts open in today's List**, with the dates already filled in.
- **An animal is optional.**

Told to the owner with the approved designs: the tab needs sign-in like My hunts, only the user sees their free dates,
and the days of a hunt they are Going to come off them.

## Approved designs

| Screen                                                 | Desktop                                                      | Phone                                                                                                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. All hunts, with the new tab                         | [AllHuntsDesktop.html](mockups/AllHuntsDesktop.html)         | [AllHuntsPhone.html](mockups/AllHuntsPhone.html)                                                                                            |
| 2. My hunts, with the new tab                          | [MyHuntsDesktop.html](mockups/MyHuntsDesktop.html)           | [MyHuntsPhone.html](mockups/MyHuntsPhone.html)                                                                                              |
| 3. Availability                                        | [AvailabilityDesktop.html](mockups/AvailabilityDesktop.html) | [AvailabilityPhone.html](mockups/AvailabilityPhone.html), and its panel, [AvailabilityPhoneDates.html](mockups/AvailabilityPhoneDates.html) |
| 4. After booking December 26 to 28                     | [AvailabilityBooked.html](mockups/AvailabilityBooked.html)   |                                                                                                                                             |
| 5. The List it opens                                   | [ListDesktop.html](mockups/ListDesktop.html)                 | [ListPhone.html](mockups/ListPhone.html)                                                                                                    |
| 6. Nothing marked yet                                  |                                                              | [StateEmpty.html](mockups/StateEmpty.html)                                                                                                  |
| 7. First day picked                                    |                                                              | [StateFirstDay.html](mockups/StateFirstDay.html)                                                                                            |
| 8. Other filters on, a whole-hunt mark, and "No hunts" | [StateNotices.html](mockups/StateNotices.html)               |                                                                                                                                             |

The owner approved all eight. Screens 6 to 8 show cases that the first five don't.

- They are captures of a working copy of the site with the tab added, so sizes, colours and wording are the site's own.
  Nothing in them can be clicked. "Today" is December 22, 2026; the hunts are real, and the bookings are a test
  account's. All of them are also on the owner's private
  [design canvas](https://claude.ai/artifact/ErkurAjzsjEdf5GEowER3J).
- Screens 1 and 2 differ from today's site only by the new tab. The
  [calendar in place plan](../2026-12-calendar-in-place/README.md) changes what is inside those two tabs first, so
  follow it there, not these pictures.

## Branch

`feat/calendar-availability`, in its own worktree from `origin/main`, once `feat/calendar-in-place` has merged: both change
`CalendarPane`, `WeekGrid` and `MyHuntBar`. One commit per section below.

## 1. Free days on the account (API)

Files: `API/src/domain/mark-days.ts`, new `domain/free-days.ts`, `domain/stores.ts`, `infra/db/sqlite/schema.ts`, new
`infra/db/sqlite/free-days-store.ts`, `infra/db/index.ts`, `http/routes/me.ts`, `http/rpc.ts`, one migration.

- **Table `free_days`:** `user_id` (deleted with the user), `from_date`, `to_date`; primary key `user_id` and `from_date`.
  One row per run of days, merged with `normalizeDays`.
- **`GET /api/me/free-days`** returns `{ days: [{ from, to }] }`.
- **`PATCH /api/me/free-days`** takes `{ add?, remove? }`, at least one, each a `DayRangesSchema` list, and returns the new
  `{ days }`. It reads, adds, removes, merges and writes in one transaction. The Web sends changes, never the whole list,
  so two quick taps or two devices can't undo each other.
- **Limits:** at most 200 runs after merging, and no day more than two years ahead; past either, a 400 in plain words. Each
  save also deletes days before `georgiaToday()`, so old availability isn't kept.
- **Same rules as marks:** `requireSession`, `no-store`, the per-user write limit, not audited. Free days are in no friends
  route, invite, export or `.ics` file.
- **`subtractDays(a, b)`** in `mark-days.ts`: the days of `a` that aren't in `b`, merged. The Web uses it for free days less
  booked days, and so will the [AI assistant plan](../../plans/2026-12-ai-hunt-planning/README.md).

## 2. How many hunts are open on each set (API)

New `POST /api/hunts/calendar/ranges/search`: the same body as `/calendar/months/search`, plus `ranges` (1 to 200). It
returns `{ ranges: [{ from, to, hunts }] }`, in the order asked.

- A hunt counts when it is open on at least one day of the range, as in the List. A hunt without an end date is one day.
- `datedGroups` runs once, from the first day to the last, and a pure `rangeCounts` in `domain/calendar-month.ts` splits
  the result. One request serves every set.
- **The number must be the List's own.** After the link, the List says the same count of hunts. A test compares the two,
  with and without an animal group.

## 3. The tab (Web)

Files: `Web/src/components/calendar/` (`CalendarPane.tsx`, `WeekGrid.tsx`, `MonthJumpRail.tsx`, `WeaponLegend.tsx`,
`Calendar.module.css`, new `AvailabilityPane.tsx`, `FreeDaysBar.tsx` and `MyFreeDatesPanel.tsx`),
`components/filters/ActiveChips.tsx`, `pages/SearchPage.tsx`, `search/schema.ts`, `state/calendarReturn.ts`,
`api/queries.ts`, new `calendar/free.ts` (pure) and new `marks/useFreeDays.ts`.

### Opening it

- `CALENDAR_MODES` becomes `['mine', 'availability']`. The tab opens on **Month**; Week works as on My hunts.
- The search's filters step aside, as on My hunts: no sidebar, filter button or quick filters. The Friends choice is
  hidden, because the tab shows no friends.
- Signed out there is no switch, as today. A `cal=availability` link shows "Sign in to plan your hunts".
- The last search remembers the tab like `cal=mine`. `SavedSearchSchema` already accepts it, so the API doesn't change.
- The tab covers the hunt year in the header, July 1 to June 30 (every hunt loaded for 2023 to 2026 falls inside it). Days
  outside it can't be picked. Free days saved for another year wait for that year.

### Picking days

- Each day in a week's header is a toggle button, as large as on My hunts. Its name says what it is: "Thu, Dec 24: free",
  "not marked", or "booked, Mayhaw WMA".
- **First day, then last day.** Every day between is free. The two can come in either order, and the same day twice marks
  one day. A set that touches another joins it.
- After the first pick the day shows a one-day bar, "From Dec 24 · now pick your last day" (screen 7), and the line above
  the weeks says the same. The pick survives a change of month. **Clear**, Escape, leaving the tab or a reload drops it.
  Nothing is saved until the second pick.
- **Picking a free day again** takes that one day off.
- **All weekends** adds every Saturday and Sunday in the weeks on screen, from today on. **Clear** takes off every free day in
  them; while a first day waits for its last, it drops only that pick.
- Days before today are dimmed and can't be picked.

### What the weeks show

- **Free days:** a heading **Free**, then a bar per set with the number of hunts inside. The whole row links to the List. The
  look is the month rail's chosen month: accent tint, accent border.
- **Booked days:** Going hunts only, drawn by `MyHuntBar` as on My hunts, so the name and the bar do the same things there
  and here. Interested hunts book nothing and aren't shown.
- **Booked days come off** the bars, the panel and the counts (screen 4). The saved free days stay whole, so dropping the
  hunt gives them back.
- A week with neither says "No free days marked".
- **Month rail:** "8 free" after "2✓". No ★ or friends here.
- **Legend:** "Free" first, then the weapons of the Going hunts.

### My free dates

Beside the calendar on desktop, and a **Calendar | My free dates** tab on phones, like My season.

- **"11 days free · 4 days booked".** Free counts from today on. Booked counts all of the hunt year's Going days, as My
  season does.
- **Animal:** the filter panel's own `AnimalPicker`. It changes the search's animal, so All hunts, the List and the Map
  follow.
- **Other filters still on** (weapon, distance, hunt specifics) show as the List's chips, because they change the numbers.
  Each can be removed there. `ActiveChips` gains a way to leave out the animal.
- **A row per set of free days:** "Dec 24 – Jan 3 · 11 days" and **Show 129 hunts**. When none match it says "No hunts"; until
  the count arrives, or if it fails, the button says "Show hunts".
- **A whole-hunt warning:** Going to a hunt longer than seven days without picking days books all of it, and free days would
  vanish for no visible reason. A yellow card, like My season's overlap card, says "Allatoona WMA takes 9 free days" with
  **Pick days**, which opens the plan sheet (screen 8).
- **Nothing marked:** "Mark your free days on the calendar to see the hunts open on them."

### Opening the List

- The link sets `view=list`, `when=dates` and the set's first and last day, keeps the animal and other filters, and drops
  the calendar's own keys and `include_undated`. A set that has begun starts today.
- The List then offers **← Back to Availability · December 2026**.
- **Fix `returnLabel` on the way.** It reads a missing `period` as a week, but My hunts opens on a month, so its button names
  a week today. Share one "period this tab opens on" helper with `CalendarPane`, and correct the test in
  `calendarReturn.test.ts` and the two `period` comments in `search/schema.ts`.

### Things to get right

1. **A tap answers at once.** Change the screen first and send the changes one after another. If one fails, put the days
   back and say so, as marks do.
2. **Free days are personal.** Add their query to `dropPersonalQueries`. Offline storage is an allowlist, so they stay out
   of it; the count's query must carry the signed-in scope, like the calendar's other counts, because its key holds the
   dates.
3. **Nothing jumps under the finger.** On phones the line above the weeks is two lines before the first pick and one after
   it, which moves every day up. Keep room for two lines.
4. **Narrow phones.** The three tab names fit at 320 px. A one-day bar there is 42 px and cuts "7 hunts" short, so a one-day
   bar shows the number alone; the row's name still says it all. Scroll the month rail so the month shown is in view:
   "8 free" makes its months wider.
5. **Screen readers** hear the result of the second pick ("Free December 24 to January 3, 129 hunts"), not only the
   instruction coming back.

## Not included

- Sharing free dates with friends, or finding days that suit two people. It would need its own privacy choice.
- Putting free days into a trip. [Trips](../2026-12-trips-1-plan.md) come after the launch and offer them there; friends
  aren't told that a day came from someone's free dates.
- Free dates as a choice in the **When** filter. Each set has its own button instead, so search keeps its one date range.
- Hunts open only on certain weekdays count on every day of their dates, as in the List today. In 2026 that is 470 of
  4,890 hunts ("Days: Wed, Sat"), none of them deer, bear or turkey.
- Building a whole plan from the free days. The [AI assistant plan](../../plans/2026-12-ai-hunt-planning/README.md) does that, and
  its [guide](../../plans/2026-12-assistant-guide/README.md) adds a link to it under My free dates.

## Tests

- **API:** `subtractDays` (apart, touching, inside, across the new year); add and remove merge and split runs; a day added and
  removed in one request; both limits; days before today dropped; another user's days untouched; 401 signed out; gone with
  the account. `rangeCounts` against the search for the same dates, with filters, an animal group and marks hidden.
- **Web, unit and component:** first and last day in either order; the same day twice; Escape and Clear; a free day taken off;
  All weekends from today; booked days off the bars, panel and counts, and back when the hunt is dropped; the whole-hunt
  card opens the plan sheet; the link's exact search; a failed save puts the days back; sign-out clears them;
  `returnLabel` for each tab and period; `a11y.test.tsx` with the tab open and a first day picked.
- **E2E, phone and desktop:** the owner's example. Mark December 24 to January 3, pick Deer, check that the number on the
  button is the List's, go back, plan a hunt inside the dates and see the set split in two. Reload: the days are still
  there. Set the clock with `page.clock.setFixedTime`.
- **By eye:** 320 px, dark mode, every accent, and keyboard only.

## Docs to update in the same PR

- **DESIGN.md, "Calendar":** three tabs, a section for Availability, the month rail, the rule about free dates being private,
  and new pictures `calendar-availability-phone.png` and `calendar-availability-desktop.png`.
- **`docs/architecture/`:** the tab in `web-features.md` ("Season calendar & My hunts"), the table and routes in
  `api-auth-and-social.md` ("Account data"), the count in `api-search-and-ranking.md` (beside the month rail).
- **[Help page](../../plans/2026-12-help-page.md):** its Calendar and "With an account" sections gain the tab and "How do I find hunts
  for the days I'm free?".
- **[Launch readiness](../../plans/2026-12-launch-readiness.md):** the privacy page lists free dates among what an account stores.

If either of the last two is already built, change the page instead of the plan.

## Done when

- A signed-in user marks December 24 to January 3, picks Deer, and one tap opens the List on those dates with the number of
  hunts the button gave.
- Marking a hunt Going takes its days off the free dates, and dropping it gives them back.
- All hunts and My hunts look and work as before, apart from the new tab.
- `npm run check` and `npm run test:e2e` pass.

## How the build differed

- **One API commit for sections 1 and 2.** Both add to `domain/stores.ts`, so free days and the counts per run went in
  together.
- **The counts leave out hunts with a start but no end,** as the List does (its date filter is `end_date ≥ from`). The
  2026 seeds have none, but the API tests compare every count with the List's `hunt_total`. With the rut filter on, which
  reads the search's own dates, each run is counted with the List's own count instead.
- **Day names use "Thu 24 Dec"** ("ddd D MMM"), so each toggle's spoken name starts with the text it shows, as axe's
  visible-text rule wants. The month rail draws "8 free" with CSS (`capWord`) for the same reason.
- **Free days in the header are also underlined** in the accent: the accent tint alone looked like today's column.
- **The e2e test uses dates relative to today, not `page.clock`.** The API drops days before its own today, and the e2e
  server has no fake clock. The owner's example runs while it is ahead; from Dec 23 on, eleven days from two days on.
- **The `a11y.test.tsx` check became axe in the browser.** `e2e/a11y.spec.ts`'s signed-in test checks Availability with a
  free bar, with a first day picked, and My free dates, phone and desktop, light and dark. jsdom can't measure colour.
- **By eye:** phone and desktop in light mode only (the DESIGN.md pictures). 320 px, dark mode beyond axe, other accents
  and keyboard-only use weren't checked by eye.
- **`focusPlanBar` moved** to its own file (`components/calendar/focusPlanBar.ts`), since both panes use it and a
  component file may only export components.
- **Migration `0041`, not `0040`.** The trips API (#177) merged first with `0040_trips`, so `0041_free_days` was
  generated again on top of it (the same table).
