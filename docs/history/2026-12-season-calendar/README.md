# Plan: season calendar

Status: **done** (Dec 4, 2026). Merged as PR #11, on top of the shared page shell (PR #10). Rewritten from section 3
of the first pages plan ([docs/history/2026-12-area-and-harvest-pages](../2026-12-area-and-harvest-pages/README.md))
after checking it against the 2026 data.

> Historical record, kept for the reasoning behind the calendar (why events are grouped, why an aggregate endpoint).
> The current behaviour is in [DESIGN.md](../../../DESIGN.md) ("Calendar") and the root and API `CLAUDE.md` files;
> read those, not this, before changing the calendar.
>
> **How the build differed from this plan:**
>
> - The Openings / Closings choice is a **Both | Opens | Closes** switch in the calendar's toolbar on every screen
>   size, not in the desktop sidebar.
> - The undated note is text only ("N matching hunts without published dates are not on the calendar"): no list
>   filter picks out exactly the undated hunts, so it has no link.
> - The API also returns `next_open`, for the empty state's "Next opening" button.
> - A group whose booklet weapon is "Not Specified" (dove, alligator, waterfowl) is titled by its animal alone.
> - A month cell shows four groups, or three and "+N more", so a cell is never taller than four lines.
> - "Add to my calendar" (.ics) on the area page was left for later; it was built on Dec 17, 2026:
>   [docs/history/2026-12-area-ics.md](../2026-12-area-ics.md).

What opens and closes, week by week on a phone and month by month on a desktop. It answers "what's starting this
weekend, anywhere I could go?", which the search can't: the search's dates match hunts that are _open_ on a day, not
hunts that _start_ or _end_ on it.

Mockups: [`mockups/CalendarPhone.dc.html`](mockups/CalendarPhone.dc.html),
[`mockups/CalendarDesktop.dc.html`](mockups/CalendarDesktop.dc.html). They are Design Component HTML (read them for
layout, copy and colours). They show one row per hunt; this plan groups rows instead (below), so read the plan over
the mockups where they differ.

Every rule in [DESIGN.md](../../../DESIGN.md#rules-a-design-must-keep) applies: state in the URL, location-type
colours fixed, phones first, colour never the only signal, no sign-in.

## Why the first plan changed (2026 booklet, public land side)

| Fact                                                                                                                                            | Consequence                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 4,769 public land hunts; 1,288 open in November, 1,262 in December                                                                              | One search can't fetch a month: `MAX_PAGE_SIZE` is 1000 (`API/src/domain/hunt-search.ts`)             |
| 792 hunts open on Nov 21, 750 on Dec 12; 952 close on Feb 28                                                                                    | A list of single hunts per day can't be read                                                          |
| Those days are six waterfowl species at the same 121 areas; Nov 21 is only 13 animal · weapon groups, Sep 12 is 6 (Deer · Archery at 138 areas) | Grouping by animal · weapon makes every day short                                                     |
| The search window matches hunts open on any day in it                                                                                           | A month window also returns every season-long hunt; the calendar needs "starts or ends in the window" |
| The Statewide side has 121 hunts, at most 13 openings a day                                                                                     | Single hunts fit there, but the same grouping works for both sides                                    |

## Where it lives

- A fourth search view, `view=calendar`, beside List / Map / Both (`VIEWS` in `Web/src/search/schema.ts`). It uses the
  same filters and side (Public land / Statewide), so every filter link works.
- **One date param:** `on=YYYY-MM-DD` (optional, default today). Phones show the week (Sunday to Saturday) that holds
  it; desktop shows its month. A link shared from a phone opens on the same dates on a PC.
- `events=open|close` (optional; absent = both): show openings, closings, or both.
- While the calendar shows, the **When** filter is replaced by the calendar's own window. `when`, `start_date` and
  `end_date` stay in the URL untouched, so switching back to List restores them. "Clear all" keeps `view` and `on`.

## Layout

- **Phone:** week header with ‹ › buttons (44px targets) and "This week", active chips, then one section per day that
  has events. A row is an **OPENS** (green) or **CLOSES** (orange) tag, then "Deer · Archery", then the area count
  ("at 138 areas"). With five areas or fewer it names them ("Allatoona WMA, Pine Log WMA"). Tapping a row opens the
  List view filtered to that day, animal and weapon (`when=dates`, `start_date` = `end_date` = the day).
- **Desktop:** the sidebar filters, with **When** swapped for "Show on the calendar" (Openings, Closings), then a month
  grid with ‹ › and Today, and a legend. Each cell lists its groups, up to four, then "+N more", which opens the phone
  style day list in a popover. Today's cell is outlined in the accent.
- Tags carry text (OPENS / CLOSES), so colour isn't the only signal.
- **Undated hunts** are left out, with a note: "N hunts without published dates", linking to them in the List view.
- **Empty:** "Nothing opens or closes this week (month)", with ‹ › to move on, and "Next opening: Sat Sep 12" when one
  exists later in the hunt year.
- Statewide side: same rows. With five areas or fewer it names them ("Zone Cyan", "Northern Zone (Bear)").

## Data: a new aggregate endpoint

`POST /api/hunts/calendar/search`, with the `HuntSearchSchema` body (filters, `scope`, `season`) plus `from` and
`to` (dates). The request's own `when` / `start_date` / `end_date` are ignored. It returns:

```ts
{
  events: {
    date: string;                 // YYYY-MM-DD
    kind: 'open' | 'close';
    animal: string;
    weapon_type: string;
    areas: number;                // distinct location names
    hunts: number;
    names: string[] | null;       // the location names when areas <= 5, else null
  }[];
  undated: number;                // matching hunts without dates
}
```

- SQL `GROUP BY` on `start_date` (opens) and `end_date` (closes) within `[from, to]`, after the normal search filters.
  Write it in `API/src/infra/db/sqlite/hunt-query.ts`, beside `countByLocationName`, and expose it through
  `HuntStore` and a `services/` function. Follow the `POST /api/hunts/names/search` route (`API/src/http/routes/hunts.ts`):
  chained, `zValidator('json', …, rejectInvalid)`, DTO exported through `http/rpc.ts`. A POST, so no ETag.
- Window limit: `to - from` ≤ 42 days (a month grid). Larger windows are a 400.
- The Web query `useCalendarEvents(request, window)` lives in `Web/src/api/queries.ts`, keyed `['calendar', …]`, with
  `placeholderData: keepPreviousData` like the search, so ‹ › doesn't flash.

## Web helpers (pure, unit-tested, `Web/src/calendar/`)

- `window.ts`: `weekOf(on)`, `monthGridOf(on)` (6 × 7 days, Sunday first), `step(on, ±1, 'week' | 'month')`,
  `parseOn` (invalid → today). Fixed "today" in tests; across month and year ends (Dec → Jan, the hunt year's change
  in August).
- `events.ts`: group the API events by day, order (opens before closes, then by area count), split into the four
  shown and "+N more", and build the List link for a row.
- `schema.ts` additions: `view: 'calendar'`, `on`, `events`, all with `.catch(undefined)`.

## Tests

- **API:** grouping and counts, `names` only at five areas or fewer, the window limit, filters and `scope` applied,
  undated count.
- **Web unit:** the helpers above.
- **Component:** the week list (sections, tags, row link), the month grid ("+N more"), empty and undated notes.
- **e2e** with `page.clock.setFixedTime` (Sep 10, 2026): open the calendar, see "Deer · Archery" opening on Sat Sep 12
  at 138 areas (the seeded number), step a week and a month, follow a row into the filtered List.
- Screenshots `calendar-phone.png`, `calendar-desktop.png` for DESIGN.md.

## Left out, and why

- **"Every open day as bars"** (the first plan's `cal=span`). About 4,700 bars can't be read. The area page's timeline
  (`Web/src/area/timeline.ts`) already shows each area's seasons as bars.
- **`.ics` export from the calendar.** A file of "Duck opens at 121 areas" isn't useful in a phone calendar. Put
  "Add to my calendar" on the **area page** instead, as its own small PR (`feat/area-ics`): one all-day event per
  hunt opening at that area, the booklet page in the description, built in the browser.

## Docs to update in the PR

- `DESIGN.md`: the Calendar view in "Screens and layouts", the URL params, the screenshots; remove it from "Next up".
- Root `CLAUDE.md`: the view, `on` / `events`, `src/calendar/`, the query.
- `API/CLAUDE.md`: the endpoint.
- Move this plan to `docs/history/` and update [`docs/plans/README.md`](../../plans/README.md).
