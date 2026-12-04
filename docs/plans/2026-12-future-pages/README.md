# Plan: area page, harvest results and season calendar

Status: **approved to design, not started** (Dec 3, 2026). Anthony picked these three of four mocked-up pages.
The fourth, saved areas on the device, is parked. Updated after PR #3 (harvest history) merged.

- **Visual mockups:** design canvas at https://claude.ai/artifact/6R2cE8wLGvFKBb9bKt4BDH (phone and desktop for each
  page, beside today's screenshots). The artboard sources are copied into [`mockups/`](mockups/). They are
  Design Component HTML, not app code: read them for layout, copy and colours. They don't run on their own.
- **Harvest numbers in the mockups are sample values**, drawn before real data was seeded. Real ones come from
  the API (below). The harvest mockups also predate harvest history on cards and in the table, so read section 2
  over the mockups where they differ.
- Every page must keep the rules in [DESIGN.md](../../../DESIGN.md#rules-a-design-must-keep): state in the URL,
  location-type colours fixed, booklet always one tap away, phones first, accessible, no sign-in, and **rule 9**:
  harvest figures are the state's check-in results, labelled as such, "—" rather than a guess.

Suggested order: **area page first** (it gives the other two somewhere to link to), then harvest results, then the
calendar. Each one is its own PR (`feat/area-page`, `feat/harvest-results`, `feat/season-calendar`).

## 0. What already exists for harvest (main, Dec 3, 2026)

Build on these; don't duplicate them.

- **Data is seeded:** `API/seed/harvest-2019.json` … `harvest-2025.json` load at start-up (`seedMissingHarvest`), so
  fresh clones, worktrees and both e2e servers have seven seasons of statistics. No ArcGIS call is needed.
- **Raw statistics:** `GET /api/harvest-stats?season=&public_land=&animal=&hunt_id=` returns one season at a time
  (`season` defaults to the latest with data; `seasons` lists all). Each row: place (`publicLandId`,
  `publicLandName`, `locationName`), animal, weapon, dates, `hunterNumber`, `harvestedMale`, `harvestedFemale`,
  `harvestedTotal`, `sourceHunt` (DNR's label) and `huntIds`.
- **History on every hunt:** search results carry `last_season`, `last_hunters`, `last_harvest`, `last_success`,
  `avg_success`, `avg_seasons`, `avg_first_season` (`HuntDto`). Cards show one line, the desktop table four sortable
  columns, the sort menu has "Best success rate", and exports add six columns.
- **Labels:** `Web/src/components/results/harvest.ts` (`percentLabel`, `historyLine`, `averageHint`,
  `lastSeasonIsOlder`). Reuse them so every page words success the same way.
- **Definitions** (`API/CLAUDE.md`, "Harvest history"): success = harvest ÷ hunters as reported; the average is
  decay-weighted (λ 0.7) with a 30-hunter prior toward the typical rate, and only counts seasons before the hunt's own.

## 1. Area page

> **Status: built** (branch `feat/area-page`; DESIGN.md "Area page" is now the reference). Harvest result rows for a
> public land now link here. Differences from the plan below:
> - **Booklet page is text, not a button:** the DNR booklet PDF isn't hosted anywhere stable to link to. The summary
>   says "Booklet pages 37–38"; DESIGN.md keeps the link as an open question.
> - **Save left out** (parked, as planned). **No distance** in the summary yet.
> - **Back** goes to the previous page in the history (the search with its params), or `/` when opened directly.
> - **"Hunts in the search"** button in the summary, besides "All N seasons" under the list.
> - **Timeline from 48em** (tablets and desktop); phones get the sections only. Sections: Open now, Coming up (six),
>   past seasons, Dates not published.
> - **Harvest trend is a table**, not a chart: season, check-ins, deer or bears, bucks · does, success, and "No
>   figures" for a season without rows. It loads only when the Harvest tab opens (one request, `season` repeated).
> - **Notes tab** lists the booklet notes (`bag_limit_notes`) once each.
> - **Map popup** gets an "Area page" button; the table's location name links here too.
> - **Fix found on the way:** the search map didn't fit cached results on first load (the fit ran before the lazy map
>   existed); it now also fits on load.

One page per public land: what's open there now, every season this year on a timeline, past harvest, and the booklet
page. DESIGN.md lists it as an open question ("A hunt detail view or page").

Mockups: `mockups/AreaPhone.dc.html`, `mockups/AreaDesktop.dc.html` (Cedar Creek WMA, real 2026–27 rows).

**Route and URL**
- `/area/$publicLandId` with `season` as a search param (defaults to the latest, like the search page).
- Reached from: a hunt card's "Details" (new "Area page" link when the hunt has a public land), the map popup (next to
  "Show these hunts"), a harvest results row, and a calendar entry.
- Back link returns to the search that led there (keep the search params; fall back to `/`).

**Layout**
- Phone: header (back, area name, ⋮), small map, type badge + counties (+ distance when a location is set),
  "Directions" and "Booklet page N" buttons, tabs **Seasons | Harvest | Notes**.
  - Seasons tab: "Open now · <today>" (cards like `HuntCard`, which already include the history line), then "Coming
    up" (next few, by start date), then "All N seasons in <year>" which opens the search filtered with
    `public_land=<id>&when=any`.
  - Harvest tab: the area's deer (and bear, if any) totals per season since 2019 as a small bar or line chart
    (hunters and harvest), then the latest season's rows as in section 2.
- Desktop: map on the left (~520px, base-map switch, attributions visible), content on the right: title row with
  Save (parked: leave out for now), Open booklet page, Directions; a **season timeline** card (Aug–May, one row per
  animal · weapon, bars per date range, a "today" line); a **harvest** card: per-season trend since 2019, and the
  latest season's rows (hunt, hunters, bucks, does, total, success).
- Timeline bars use the accent shades; "today" line in orange. Colour isn't the only signal: each bar has a tooltip
  and an accessible label with its dates, and the same rows are in the Seasons list.
- Undated hunts appear in the list with "Dates not published" and are left off the timeline with a note.

**Data**
- Hunts: `POST /api/hunts/search` with `public_land=[id]`, `when` any, large page size. No new endpoint needed.
- Area name, type, counties and map point: today only `filterOptions.publicLands` (names/ids) and
  `/api/hunts/locations` (points) exist. Add `GET /api/public-lands/:id` (name, type, counties, zones, centre point,
  and outline when `import-geometries` has loaded one) in `API/src/http/routes/public-lands.ts`, keep it chained so
  `ApiRoutes` picks it up, and export its DTO from `rpc.ts`.
- Per-hunt history: already on each hunt from the search above; no extra request.
- Area harvest: `GET /api/harvest-stats?public_land=<id>&season=` returns one season, so a 2019–2025 trend is seven
  requests. Better: let `season` repeat (the store's `HarvestStatFilter.seasonStartYears` is already a list) and
  return every requested season in one response. Keep the route chained and update `rpc.ts`.
- Areas without a public land (some parks and tracts) have statistics under `locationName` only; they have no area
  page, so leave them to section 2.
- Directions: a plain `https://www.google.com/maps/dir/?api=1&destination=lat,lon` (or `geo:` on Android) link to the
  land's point. It sends nothing about the user; the user's location stays out of the URL.

**Tests**
- Unit: timeline geometry (date → x, season start in August) as a pure helper in `src/area/`.
- Component: Seasons tab sections, undated rows, booklet link text.
- e2e: open an area from a map popup and from a card; screenshot `area-phone.png`, `area-desktop.png` for DESIGN.md.

## 2. Harvest results

> **Status: built** (branch `feat/harvest-results`; DESIGN.md "Harvest results" is now the reference). Built before
> the area page, so rows first linked to the search filtered to that area ("Hunts here this year"). Since the area
> page, public land rows link there; only places without a public land keep "Hunts here this year".
> Differences from the plan below:
> - **Compare is like-for-like:** changes count only the areas both seasons report, and the tiles say so. About one
>   area in ten joins or leaves the data each season, so raw totals would partly measure coverage.
> - **"Hunter check-ins"**, not "hunters": one person in three hunts counts three times. Success passes 100% on bonus
>   hunts (several deer per hunter); the source note says so.
> - **Search → Harvest opens hunt year − 1** (2026 hunts → 2025 results), so the first view isn't an empty season.
> - **No Map view or Export yet** (`view` param not added). Both are parked in
>   [2026-12-harvest-map-export](../2026-12-harvest-map-export/README.md).
> - **API:** `season` repeats (for the area page's trend), and rows carry `tags` and `locationType`; ETag-revalidated.
>   The Web still fetches the compared season as a second query, so each season caches on its own.
> - **Bear figures are missing for 2019 and 2020** in DNR's data: that season shows "No bear figures for 2019–2020".
> - **"Not in our booklet"** marks unlinked rows only in seasons we have a booklet for; 2019–2022 rows are unmarked.
> - Sort also offers `dates`; the Area filter covers places without a public land through `location_name`.

The search already answers "which hunts have good odds" (history columns, "Best success rate" sort). This page
answers what the search can't: **what DNR actually reported**, season by season, with the bucks/does split, bears,
whole-area and statewide totals, and the rows that match none of our hunts. It shows statistics, not hunts.

Mockups: `mockups/HarvestPhone.dc.html`, `mockups/HarvestDesktop.dc.html`. Keep their layout, but use real seeded
rows and the success wording from `harvest.ts`.

**Where it lives**
- A third option in `ScopeSwitch`: **Public land | Statewide | Harvest**.
  - Don't add `scope=harvest`: `scope` is sent to the API's hunt search, which only knows `public | statewide`.
  - Use a separate route, `/harvest`, and render the switch as links (its first two options go to `/` with the
    current filters).
- Search params (Zod, same "invalid falls back to unset" rule): `season`, `animal` (`Deer` | `Bear`, default Deer),
  `weapon[]`, `public_land[]`, `sort` (`success` default, `hunters`, `total`, `area`), `compare` (another season),
  `page`, `page_size`, `view` (`table` | `map`).

**Layout**
- Phone: summary line ("142 check-in hunts in 2025–2026"), Deer | Bear segmented control, sort select, active chips,
  then one card per statistic: area + type badge, "weapon · tags · dates", four numbers (Hunters, Bucks, Does,
  Success; bears: Hunters, Bears, Success), a success bar, and a link to the area page.
- Desktop: sidebar filters (Animal, Weapon, Area, Hunt type, Compare with), four summary tiles (totals with change
  against the compared season), chips, a sortable table (Area, Hunt, Dates, Hunters, Bucks, Does, Total, Success with
  an inline bar), Export. A row opens the area page.
- **Success** = `harvestedTotal` ÷ `hunterNumber`, as reported, through `percentLabel` ("<1%", "—" when hunters is
  0). No averaging or prior on this page: it shows the source rows (rule 9). Link to the hunt in search for its
  weighted average.
- Each row shows DNR's own label (`sourceHunt`) under ours, so a mismatch is visible.
- Statistics with no linked hunt (`huntIds` empty, and every 2019–2022 row, which predate our booklets) are shown
  normally; the "open in search" link is simply absent.
- Hunt-year picker: the header's picker lists hunt years (booklets, 2023+). On this page it lists the harvest
  `seasons` (2019+) instead, labelled "Harvest season".
- Empty season (the current one): "No harvest results for 2026–2027 yet. DNR publishes them after the season", with
  a button to the latest season that has data.

**Data and API work**
- `GET /api/harvest-stats` filters by season, public land, animal and hunt id, and returns the whole season (no
  paging, sort or weapon filter). A season is a few hundred rows: sort, filter, page and total in the Web first, and
  measure before adding paging to `HarvestStatsQuerySchema`.
- `compare`: a second request for the other season, totals only.
- Area names: `publicLandName`, falling back to `locationName`.
- Location type for the badge: not in the DTO. Add it (join through the public land), or look it up from
  `filterOptions.publicLands`; rows without a public land get no badge.
- Export (CSV/Excel) reuses `csvSafe`; add a `GET /api/harvest-stats/export` only if wanted in the first cut.

**Tests**
- Unit: summary-tile maths and compare deltas, URL schema fallbacks, label reuse from `harvest.ts`.
- msw handlers for `/api/harvest-stats` in `test/msw/`.
- e2e against the seeded data: open Harvest, switch to 2019 (unlinked rows), toggle Bear, open an area page.

## 3. Season calendar

What opens and closes, week by week (phone) or month by month (desktop). DESIGN.md lists it as an open question.

Mockups: `mockups/CalendarPhone.dc.html`, `mockups/CalendarDesktop.dc.html`.

**Where it lives**
- A fourth search view: `view=calendar` next to List / Map / Both (`VIEWS` in `Web/src/search/schema.ts`). It uses
  the same filters and side (Public land / Statewide), so every existing filter link still works.
- New params: `month=YYYY-MM` (desktop grid) and `week=YYYY-MM-DD` (phone list, the Sunday), both optional
  (default: the current month/week). `cal=open,close,span` for what to show (default open,close).
- While the calendar is showing, **When** is replaced by the month or week on screen: the request sends that window
  as `start_date`/`end_date` and ignores `when`. Switching back to List restores `when`.

**Layout**
- Phone: week header with ‹ › buttons (44px), active chips, then one section per day that has an event, each row an
  **OPENS** (green) or **CLOSES** (orange) tag + "Area · Animal · Weapon (tag)". Hunts open all week aren't repeated;
  a note says they're in the List view.
- Desktop: sidebar filters (When swapped for "Show on the calendar": Openings, Closings, Every open day as bars),
  month grid with ‹ › Today, a legend, and "Add to my calendar (.ics)". Today's cell outlined in the accent.
- A day with more events than fit shows "+N more", which opens that day in the list (`when=dates` for that day).
- Tags carry text (OPENS / CLOSES), so colour isn't the only signal.

**Data**
- One `POST /api/hunts/search` for the window, then bucket by `start_date` and `end_date` in a pure helper
  (`src/calendar/events.ts`), unit-tested across month and year boundaries and for undated hunts (left out, with a
  count and a link to them).
- Statewide side: names only (no area), e.g. "Zone Cyan · Deer · Firearms".
- `.ics` export: client-side from the same results (one all-day event per opening, with the booklet page in the
  description), or a `GET /api/hunts/export?format=ics`. Client-side first; no server change.

**Tests**
- Unit: bucketing, week/month windows, URL defaults (use a fixed "today").
- e2e with `page.clock.setFixedTime`: open the calendar, step a month, follow "+N more".

## Docs to update in each PR

- `DESIGN.md`: the screens and URL params added, the new screenshots, and remove the item from "Open questions".
- `CLAUDE.md` (root): Web architecture notes for any new route, param or helper.
- `API/CLAUDE.md`: any new endpoint or query parameter (such as a repeatable `season` on `/api/harvest-stats`).
