# Plan: a useful front page between seasons, and one card for each area in season

Status: **Done** (Dec 25, 2026), in two PRs: #249 (`feat/between-seasons`) and #PRNUM (`feat/area-cards`). Found by the
[site review](../2026-12-site-review.md). The owner chose the designs on Dec 24, 2026.

> Historical record, kept for the reasons behind the design. The current rules are in
> [Between seasons](../../design/screens/header-and-layout.md#between-seasons), [Results](../../design/screens/results.md),
> [Calendar](../../design/screens/calendar.md), [search and ranking](../../architecture/api-search-and-ranking.md) and
> [web features](../../architecture/web-features.md).

## How PR 2 differed from the plan

- **Altamaha WMA** is two areas on the site, not one: the waterfowl area, which the booklet lists under four names, is one card, and
  the Buffalo Swamp, Lewis Island and McGowan Lake tracts are another.
- With every date searched ("Any time"), a line gives its dates ("Sep 12 – Jan 10"), since there is no first day to be open on.
- An opened card shows 25 hunts at a time: at any time of the year an area has up to 91.
- The opened rows are a file of their own, loaded when a card is opened. The first-load budget still went from 318 to 319 kB, because
  every visitor's first page in season is made of these cards.

| PR  | Branch                 | What                                                                | Merge before          | Claude       | Antigravity         |
| --- | ---------------------- | ------------------------------------------------------------------- | --------------------- | ------------ | ------------------- |
| 1   | `feat/between-seasons` | The front page and the calendar while no season is open             | The July launch       | Opus, medium | Orchestrator (Neon) |
| 2   | `feat/area-cards`      | One card for each area while no animal is picked, in season and out | The August 14 opening | Opus, medium | Orchestrator (Neon) |

## Why

The public launch is planned for about July 2027. On that day the site would open on an empty page.

- "Open now" is the default search. On the committed 2026–27 data, **no public-land hunt is open from June 1, 2027**
  until the 2027 booklet is imported. DNR publishes the booklet in August.
- With the browser's date set to July 15, 2027, a first visit reads "Nothing open soon", then "0 hunts in
  2026–2027" and "No hunts match these filters. Try removing a filter…". No animal buttons show either, because each
  hides when its own search is empty.
- It happens again every summer, just when hunters start planning the fall.
- In season the same page has the opposite problem. On December 22 the first screen of 1,864 hunts is squirrel, raccoon and
  opossum at one area, Alapaha River WMA.

| Day (2026–27 data) | Public-land hunts open |
| ------------------ | ---------------------- |
| Oct 20, 2026       | 1,088                  |
| Dec 22, 2026       | 1,952                  |
| Apr 5, 2027        | 176                    |
| May 25, 2027       | 146                    |
| Jun 5, 2027        | 0                      |
| Jul 15, 2027       | 0                      |

These counts include quota, youth and other specialty hunts, which the page hides by default, so it shows fewer.

## What the owner chose

Three questions, each with three options on a [design canvas](https://claude.ai/artifact/SUvDWoTz5ND2d3c12BvJkp). What wasn't
picked is not a follow-up.

1. **The front page: a row for each animal.** Not picked: the year as bars, or a note above last season's list.
2. **The calendar: the year as bars, under the empty week.** Not picked: a message with buttons, or opening on a week that has hunts.
3. **The first page in season: one card for each area.** Not picked: picking an animal first, or big game first.

The pictures here are the site's own components with 2026–27 data. They replace the canvas where the two differ: they were taken
again after the choice, because the canvas counted some areas twice (by booklet listing) and said that six areas open on August 14.
One does.

## What must be true afterwards

- A first visit in June, July or early August never opens on "0 hunts" with advice to remove filters the visitor didn't
  set, not even for a moment while the page loads.
- The page says plainly that the season has ended, when the next booklet is expected, and what last season's dates
  were. Last season's dates are never shown as if they were the coming year's.
- Someone can still plan: last year's seasons, harvest results and area pages are one tap away.
- A visitor who did set filters that find nothing still gets today's empty message.

## The three phases

They compare the visitor's day (`useToday`) with the first opening and last closing day of the **latest** hunt year on public
land, **specialty hunts included**, so the page never says that nothing is open while a quota hunt is:

| Phase      | When                                       | In 2026–27                                      |
| ---------- | ------------------------------------------ | ----------------------------------------------- |
| **Before** | Before the first opening                   | From the import until August 14, 2026           |
| **In**     | From the first opening to the last closing | August 14, 2026 to May 31, 2027                 |
| **Ended**  | After the last closing                     | June 1, 2027 until the 2027 booklet is imported |

Importing a new booklet makes its year the latest, so "ended" becomes "before" by itself. In the four years held, every day
between the first opening and the last closing has an ordinary hunt open.

Everything in PR 1 is for the public-land side and the latest hunt year. An older year that someone picks stays as it is today, and
so does **Statewide**, which isn't empty in July (raccoon and opossum run from July 1 to June 30).

## PR 1: the front page and the calendar (`feat/between-seasons`)

**Built** (Dec 25, 2026). How it works now: [Between seasons](../../design/screens/header-and-layout.md#between-seasons).

### The front page

| After the season (July 15)                            | New dates in (August 10)                                | After tapping Deer in July                      |
| ----------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------- |
| ![Season over, phone](mockups/front-ended-phone.webp) | ![New dates in, phone](mockups/front-before-phone.webp) | ![Deer, phone](mockups/animal-ended-phone.webp) |

![Season over, desktop](mockups/front-ended-desktop.webp)

![New dates in, desktop](mockups/front-before-desktop.webp)

- **When it shows:** outside the season, on a search with nothing set but the view, in List and in the list half of Both. It
  replaces the count, the sort, the chips and the cards. `when=any` counts as something set, so "All of last season's hunts" and
  "Clear all" lead to the list.
- **A row for each header button** (`profile.quickFilters`), with its icon and name. It is a link to that animal's hunts at any time.
  - **Ended:** the dates and "151 areas", in the buttons' order, under "When each season was" with a **Last season · 2026–27** badge.
  - **Before:** "Opens Sat, Sep 12", "in 33 days" (only under 60), and what opens that day at how many areas, under "What opens
    first". Earliest first, then most areas.
- **Buttons below:** all hunts, Calendar, Harvest results, and Map of areas where no map is beside the list. After the season also
  "Dates change every year. Don't hunt by these." with a link to DNR's regulations page.

**The rest of the page outside the season:**

- Without a choice of its own, **When** is "Any time" rather than "Open now" (as for older years), and the animal buttons search "Any
  time" rather than "Open soon". So they all show, all lead somewhere, and their pressed state follows.
- **After the season,** a list of last season's hunts has a note above it and a **Last season** badge beside each card's dates (in the
  table, beside the year in the summary line). The map says "Last season's areas, 2026–27" in its top left corner.
- **A remembered search** that says Open now, This weekend or Open soon drops that part when it is restored outside the season. When
  nothing else is left, or only "Any time", the front page shows.

### The calendar

| After the season (July 15)                                    | New dates in (August 3)                                          |
| ------------------------------------------------------------- | ---------------------------------------------------------------- |
| ![Calendar in July, phone](mockups/calendar-ended-phone.webp) | ![Calendar in August, phone](mockups/calendar-before-phone.webp) |

![Calendar in July, desktop](mockups/calendar-ended-desktop.webp)

![Calendar in August, desktop](mockups/calendar-before-desktop.webp)

- **When it shows:** All hunts, outside the season, on a week with nothing in it, with no filter set. It takes the place of "Nothing
  open this week" and of the note about hunts without dates. On **Month** the same goes under the empty grid. With a filter set, today's
  message and its "Next opening" button stay.
- **A bar for each animal** from August to May: striped once past, solid when coming, with a line for today before the season. Each
  row also gives the dates in words and is the same link as on the front page. Its accessible name says it all ("Deer 151 areas
  Sep 12 – Jan 31, last season"), so neither stripes nor colour is the only signal (design rule 7).
- **A week of last season's hunts,** reached from the month rail after the season, has the same note above it as the list.

### Wording

[Season pages](../../plans/2026-12-analytics-and-seo/README.md#part-3-season-pages-featseason-pages) use the same sentences.

| Where               | Text                                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Ended, heading      | The 2026–27 season has ended                                                                                                              |
| Ended, text         | Public-land hunting closed May 31. Georgia DNR usually releases the new booklet in August, and the 2027–28 dates will be here soon after. |
| Ended, above a list | **These are last season's hunts.** The 2027–28 dates come with Georgia DNR's new booklet, usually in August.                              |
| Before, heading     | The 2026–27 dates are in                                                                                                                  |
| Before, text        | Nothing is open on public land yet. The first hunt opens Fri, Aug 14, in 4 days: alligator, at Altamaha WMA.                              |

- The years, days, animals and places come from the data, and "tomorrow" replaces "in 1 day". Two animals are both named; with more,
  the two at most areas and "others". One area is named; with more, "at 17 areas".
- August is DNR's own statement ([its regulations page](https://georgiawildlife.com/regulations)). The month and that address go in the state
  profile (`API/src/config/profiles/georgia.ts`), not in the Web.

### How to build it

1. **The season's first and last day:** add them for the latest year (public land, specialty included) to `GET /api/hunts/filters`, which every
   page load already asks for. The phase is a pure function of them and the day, in `Web/src/search/` with its tests.
2. **The overview:** a new `GET /api/hunts/season-overview` for the latest year, kept like the filter options until the data changes. **It
   doesn't depend on the day,** so it never goes stale: the Web works out the phase and "in 33 days" from `useToday`. For each header
   button: its areas, its runs of days, and the first day's animals or weapons with their areas; and the first opening of all, with
   its animals and places. Specialty hunts are left out of the rows, as the lists they open leave them out.
   - **Areas** are public lands (`public_land_id`; a listing without one counts by its name), as on the map.
   - **Runs** join hunts whose days touch or overlap. The **bars** draw every run. The **dates in words** leave out runs held at fewer than
     5% of the button's areas. Otherwise Turkey would read "Opens Nov 18" for two short hunts at Cochrans Creek WMA, when 122 areas open
     from April 3. On the four years held, the rule changes only that row.
   - **What opens** is the weapon for one animal (left out when the booklet names none) and up to three animals for a group, most areas
     first. As built, a weapon is named only when half of the areas or more have it: few areas name one for turkey.
3. **No flash of "0 hunts":** the first search starts before the filter options arrive (`useResolvedSearch`), with "Open now". Keep that, because it is
   right for ten months of the year. But while the phase is unknown, an empty answer to a search with nothing set keeps the loading
   skeleton. `resolveWhen` then takes the phase beside `isLatestSeason`.
4. **The buttons:** `freshSearch` and `activeQuickFilter` (`Web/src/search/quickFilters.ts`) take the phase too.
5. **The server's own HTML** (`searchContent` in `API/src/http/pages/content.ts`) gets the heading and text of the phase. It is kept until the data
   changes, so the phase goes in its key, by Georgia's date (`georgiaToday`).
6. **Offline:** the overview is a public answer like the others, so it is kept for use without a signal.
7. The calendar's bars reuse the months and positions of the area page's season timeline (`Web/src/area/timeline.ts`). Load the overview's code only outside
   the season, or show that the [first-load budget](../../architecture/web-features.md) holds.

A throwaway prototype of all this, with typed-in figures, is `between-seasons/prototype.patch` in the project's files. It shows the
layout and is not code to keep.

### Tests

- Web tests with the date fixed at June 5, July 15 and August 10, on data ending May 31: the front page shows, never the empty
  message, also while the filter options are still loading.
- The same dates after a newer year is loaded: the first openings show.
- A page left open over midnight on May 31, and on the first opening day, changes phase.
- A filter the visitor set that finds nothing still shows today's message. An older year and Statewide are as before.
- A remembered "Open now" search in July opens the front page; one with Deer opens last season's deer.
- API tests of the overview on the committed 2026 seed: the figures in the pictures, and the 5% rule for Turkey.
- e2e: one spec with `page.clock.setFixedTime` in July and one in August, phone and desktop, front page and calendar, with the
  accessibility check.
- **Docs:** `docs/design/screens/header-and-layout.md`, `results.md`, `calendar.md` and `map.md` with new screenshots,
  `docs/architecture/web-features.md` and `api-search-and-ranking.md`, and the [help page](../../plans/2026-12-help-page.md)'s "When" section.

## PR 2: one card for each area (`feat/area-cards`)

![Area cards, desktop](mockups/area-cards-desktop.webp)

| Phone                                               |
| --------------------------------------------------- |
| ![Area cards, phone](mockups/area-cards-phone.webp) |

- **When:** on public land with **no animal or group picked**, whatever else is set, wherever hunts show as cards. That includes "All of last
  season's hunts" from PR 1. Picking an animal gives today's hunt cards. The wide desktop **table** (List) keeps a row for each hunt,
  and it alone keeps the note that small game fills the page.
- **The card:** the area's name, its badges (type, land changes, notices), its distance with a location, and a line for each animal
  or group with hunts there: icon, name, then the weapons for one animal ("Archery") or the animals for a group ("Squirrel, Rabbit,
  Quail +5 more"), and the days.
  - **Lines** follow the header buttons' order, then the other groups, then animals in no group, such as alligator. An animal in
    two groups goes in the first.
  - **Days** read "until Jan 10", or "until Dec 22 – Feb 28" when the hunts end on different days, as on the calendar's bars. A line
    with a hunt that isn't open on the first day searched gives its dates instead ("Sep 12 – Jan 10").
- **"15 hunts"** opens the area's hunts in place, as slim rows like those under a calendar bar, with the star and **Plan** when signed in.
  Then Area page, Directions, onX and, in Both, Show on map, as on today's cards.
- **The summary line** reads "152 areas · 1,864 hunts in 2026–2027". Pages count areas. Export and Ask AI still take every hunt.
- **Order:** each area takes the place of its first hunt in the chosen sort, as clusters do. So with a location the nearest area is first.

### How to build it

1. **`POST /api/hunts/areas/search`** takes the search's body and gives a page of areas with their lines and counts, and **no hunts**: 25 areas can
   hold over 300. The Web asks for one area's hunts when its card is opened, with the ordinary search and `public_land` set.
2. Fold by `public_land_id` in the search's order, beside `foldClusters`, on both paths: the stores' query and the shared lists (`HuntLists`) for
   searches with a location or marks. Both must give the same answer. The two Corps listings that cover several lakes have no land of
   their own, so each is its own card, without an area page.
3. `useHuntSearch` and the new query must not both run for the same page. The filter drawer's "Show 1,864 hunts" and
   the offline copy follow whichever does.
4. A location never goes in the address or a log, as for every search. An answer with a location or marks is never kept.

### Tests

- API: the fold's order, paging and counts by each sort, with and without a location and marks, on both paths; lines and days for
  hunts not yet open; listings without a land; Altamaha WMA, which the booklet lists under four names, is one card.
- Web: cards with no animal picked, hunt cards once one is, the table unchanged, opening "15 hunts" by keyboard, a mark set there.
- e2e: December 22 with and without a location, phone and desktop.
- **Docs:** `docs/design/screens/results.md` (with a screenshot, and the crowded page note), and both architecture files.
