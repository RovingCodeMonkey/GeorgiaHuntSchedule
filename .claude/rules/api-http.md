---
paths:
  - 'API/src/http/**'
  - 'API/src/app.ts'
  - 'API/src/infra/auth/**'
  - 'API/src/infra/workers/**'
  - 'API/src/domain/{addresses,hunt-order,stores}.ts'
  - 'API/src/services/{export,hunt-export,hunt-lists,hunt-search}.ts'
  - 'API/test/http/**'
  - 'Web/src/app/router.tsx'
---

# Request, cache and security rules

- **Hono RPC contract:** `src/http/rpc.ts` exports `ApiRoutes` and DTOs consumed type-only by `Web/`. Keep route chains intact and return `c.json(typedValue)` or `cachedJson(…)`, typed the same; run root `npm run check` after route/DTO edits. Search endpoints return JSON; exports are `POST /api/hunts/export` only, so coordinates never enter URLs.
- **Trips:** a change answering 200 or 409 `STALE` is typed `ChangeResponse`, so the Web's RPC client keeps the trip type. `@ga-hunts/api/trips` and `@ga-hunts/api/trip-events` export the pure rules (limits, `tripName`; check-ins, their sentences, Georgia's clock) to the Web ([Trips](../../docs/architecture/trips.md)).
- **CSV exports** sanitize formulas via `csvSafe` (leading `'` on `= + - @`, tab, CR, also after leading whitespace or control characters).
- **CPU-heavy work runs in a worker thread, NEVER in a request handler:** everything else the server answers waits behind it.
  - Hunt downloads go through `AppDeps.huntExporter` (`infra/workers/export-pool.ts`: `EXPORT_WORKERS` threads, a queue of 4, 2 per address, then 429; [Exports](../../docs/architecture/api-search-and-ranking.md#exports)).
  - Three exceptions: compressing an answer of up to 256 K characters (5 ms at most; `http/encoded-json.ts` says why), reading a hunt year's facts for the first near-me search after a data change (about 0.15 s, less than the few searches it saves), and season plans (7 ms for deer weekends; the limits in `domain/season-plan-request.ts` keep the longest to about 0.1 s, so measure before raising one).
  - A job is plain data (no functions), and its worker file must load both from `dist/` and, through tsx, from `src/`.
  - Staff imports still break this rule until [their plan](../../docs/plans/2026-12-staff-background-jobs.md) is built.
- **Public answers go through the server cache** (`cachedJson`, `http/response-cache.ts`; [Server cache](../../docs/architecture/api-search-and-ranking.md#server-cache)): everything an answer depends on is in its key, and an answer that depends on a location or on who asks gets `null` instead of an entry. NEVER put a place, a user or a mark in a key.
  - Such searches share lists, facts and cards instead (`services/hunt-lists.ts`; [Shared hunt lists](../../docs/architecture/api-search-and-ranking.md#shared-hunt-lists)), sorted in memory: a new sort key needs its value in `HuntFacts`, and `test/http/hunt-lists.test.ts` holds the two searches equal.
  - The rules are pinned by `test/http/cached-answers.test.ts`.
- **Staff access:** `/api/admin/*` runs `requireStaff` (12h session + per-session TOTP MFA + explicit `allow()` permission check before validators) and sets `Cache-Control: no-store`. Check permissions, never role names.
  - NEVER add a setting that skips staff MFA (local sign-in uses `user:dev-admin` + `user:totp`). `BETTER_AUTH_SECRET` also encrypts stored TOTP keys: change it only by adding `BETTER_AUTH_SECRETS`, or reset accounts with `user:reset-mfa`.
- **`GET /health`** runs a query (`Stores.health()`), answers `503` without detail when the database doesn't or the timer for people overdue on trips stopped (`services/trips/due-timer.ts`), and reports `APP_VERSION` ("dev" when unset) and the newest applied migration.
- **Public rate/body limits:** `PUBLIC_MAX_BODY_BYTES` (64 KB), `PUBLIC_TIMEOUT_MS` (30 s), `MAX_FILTER_VALUES` (500), `PUBLIC_REQUESTS_PER_MINUTE` (300), `EXPORTS_PER_MINUTE` (10), keying on `byAddress`: `clientAddress()` (`TRUSTED_PROXIES` right-most hop), with IPv6 counted by its first 64 bits (`addressKey`).
  - An address outside `/api` that answers with data mounts the same `apiSecurityHeaders`, `publicBodyAndTimeout` and `publicRateLimit` (`http/middleware/api-defaults.ts`).
  - Limits under an hour are counted in memory, for at most `MAX_COUNTED_KEYS` (50,000) callers each; past that, the one seen longest ago is forgotten.
- **Request log (`http/middleware/request-log.ts`):** one line per request with its path, NEVER its query. Addresses answered from the data (`/api`, `/mcp`, `/og`, `/sitemap.xml`, the public pages under `/hunt`) and anything answered with 400 or more are `info`; files, other pages and passing health checks are `debug`. A new data address outside `/api` goes in `DATA_ADDRESS`.
- **`Permissions-Policy`** (`app.ts`) allows only the site's own geolocation. A feature that needs the camera, microphone, payments or USB changes it there.
- **CSP & Web serving (`http/web.ts`, `WEB_DIST`):** API responses emit `default-src 'none'; frame-ancestors 'none'`, and unknown `/api/*` paths return JSON 404.
  - WebSocket routes (`GET /api/trips/:tripId/live`) must run `ownPages` (`http/middleware/own-pages.ts`) alongside `requireSession` because neither CORS nor `csrf` covers WebSocket upgrades.
  - HTML pages emit `documentCsp` (`index.html` script hashes + same-origin `wss:`/`ws:` for Safari ≤ 15.3 + `MAP_HOSTS` + `AVATAR_HOSTS` + `STATS_URL` when set + `manifest-src 'self'`) and set `Cache-Control: no-cache` on `/`, `/index.html`, `/sw.js`, `/registerSW.js`, `/manifest.webmanifest`, and SPA fallback HTML.
  - The site's own files are compressed at build time (`scripts/precompress.mjs`) and sent by `http/web.ts`.
- **Public addresses** live under `/hunt/<profile.webName>`; `domain/addresses.ts` (shared with the Web) builds and reads them. `web.ts` redirects `/` (302), and `/harvest`, `/area/:id` and an area's missing or outdated name (301, `no-cache` so a name changed back can't loop). `Web/src/app/router.tsx` holds the same redirects for the installed app: change both together.
- **Pages for search engines (`http/pages/`):** a new page is listed in `PAGE_ROUTES` (`domain/addresses.ts`) as public or private, or it answers 404. Text from the data goes through `escapeHtml`, and a public page says what the app shows, never more or less. `/robots.txt`, `/sitemap.xml` and `/og/*` are data addresses outside `/api`, kept out of the service worker (`SERVER_ADDRESSES`, `Web/src/sw/addresses.ts`). [How it works](../../docs/architecture/api-search-and-ranking.md#pages-for-search-engines).
