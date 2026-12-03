# Plan: harvest stats, area page and season calendar

Status: **approved to design, not started** (Dec 3, 2026). Anthony picked these three of four mocked-up pages.
The fourth, saved areas on the device, is parked.

- **Visual mockups:** design canvas at https://claude.ai/artifact/6R2cE8wLGvFKBb9bKt4BDH (phone and desktop for each
  page, beside today's screenshots). The artboard sources are copied into [`mockups/`](mockups/). They are
  Design Component HTML, not app code: read them for layout, copy and colours. They don't run on their own.
- **Harvest numbers in the mockups are sample values.** Real ones come from `GET /api/harvest-stats`.
- Every page must keep the rules in [DESIGN.md](../../../DESIGN.md#rules-a-design-must-keep): state in the URL,
  location-type colours fixed, booklet always one tap away, phones first, accessible, and no sign-in.

Suggested order: **area page first** (it gives the other two somewhere to link to), then harvest stats, then the
calendar. Each one is its own PR (`feat/area-page`, `feat/harvest-stats`, `feat/season-calendar`).

## 0. Before starting: harvest data locally

A fresh clone has **no harvest statistics**. `API/seed/` holds hunts and zone maps only.

- Load some with `npm run import-harvest -- --year=2025 --year=2024` in `API/`. It reads the DNR ArcGIS layer slowly
  (4 requests a minute, see `API/CLAUDE.md`, "Harvest statistics").
- Follow-up worth doing in the first harvest PR: commit `API/seed/harvest-YYYY.json` and load it at start-up like the
  zone maps, so the e2e servers and fresh clones get the same numbers without calling ArcGIS. Tests must never call it.

## 1. Area page

One page per public land: what's open there now, every season this year on a timeline, past harvest, and the booklet
page. DESIGN.md lists it as an open question ("A hunt detail view or page").

Mockups: `mockups/AreaPhone.dc.html`, `mockups/AreaDesktop.dc.html` (Cedar Creek WMA, real 2026–27 rows).

**Route and URL**
- `/area/$publicLandId` with `season` as a search param (defaults to the latest, like the search page).
- Reached from: a hunt card's "Details" (new "Area page" link when the hunt has a public land), the map popup (next to
  "Show these hunts"), a harvest-stats row, and a calendar entry.
- Back link returns to the search that led there (keep the search params; fall back to `/`).

**Layout**
- Phone: header (back, area name, ⋮), small map, type badge + counties (+ distance when a location is set),
  "Directions" and "Booklet page N" buttons, tabs **Seasons | Harvest | Notes**.
  - Seasons tab: "Open now · <today>" (cards like `HuntCard`), then "Coming up" (next few, by start date), then
    "All N seasons in <year>" which opens the search filtered with `public_land=<id>&when=any`.
- Desktop: map on the left (~520px, base-map switch, attributions visible), content on the right: title row with
  Save (parked: leave out for now), Open booklet page, Directions; a **season timeline** card (Aug–May, one row per
  animal · weapon, bars per date range, a "today" line); a **harvest** table for the last three seasons.
- Timeline bars use the accent shades; "today" line in orange. Colour isn't the only signal: each bar has a tooltip
  and an accessible label with its dates, and the same rows are in the Seasons list.
- Undated hunts appear in the list with "Dates not published" and are left off the timeline with a note.

**Data**
- Hunts: `POST /api/hunts/search` with `public_land=[id]`, `when` any, large page size. No new endpoint needed.
- Area name, type, counties and map point: today only `filterOptions.publicLands` (names/ids) and
  `/api/hunts/locations` (points) exist. Add `GET /api/public-lands/:id` (name, type, counties, zones, centre point,
  and outline when `import-geometries` has loaded one) in `API/src/http/routes/public-lands.ts`, keep it chained so
  `ApiRoutes` picks it up, and export its DTO from `rpc.ts`.
- Harvest: `GET /api/harvest-stats?public_land=<id>&season=` for each of the last three seasons with data
  (`seasons` in the response lists them).
- Directions: a plain `https://www.google.com/maps/dir/?api=1&destination=lat,lon` (or `geo:` on Android) link to the
  land's point. It sends nothing about the user; the user's location stays out of the URL.

**Tests**
- Unit: timeline geometry (date → x, season start in August) as a pure helper in `src/area/`.
- Component: Seasons tab sections, undated rows, booklet link text.
- e2e: open an area from a map popup and from a card; screenshot `area-phone.png`, `area-desktop.png` for DESIGN.md.

## 2. Harvest stats

Check-in results (hunters, bucks, does, total deer; hunters and bears) per public-land hunt, from DNR's WMA Hunt
Summaries. The API exists (`API/src/http/routes/harvest-stats.ts`); the Web shows none of it yet.

Mockups: `mockups/HarvestPhone.dc.html`, `mockups/HarvestDesktop.dc.html`.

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
- **Success rate** = harvested total ÷ hunters, shown as a whole percent; "—" when hunters is 0 or null.
- Statistics with no linked hunt (`huntIds` empty) are listed at the end with the source label, not hidden.
- Empty season: "No harvest results for 2026–2027 yet. DNR publishes them after the season", with a button to the
  latest season that has data.

**Data and API work**
- `GET /api/harvest-stats` today filters by season, public land, animal and hunt id, and returns everything (no
  paging, no sort, no weapon filter). Either sort, filter and total in the Web (fine at a few hundred rows per season)
  or add `weapon`, `sort`, `page` to `HarvestStatsQuerySchema`. Start client-side; measure the response size first.
- Area names: `publicLandName` is in the DTO; fall back to `locationName`.
- Location type for the badge: not in the DTO. Add it (join through the public land), or look it up from
  `filterOptions.publicLands`.
- Export (CSV/Excel) reuses `csvSafe`; add a `GET /api/harvest-stats/export` only if wanted in the first cut.

**Tests**
- Unit: success-rate and summary-tile maths, URL schema fallbacks.
- msw handlers for `/api/harvest-stats` in `test/msw/`.
- e2e against the seeded harvest data (needs step 0's seed file): switch to Harvest, toggle Bear, open an area.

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
- `API/CLAUDE.md`: any new endpoint, and the harvest seed file if added.
