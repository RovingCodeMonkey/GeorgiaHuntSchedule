# Plan: caching on the server and in the browser

Status: **Done** (Dec 24, 2026), in three PRs: `feat/server-cache` (#192, sections 2 and 3), `feat/near-lists` (#196,
section 4) and `feat/browser-cache` (#223, section 5). What differs is in section 6. The load test on the real server has
[a plan of its own](../plans/2026-12-load-test.md).

> Historical record, kept for the reasoning. How it works now is in
> [Server cache](../architecture/api-search-and-ranking.md#server-cache) and
> [Offline Field Mode](../architecture/web-features.md#offline-field-mode--pwa).

Asked for by the owner on Dec 22 after a load test the same day. It replaces the plan "Staff changes
reach open pages and the offline copy" from the [architecture review](2026-12-architecture-review.md): the
signal that clears the server's cache is the same one that tells browsers their copy is old, so they are built together.

What the owner asked for:

- Keep the most common searches ready, and drop the ones that are rarely used.
- Keep filters and map outlines for a long time. Clear them only when staff change data or a new version of the app goes
  out.
- Cache in the browser as well, since most of the data hardly changes.
- Speed up "near me" searches too, and keep people's exact position private. The owner suggested a grid of hexagons, and
  after seeing the measurements chose shared hunt lists and a rounded location instead (section 4).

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
  12-second run of each. Half of the actions in that test were "near me" searches, which that version didn't speed up.
  Section 4 does.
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
- Triggers also catch a CLI run against the live database, the future [import worker](../plans/2026-12-staff-background-jobs.md),
  and a second app process.

A random token rather than a counter, because restoring an older database must also count as a change. A counter could
come back to a number a browser has already seen.

**Which tables count.** Two lists in `API/src/infra/db/sqlite/data-version.ts`: public (hunts, lands, shapes, zones,
harvest, rut, notices, booklet text and so on) and not public (accounts, sessions, `rate_limit`, `limit_hits`, marks,
friends, invites, saved searches, settings, `audit_log`, `data_loads`, `source_checks`, `seed_files`, `place_aliases`).
A test fails when a table is in neither list, or a public table lacks a trigger. That matters twice:

- `rate_limit` changes on every sign-in attempt. The throwaway version listed it as public by mistake, which would have
  cleared the cache all day.
- Drizzle Kit drops a table's triggers when it rebuilds the table. `.claude/rules/api-database.md` already warns about this for the
  R\*Tree triggers.

## 3. On the server

The cache lives in the app's own memory (`API/src/http/response-cache.ts`). It keeps finished, compressed answers, so a
hit runs no query, builds no JSON and compresses nothing.

### Two parts

| Part         | What it holds                                                                                                                                                                                  | How long                                                                         | Size                                                                                               |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **Long**     | Filter options per hunt year and side, map outlines, zone maps, rut, county notices, county harvest, a season's harvest results, hunt facts and cards (section 4)                              | Until staff change data or the app restarts. Never dropped for being unused      | About 1 MB, plus about 5 MB of hunt cards for each hunt year in use. A fixed list of possible keys |
| **Searches** | Signed-out searches, map points, place names, calendar week, month and month rail, quick filter counts, area pages, booklet excerpts, harvest results for chosen lands, hunt lists (section 4) | Until staff change data, the app restarts, or nobody uses the entry for 24 hours | At most `SEARCH_CACHE_MB` (32)                                                                     |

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

- **A finished answer to a search with a location** (`lat` and `lon`), or the location itself. Section 4 shares the part
  that doesn't depend on where someone is.
- **Anything worked out for a signed-in person:** a search that hides their Ignored hunts, or a Recommended order raised by
  their marks. Also `/api/me`, friends, invites, `/api/admin` and `/api/auth`.
- **Exports**, which are large and rarely repeated. They are built in a worker thread [since Dec 2026](2026-12-export-off-main-thread.md).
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
  can still go in front later for files and outlines ([AWS deployment](../plans/2026-12-aws-deployment.md), section 3.2).

## 4. "Near me" searches

Two people almost never share a finished "near me" page: the place, animal, dates, radius, sort and page number must all
match. But "deer, open today" is the same list of hunts for everyone. Only the distances and the order differ.

### Share the list, then sort for each person

The server keeps three things in memory, all without any location, cleared by the same version number:

| What           | Holds                                                                                                               | Size (2026 season)                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| **Hunt facts** | One row per hunt: its land, and the value each sort uses, including its Recommended score before distance and marks | All years: 13,314 hunts, read in 79 ms |
| **Hunt lists** | The ids of the hunts matching one set of filters, without location, radius, marks, sort or page                     | 4 bytes a hunt, 21 kB at most          |
| **Hunt cards** | Each hunt's finished JSON, without its distance                                                                     | About 1 kB each, 5.4 MB in all         |

A search with a location then:

1. takes the list for its filters, or runs one query for the ids (about 3 ms);
2. works out the distance to each land, as today (`landDistances`), and drops hunts outside the radius;
3. sorts in memory, takes the page, and puts each distance into its card.

Measured in a throwaway version, on the same machine as section 1:

| Search                   | Today | From a shared list |
| ------------------------ | ----- | ------------------ |
| Any animal, any distance | 34 ms | 5.1 ms             |
| Deer within 50 miles     | 16 ms | 0.5 ms             |
| Deer, Recommended        | 38 ms | 3.6 ms             |
| Any animal, Recommended  | 44 ms | 4.3 ms             |

"Today" also includes handling the web request, about 1 ms. The results were the same as today's: 240 random searches (8 filter
sets, 5 radius choices, 2 sorts, first to third page) gave identical hunts, order and totals.

Details:

- **Lists** live in the searches part of the cache and follow its three rules, except that a list is stored the first
  time, because it is tiny.
- **Facts and cards** live in the long part. Cards are made when first needed, for the hunt years people look at.
- **Signed-in people** use the same lists. Their marks are read once per search, as today, then applied in step 3: hidden
  hunts are dropped, and Interested or Going hunts get their boost. The answer stays `private, no-store` and is never
  stored.
- **Map points:** the same idea. Keep the answer without distances, then add each land's distance and drop lands outside the
  radius.
- **Animal groups:** `searchClusters` folds hunts by place, dates, weapon and tags, so the facts hold that key too.
- **Everything else stays on SQL:** staff pages, exports, calendars with a radius, and any sort without a value in the
  facts.
- **The cost** is a second way to sort. The SQL stays as the reference, and a test compares the two (section 8).

### Round the location before it leaves the browser

- `toApiBody` (`Web/src/search/request.ts`) rounds `lat` and `lon` to two decimals, about 0.6 miles. Share links
  already do (`formatNear`). The server never receives an exact position, for searches or exports.
- Today the exact position is in the body of each search. It is never in an address or the request log, and that rule
  stays.
- **Effect, measured** on 1,200 sample positions in Georgia: distances are off by 0.15 miles on average and 0.44
  at most. The three closest areas change or swap places for 7% of people.
- **Show whole miles.** `milesLabel` shows tenths under 10 miles today, which would claim more than we know. Show "Under 1
  mi", then whole miles. Someone standing in a WMA sees "Under 1 mi", which replaces "0.0 mi".
- The dot on the map stays exact, because it never leaves the phone. The radius circle is drawn around the rounded
  point, so it matches the results.
- **A bonus for the browser's own copy:** a phone's position shifts by a few yards each time, which makes every search
  look new today. Rounded, the same search from the same spot is found again.

### Considered: a grid of hexagons (H3)

Moving everyone to the middle of a hexagon would let people in one cell share finished answers. Cells large enough for that
make distances wrong. Measured with H3's own cells:

| Cell size | Distance off by (average / most) | Three closest areas change or swap | Searches that find a finished answer |
| --------- | -------------------------------- | ---------------------------------- | ------------------------------------ |
| 2 sq mi   | 0.3 / 0.9 mi                     | 13%                                | about 0%                             |
| 14 sq mi  | 0.9 / 2.3 mi                     | 31%                                | about 0%                             |
| 98 sq mi  | 2.3 / 6 mi                       | 56%                                | 1 to 2%                              |
| 684 sq mi | 6 / 16 mi                        | 86%                                | 5 to 7%                              |

The last column is a simulation of 2,500 "near me" searches a day with guessed filter choices, since there is no real traffic
yet. In the same simulation, about 80% of searches find a shared list, at any location and with no cells. The H3 library
would also add about 96 kB to the download.

## 5. In the browser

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

## 6. Order and size

1. **`feat/server-cache`** (Opus, high; sections 2 and 3; the next free migration). Commits: version and triggers; the cache and
   the long part; searches; the signed-in rule; compressed files.
   **Built Dec 23, 2026** ([how it works](../architecture/api-search-and-ranking.md#server-cache)). What differs from
   sections 2 and 3, or was decided on the way:
   - Free-day counts (`/calendar/ranges/search`) are never kept: the dates are one person's.
   - Which searches were asked for survives a data change, so popular ones are stored again at once.
   - Answers up to 256 K characters are compressed on the main thread. Handed to Node's threads on one busy core, a miss
     took about 270 ms instead of 36.
   - A write by another process also clears the land shapes kept in memory, which used to need a restart.
   - Map points ignore the sort, so they are shared whatever the list is sorted by.
   - Searches with a location are still sent uncompressed by the app, as before; Caddy compresses them.
2. **`feat/near-lists`** (Opus, high; section 4; no migration). Needs the version and the cache from the first PR. The rounding and
   whole miles are a commit of their own and can go first.
   **Built Dec 23, 2026** ([how it works](../architecture/api-search-and-ranking.md#shared-hunt-lists)). What differs from
   section 4, or was decided on the way:
   - Facts are kept per hunt year: reading every year at once took 0.3 s on the owner's PC, one takes about 0.15 s.
   - Cards are made one page at a time instead of a year at a time, so no search waits for thousands.
   - Quick filter counts with a radius or marks use the lists too.
   - Counts, names and calendars ignore a point without a radius, so those answers are shared by everyone.
   - Map points are counted from the facts, so nothing of a finished map is kept twice.
   - If the data changes while a search runs, the SQL search answers it.
3. **`feat/browser-cache`** (Opus, medium; section 5; no migration). Needs the header from the first PR.
   **Built Dec 24, 2026** ([how it works](../architecture/web-features.md#offline-field-mode--pwa)). What differs from
   section 5, or was decided on the way:
   - The version is saved in the same record as the answers, not in `localStorage`: the two can't disagree, and a private
     window without storage can't ask in a loop.
   - The header is read after an answer has arrived (`unwrap`), not in a `fetch` wrapper, so asking again never races the
     answer that brought the news.
   - At most one round of asking again every 10 seconds: an import changes the version for minutes.
   - Every server start gives the data a new version, so a changed setting or a release also reaches browsers that keep
     answers for months.
   - Asking again without a connection, or with the server down, keeps the old answer, also in the saved copy. TanStack
     Query would mark it as failed and drop it from there. It is tried again when the page is looked at.
   - A round waits for answers already on their way instead of starting them over, or a slow phone would never finish the
     outlines during an import.
   - Forms waiting for a connection are no longer saved with the public answers. TanStack Query did that by itself, so a
     trip or a friend's email address could stay on the phone.
   - Signed-in searches are asked again on a new version too, and keep their 10 minutes besides.
   - A page left open moves to the new day by itself (`useToday`), but not while offline: the new day's lists aren't on the
     phone, yesterday's are.
   - Ages count from when an answer was last on screen, not from when it was fetched.
   - A save waits a second for others, and is committed at once when the page is hidden: a browser test showed that the
     last search was lost when the site was closed right after it.
   - The code that saves and restores is a file of its own, so the first download shrank by 0.7 kB.

With other plans:

- The privacy page in [launch readiness](../plans/2026-12-launch-readiness.md) says what a search sends: a location rounded to about
  0.6 miles, used for that search and not stored.
- [Faster first load](2026-12-web-first-load.md) added `season: "latest"`. It becomes the real year before the key is
  made, so both share one entry.
- [Trophy sorts](2026-12-trophy-sort/README.md) and other new filters need nothing here: a new field in the search becomes
  part of the key. A new **sort** needs a value in the hunt facts, or it stays on SQL.
  A new **table** has to be put in one of the two lists, and the test says so.
- The [AI assistant](../plans/2026-12-ai-hunt-planning/README.md) calls the search services directly, so it doesn't use this cache.
  Add it only if its traffic turns out to matter.

**Measured with the first PR** (Dec 23, the owner's PC, server held to one core, half of the searches near a random place):
66 to 71 requests a second before, 97 to 107 after a 12-second warm-up, and 149 after 45 seconds. A hit takes about 1 ms; a
miss takes as long as before.

**Measured with the second PR** (same day and PC, one core): with half of the searches near a random place, 107 requests a
second before and 182 after; with all of them near one, 60 and 154. Runs differ by a third or so, as other work was
running on the PC.

**Test on the real server.** `scripts/load-test.mjs` sends a similar mix of page loads, searches, map and
calendar views as on Dec 22. Run it once against the Lightsail server before launch, with `PUBLIC_REQUESTS_PER_MINUTE`
raised for the test, and write the numbers here. Expect at least twice today's capacity. Not done yet:
[its plan](../plans/2026-12-load-test.md).

## 7. Compatibility

- Answers don't change in content, only in headers, except that distances are measured from the rounded point. Older open
  pages ignore `X-Data-Version`, and still send an exact location until they reload.
- The migration only adds a table and triggers, so the previous release keeps working on the new schema.
- A plain restart usually changes the token too, because start-up rebuilds the harvest history. Browsers then check once
  more, which costs little.
- `SEARCH_CACHE_MB=0` turns the searches part off, in case it ever has to be ruled out as a cause.

## 8. Tests

- **Version:** every table is in exactly one list, and every public table has its three triggers. A hunt edit, a data load, a
  booklet import and a write from a second connection each change the token. A sign-in, a mark, an invite and a rate-limit hit
  don't.
- **Clearing:** rename a weapon as staff, and the next filters answer has the new name. Edit a hunt while a search is
  running, and the old answer isn't stored.
- **Common and rare:** the first request isn't stored, and the second is. With a tiny limit, the longest unused goes first.
  An entry unused for 24 hours goes (fake clock).
- **Same search:** reordered animals share an entry; a different `sort` doesn't. Overlapping date ranges share one, once
  searches take several.
- **Same results from a list:** a few hundred random searches (filters, places, radius, every sort in the facts, pages,
  animal groups, signed in with marks) give the same hunts, order and totals as the SQL search. It fails when a new sort is
  added to one side only.
- **Rounded:** the search, map and export bodies never carry more than two decimals, also from a hand-written `near`.
  `milesLabel` gives "Under 1 mi" and whole miles.
- **Private:** no stored key, list or answer holds a location or a hidden mark. Two signed-in people, one with an Ignored
  hunt, get different results. A signed-in reply is always `private, no-store`.
- **Rush:** ten identical requests at once run the search once.
- **Web (MSW):** a new version fetches the page on screen again and leaves `marks` alone. The same version makes no request
  except `/api/me` after an hour. The saved copy survives a version change while offline.
- **e2e:** staff rename a land, and the public area page open in another window shows the new name when it is looked at
  again. The offline spec still passes.
- **Docs:** `.claude/rules/api-database.md` (the two table lists, and that a table rebuild needs its triggers back),
  `docs/architecture/api-search-and-ranking.md` (cache, headers, hunt lists), `docs/design/screens/filters.md` (whole miles),
  `docs/architecture/web-features.md` (offline mode, rounded location),
  `Web/AGENTS.md` ("Offline field mode"), `README.md` and `API/.env.example` (`SEARCH_CACHE_MB`).

## Notes from the Dec 23 review

- **PR 2 (`feat/near-lists`):** `Opus, high` / `Neon, high`. Keep JS sorting/clustering/marks-boost in parity
  with merged `trophy` sort (#181, #187, #188), NULL ordering, and tie-breakers. Cap non-evicting `Long` hunt-card cache
  to the latest 1–2 seasons (keep older seasons in bounded LRU) on the 2 GB Lightsail host.
- **PR 3 (`feat/browser-cache`):** bumped to `Opus, high` / `Neon, high`. Fix **midnight date rollover** with
  `staleTime: Infinity`: "Open now", "This weekend", "Open soon", and `between-seasons` depend on today's date (no
  `data_version` change), so include `georgiaToday()` in query keys or invalidate on calendar-day change. Also verify
  `/api/me` and 304s always carry `X-Data-Version`, handle Safari private mode without `localStorage` loops, and keep
  Trips Stage 2's offline check-in queue in a separate IndexedDB store unaffected by `PERSIST_BUSTER`.
