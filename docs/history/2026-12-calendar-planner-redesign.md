# Plan: Redesign calendar, hunt marking, and friend planning

Status: **Done** (Dec 17, 2026), as PR #122 (`feat/plan-hunt-sheet`), PR #123 (`feat/calendar-month-api`) and
PR #125 (`feat/calendar-planner-v2`) (no database migration).

> Historical record, kept for why the calendar works the way it does: two modes with their own zoom, a month rail
> instead of a season Gantt, a drawer instead of area lists, and friends in memory only. The current rules are in
> [DESIGN.md](../../DESIGN.md) ("Season calendar"), [docs/architecture/web-features.md](../architecture/web-features.md)
> ("Season calendar") and [docs/architecture/api-search-and-ranking.md](../architecture/api-search-and-ranking.md);
> read those, not this, before changing them.

## How the build differed

- **Export `.ics` was not built here.** The plan reused `Web/src/area/ics.ts` from
  [the area `.ics` plan](2026-12-area-ics.md), which wasn't built yet (it was next, in `Web/src/calendar/ics.ts`). That plan now also covers My season's
  "Export .ics" button, so the RFC 5545 builder is written once.
- **My hunts keeps its stacked weeks of bars for Month.** The plan spoke of month "cells/bars"; bars show a hunt's
  days and its friends better than cells, so My hunts' month is its weeks stacked (as before), each day in the header a
  button opening that day's plans. All hunts' month is the grid of day cells.
- **A friend's trip and the user's own plans never fetch a hunt.** The plan sheet takes a `MarkableHunt` (the fields
  marking needs), rebuilt from a mark or a friend's mark, so "Join", "Fix" and "Pick days & go" open at once.
- **The drawer's quiet day lists each kind's hunts at once** (one search per animal and weapon, at every area of the
  bar), rather than one search for the whole day, so "Opens only" keeps only the hunts that open.
- **Folding waits for big game.** A busy week (over 18 bars, several animals) folds every section but the profile's
  first animal group (big game); until the filter options say which that is, nothing folds.
- **The mode switch clears `period`**, so All hunts always opens on a week and My hunts on a month; a link with
  `period` keeps it.
- **Not built:** e2e for joining a friend's trip and fixing an overlap (component tests cover both; the friends e2e is
  already the slowest test, see [its plan](../plans/2026-12-friends-e2e-timeout.md)).

## Problem & Goals

Today's calendar and hunt-marking workflow splits inspection, planning, and season coordination across multiple clicks and page jumps:

- **No in-place inspection or marking:** Clicking an **All hunts** span bar leaves the calendar for the List view (`SpanBar.tsx`), and clicking a **My hunts** bar leaves for the Area page (`MyHuntBar.tsx`).
- **2-step mark + day selection:** Marking a hunt `Going` and choosing dates or inviting friends requires opening `MarkButton` twice (`Mark` → `Going` → reopen → `Set my days…` / `Invite friends…`).
- **Slow navigation across the season:** Advancing from August/September to November rut weeks requires 10+ consecutive `›` clicks (`CalendarPane.tsx`), with no month jump rail or overview of which months hold open seasons or booked hunts.
- **Disconnected modes and no friend visibility on the calendar:** **All hunts** and **My hunts** live in isolated modes with no inline highlight of your own marks on available span bars, and friend marks (`GET /api/me/friends/marks`) are not surfaced on either calendar mode.
- **Unfiltered density:** An unfiltered November week (out of 4,890 statewide hunts) emits 54 span bars, and each `SpanBar` prints up to `AREA_LINES = 5` area links underneath (`SpanBar.tsx`), pushing key bars far below the fold.

### Design Direction

Keep the calendar anchored to two clear purposes:

1. **`All hunts`:** See what hunts are open during the selected **Week** or **Month** window, with your marked hunts and friends highlighted inline.
2. **`My hunts`:** View the hunts you chose (`Going`) or shortlisted (`Interested`) to attend this season alongside friends.

Explicit non-goal: **No Season / 10-month Gantt timeline view** is added. Instead, fast seasonal navigation comes from an **`Aug`–`May` Month Jump Rail** above clean **`Week`** and **`Month`** zooms.

---

## 1. Mode, Zoom, URL Schema & Privacy

Files: `Web/src/search/schema.ts`, `Web/src/pages/SearchPage.tsx`, `Web/src/state/`

- **Primary Mode Switch (signed-in only; hidden signed-out per `DESIGN.md` rule 8):**
  - **`All hunts` (`cal` absent):** Defaults to **`Week`** zoom so span-bar duration comparisons stay primary; **`Month`** is one click away.
  - **`My hunts` (`cal=mine`):** Defaults to **`Month`** zoom so full-month personal and friend plans are immediately visible; **`Week`** is one click away.
- **Backward-compatible URL parameters (`Web/src/search/schema.ts`):**
  - Keep existing keys (`view=calendar`, `cal=mine`, `period=week|month`, `mine=going|interested`, `on=YYYY-MM-DD`, `events=open|close`).
  - Extend `period` to apply in both `All hunts` and `My hunts`, using the mode-dependent default (`week` for `All hunts`, `month` for `My hunts`) whenever `period` is omitted from the URL.
- **Friends overlay filter (`'all' | 'off' | friendUserId`):**
  - Works consistently in both `All hunts` and `My hunts` for signed-in users (`useFriendMarks`, `useFriends`).
  - Stored strictly in client UI state (`Web/src/state/`), never written into shareable URL search parameters (`DESIGN.md` rule 1; friend names/relationships remain personal data per `API/src/domain/friends.ts`).
- **Filter integration (`Web/src/pages/SearchPage.tsx`):**
  - Preserve full `FilteredPageShell` (`FilterPanel` + `QuickFilters`) in `All hunts`.
  - Preserve `filters={myHunts ? null : panel}` in `My hunts`, aligned with [`docs/history/2026-12-hide-filters.md`](2026-12-hide-filters.md) so forgotten search filters never hide planned hunts.

---

## 2. API Additions (Backward-Compatible, Zero Migration)

Files: `API/src/domain/hunt-search.ts`, `API/src/domain/calendar.ts`, `API/src/infra/db/sqlite/hunt-query.ts`, `API/src/http/routes/hunts.ts`, `API/src/domain/stores.ts`, `API/src/infra/db/sqlite/friend-store.ts`, `API/src/http/routes/friends.ts`, `Web/src/api/queries.ts`

No schema or SQLite migration is required. All additions reuse existing `hunts`, `animals`, `weapon_types`, `friendships`, `user_settings`, `hunt_marks`, and `hunt_mark_days` tables.

### 2.1 Enrich `GET /api/me/friends/marks?season=`

- `friendMarks()` (`API/src/infra/db/sqlite/friend-store.ts`) already inner-joins `hunts`. Also join `animals` and `weaponTypes` to return hunt metadata fields on `FriendMarkDto` matching `HuntMarkDto` (`API/src/http/routes/me.ts`):
  - `public_land_id`, `location_type`, `location_name`, `animal`, `icon`, `weapon_type`, `start_date`, `end_date`.
- Keep all existing privacy invariants: enforce accepted friendship, `share_marks = true`, `Cache-Control: no-store`, and exclude `ignored` marks.
- Enables rendering friends' unbooked trips directly inside `My hunts` (`Month` and `Week`) and computing inline friend highlights in `All hunts` on the client without extra round trips.

### 2.2 Add `POST /api/hunts/calendar/month/search`

- **Request:** `CalendarMonthSearchSchema` in `API/src/domain/hunt-search.ts` extending `PublicSearchFields` with `{ from, to }`, validated to **`<= 42` days** (at most one 6-week calendar month grid).
- **Response:** Compact aggregate `{ days: [{ date, open, opens, closes }], undated, next_open }` (~1.5 KB JSON even for all 4,890 statewide hunts), computed in `API/src/infra/db/sqlite/hunt-query.ts` using the same `conditions()` filter logic as `calendarSpanRows`.
- **Keep `POST /api/hunts/calendar/search` capped at `MAX_CALENDAR_DAYS = 7`:** Reuse it as-is for Week span bars and single-day `[day, day]` grouped category summaries in the Month Day Drawer.

### 2.3 Add `POST /api/hunts/calendar/months/search`

- **Request:** `PublicSearchFields` scoped to the requested hunt year (dates cleared, matching `toCalendarBody`).
- **Response:** `{ months: [{ month: 'YYYY-MM', open, opens }] }` covering the active season's months (`Aug`–`May`) so the Month Jump Rail reflects active distance, animal, quota, and mark filters in real time.

### 2.4 Client React Query Hooks & Offline Hygiene

- Add `useCalendarMonth` and `useCalendarMonths` in `Web/src/api/queries.ts` keyed under `['hunts', 'calendar-month', body]` and `['hunts', 'calendar-months', body]`.
- Honor viewer-scope and offline persistence rules from [`docs/history/2026-12-web-p1-regressions.md`](2026-12-web-p1-regressions.md): persist anonymous calendar metadata via `shouldDehydratePublicQuery`, exclude any request carrying `marks`, and handle `fetchStatus === 'paused'` cleanly with `OfflineUnavailableState`.

---

## 3. Unified 1-Tap Shortlist & Single-Step Plan Sheet

Files: `Web/src/components/marks/MarkButton.tsx`, `Web/src/components/marks/ClusterMarkButton.tsx`, `Web/src/components/marks/PlanHuntModal.tsx` (replacing/wrapping `MarkDaysModal.tsx`), `Web/src/calendar/conflicts.ts`

Apply one consistent inline marking control everywhere hunts appear (`HuntCard.tsx`, `ClusterCard.tsx`, `HuntsTable.tsx`, `AreaSeasons.tsx`, and the new Calendar Drawer):

- **Split Control:**
  - **`[★]` button (1-tap Shortlist toggle):** Optimistically toggles `interested` via existing `useSetMark` (`Web/src/marks/useMarks.ts`) without opening a menu.
  - **`[Plan]` / `[✓ Going · Nd]` button (single-step sheet):** Lazily opens `PlanHuntModal` (centered modal on desktop, bottom sheet on `<= 48em` phones with `>= 44px` touch targets).
- **Single-Step `PlanHuntModal`:**
  - **Status segmented control:** `✓ Going` | `★ Interested` | `✕ Ignore` | `Clear`.
  - **Day presets + bounded `DaysPicker`:** `Whole hunt`, `Opening weekend`, `Next weekend`, `All weekends`, `First 5 days`, `Clear` — plus pre-selecting a friend's chosen dates when opened via **Join** on a friend's trip.
  - **Live conflict detection (`Web/src/calendar/conflicts.ts`):** Pure helper over `useMyMarks()` computing day-level overlaps across `Going` marks. `DaysPicker` renders subtle amber markers on days already booked `Going` elsewhere, and the sheet displays a live overlap banner (_"Overlaps Nov 7 with Allatoona WMA · Deer · Firearms"_) before saving.
  - **Inline Friend Invites:** Reuse existing `useFriends`, `useFriendMarks`, and `useSendInvites` inside the sheet when `Going`, allowing mark status, hunt days, and invites to save in one flow.
  - Keep `showIgnoredToast` instant `Undo` support (`Web/src/marks/ignoredToast.tsx`) when setting `Ignore`.

---

## 4. Redesigned Calendar Views & High-Volume Handling (50+ Hunts/Day)

Files: `Web/src/components/calendar/CalendarPane.tsx`, `MyHuntsPane.tsx`, `WeekGrid.tsx`, `SpanBar.tsx`, `MyHuntBar.tsx`, `MonthGrid.tsx`, `MonthJumpRail.tsx`, `CalendarDayDrawer.tsx`, `MySeasonPanel.tsx`, `Web/src/calendar/highlights.ts`, `Web/src/calendar/conflicts.ts`, `Web/src/calendar/ics.ts`

### 4.1 `MonthJumpRail` (`Aug`–`May`)

- Single-row scrollable pill rail (`Aug`–`May`) for the active hunt year.
- Clicking any month updates `on` to that month (in `Month` zoom, opens that month; in `Week` zoom, jumps to the first marked or opening week inside that month).
- Dynamically displays active open dots (`All hunts`), `N✓` Going badges, `★` Shortlist marks, and `👥` friend trip indicators without extra API calls.

### 4.2 `All hunts` — Week View (Default)

- **Sticky Mon–Sun header + pinned `My hunts & Friends this week` strip** (when signed in): shows booked days, any `⚠ Overlap`, and visible friend trips at the top of the week without leaving `All hunts`.
- **Inline Highlights (`Web/src/calendar/highlights.ts`):** Pure client-side matcher combining `CalendarSpanDto` + `useMyMarks()` + `useFriendMarks()`. Any span bar containing one of your marked hunts or visible friends' hunts receives a distinct highlight ring plus compact inline `✓` / `★` / `👥` pills inside the bar.
- **Collapsible Species Accordions for 50+ hunts/day:**
  - When unfiltered/dense (e.g., `spans.length > 18` across multiple animal groups), Big Game sections (`Deer`, `Bear`, `Turkey`) start expanded while high-volume background seasons (`Small Game`, `Migratory Birds`) start collapsed into single summary headers (`Small Game · N spans / areas ▸`), preventing 54-bar scroll walls.
  - Remove the stacked `AREA_LINES = 5` area links beneath every bar in `SpanBar.tsx`; clicking a bar opens its WMAs cleanly in the In-Place Drawer.

### 4.3 `All hunts` — Month View

- **Disciplined day cells:** Never list individual available WMAs inside cells. Top area holds highlighted `✓ Going`, `★ Shortlist`, `⚠ Overlap`, and `👥 Friends` pills; bottom footer surfaces **changes first** (`N opens`, `N closes`) with muted active counts, and switching `Events: Opens` leaves steady days blank.
- **Calm inline narrowing prompt:** When matching open hunts are dense (`> 30` across the window), render a single compact helper bar offering quick narrowing (`Within 50 mi` / set location, `Deer`, `Opens only`, `Switch to My hunts`).

### 4.4 `My hunts` — Month (Default) & Week Views

- Zero available-hunt counts or statewide clutter.
- **`Show: Both | Going only | Shortlist`** + **`👥 Friends: All | <Friend> | Off`** controls.
- **`Month` and `Week` cells/bars** display:
  - Your `✓ Going` hunts with companion suffixes (`w/ Ann`) when invited or when friends share the same hunt.
  - Your `★ Shortlist` hunts (dashed styling, if `Shortlist` is included).
  - `⚠ Overlap` indicators on conflicting dates.
  - Visible friends' unbooked `Going` trips (`👥 Cy: Piedmont NWR`) styled distinctly so clicking opens `PlanHuntModal` pre-populated with the friend's dates to join in one step.
- **Right Side Panel (`MySeasonPanel.tsx` on desktop; `My Season` sub-tab on phone):**
  - Season summary counts (`booked`, `days`, `with friends`, `shortlisted`).
  - Live **Schedule Conflict** alert card with one-click `Fix` opening `PlanHuntModal` for the conflicting hunt.
  - **Chosen Hunts (`Going`)**, **Shortlist (`Interested`)** with quick **`Pick days & go →`**, **Friends' Trips You Can Join**, and **`Export .ics`** (sharing the pure client-side RFC 5545 generator specified in [`2026-12-area-ics.md`](2026-12-area-ics.md)).

### 4.5 Two-Level In-Place Drawer (`CalendarDayDrawer.tsx`)

- **Navigation:** Desktop right side panel switches cleanly between `My Season & Friends` and `Day / Bar Hunts`; Mobile uses compact sub-tabs (`Calendar` | `My Season` | `Hunts Drawer`) plus Selected Day Agenda below the Month grid.
- **Personal hunts pinned first:** Active `Going`, `Interested`, and visible friend trips on the selected day/bar always appear at the top.
- **`> 15` Threshold in `All hunts`:**
  - When **`> 15` hunts** match a clicked day, render **Grouped Summary Mode** (fetched via `POST /api/hunts/calendar/search` for `[day, day]`), sorted Big Game first with hunt/area counts (e.g., `Deer · Firearms — 65 hunts ▸`). Clicking a group drills into paginated `useHuntSearch` cards (`limit: 10` + `"Load 10 more"`) with a client filter/search box, `1-tap [★] + [Plan]` controls, and `"Open all in List ↗"` (preserving `BackToCalendar`).
  - When **`<= 15` hunts** match (e.g., narrowed radius, favorites, or `Events: Opens` on a day with 8 openings), skip the summary view and render the interactive hunt cards immediately.
- **In `My hunts`:** Clicking a day shows only your and visible friends' hunts for that day, plus a 1-click `"Browse available hunts on <day> →"` link to flip to `All hunts`.

### 4.6 Design & Accessibility Invariants

- Preserve color-blind-safe weapon colors (`Web/src/calendar/weapons.ts`), always paired with icons/text (`✓`, `★`, `⚠`, `👥`) so color is never the sole signal.
- Preserve `DESIGN.md` rule 8 signed-out behavior: hide `All hunts | My hunts`, `Friends`, `My Season`, and `Export .ics` cleanly when signed out, and prompt gently if an action requires sign-in.
- Full keyboard navigation (`Enter` / `Space` on day cells, `Escape` closes `PlanHuntModal` and drawers) and `>= 44px` touch targets on phone.

---

## 5. Phased Rollout & Compatibility

1. **PR 1 (`feat/plan-hunt-sheet`):**
   - **Built (Dec 16, 2026).** Invites in the sheet go out for the sender's own days (`days: null`), only after the mark saves; picking other days per invite was dropped. `PlanHuntModal` takes `initialDays` for PR 3's **Join** on a friend's trip, which PR 3 wires up.
   - `Web/src/calendar/conflicts.ts` + unified `MarkButton` / `ClusterMarkButton` split control + lazy `PlanHuntModal` bottom sheet/modal with presets, conflict markers, and friend invites across List cards, Tables, and `AreaSeasons`.
2. **PR 2 (`feat/calendar-month-api`):**
   - **Built (Dec 16, 2026).** Day and month counts are hunts, not clusters. The rail takes exactly one `season` and always lists August to May. The views that use the hooks, and their `OfflineUnavailableState` handling, come in PR 3.
   - Enrich `GET /api/me/friends/marks` with hunt metadata (`API/src/infra/db/sqlite/friend-store.ts`, `API/src/http/routes/friends.ts`).
   - Add `POST /api/hunts/calendar/month/search` and `POST /api/hunts/calendar/months/search` (`API/src/domain/`, `API/src/infra/db/sqlite/hunt-query.ts`, `API/src/http/routes/hunts.ts`) + React Query hooks (`Web/src/api/queries.ts`).
3. **PR 3 (`feat/calendar-planner-v2`):**
   - **Built (Dec 17, 2026).** See "How the build differed" above.
   - Two-mode `CalendarPane` (`All hunts` Week-first, `My hunts` Month-first), `MonthJumpRail`, `Web/src/calendar/highlights.ts`, collapsible Week species accordions (dropping `AREA_LINES = 5` link stacks), `MonthGrid`, `CalendarDayDrawer`, `MySeasonPanel`, friends overlay filter, `.ics` calendar export integration, and omitting `weapon` in `spanSearch` (`Web/src/calendar/spans.ts`) / `myBarLink` (`Web/src/calendar/mine.ts:165`) when `weapon_type` is `Not Specified` instead of emitting `weapon=["Not Specified"]` List URLs.

### Coordination with Existing Open Plans

- **[`2026-12-area-ics.md`](2026-12-area-ics.md) (`feat/area-ics`):** PR 3's **Export `.ics`** action reuses the pure RFC 5545 builder in `Web/src/area/ics.ts` (`multi-range DayRange` events, deterministic `UID`/`SEQUENCE`, booklet notes, local Blob generation) rather than duplicating `.ics` serialization.
- **[`docs/history/2026-12-web-p1-regressions.md`](2026-12-web-p1-regressions.md) (`fix/web-p1-regressions`, PR #121):** New `useCalendarMonth` / `useCalendarMonths` hooks adopt the shipped viewer-scoped query keys and `OfflineUnavailableState` handling for uncached offline states.

---

## 6. Verification & Docs to Update

- **API unit & integration tests (`API/test/`):**
  - `calendarMonthCounts` and `calendarMonthRail` match exact `calendarSpanRows` filtering across radius, `animal_group`, `marks`, and `scope=statewide`.
  - `POST /api/hunts/calendar/month/search` rejects windows `> 42` days with `400`, returns `401` on `marks` when signed out, and sets `Cache-Control: no-store` for personal queries.
  - `GET /api/me/friends/marks` includes enriched hunt metadata, returns `401` when signed out, respects `share_marks = false`, and excludes `ignored` marks.
- **Web unit & component tests (`Web/test/`):**
  - Pure tests for `conflicts.ts` (multi-range overlaps, null-days full-hunt spans, ignoring `ignored`) and `highlights.ts` (`MyBar`/friend matching onto `CalendarSpanDto`).
  - `MarkButton` / `PlanHuntModal`: 1-tap `★` optimistic toggle, single-step preset selection, live overlap banner, friend invites, and `Ignore` Undo toast.
  - `CalendarPane`, `CalendarDayDrawer`, `MonthJumpRail`, and `MySeasonPanel`: mode defaults (`All hunts` → Week, `My hunts` → Month), `> 15` grouped vs `<= 15` direct threshold, Friends filter privacy (omitted from URL), and Rule 8 signed-out hiding.
- **Playwright E2E (`Web/e2e/`):**
  - Desktop & Phone (`390px`) tests covering `Aug`–`May` Month Jump Rail, inline highlights in `All hunts`, drilling into a `50+` hunt day in-place without leaving Calendar, 1-step `Plan` + overlap resolution, `My hunts` + joining a friend's trip, and signed-out browsing.
- **Checks & Docs:**
  - Run `npm run check` and `npm run test:e2e`.
  - When PRs merge, update `DESIGN.md`, [`docs/architecture/web-features.md`](../architecture/web-features.md), [`docs/architecture/api-auth-and-social.md`](../architecture/api-auth-and-social.md), and [`docs/architecture/api-search-and-ranking.md`](../architecture/api-search-and-ranking.md), move this plan to `docs/history/`, and run `npm run plans`.
