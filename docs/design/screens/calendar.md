# Calendar (`view=calendar`)

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

The season calendar answers three questions. **All hunts** (`cal` absent): what is open, what opens and what closes
("what starts this weekend, anywhere I could go?"). **My hunts** (`cal=mine`): the user's own plan and their friends'
("what am I doing, and with whom?"). **Availability** (`cal=availability`): the days the user can hunt and the hunts
open on them ("I'm free Dec 24 to Jan 3: what can I hunt?"). Screenshots: `calendar-phone.png`, `calendar-desktop.png`
(a week), `calendar-month-phone.png`, `calendar-month-desktop.png` (a month), `calendar-open-bar-phone.png` (a bar's
hunts in place), `calendar-mine-month-phone.png` (My hunts, a Going hunt in two batches of days), `calendar-mine-plan-phone.png` (a My hunts bar's small
calendar), `calendar-availability-phone.png`, `calendar-availability-desktop.png` (Availability, eleven free days split by a
Going hunt; desktop with My free dates).

- **Three modes, signed in only.** A first row switches **All hunts | My hunts | Availability**, with the **Friends**
  choice beside it (👥 All friends, Off, or one friend; only when the user has friends; not on Availability). Signed
  out there is no switch and no Friends, and nothing here asks to sign in (rule 8); a `cal=mine` or `cal=availability` link shows "Sign in to plan your
  hunts".
- **Each mode has its own zoom:** All hunts opens on a **Week**, My hunts and Availability on a **Month**; **Week | Month** switches
  (`period=week|month`, absent = the mode's own; switching modes clears it). `on=YYYY-MM-DD` (absent = today) picks the
  week, or the month holding that day. Monday to Sunday on every screen size; today tinted in the accent.
- **Friends stay out of the URL:** the Friends choice lives in memory (not the URL, not storage); a reload starts with
  all friends, and signing out forgets it. Friend names are personal (rule 1).
- **Month rail:** under the first row, the hunt year's months **Aug … May** in one row (scrolling sideways on phones),
  the month shown pressed. Each month shows **•** when hunts matching the filters are open in it (All hunts), **2✓** for
  Going hunts, **★** for shortlisted ones and **👥** for friends' hunts; on Availability, **8 free** for the free days
  in it (and **2✓**, but no ★ or 👥); its accessible name says it in words ("September
  2026, 1,240 hunts open, 1 going, 1 on your shortlist, 2 friends' hunts"). A tap opens that month (Month), or the
  week of the first planned day in it, else its first week (Week). No season-long Gantt: the rail is the way across the
  season.
- **Toolbar:** ‹ › (44px, "Previous week" / "Next month"…), the week or month as a heading ("Sep 7 – 13, 2026",
  "September 2026"), **This week** / **This month** (disabled when there), **Week | Month**, then the mode's own
  choice: All hunts **All | Opens | Closes** (`events=open|close`), My hunts **Both | Going | Interested**
  (`mine=going|interested`).
- **Weapon colours:** fixed, see rule 2. Every bar's label names its weapon, so colour is never the only signal (rule 7);
  the plans pills (✓ ★ ⚠ 👥) always carry a symbol or words too.

## All hunts, by week

- **Same filters and side** as the other views; only **When** steps aside. Legend under the toolbar: the weapons on
  screen as swatches with their names, and "‹ › open before or after this week" (in the Month view "‹ › go on in the week before or after").
- **A bar per group, not per hunt:** hunts of one animal and weapon covering the same days this week share a bar, from
  its first day this week to its last, under a heading per animal (its icon and name; animals with most hunts first).
  - **Ends:** a rounded end where the hunts open or close inside the week; a flat end with ‹ or › where they were
    already open or keep going. On desktop the words "Opens" / "Closes" sit inside the bar.
  - **Label:** the weapon (nothing when the booklet names none: under "Dove"), where (the area's name when there is
    one, else "138 areas"), what happens this week ("Opens Sat"), and the real ends of a bar that runs off the week
    ("since Sep 12", "until Oct 16", "until Oct 10 – Jan 15"). Desktop puts the labels in a column beside the days;
    phones and tablets put each above its bar. Bars are 28px tall in a 44px row. The day header stays
    in view under the app header while the week scrolls.
  - **Two lines:** the first names the weapon and place ("Archery · 138 areas"), the second the week's edges and the
    real ends ("Opens Sat · until Oct 16"). A chevron leads the label.
  - **A bar opens in place** (below): the whole row is a toggle with `aria-expanded` (and `aria-controls` while open).
    Its accessible name says everything it draws ("Deer · Archery at 138 areas, opens Saturday, Sep 12, until Oct 16").
- **A bar's hunts, in place:** opening a bar shows its hunts as slim rows under it, in the same list item; several bars
  can be open at once, and Deer's bar opens apart from Bear's on the same days. Which bars are open lasts for the
  browser tab (in memory), so Back from the List finds them still open.
  - **Rows:** the area's name (a link to its area page), its counties (distance first with a location), "until Oct
    16", last season's figures ("1,335 hunters · 151 deer"), then the star and **Plan** (signed in). Notices, land
    changes and a Corps permit line stay on the row. Phones put the name on one line and "until … · where" under it.
  - **The user's own first:** their Going and Interested hunts on the bar come first, once (a second search with
    `marks`, skipped when My marks hides both). Shown friends' Going hunts on the bar sit above the rows, with **Join**.
  - **10 at a time** with **Show 10 more of 138**, a **Filter by area** box (over 10 hunts), else "7 hunts at 7 areas";
    and **Open all in List ↗**, remembering the calendar (below).
- **The user's plans on the bars** (signed in): a bar holding a hunt the user marked, on days the mark covers, or one
  a shown friend plans, is ringed in the accent and its label starts with **✓ Going**, **★ Shortlist** or **👥 Sam,
  Lee** (the accessible name adds "you're going; friends: Sam").
- **This week's plans** (signed in): a strip above the bars, "My hunts & friends this week": the user's Going (✓) and
  shortlisted (★) hunts on these days, **⚠** on Going hunts that share a day with another, and shown friends' Going
  hunts (👥, dashed). Each opens the plan sheet: the user's own to change it, a friend's to join.
- **A busy week folds:** past 18 bars over several animals, every section but big game (the profile's first animal
  group: Deer, Bear, Turkey) starts folded to its heading, a button with `aria-expanded` and a summary ("Squirrel · 9
  bars · 27 hunts · 9 areas").
- **With a group picked** (`animal_group`), its animals share bars under the group's heading and icon ("Small game"),
  the animals named before the place ("Squirrel, Raccoon · 12 areas").
- A note counts the matching hunts without published dates, which no day can show.
- **Empty:** "Nothing open this week" (or "Nothing opens / closes this week"), plus **Next opening: Sat, Sep 12**.
- **Between seasons** ([what that is](header-and-layout.md#between-seasons)), a week with nothing in it and no filter set shows the year
  instead: the phase's heading and text, then "Seasons, Aug 2026 to May 2027" with a bar for each quick filter over the months.
  Past seasons are striped, coming ones solid with a line for today. Each row gives the dates in words and is the same link as on the front
  page; a screen reader also hears "last season" or "until Jan 31", which only the bar shows (rule 7). **Month** has it under the empty grid.
  Screenshots: `calendar-season-ended-phone.png`, `calendar-season-before-desktop.png`.
  - A week or month of last season's hunts, reached from the month rail, has the list's "These are last season's hunts" note above it.

## All hunts, by month

- **A cell per day,** Monday first, the days of the month before or after dimmed; never a list of areas. The top of a
  cell holds the user's plans (✓ Going, **⚠** when two Going hunts share the day, ★ Shortlist, 👥 friends, the first
  friend's name on desktop); its foot what changes that day first, **▲ 3** opening and **▼ 2** closing, then (desktop)
  "1,240 open" muted. **Opens** or **Closes** keeps only that change, so steady days are blank. Each cell is a button
  (at least 64px, 84px from 48em) whose name says it all ("Saturday, Sep 12: 1,240 hunts open, 3 opening, you're
  going on 1 hunt").
- **Busy month:** when a day has over 30 hunts open, a bar offers ways to narrow it: **Within 50 mi** (with a
  location), **Deer** (no animal picked), **Opens only**, **Switch to My hunts** (signed in).
- **Empty:** "Nothing open this month" (or opens / closes), with **Next opening** when one comes later.

## The drawer: a day

A tap on a month's day (or a day in My hunts' header) opens the **drawer** (right on desktop, a bottom sheet on phones,
`Escape` closes it), titled with the day ("Sat, Sep 12"). The calendar stays put. Week bars open in place (above), never
in the drawer.

- **Plans first:** the user's Going and shortlisted hunts on that day ("✓ Going · Allatoona WMA · Deer · Archery ·
  Sep 12–16", with **Plan**) and shown friends' hunts ("👥 Sam · Going · Piedmont NWR …", with **Join** when the user
  isn't going).
- **A busy day** (over 15 hunts) lists its **kinds of hunt** first, big game first: "**Deer · Firearms** — 65 hunts ·
  40 areas · opens ▸". A kind opens its hunts, with **All of Sep 12** to go back.
- **A quiet day** (15 hunts or fewer) shows each kind's hunts at once.
- **Hunts** are the List's cards (star, Plan button, friends' bubbles, Details), **10 at a time** with **Load 10 more**,
  a **Filter by area** box (over 10 hunts), and **Open all in List ↗**: the List view of those hunts on those days,
  remembering the calendar (below).
- **Back to calendar:** "Open all in List" remembers the calendar's search for the browser tab (sessionStorage, never
  the URL). The List then starts with **← Back to calendar · Sep 7 – 13, 2026**; on the Map view it sits at the top
  left, under the base map switch. Opening the calendar, **Clear all**, a quick filter or the side switch forgets it.
- **My hunts' day** shows only the user's and friends' plans, and **Browse available hunts on Sep 12 ▸**, which opens
  All hunts on that day's week.

## My hunts (`cal=mine`)

The user's own plan: only their Interested and Going hunts (never Ignored ones), and the shown friends' Going hunts.

- **The search's filters step aside:** no sidebar, no filters button, no quick filters and no active chips; only the
  header's hunt year and **Both | Going | Interested** apply, so a forgotten filter can't hide a planned hunt.
- **Month** (the default): the month's weeks (4–6) stacked, each a strip with its own day header; **Week**: one strip.
  Each day in a header is a button opening that day in the drawer. A week with nothing shows one thin "Nothing
  planned" row.
- **One bar per hunt and range of days,** not grouped: a mark with days (several batches) draws each range; one
  without draws the whole hunt. Under a heading per animal; sorted by first day, then title and place.
  - **Label:** weapon, place, status, then where it really runs ("Archery · Allatoona WMA · Going · your days Sep
    12–16"), then **w/ Lee** when shown friends go on the same hunt on some of the same days, and **⚠ Overlap** first
    when a Going hunt shares a day with another.
  - **Going is solid, Interested outlined** in the weapon colour; the label always says which (rule 7).
  - **Two targets per bar:** the place's name in the label links to the hunt's area page (Seasons tab); a hunt
    without a public land links to the List for its place, animal and weapon (no weapon when the booklet names none)
    on the bar's range, remembering the calendar (**← Back to My hunts · September 2026**). The bar itself, in the day
    columns, is a button ("Change days: …", with the word Going or Interested when it fits and a calendar icon).
  - **A bar's small calendar:** the button opens a popover on desktop, a bottom sheet up to 48em: the area link,
    **Interested | Going**, a one-month day picker (Whole hunt, All weekends, or days), and **Save**. A close button
    leaves without saving; **Invite friends, more…** hands what was picked to the full plan sheet. It closes before
    saving and focus returns to the bar; a failed save puts the bar back and says "Could not save your mark".
- **Friends' hunts:** under their own heading (👥 "Friends' hunts"), shown friends' Going hunts the user hasn't
  marked, as dashed bars: the place's name links to its area page, and the dashed bar, reading **Join Sam**, opens the
  plan sheet on that hunt, Going, with the friend's days picked: **join in one step**.
- **My season** (beside the calendar on desktop, 20rem; a **Calendar | My season** tab on phones):
  - the season in numbers: "3 going · 84 days · 1 with friends · 1 interested";
  - each clash as a yellow card, "⚠ Overlap Nov 7", naming both hunts, with **Fix** (the later hunt's plan sheet);
  - **Trips** in the hunt year that aren't over: invites first ("Sam invited you", **Answer**), then "Dec 26–30 · 2
    hunts · w/ Sam", each with **Open**, and **New trip** ([Trips](trips.md));
  - **Going**, each with **Plan** and "w/ Lee" when friends go too;
  - **Interested**, each with **Pick days** (the plan sheet set to Going);
  - names link to their area pages, and the buttons never shrink beside a long name;
  - **Friends' hunts you can join**, each with **Join**.
  - at the foot, **Export .ics** ("Your Going hunts, as a file for your phone's calendar"): the account menu's **Add
    my Going hunts to my calendar** file (see [Hunt marks](marks-and-friends.md#hunt-marks-signed-in-users)), every hunt year's Going hunts. Disabled without any.
- **No search:** the bars come from the user's marks (`['marks']`) and friends' marks (`['friend-marks', season]`),
  so a mark changed anywhere shows at once. A note counts marked hunts without published dates.
- **Empty:** "No Going or Interested hunts in this hunt year" (or only the choice) with **Find hunts to mark**; a week
  or month with nothing offers **Next planned: Sat, Sep 19**.

## Availability (`cal=availability`)

The days the user can hunt, less the days their Going hunts book, and the hunts open on them. Signed in only.

- **Free days are private** (rule 1): they live on the account (`free_days`), never in the URL, offline storage or a
  friend's view, and are dropped on sign-out. Days before today drop away; days go up to two years ahead.
- **Picking:** each day in a week's header is a toggle. The first tap picks the first day (outlined, "From Dec 24 · now
  pick your last day", and the hint reads "Free from Thu, Dec 24. Now pick your last free day."); the second tap, in
  any month and in either order, marks every day between. A free day tapped again comes off. Escape or **Clear**
  drops a first day waiting. Days before today and outside the hunt year can't be picked. A toggle's name starts with
  what it shows: "Thu 24 Dec: free", "Mon 28 Dec: booked, Allatoona WMA", "Tue 22 Dec: not marked".
- **Free days** in the header are bold, tinted and underlined in the accent (today is tinted only).
- **Toolbar:** as My hunts, plus **All weekends** (every Saturday and Sunday shown, from today) and **Clear** (every
  free day shown comes off).
- **Each week:** a **Free** section first, one outlined accent bar per run of free days ("Dec 24 – Jan 3 · 11 days",
  the bar reading "129 hunts"; ‹ › when it runs on beyond the week). The whole row links to the List on the run's dates
  with the search's animal and other filters (a run that has begun starts today), remembering the calendar (**← Back
  to Availability · December 2026**). Then the Going hunts, as on My hunts (no Interested, no friends). A week with
  neither says "No free days marked".
- **Going hunts book their days:** a mark's own days, else the whole hunt. Booked days come off the free runs (a run
  split in two around them); dropping the hunt gives them back, since the saved days stay whole.
- **Counts:** each run counts the hunts open on some day of it under the search's animal and filters, the same number
  the List shows on those dates (`POST /api/hunts/calendar/ranges/search`).
- **My free dates** (beside the calendar on desktop, 20rem; a **Calendar | My free dates** tab on phones):
  - "10 days free · 1 day booked" (free from today on; booked counts the hunt year's Going days);
  - the **Animal** picker (it changes the search, so All hunts, the List and the Map follow), and the search's other
    filters as the List's chips with **Clear all** (the animal stays);
  - a yellow card for each Going hunt longer than a week marked for the whole hunt that books free days ("Northern
    Zone takes 9 free days"), with **Pick days** (the plan sheet);
  - **Hunts on your free days:** a row per run, its label and **Show 129 hunts** (or "No hunts"), plus **Plan these days
    with an AI assistant** when `ASSISTANTS=on` (opens `/ai-assistant` with those days pre-filled);
  - empty: "Mark your free days on the calendar to see the hunts open on them."
- **Saving:** a change shows at once and is sent in order; a failed save puts the days back and says "Could not save
  your free days. Try again." Screen readers hear "Free December 24 to January 3, 129 hunts" after the second tap.

## Where things live

| Area     | Files                                                                                                                                                                                                                                           |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Calendar | `Web/src/components/calendar/`, `Web/src/calendar/` (week and month, spans, My hunts' bars `mine.ts`, Availability `free.ts`, weapon colours), `Web/src/state/calendarReturn.ts` (Back to calendar), `Web/src/components/icons/AnimalIcons.tsx` |
