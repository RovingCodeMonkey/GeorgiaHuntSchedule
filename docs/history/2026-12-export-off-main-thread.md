# Plan: hunt exports off the request thread

Status: **Done** (Dec 23, 2026), as PR #190 (no migration). Found by the
[architecture review](2026-12-architecture-review.md), priority **high**: any visitor could slow the site for everyone,
without signing in.

> Historical record, kept for why downloads are built in a worker thread and what was measured. The current rules are in
> [API/CLAUDE.md](../../API/CLAUDE.md) and [Exports](../architecture/api-search-and-ranking.md#exports).

## How the build differed

- **The search stays on the main thread**, as planned, and is now most of what an export costs everyone else. For every hunt
  in the database (13,314 rows) the search took 0.25 s and handing the rows to the worker 0.06 s. On the built server the
  slowest `/health` during an Excel export was 107 to 114 ms for the 2026 season (4,937 rows) and 279 ms for all public
  seasons. A second SQLite connection in the worker wasn't judged worth it for that.
- **The columns moved** to `services/hunt-export.ts`, chosen by key (`distance`, `history`, `antlers`): the trophy columns
  came after this plan, and their figures are posted with the rows.
- **A download takes its place before the search,** so a refused one costs no search.
- **Added after the code review:** two places at most per address, so one visitor can't fill the queue for everyone; a
  cancelled download gives its place back; and a thread that can't start fails only its own download.
- **A time limit was added:** 25 seconds, waiting included, then `503`. The job is dropped and its thread replaced, instead of
  holding up the next ones.
- **From the TypeScript sources** (`npm run dev`, tests) the worker is started as `export-worker.ts` through tsx. The built
  server loads `export-worker.js` and needs no tsx.
- **The Excel test compares cells and widths,** not bytes, because the file holds the time it was made. CSV is compared
  byte for byte.
- **The responsiveness test** builds 10,000 rows and allows `/health` 200 ms, to be safe on a busy CI machine. Building the
  same file in the request took 730 ms, against at most 26 ms through the worker.

## The problem

`POST /api/hunts/export` (`exportResponse` in `API/src/http/routes/hunts.ts`) runs the search, then builds the file
with `toCsv` / `toXlsx` (`API/src/services/export.ts`, ExcelJS) inside the request, on Node's only JavaScript thread.
While it runs, the server answers nothing else.

Measured on Dec 18 against a fresh seeded database (2026 season, every hunt, about 4,300 rows):

| Request                                  | Time   | Size   |
| ---------------------------------------- | ------ | ------ |
| Excel export                             | 1.71 s | 638 kB |
| CSV export                               | 0.47 s | 2.7 MB |
| Default search, alone                    | 0.04 s | 87 kB  |
| Default search, sent during Excel export | 0.64 s | 87 kB  |

The export limit is 10 a minute **per address** (`EXPORTS_PER_MINUTE`). Ten Excel exports are about 17 s of blocked
thread, so four addresses sending exports at the limit keep the server busy all the time. Every search, map and page
then waits behind them. Nobody has to sign in to do this.

## What to change

1. **Build export files in a worker thread.**
   - Add a small pool, `API/src/infra/workers/export-pool.ts`, with one worker by default (`EXPORT_WORKERS`, 1–4).
     Use `node:worker_threads`; no new dependency is needed for a fixed pool this size.
   - The route still validates the input and runs the search: the search is a fast SQLite read. It then posts the
     rows and the extra columns' keys to the worker, which returns the file bytes.
   - `ExtraColumn` holds functions, which can't be posted to a worker. Send column keys (`distance`, `history`)
     instead, and let the worker map them to the columns in `export.ts`.
   - Moving the search into the worker too would need its own SQLite connection. Leave that out unless measuring shows
     the search itself matters.
2. **Cap exports across all visitors.** At most `EXPORT_WORKERS` builds run at once, with a short queue (for example 4).
   When the queue is full, answer `429 RATE_LIMITED` with `Retry-After: 5`, so a burst gets refused rather than piling
   up. Keep the per-address limit.
3. **Remove the `GET /export` route.** The Web only POSTs, and the GET route accepts `near` in the query string,
   which breaks the rule that the user's location never enters a URL. This is also listed in
   [security hygiene](../plans/2026-12-security-hygiene.md); whichever PR lands first does it.

## Compatibility

- The Excel and CSV files stay byte-for-byte the same (same functions, run elsewhere). The existing export tests pin
  this.
- Tests and the CLIs that call `toCsv` / `toXlsx` directly keep working, because the functions stay exported. Only the
  route goes through the pool.
- The worker file must exist in both `tsx` (dev) and `dist/` (production). Load it with
  `new URL('./export-worker.js', import.meta.url)`, and check that `npm run build` emits it.

## Tests

- **Unit:** a 2,000-row export through the pool gives the same bytes as calling `toXlsx` directly. A full queue gives
  `429` with `Retry-After`.
- **Responsiveness:** start an Excel export of the largest season, send `GET /health` 100 ms later, and expect it back
  in under 100 ms. This test fails on `main` today.
- **e2e:** the existing download test still passes.
- **Docs:** API/CLAUDE.md gets a rule ("CPU-heavy work runs in a worker, never in a request handler"), and
  `docs/architecture/api-search-and-ranking.md` gets the export section.
