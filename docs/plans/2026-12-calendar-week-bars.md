# Plan: the season calendar as a week of bars

Status: **Todo**. Asked for by the owner on Dec 8, 2026; build as `feat/calendar-week-bars`. The open questions in
section 7 have recommended answers; build with those unless the owner picks otherwise.

## 1. Context

Today's calendar ([history](../history/2026-12-season-calendar/README.md), DESIGN.md "Calendar") lists **events**:
an OPENS or CLOSES row per day, animal and weapon. Phones and tablets show a week as a list of days; desktops show a
month grid with "+N more" cells.

The owner asked for five changes (Dec 8, 2026):

1. **A week, not a month,** on every screen size.
2. **Aggregate items with shared dates:** one item for hunts that run on the same days, not one per hunt.
3. **An opening slides across until it closes:** each item is a bar from its open day to its close day, not two
   separate events.
4. **Archery, Primitive Weapons (muzzleloader) and Firearms (rifle) get different colours.**
5. **Each item shows its animal's icon.**

### What the 2026 data looks like

Matching hunts that are open on some day of a week, public-land side, no other filters (seed `hunts-2026.json`):

| Week of | Hunts | Groups by exact dates | Groups by days shown (this plan) | Animal · weapon pairs |
| ------- | ----: | --------------------: | -------------------------------: | --------------------: |
| Sep 6   |   719 |                    81 |                               25 |                    15 |
| Oct 18  |  1023 |                   109 |                               42 |                    20 |
| Nov 8   |   930 |                   116 |                               63 |                    23 |
| Dec 6   |  1868 |                   119 |                               76 |                    34 |
| Jan 10  |  1852 |                   102 |                               64 |                    33 |

Grouping by the hunts' exact open and close dates leaves 80–120 bars a week: Deer · Archery alone has 38 date ranges
in September (each WMA's own quota and archery dates). Most of them look identical inside one week (they started
before Sunday and run past Saturday). So a bar groups hunts by **the days it covers this week** and whether it opens
or closes inside it (section 2). That halves the count; the Animal filter narrows it further. The Statewide side has
17–42 bars a week.

## 2. API: spans instead of events

`POST /api/hunts/calendar/search` keeps its body (the search's filters plus `from`/`to`) and changes its answer.

1. **Window:** `MAX_CALENDAR_DAYS` drops from 42 to 7 (`domain/hunt-search.ts`). The Web sends a Sunday-to-Saturday
   week.
2. **Matching:** dated hunts open on any day of the window: `start_date <= to` and `coalesce(end_date, start_date) >=
from` (a hunt without an end date is one day, as the search treats it). Undated hunts are counted in `undated`, as
   now.
3. **Grouping** (`calendarSpans` in `infra/db/sqlite/hunt-query.ts`, replacing `calendarEvents`): SQL groups down to
   animal, weapon, start, end and location name; TS clips each to the window and folds by
   `(animal, weapon, from, to, opens, closes)`:
   - `from` = the later of the hunt's start and the window's first day; `to` = the earlier of its end and the
     window's last day;
   - `opens` = the hunt's start is `from` (it opens on a day shown); `closes` = its end is `to`.
   - Keeping `opens`/`closes` in the key means "opens Sunday" and "open since September" stay separate bars even
     though both start on Sunday.
4. **`CalendarSpan`** (`domain/stores.ts`) and **`CalendarSpanDto`** (`http/routes/hunts.ts`, exported from `rpc.ts`):

   ```ts
   interface CalendarSpanDto {
     readonly animal: string;
     readonly weapon_type: string;
     readonly icon: AnimalIconKey; // section 4
     readonly from: string; // first day of the bar this week
     readonly to: string; // last day of the bar this week
     readonly opens: boolean; // `from` is these hunts' opening day
     readonly closes: boolean; // `to` is these hunts' closing day
     readonly first_open: string; // earliest opening of these hunts (= from when opens)
     readonly last_close: string; // latest closing (= to when closes)
     readonly areas: number; // distinct location names
     readonly hunts: number;
     readonly names: readonly string[] | null; // sorted, when CALENDAR_NAMED_AREAS (5) or fewer
   }
   interface CalendarResponse {
     readonly spans: readonly CalendarSpanDto[];
     readonly undated: number;
     readonly next_open: string | null; // unchanged: first opening after the window
   }
   ```

   `first_open`/`last_close` let a bar that runs off the week say "since Sep 12" or "until Jan 15" (a range such as
   "until Oct 10 – Jan 15" when the merged hunts end on different days).

5. **Order:** animals by most hunts this week, then within an animal by `from`, then `to`, then weapon in
   `profile.weaponOrder` (section 3), then most areas. The Web keeps this order.
6. **`marked`, `rut_stage`, `animal_group`:** unchanged rules. When the [animal groups](2026-12-animal-groups.md)
   plan lands first, its calendar step applies to spans instead of events (a clustered group's label as `animal`, its
   icon as `icon`); whichever plan lands second adapts it.
7. **API tests** (`test/…calendar…`): clipping at both ends, the `opens`/`closes` split on Sunday and Saturday, a hunt
   without an end date, `first_open`/`last_close` over merged hunts, the order, a window over 7 days is a 400, and
   the route's shape.

## 3. Weapon colours

The booklet's weapons stay its names (DESIGN.md rule 5): **Archery**, **Primitive Weapons** (muzzleloaders and other
primitive arms) and **Firearms** (rifles, shotguns, handguns, muzzleloaders). Everything else (Small Game Weapons,
Falconry, Trapping, the shotgun-only weapons, Not Specified) shares one neutral colour.

- **API:** `profile.weaponOrder: ['Archery', 'Primitive Weapons', 'Firearms']` (`config/profiles/georgia.ts`), used
  for the order above. The Web gets it in `FilterOptions.weaponOrder`, so it doesn't hard-code Georgia's names.
- **Web:** `WEAPON_COLORS` (`src/calendar/weapons.ts`, pure) maps the order's positions to fixed colours, with
  `weaponColor(weapon, order)` falling back to `OTHER_WEAPON_COLOR`:
  - 1st (Archery): teal `#0c8599`;
  - 2nd (Primitive Weapons): saddle brown `#8d5524`;
  - 3rd (Firearms): hunter orange `#e8590c`;
  - other: warm grey `#868e96`.
- Like location-type colours (rule 2) they carry meaning: never tied to the accent, and a **legend** sits above the
  bars (only the weapons on screen). Each colour has a dark-mode shade checked for contrast against the bar's text.
- Colour is never the only signal (rule 7): every bar's label names its weapon.
- The calendar never shows location-type colours, so the two palettes don't meet; teal and brown are not among them.

## 4. Animal icons

- **Icons** (`src/components/icons/AnimalIcons.tsx`): the [quick filters](2026-12-animal-quick-filters.md) plan's file.
  Whichever plan is built first creates it: Tabler's `IconDeer`, `IconFeather`, `IconPaw` and `IconPig`, plus four
  hand-drawn line SVGs in Tabler's style (24 px, 2 px stroke, `currentColor`): bear, turkey, duck and squirrel.
- **The key comes from the API**, so the Web doesn't hard-code animal names: `profile.animalIcons` maps an animal to
  one of `ANIMAL_ICON_KEYS` = `deer | bear | turkey | duck | bird | squirrel | paw | hog`, default `paw`:
  - deer: Deer; bear: Bear; turkey: Turkey;
  - duck: Waterfowl, Duck, Teal, Merganser, Coot, the three geese, Gallinule, Rail, Sora, Snipe;
  - bird (feather): Dove, Quail, Grouse, Woodcock, Crow;
  - squirrel: Squirrel, Rabbit, Small Game;
  - hog: Feral Hog;
  - paw: the furbearers, Coyote, Alligator, Armadillo, Not Specified and any animal a new booklet adds.
- `ANIMAL_ICONS: Record<AnimalIconKey, Icon>` in the icons file. Icons are decorative (`aria-hidden`): the animal's
  name is always beside them.

## 5. Web

### Layout

One week on every screen size: seven day columns, Sunday first, today's column tinted. Bars are grouped under a
heading per animal (its icon and name). Sketch, desktop (a label column, then the track):

```
                          Sun 6  Mon 7  Tue 8  Wed 9  Thu 10 Fri 11 Sat 12
 🦌 Deer
   Archery · 138 areas    ‹━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  (since Sep 12, until Oct 10)
   Archery · Allatoona…                        ┣━━━━━━━━━━━━━━━━━━━━━━━━━━┫  Opens Wed · Closes Sat
 🐻 Bear
   Archery · 17 areas                                              ┣━━━━━━━›  Opens Fri
```

Phones and tablets put the label on its own line above the track, so a one-day bar (about 48 px) still reads:

```
 Archery · 138 areas · since Sep 12
 ‹━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

- **Bar ends** say whether it opens or closes on screen: a rounded end with a small "Opens" / "Closes" cap when
  `opens` / `closes`; a flat end with ‹ or › when the hunts were already open or keep going. On desktop the cap's
  word shows inside the bar when it fits; the label always says it ("Opens Wed", "Closes Sat").
- **Label:** weapon (or nothing when the booklet names none: "Dove"), then where: the names when five or fewer, else
  "138 areas", then "since …" / "until …" for ends off the week.
- **A bar is a link** to the List view of its hunts: `when=dates` with `start_date`/`end_date` = the bar's days, its
  animal and weapon, and its names when listed. Other filters stay (today's `eventSearch`, renamed `spanSearch`). Its
  accessible name says everything the bar draws: "Deer · Archery at 138 areas, open all week, since Sep 12 until Oct
  10".
- **Toolbar:** ‹ › (44 px, "Previous week" / "Next week"), the week as the heading (`rangeTitle`), **This week**
  (disabled when there), and **All | Opens | Closes** (`events`, absent = all). Opens keeps the bars that open this
  week, Closes the ones that close; filtered in the browser, as now.
- **Legend** under the toolbar: the weapons on screen as swatches with names, and "‹ › open before or after this week".
- Kept: active chips, the undated note, the loading skeleton (one week tall), the error alert, the empty state
  ("Nothing open this week" / "Nothing opens this week" / "Nothing closes this week", with **Next opening**), and
  `ShowAllHuntsButton` with marked-only wording.

### Code

- `src/calendar/window.ts`: drop `CalendarSpan`, `monthGridOf`, `rangeOf`, `inMonth`, `dayNumber`; `step` and
  `holdsDay` lose their span argument (weeks only). An old link's `on` (any day) still opens that day's week.
- `src/calendar/spans.ts` (pure, replaces `events.ts`): `toCalendarBody` (unchanged), `spansByAnimal(spans, events)`
  (sections in API order, filtered by `events`), `spanColumns(span, week)` (grid column start and end, 1–7),
  `spanLabel`, `spanEnds` ("since Sep 12", "until Oct 10 – Jan 15"), `spanAccessibleName`, `spanSearch`.
- `src/calendar/weapons.ts` (pure): `weaponColor`, `legendWeapons(spans, order)`.
- Components (`src/components/calendar/`): `CalendarPane` (toolbar, legend, states), `WeekGrid` (CSS grid: day
  header row, then one section per animal), `SpanBar` (the link, bar and caps), `WeaponLegend`. Remove `MonthGrid`,
  `DayList` and `EventRow`.
- `SearchPage` stops passing a span; the calendar's skeleton height is one size.
- `useCalendarEvents` becomes `useCalendarSpans` (same key prefix `['hunts', 'calendar', body]`, so
  `refreshAfterWrite` still covers it).
- Accessibility: the grid is a list of sections (`aria-labelledby` the animal heading, `useId()`), each a list of
  links; the day header is `aria-hidden` because every bar's name carries its days. Bars are at least 28 px tall with
  a 44 px row as the tap target.

## 6. Docs

- **DESIGN.md:** rewrite "Calendar"; the layout table (every size shows a week); rule 2 gains weapon colours (or a new
  rule beside it); the "Where things live" row; screenshots `calendar-phone.png` and `calendar-desktop.png` retaken.
- **Root CLAUDE.md:** the season calendar bullet (spans, week only, `weapons.ts`, `AnimalIcons`).
- **API/CLAUDE.md:** the calendar endpoint's answer, `MAX_CALENDAR_DAYS` = 7, `profile.weaponOrder`,
  `profile.animalIcons`, `FilterOptions.weaponOrder`.

## 7. Open questions (recommended answers in bold)

1. **Weapon names:** keep the booklet's **Archery / Primitive Weapons / Firearms** in labels and the legend, or say
   "Muzzleloader" and "Rifle"? Recommended: the booklet's names (Firearms also covers shotguns and muzzleloaders, and
   rule 5 keeps the booklet the authority), with the legend adding "(muzzleloader)" after Primitive Weapons.
2. **Shared dates:** group by **the days shown this week** (25–76 bars), or by the hunts' exact open and close dates
   (80–120 bars, each with its real dates)? Recommended: the days shown; a bar still links to exactly its hunts, and
   says "since"/"until" for the real ends.
3. **Busy weeks:** keep every animal section **expanded**, or collapse sections past the first three on phones?
   Recommended: expanded; the Animal filter (and later the quick filters) is the way to narrow.

## 8. Verification

- **Web unit tests** (`test/calendar/`): `spanColumns` at both week edges, `spanEnds` with one and several closing
  days, `spansByAnimal` keeps API order and filters by `events`, `spanSearch`, `weaponColor` with an unknown weapon,
  `step`/`holdsDay` by weeks.
- **Component tests:** `CalendarPane` with msw: sections per animal with their icons, a bar's accessible name, the
  legend lists only the weapons shown, Opens hides continuing bars, the empty state's Next opening.
- **e2e** (`e2e/calendar.spec.ts`, phone and desktop, clock fixed at Sep 10, 2026): the heading is "Sep 6 – 12, 2026"
  on both; the Deer section has "Deer · Archery at 138 areas" opening Saturday; Next week shows it continuing from
  Sunday; the bar opens the List view on its days; the Statewide side with `events=open`. Retake both screenshots.
  `e2e/marks.spec.ts`'s calendar step moves to the new names.
- **Manual:** dark mode colours and caps, a 360 px phone (labels wrap, bars stay 28 px), keyboard focus order runs
  section by section.
- Run `npm run check` and `npm run test:e2e`, then open the PR.
