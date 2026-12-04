# Plan: Interested / Going marks and a "Show hunts" toggle

Status: **done** (Dec 4, 2026), as PR #20 (`feat/hunt-marks`). Builds on stable hunt ids (PR #17): marks are keyed
by hunt id, so they survive booklet re-imports.

> Historical record, kept for why marks and the "Show hunts" choice work as they do. The current rules are in
> [DESIGN.md](../../DESIGN.md) ("Hunt marks"), the root [CLAUDE.md](../../CLAUDE.md) ("Hunt marks") and
> [API/CLAUDE.md](../../API/CLAUDE.md) ("Account data"); read those, not this, before changing them.
>
> **How the build differed from this plan:**
>
> - `marked` went on the public search schemas only (`PublicSearchFields`), not on `SearchFields`, so the admin
>   search never sees it. The session is read only when `marked` is sent, and such responses are
>   `Cache-Control: private, no-store`.
> - `setMark` re-reads only the searches sent with `marked` (any query key holding a body with `marked`), not every
>   `['hunts']`, `['locations']` and `['names']` query.
> - The harvest page filters with `harvestRowFilter` (`src/marks/marks.ts`) after `filterRows`, rather than inside it.
> - The area page's Harvest tab isn't filtered: it is one land's figures already.
> - The mark button's accessible name also names the place ("Mark Allatoona WMA, Deer · Archery, Sep 12 – Oct 16"),
>   because a list mixes areas.
> - The "Show hunts" chip's × stays keyboard- and screen-reader-reachable (Mantine hides pill remove buttons), and
>   "Clear all" leaves the choice alone.

Signed-in users flag hunts as **Interested** or **Going** and filter every page by them.

The owner's choices:

- **Marks:** one or the other; Going replaces Interested.
- **Toggle:** All | Interested | Going | Both. It _hides_ unmarked hunts.
- **Saved on the account,** so it follows the user across pages and devices.
- **Who:** any signed-in user. No sign-in entry is added (DESIGN.md rule 8 is unchanged).

## API

1. **Tables** (migration `0009_hunt_marks`):
   - `hunt_marks`: `user_id` (FK `user.id`, cascade), `hunt_id` (FK `hunts.id`, cascade), `status`
     (`interested` | `going`), `updated_at`; primary key (`user_id`, `hunt_id`), index on `hunt_id`.
   - `user_settings`: `user_id` (primary key, FK cascade), `hunt_filter` (`all` | `interested` | `going` | `both`,
     default `all`).
   - Marks are personal data and high volume, so they are **not audited**.
2. **Domain:** `HUNT_MARKS`, `HUNT_FILTERS`, and a new port `HuntMarkStore` in `Stores`:
   - `list(userId)`: hunt id, status, season, public land, location name, animal and weapon;
   - `set` (unknown hunt: `NotFoundError`; at most 5,000 marks a user), `clear`, `getFilter`, `setFilter`.
   - SQLite implementation in `infra/db/sqlite/hunt-mark-store.ts`.
3. **`absorbHunts` (in `hunt-store.ts`) moves `hunt_marks`** to the kept hunt. When a user marked both hunts, one
   mark stays, `going` winning. A staff delete cascades (the mark goes with the hunt).
4. **Search filter:**
   - `SearchFields` gets `marked` (`interested` | `going` | `both`; absent = all), passed on as
     `HuntSearchInput.marked`. `AdminHuntSearchSchema` omits it.
   - `HuntFilter.markedBy { userId, statuses }`, applied in `conditions()` as a subquery, like `counties`.
   - The user id always comes from the session, never the body. A new `optionalSessionUser(c)` in
     `middleware/auth.ts` serves the search, locations, names, calendar and export routes. `marked` without a session
     is a 401.
5. **Account routes** in a new `routes/me.ts`, mounted beside `/api/me`: `requireSession` (404 with auth off, 401
   signed out), a per-user write limit of 120 a minute, JSON bodies only.
   - `GET /api/me/marks` (`no-store`), `PUT /api/me/marks/:huntId` with `{ status }`, `DELETE /api/me/marks/:huntId`,
     `PUT /api/me/settings` with `{ hunt_filter }`.
   - `MeUser` gains `hunt_filter`. DTOs are exported from `rpc.ts`.
   - Search responses stay user-agnostic: the Web merges marks from `/api/me/marks`.

## Web

1. **`src/marks/`:** `useMyMarks()` (key `['marks']`, only when signed in); `useHuntFilter()` (from
   `me.user.hunt_filter`, else `all`); `setMark` / `setHuntFilter` with optimistic updates, rollback and a toast
   (with the filter on, they also invalidate `['hunts']`, `['locations']`, `['names']`); `markedParam(filter)`.
2. **Every request respects the toggle:** `marked` goes into `RequestContext` and `toApiBody` (list, map, zone counts,
   calendar, export); the area page's `areaHuntsBody` takes it; the harvest page's `filterRows` keeps the places and
   animals of the user's marked hunts.
3. **Toggle:** a "Show hunts" `SegmentedControl` in a new section of `AccountMenu`, so it is on every page. While it
   isn't All: a dot on the avatar, a removable chip in `ActiveChips` and `HarvestChips`, and a note on the area page.
4. **`MarkButton`:** a menu (Interested, Going, Not marked) plus a text badge, in `HuntCard`, a narrow `HuntsTable`
   column and the area page's `SeasonRow`, only when signed in. Accessible name: "Mark Deer · Archery, Sep 12 – Oct 16".
5. **Empty states** while filtered offer "Show all hunts".
6. **Switching accounts:** `useMarksOwner()` in the root clears `['marks']` and every query whose body has `marked`
   when the user changes; `AccountMenu`'s sign-out uses it. `refreshAfterWrite` adds `'marks'`.

## Tests

- **API:** the store (set, clear, cap, cascades, absorb with `going` winning); the routes (404 with auth off, 401,
  round trips, `marked` on every search endpoint, no leak between users, `marked` without a session is a 401).
- **Web:** the helpers, `MarkButton` and the toggle, the search page signed in and out, harvest filtering.
- **e2e** `e2e/marks.spec.ts` on :3100: mark Going and Interested; set the toggle to Going and check the list, area
  page and calendar agree; reload and the toggle is kept; set All and everything is back.

## Docs

- **DESIGN.md:** marks and the toggle, chips, empty states, screenshots `marks-phone.png` / `marks-desktop.png`, and a
  rule 4 note (the toggle is personal and saved on the account, never in links).
- **Root CLAUDE.md:** `src/marks/`, `['marks']`, `marked` in `RequestContext`, `useMarksOwner`.
- **API/CLAUDE.md:** the `/api/me/*` routes, `marked` in the search contract, not audited.
