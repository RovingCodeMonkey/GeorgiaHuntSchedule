# Plan: an "Ignored" mark and the "My marks" choice

Status: **done** (Dec 9, 2026), as `feat/ignore-hunts` (PR #92). Built on [Interested / Going marks](2026-12-hunt-marks.md),
whose "Show hunts" choice it replaces. "How the build differed" is at the end.

> Historical record, kept for why Ignored hunts hide by default and why the choice became tick boxes. The current
> rules are in [DESIGN.md](../../DESIGN.md) ("Hunt marks", rule 4), the root [CLAUDE.md](../../CLAUDE.md) ("Hunt
> marks") and [API/CLAUDE.md](../../API/CLAUDE.md) (search semantics, "Account data", "Friends"); read those, not
> this, before changing them.

## Context

Signed-in users could mark hunts **Interested** or **Going**, and the account's "Show hunts" choice (All /
Interested / Going / Both) could hide unmarked hunts. The owner asked for a way to dismiss hunts the user will never
go to:

- add **Ignore** to a hunt's Mark menu;
- add a search criterion to see Going, Interested and Ignored hunts;
- Ignored hunts show **only** when that criterion explicitly asks for them, so the user can find them again and
  un-ignore them.

## The owner's choices

1. **Control:** a set of tick boxes (Not marked, Interested, Going, Ignored), not a single choice. The default ticks
   the first three. Any combination is allowed except none.
2. **Placement:** a "My marks" section in the search filters (signed in only) and the account menu's control. Both
   edit one choice, saved on the account and never in the URL (DESIGN.md rule 4).
3. **Area page:** follows the choice, and says how many ignored hunts it hides, with a button to show them.

## Plan

### API

- `domain/marks.ts`: `HUNT_MARKS = ['interested', 'going', 'ignored']`; `MARK_VIEWS` (`none` plus the three);
  `DEFAULT_SHOW_MARKS` (all but `ignored`); `ShowMarksSchema` (1–4 distinct, `MARK_VIEWS` order). Retire
  `HUNT_FILTERS`, `MARKED_FILTERS`, `markStatuses`; keep `legacyMarked(old)` for tabs open across the release.
- An Ignored mark covers the whole hunt: days with it are a 400, and the store clears stored days.
- `user_settings.show_marks` (JSON array, null = default) replaces `hunt_filter`, filled from it by a migration
  (`all` → default, `interested` → `["interested"]`, `going` → `["going"]`, `both` → `["interested","going"]`).
  `PUT /api/me/settings` takes `{ show_marks? }`, at least one field (the saved-search plan adds `remember_search`).
- Search filter `marks` replaces `marked` on every public route that took it (list, clusters, map, names, calendar,
  quick filters, export): with `none` listed, `NOT IN` the user's hunts with a hidden status (no clause when nothing
  is hidden); without it, `IN` the listed statuses. Without a session it is a 401.
- Other readers of marks: Ignored gives no Recommended boost (on the hunt or its land); friends never see Ignored
  marks; `moveMarks` keeps going > interested > ignored; feral hog `user_marks` counts only plans. Invites need no
  change: leaving Going already withdraws them.

### Web

- The Web sends the choice in every search body **whenever signed in** (`useMarksParam`), so the default hides
  Ignored hunts everywhere. Searches are POSTs, so no HTTP cache is lost.
- Mark menu: Interested, Going, **Ignore**, Not marked; Ignored shows an eye-off badge, with no days or invites.
  Ignoring a hunt that then leaves the page shows a toast with **Undo** (previous mark and days).
- `ShowMarksControl` (tick boxes, the last one disabled) in the account menu and the filters; `MarkedChip` with the
  choice's label (× puts back the default); empty states offer **Show all hunts** and **Show ignored**.
- Mark writes re-read the marked searches when they move a hunt in or out of view (`visibilityChanged`), not only
  when the choice isn't the default.
- Area page: asks for the choice plus `ignored`, hides what the choice hides, and shows "N ignored hunts hidden".
- Harvest page: rows are filtered only while Not marked is unticked.

## How the build differed

- **Two migrations, not one:** `drizzle-kit generate` asks interactively whether a new column is a rename, which a
  non-TTY shell can't answer. `0031_show_marks` adds the column and fills it; `0032_drop_hunt_filter` drops the old
  one (a clean `ALTER TABLE … DROP COLUMN`, no table rebuild). They were written as `0030` and `0031`, and renumbered
  when main's `0030_mark_day_ranges` (PR #95) landed first.
- **Merged with day ranges and My hunts (PRs #95, #96):** an Ignored mark keeps no day rows in `hunt_mark_days`
  (`writeMark` clears them, `HuntMarkBodySchema` refuses `days` with it), friends' marks keep plan marks only, and the
  My hunts calendar (`myMarks`) never shows an Ignored mark.
- **`marks` takes one value or a list**, so a GET with a single `marks=going` parses too. `marks` wins over the
  legacy `marked` when both are sent.
- **The vocabulary is a runtime export** (`@ga-hunts/api/marks`), so the Web uses the API's lists and
  `sortShowMarks` instead of copies.
- **Button names:** the plan's `ResetShowMarksButton` kept its old name, `ShowAllHuntsButton` (it still reads "Show
  all hunts"); the area page's button reads **Show ignored** (`ShowIgnoredButton force`), as in empty states. The
  cluster button's menu offers the same four choices as a hunt's (Ignore applies to all its hunts), not a separate
  "Ignore all N"; `sharedStatus` needed no change, since it compares statuses generically.
- **Chip labels** read "Only going", "Only interested & going", "Hiding interested", "Including ignored" (the default
  plus Ignored), or a combination such as "Hiding interested & going, including ignored".
- **Tests:** the app tests' search stand-in filters by the body's `marks` against the in-memory marks
  (`marksHandlers` keeps `state.show`); the e2e test ignores a hunt, finds it again by ticking Ignored, un-ignores
  it, and checks it stays once the choice is back to the default.
