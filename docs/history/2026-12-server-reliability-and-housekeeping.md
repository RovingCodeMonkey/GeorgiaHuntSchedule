# Server shutdown, auth cleanup, memory limits, and shared daily housekeeping

Status: **Done** (Dec 23, 2026), in one PR (migration `0044`). Phase 0 #2.

> Historical record, kept for the reasoning. The current rules are in [API/AGENTS.md](../../API/AGENTS.md),
> [API auth and social](../architecture/api-auth-and-social.md) and the rule files for the
> [database](../../.claude/rules/api-database.md), [requests](../../.claude/rules/api-http.md) and
> [server](../../.claude/rules/deployment.md).

## How the build differed

- **Shutdown lives in `API/src/lib/shutdown.ts`**, so it can be tested with a real HTTP server. Open requests get 7.5
  seconds, then their connections are cut and the database closes half a second later. Such a shutdown now exits with 0:
  the database is closed properly, which is what the code should say.
- **The app ends each connection itself, once its answers are sent.** `closeIdleConnections`, which the plan asked for,
  counts an answer as sent as soon as the handler is done with it. The first version called it every quarter second, and a
  review showed that it cut off a slow reader halfway through a download.
  Connections without a request stay open a quarter second longer, for one on its way, and a request that comes too late to
  be answered isn't run.
- **A stopped data check counts as nothing**: no failure, no back-off, and the source stays due. "Check now" isn't
  stopped, only cut off with the other requests.
- **Sign-in limit counts are kept for a day.** The [security plan](../plans/2026-12-security-hygiene.md) said 15 minutes, but the
  sign-up limit counts back an hour, so deleting sooner would have reset it.
- **`NODE_OPTIONS=--max-old-space-size=1024`** came with the app's memory limit. Node sizes its heap by the container's
  limit, so 1200 MB alone would have halved the memory a booklet import can use. The number counts for each thread, so export
  threads got a limit of their own (384 MB). The flag wins over a thread's `resourceLimits`, so the pool clears it before it
  starts one.
- **The housekeeping runs between 1 and 2 AM** Georgia time, before the data check (2 to 5 AM), on every server.

## Why

The Dec 23 codebase and plans review surfaced operational and security issues that should be fixed before open
registration, AWS production traffic, and future Trips WebSockets:

- `API/src/index.ts:92–102` arms a 10 s `process.exit(1)` during shutdown; if any request stays open (upload, stream,
  or WebSocket), `server.close()` stalls and `stores.close()` (`PRAGMA optimize` + WAL checkpoint) never runs before
  Litestream stops. `checkTimer.stop()` also doesn't abort an in-flight `runChecks()`.
- Better Auth tables (`session`, `verification`, `rate_limit` in `API/src/infra/db/sqlite/auth-schema.ts`) have **no
  expiration indexes** and **no pruning**, which will bloat SQLite and Litestream snapshots once `SIGNUP_MODE=open`.
- Four plans (`open-registration`, `launch-readiness`, `security-hygiene`, `ai-hunt-planning` PR 4) independently ask
  for a daily cleanup timer — one shared runner avoids four overlapping timers.
- `deploy/compose.yaml` sets no container `mem_limit`s or tuning env vars on the 2 GB Lightsail host, and
  `API/src/http/middleware/rate-limit.ts` has no max cardinality cap on its in-memory IP map inside the 60 s window.
- `infra/terraform/box/bootstrap.sh` schedules `unattended-upgrades` reboots at `09:00 UTC` (4:00 AM EST / 5:00 AM
  EDT — peak Georgia pre-dawn hunter departure time).
- `API/src/app.ts` scopes security headers, `bodyLimit`, `timeout`, and `rateLimit` strictly to `/api/*`, leaving
  future `/mcp` and non-`/api/*` routes outside those protections.

## Changes

Files: `API/src/index.ts`, `API/src/services/data-sources/check-timer.ts`, `API/src/infra/db/sqlite/auth-schema.ts`,
next migration in `API/drizzle/sqlite/`, `API/src/infra/db/sqlite/data-version.ts`, `API/src/services/housekeeping.ts`,
`API/src/http/middleware/rate-limit.ts`, `API/src/app.ts`, `deploy/compose.yaml`, `deploy/.env.example`,
`deploy/test/stack.sh`, `infra/terraform/box/bootstrap.sh`, `API/AGENTS.md`

### 1. Guaranteed graceful shutdown

- In `API/src/index.ts`: close/drain any WS/long-lived connections, call `server.closeIdleConnections()` immediately,
  and call `server.closeAllConnections()` at ~7–8 s (before the 10 s hard deadline).
- Run `stores.close()` (WAL checkpoint + `PRAGMA optimize`) in a single idempotent finalizer even if shutdown hits its
  timeout.
- Pass an `AbortSignal` from shutdown into `checkTimer` / `runChecks()` so outbound DNR checks abort cleanly.

### 2. Better Auth expiration indexes & shared daily housekeeping runner

- Add a migration indexing `session(expires_at)`, `verification(expires_at)`, and `rate_limit(last_request)` (all
  non-public in `API/src/infra/db/sqlite/data-version.ts`).
- Build one shared daily housekeeping runner (`API/src/services/housekeeping.ts`) wired into start-up/shutdown with
  `AbortSignal` and per-task error isolation, starting with pruning expired `session`, expired `verification`, and
  stale `rate_limit` rows.
- Document the registration hook so `open-registration` (7-day unverified sweep), `launch-readiness` (12-month sign-in
  pruning), `ai-hunt-planning` PR 4 (OAuth/`assistant_changes`), and Trips Stage 2 `clean-up.ts` all register tasks on
  this single runner.

### 3. Single-box 2 GB memory, rate-limit cap & reboot window

- In `deploy/compose.yaml`: add explicit container `mem_limit`s (`app: 1200m`, `litestream: 256m`, `caddy: 256m`,
  leaving headroom for the OS and future GoatCounter), and expose tuning env vars (`SEARCH_CACHE_MB`, `EXPORT_WORKERS`,
  `PUBLIC_REQUESTS_PER_MINUTE`).
- Add a test verifying `deploy/compose.yaml` and `deploy/.env.example` stay in sync for runtime env keys.
- In `API/src/http/middleware/rate-limit.ts`: cap in-memory `hits` map cardinality (e.g. 50k LRU) so rotating-IP floods
  cannot exhaust heap within a 60 s window.
- In `infra/terraform/box/bootstrap.sh`: move `unattended-upgrades` reboot time from `09:00 UTC` to `18:00 UTC` (1–2 PM
  Eastern mid-day lull).
- Verify `wal_autocheckpoint` behavior with Litestream 0.5 during heavy bulk writes in `deploy/test/stack.sh`, and note
  in `.claude/rules/api-database.md` that table-rebuilding SQLite migrations require stopping `app` first.

### 4. Reusable API security middleware factories

- In `API/src/app.ts`: extract reusable `apiSecurityHeaders`, `publicBodyAndTimeout`, and `publicRateLimit` middleware
  factories (no behaviour change on `/api/*`) so upcoming `/mcp` and non-`/api/*` routes reuse the exact same defaults.

## Compatibility & constraints

- Expand-only SQLite migration (index creation only, safe with `deploy.sh`).
- Respects `API/AGENTS.md` privacy rules and `data-version.ts` classification.
- Does not change public API responses.
- Note: `infra/terraform/box/bootstrap.sh` takes effect on next box rebuild (CI's `infra` job tests it without AWS).

## Verification & docs

- Unit tests: shutdown timeout/idempotent `stores.close()`, housekeeping runner error isolation & auth-table pruning,
  rate-limit LRU cap, `data-version.test.ts`, `migrations.test.ts`, and `compose.yaml`/`.env.example` env-key parity.
- Run `npm run check` and verify `deploy/test/stack.sh` and `infra` checks pass.
- Update `docs/architecture/api-commands.md` / `docs/architecture/api-auth-and-social.md` and `API/AGENTS.md`; move this
  plan to `docs/history/` on merge and run `npm run plans`.
