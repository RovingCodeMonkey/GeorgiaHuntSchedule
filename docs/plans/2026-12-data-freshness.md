# Plan: staff changes reach open pages and the offline copy

<!-- plan
index: Staff changes reach open pages and the offline copy
status: Todo
next: Build as `fix/data-freshness` (no migration)
mockups: no
-->

Status: **Todo** (Dec 18, 2026). Found by the [architecture review](../history/2026-12-architecture-review.md),
priority **medium**: a hunter can plan from a staff error that was fixed days ago.

## The problem

Once production runs, staff change data without a new build: they fix a land, apply a data load (outlines, rut, CWD
counties, harvest), or import a booklet. The Web never notices, for two reasons:

- **Some data is cached for good.** Reference queries in `Web/src/api/queries.ts` use `staleTime: Infinity`: public
  land, land outlines, booklet excerpts, zone maps, rut, county notices, county harvest and harvest stats. An open tab
  never asks again, so a page left open in a hunting camp shows the old data until it is reloaded.
- **The offline copy keeps it for a week.** The persisted cache (`Web/src/app/queryPersist.ts`) lasts
  `PERSIST_MAX_AGE` (7 days) and resets only when the build changes (`PERSIST_BUSTER = VITE_BUILD_ID`). A staff fix
  doesn't change the build, so the installed app keeps the old answer until the week runs out.

Hunt searches use the 10-minute default, so they catch up. The ones that don't are exactly the ones staff correct.

## What to change

1. **A data version on every API answer.**
   - Staff writes already add a row to `audit_log` in the same transaction (the rule in
     `docs/architecture/api-auth-and-social.md`). That makes the newest audit row of a data entity a version number.
     Exclude account events (`user.*` sign-ins) so a sign-in doesn't bump it.
   - First check that every path that changes public data writes an audit row: data-load applies, booklet imports,
     page pictures, hog rule rebuilds and start-up seeding. Add the missing ones. Seeding can be left out, because it
     only runs with a new build.
   - Add `stores.audit.dataVersion()`, which returns `max(id)` over data entities. Cache it in memory, and clear the
     cache whenever the process itself writes an audit row. Add the build id, so a deploy that changes seeds also
     changes it.
   - A middleware on `/api/*` sets `X-Data-Version: <build>.<n>`. It's cheap: one indexed `max()` at most every few
     seconds.
   - Writes made outside the server (a CLI against the production database, `npm run db:migrate`) are caught on the
     next cache expiry. Keep that expiry short, about 30 s.
2. **The Web acts on it.**
   - `createApiClient` (`Web/src/api/client.ts`) passes a `fetch` that reads the header.
   - When the header differs from the last one seen (kept in memory, plus a small `localStorage` key for the offline
     copy):
     - invalidate the reference queries, which refetch the ones on screen;
     - drop the persisted copy of the rest (`persister.removeClient()`, then let it persist again).
   - On first load from the persisted copy, the first API answer settles it, so an offline launch keeps working with
     the old data. The `OfflineBanner` already says the data may be old.
3. **Keep `staleTime: Infinity` otherwise.** The version check replaces time-based refetching, so data that didn't
   change is never fetched again.

## Compatibility

- The header is additive; old clients ignore it.
- The audit log is append-only, so the version only grows.
- Changes to personal data (marks, friends, invites) are never audited and don't move the version, which is what we
  want: they have their own queries and invalidation.

## Tests

- **API:**
  - A staff land edit raises `X-Data-Version`.
  - A sign-in doesn't.
  - A CLI write is seen after the cache expiry.
- **Web (MSW):**
  - A response with a new version refetches an open `public-land` query and leaves `marks` alone.
  - The persisted copy is dropped on a new version.
- **e2e:** staff edit a land's name in the admin API context, then the public area page open in another context shows
  the new name after its next request.
- **Docs:** `docs/architecture/web-features.md` (offline mode), `docs/architecture/api-search-and-ranking.md`
  (response headers), and CLAUDE.md "Offline field mode" bullet.
