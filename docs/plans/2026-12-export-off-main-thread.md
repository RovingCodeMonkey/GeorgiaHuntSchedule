# Plan: hunt exports off the request thread

<!-- plan
index: Hunt exports off the request thread
status: Todo
next: Build as `fix/export-worker` (no migration)
mockups: no
build: Opus, medium
-->

Status: **Todo** (Dec 18, 2026). Found by the [architecture review](../history/2026-12-architecture-review.md),
priority **high**: any visitor can slow the site for everyone, and it needs no sign-in.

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
   [security hygiene](2026-12-security-hygiene.md); whichever PR lands first does it.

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
