# Plan: caching on the server and in the browser

<!-- plan
index: Caching on the server and in the browser
status: Todo
next: Build as two PRs, `feat/server-cache` first (next free migration), then `feat/browser-cache`; both before the July launch
mockups: no
-->

Status: **Todo** (Dec 22, 2026). Asked for by the owner after a load test the same day. It replaces the plan "Staff changes
reach open pages and the offline copy" from the [architecture review](../history/2026-12-architecture-review.md): the
signal that clears the server's cache is the same one that tells browsers their copy is old, so they are built together.

What the owner asked for:

- Keep the most common searches ready, and drop the ones that are rarely used.
- Keep filters and map outlines for a long time. Clear them only when staff change data or a new version of the app goes
  out.
- Cache in the browser as well, since most of the data hardly changes.

## 1. The problem, measured

Load test of `main` (f46f444) on Dec 22, with the app held to one 2.3 GHz core. This was a cloud container, not the
Lightsail server.

| Request (server time on the CPU) | Today        | From the cache |
| -------------------------------- | ------------ | -------------- |
| Filter options                   | 24 to 32 ms  | under 1 ms     |
| Quick filter counts              | 32 ms        | 1.5 ms         |
| First page of a day's hunts      | 21 ms        | 1.7 ms         |
| Map points                       | 21 ms        | 1.1 ms         |
| Calendar week                    | 21 ms        | 0.6 ms         |
| Map outlines (2.5 MB of JSON)    | about 113 ms | 2.7 ms         |

- The server works everything out again for every visitor. The outlines' JSON is already kept in memory
  (`cachedLandOutlinesPayload`), but it is compressed again on every request.
- An extra index, a bigger SQLite page cache and `ANALYZE` made no clear difference. The gain is in running fewer queries.
- A throwaway version of sections 2 and 3 went from **51 to 129 requests a second** on one core, about 2.5 times, in one
  12-second run of each. Half of the actions in that test were "near me" searches, which are never cached (section 3).
- The planned $12 server can use about 40% of one core all day, so CPU time saved is capacity gained.

## 2. One version number for the public data

Everything below depends on knowing, cheaply and without fail, that public data changed.

**A `data_version` table with one row, holding a random token that database triggers replace on every write.**

- The migration adds the table, plus `AFTER INSERT`, `UPDATE` and `DELETE` triggers on every table the public pages read.
  Each trigger runs `UPDATE data_version SET token = lower(hex(randomblob(8)))`.
- `Stores.dataVersion()` reads the token. It took about 1 µs, so every request can read it, with no timer or expiry.
- Measured cost of the triggers: rewriting the whole harvest history and all 13,314 hunts went from about 13 ms to about
  23 ms. Normal edits won't notice.

**Why not the audit log**, as the earlier plan proposed: it is written too early, and not by everything.

- A staff hunt edit writes its audit row first. `afterHuntWrite` in `API/src/http/routes/admin/hunts.ts` then changes more
  data (`relinkHarvestStats`, `rebuildHogHunts`, `rebuildCorpsHunts`). A search in between would be
  stored under the new version with the old history, and stay until the next edit.
- Season imports, land relinking and the rebuilt hog and Corps hunts write no audit row of their own.
- Triggers also catch a CLI run against the live database, the future [import worker](2026-12-staff-background-jobs.md),
  and a second app process.

A random token rather than a counter, because restoring an older database must also count as a change. A counter could
come back to a number a browser has already seen.

**Which tables count.** Two lists in `API/src/infra/db/sqlite/data-version.ts`: public (hunts, lands, shapes, zones,
harvest, rut, notices, booklet text and so on) and not public (accounts, sessions, `rate_limit`, `limit_hits`, marks,
friends, invites, saved searches, settings, `audit_log`, `data_loads`, `source_checks`, `seed_files`, `place_aliases`).
A test fails when a table is in neither list, or a public table lacks a trigger. That matters twice:

- `rate_limit` changes on every sign-in attempt. The throwaway version listed it as public by mistake, which would have
  cleared the cache all day.
- Drizzle Kit drops a table's triggers when it rebuilds the table. `API/CLAUDE.md` already warns about this for the
  R\*Tree triggers.

## 3. On the server

The cache lives in the app's own memory (`API/src/http/response-cache.ts`). It keeps finished, compressed answers, so a
hit runs no query, builds no JSON and compresses nothing.

### Two parts

| Part         | What it holds                                                                                                                                                          | How long                                                                         | Size                                      |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------- |
| **Long**     | Filter options per hunt year and side, map outlines, zone maps, rut, county notices, county harvest, a season's harvest results                                        | Until staff change data or the app restarts. Never dropped for being unused      | About 1 MB. A fixed list of possible keys |
| **Searches** | Signed-out searches, map points, place names, calendar week, month and month rail, quick filter counts, area pages, booklet excerpts, harvest results for chosen lands | Until staff change data, the app restarts, or nobody uses the entry for 24 hours | At most `SEARCH_CACHE_MB` (32)            |

Only a hunt year the database holds may enter the long part, so nobody can fill it with made-up years. Anything else goes
through the searches part or isn't kept.

### Keeping the common searches and dropping the rest

1. **A search is stored the second time it is asked for within 24 hours.** The first time, the server only remembers a
   short fingerprint of it (at most 10,000 of them). A one-off search never takes room from a popular one.
2. **When the space is full, the search that has gone unused the longest goes first.** Popular searches are used all the
   time, so they stay.
3. **An entry nobody has used for 24 hours goes too.** Most searches start from today's date, so yesterday's clear
   themselves out.

In the test, stored searches averaged about 2.5 kB compressed, so 32 MB holds roughly 10,000 of them. Pushing something out should
be rare; the limit is there to protect the server's 2 GB.

### What counts as the same search

- The key is built from the checked and completed search (after Zod and `withProfileGroups`), not the raw request, so two
  spellings of one search share an entry.
- Lists where order doesn't matter (animals, places, counties, weapons, tags) are sorted and deduplicated. `sort` keeps
  its order.
- The key is a SHA-256 of that, because a search may be up to 64 kB long.
- **Dates:** if the calendar's planned Availability tab, or anything else, lets a search take several date ranges, the
  ranges are sorted and overlapping ones merged before the key is made. Free dates come from an account but arrive as plain
  dates, so the entry holds only public hunts and no user. An unusual set of dates is asked for once, and rule 1 keeps
  it out.

### Never stored

- **Anything with a location** (`lat` and `lon`). Every visitor's position differs, so the copies would hardly ever be used
  again, and positions stay out of anything kept.
- **Anything worked out for a signed-in person:** a search that hides their Ignored hunts, or a Recommended order raised by
  their marks. Also `/api/me`, friends, invites, `/api/admin` and `/api/auth`.
- **Exports**, which are large and rarely repeated. They have [their own plan](2026-12-export-off-main-thread.md).
- Any answer other than a `200`.

### Signed-in people can use the public copies when nothing differs

The Web always sends `marks` for a signed-in person, so today every search of theirs is personal. For most, the answer
is the same as a signed-out one. Before looking in the cache:

- With `none` among the marks shown, and no hunt of theirs carrying a hidden mark, drop `marks` from the search.
- With a Recommended sort and no Interested or Going hunts, search without a viewer.

Both need one small indexed query on `hunt_marks`. What is stored is always an answer worked out as signed out, and
the reply to a signed-in person keeps `Cache-Control: private, no-store`.

### Getting it right

- **Clearing:** every lookup compares the current token with the one the cache was filled under. A difference empties
  both parts.
- **No old answer under a new version:** read the token before the work, and store the answer only if the token is still
  the same afterwards.
- **A rush after clearing:** requests for the same key wait for the one already working on it, so ten visitors cause one
  piece of work.
- **A new app version** starts a new process, which starts empty. Nothing is written to disk.
- **Order:** the rate limits run before the cache, so a hit still counts toward them.
- **Compression:** store gzip and set `Vary: Accept-Encoding`. Unpack it for the rare client that doesn't accept gzip.
  Caddy leaves already compressed answers alone.
- **Smaller outlines for phones:** also make a Brotli copy in the background (`zlib.brotliCompress`, quality 11), and serve
  gzip until it is ready. Measured: 658 kB as gzip, **346 kB** as Brotli, 3.9 s of work once per change to the map.
  The outlines keep their own check (`mapOutlines()` returns the same object until a shape changes), so a hunt edit doesn't
  repeat that work.
- **ETag** from a hash of the stored body on every GET in the long part. `/api/hunts/filters` has none today.
- **The request log** gains `cache: hit | miss | skip`, never the key or the search. That shows the real hit rate
  after launch, and whether 32 MB is right.

### The site's own files

Compress them once, when the app is built. Today Caddy compresses them again for each new visitor. A first visit downloads
95 files and cost about 0.2 s of server CPU in the test (120 ms in the app, 73 ms in Caddy).

- A small script after `vite build` writes `.br` and `.gz` files beside each JS, CSS, HTML and SVG file in `Web/dist`.
- `serveStatic({ root, precompressed: true })` in `API/src/http/web.ts` serves them.
- First-visit download: about 875 kB as gzip, 739 kB as Brotli.

### Not a separate cache service

- **Redis** adds something to run and pay for, and helps only with several servers. Two app processes on one server can each
  keep their own copy, because the version is in the database.
- **CloudFront** can't cache the searches, which are POSTs so that places and positions stay out of addresses and logs. It
  can still go in front later for files and outlines ([AWS deployment](2026-12-aws-deployment.md), section 3.2).

## 4. In the browser

**Much of this exists already:**

- The service worker keeps the site's files.
- Public answers are kept in the page and in the browser's own database (IndexedDB) for 7 days, which is what makes the
  site work offline (`Web/src/app/queryPersist.ts`).
- A new app version already clears that copy (`PERSIST_BUSTER`, set at each build).

**Three things are wrong with it:**

1. **It asks again for things that haven't changed.** Filters and searches count as old after 10 minutes. Coming back to the
   map after an hour repeats four requests: two for filters, one for quick counts, one for map points.
2. **It never notices a staff fix.** Lands, outlines, booklet text, zone maps, rut, notices and harvest results are never
   asked for again (`staleTime: Infinity`). The saved copy keeps the old answer for up to a week.
3. **Saving it is slow on phones.** The whole copy is one record, so each new search writes the 2.5 MB of outlines again.
   With the browser slowed 4 times to stand in for a phone, each save froze the page for about 210 to 320 ms. Without the outlines it
   took 3 to 4 ms.

### What to change

1. **Every API answer carries `X-Data-Version`** (the token from section 2). `createApiClient` (`Web/src/api/client.ts`) reads
   it in a `fetch` wrapper and remembers the last one in `localStorage`.
2. **A different version marks every public answer as out of date** (`invalidateQueries`). What is on screen is fetched
   again at once, and the rest when next opened.
   - The saved copy is **not deleted**, which the earlier plan did. A hunter who loses signal right after an update should
     still have the old dates, with the offline banner, rather than nothing.
   - Marks, friends and other personal answers are left alone.
3. **Until then, public answers never expire.** Filters, signed-out searches and reference data all get
   `staleTime: Infinity`. A return visit shows its results at once and makes one small request, `/api/me`, to learn the
   version. Signed-in searches keep the 10 minutes.
4. **A page left open checks when it is looked at again:** `refetchOnWindowFocus: true` on `meQuery` only (it already
   counts as fresh for 60 s).
5. **Keep filters, outlines and reference data for 90 days instead of 7.** Searches stay at 7 days, and only the 50 used
   most recently are saved.
   - Safari [deletes a site's saved data](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/) after
     7 days of browser use without a visit, except for sites added to the Home Screen. Nothing here can change that.
6. **Save the outlines in a record of their own**, written only when they change. `createIdbPersister` splits them off and
   joins them again on load.

After a staff edit or a new version, browsers ask for the outlines again. The ETag answers "not changed" when they are
the same, so the 346 kB is downloaded again only when a shape really changed.

## 5. Order and size

1. **`feat/server-cache`** (sections 2 and 3; the next free migration). Commits: version and triggers; the cache and
   the long part; searches; the signed-in rule; compressed files.
2. **`feat/browser-cache`** (section 4; no migration). Needs the header from the first PR.

With other plans:

- [Faster first load](2026-12-web-first-load.md), step 5, adds `season: "latest"`. Turn it into the real year before making
  the key. Whichever merges second adjusts `Web/src/api/queries.ts`.
- [Trophy sorts](2026-12-trophy-sort/README.md) and other new filters need nothing here: a new field in the search becomes
  part of the key. A new **table** has to be put in one of the two lists, and the test says so.
- The [AI assistant](2026-12-ai-hunt-planning/README.md) calls the search services directly, so it doesn't use this cache.
  Add it only if its traffic turns out to matter.

**Test on the real server.** The first PR adds `scripts/load-test.mjs`: the same mix of page loads, searches, map and
calendar views as on Dec 22. Run it once against the Lightsail server before launch, with `PUBLIC_REQUESTS_PER_MINUTE`
raised for the test, and write the numbers here. Expect about twice today's capacity.

## 6. Compatibility

- Answers don't change in content, only in headers. Older open pages ignore `X-Data-Version`.
- The migration only adds a table and triggers, so the previous release keeps working on the new schema.
- A plain restart usually changes the token too, because start-up rebuilds the harvest history. Browsers then check once
  more, which costs little.
- `SEARCH_CACHE_MB=0` turns the searches part off, in case it ever has to be ruled out as a cause.

## 7. Tests

- **Version:** every table is in exactly one list, and every public table has its three triggers. A hunt edit, a data load, a
  booklet import and a write from a second connection each change the token. A sign-in, a mark, an invite and a rate-limit hit
  don't.
- **Clearing:** rename a weapon as staff, and the next filters answer has the new name. Edit a hunt while a search is
  running, and the old answer isn't stored.
- **Common and rare:** the first request isn't stored, and the second is. With a tiny limit, the longest unused goes first.
  An entry unused for 24 hours goes (fake clock).
- **Same search:** reordered animals share an entry; a different `sort` doesn't. Overlapping date ranges share one, once
  searches take several.
- **Private:** a search with a location or a hidden mark never enters the cache. Two signed-in people, one with an Ignored
  hunt, get different results. A signed-in reply is always `private, no-store`.
- **Rush:** ten identical requests at once run the search once.
- **Web (MSW):** a new version fetches the page on screen again and leaves `marks` alone. The same version makes no request
  except `/api/me` after an hour. The saved copy survives a version change while offline.
- **e2e:** staff rename a land, and the public area page open in another window shows the new name when it is looked at
  again. The offline spec still passes.
- **Docs:** `API/CLAUDE.md` (the two table lists, and that a table rebuild needs its triggers back),
  `docs/architecture/api-search-and-ranking.md` (cache and headers), `docs/architecture/web-features.md` (offline mode),
  the root `CLAUDE.md` ("Offline field mode"), `README.md` and `API/.env.example` (`SEARCH_CACHE_MB`).
