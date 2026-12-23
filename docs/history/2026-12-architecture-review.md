# Architecture review: performance, security and usability (Dec 18, 2026)

> **Historical record.** A review of `main` at `1068c4c` (after PRs #140 and #141). The findings that need work are
> plans in [`docs/plans/`](../plans/README.md); the current rules are in [CLAUDE.md](../../CLAUDE.md),
> [API/CLAUDE.md](../../API/CLAUDE.md) and [`docs/architecture/`](../architecture/web-features.md).

The owner asked for a full architectural review of the API and the website with a critical eye on performance,
security and usability, and for plans to fix what it found. This record keeps the measurements and the list of things
checked and found sound, so the next review doesn't repeat them.

## How it was done

- **Reading the code:**
  - API: HTTP composition (`app.ts`), middleware, auth, routes, search queries, indexes and start-up.
  - Web: vite and PWA config, query caching, offline persistence, the first-load path.
  - CI.
- **Timing a running API:** a fresh seeded database on Windows under `tsx`. Production's compiled build is somewhat
  faster.
- **Measuring the production Web build:** `Web/dist`, sizes before and after gzip -9.
- **Dependency audit:** `npm audit --omit=dev`.

## Measurements

| What                                          | Result                                  |
| --------------------------------------------- | --------------------------------------- |
| Start-up, fresh database (seeds everything)   | about 23 s until `/health` answers      |
| Start-up, existing database                   | about 10 s                              |
| `GET /api/hunts/filters`                      | 55–65 ms, 18 kB                         |
| `POST /api/hunts/search`, default page        | 40–50 ms, 87 kB                         |
| `POST /api/hunts/search`, 1,000 rows          | 100–120 ms, 947 kB                      |
| Search near a point, `recommended` sort       | 55–65 ms                                |
| Quick filter counts, locations, calendar week | 25–40 ms each                           |
| `GET /api/public-lands/outlines`              | 2.5 MB raw, 656 kB gzip, 40–90 ms       |
| `GET /api/harvest-stats`                      | 30–35 ms, 216 kB                        |
| Excel export (whole season)                   | **1.71 s**, blocks the server meanwhile |
| CSV export (whole season)                     | 0.47 s                                  |
| A search sent during an Excel export          | **0.64 s** (0.04 s alone)               |
| First-load JavaScript (entry + preloads)      | **1.11 MB raw, 343 kB gzip**            |
| First-load CSS (all of Mantine)               | 253 kB raw, 36 kB gzip                  |
| Service worker precache on first visit        | 3.05 MB                                 |
| `npm audit --omit=dev`                        | 0 vulnerabilities                       |

## Findings and their plans

| #   | Finding                                                                                                                                                                                          | Area                   | Priority   | Plan                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- | ---------- | -------------------------------------------------------------------------------------------------- |
| 1   | Exports build files on the only JavaScript thread; four addresses at the export limit can stall the site                                                                                         | Performance, security  | High       | [Hunt exports off the request thread](2026-12-export-off-main-thread.md)                           |
| 2   | Phones see a blank page until 343 kB of gzipped JavaScript runs; admin-only code and all CSS load eagerly; the first search waits an extra round trip                                            | Performance, usability | High       | [Faster first load on phones](2026-12-web-first-load.md)                                           |
| 3   | Booklet imports, page pictures and outline builds run minutes of CPU inside a request; a timed-out import keeps running unseen and can run twice                                                 | Performance, usability | Medium     | [Staff imports as background jobs](../plans/2026-12-staff-background-jobs.md)                      |
| 4   | Staff fixes never reach open tabs (`staleTime: Infinity`) or the offline copy (kept 7 days, reset only per build)                                                                                | Usability              | Medium     | [Caching on the server and in the browser](../plans/2026-12-caching.md) (took over the first plan) |
| 5   | `GET /api/hunts/export` takes the user's location in the URL; no `Permissions-Policy`; no Dependabot or audit in CI; expired sign-in rows build up; static files fill the logs; `/health` detail | Security, operations   | Low–medium | [Security and housekeeping follow-ups](../plans/2026-12-security-hygiene.md)                       |

## Checked and found sound

- **Search performance.** Filtering, sorting and paging run in SQLite (`infra/db/sqlite/hunt-query.ts`) with matching
  indexes (`hunts_match_idx`, `hunts_dates_idx`, `hunt_counties_county_hunt_idx`, the harvest history indexes). A
  distance search reads land distances from the spatial index first. A page's extra data (rut, notices, acorns, hog
  rules, Corps, land changes, excerpts) is fetched in batches for the page's hunts, never one hunt at a time. Every
  public read measured answered in under 120 ms.
- **Compression and caching.**
  - Caddy adds zstd and gzip in the deploy plan.
  - `/assets/*` is immutable for a year, and the app shell, service worker and manifest are `no-cache`.
  - The big read-only answers (outlines, zone map, harvest stats) are compressed and carry ETags.
- **Start-up.** Seeds only load missing years and changed files. A restart on an existing database takes about 10 s,
  which the deploy plan's Caddy retry (`lb_try_duration`) covers.
- **HTTP security.**
  - `secureHeaders` sends HSTS, `nosniff`, COOP/CORP, `no-referrer` and `X-Frame-Options`.
  - Pages carry a strict CSP: scripts only from the site plus the hashed inline dark-mode script. API answers carry
    `default-src 'none'`.
  - Hono's `csrf` check covers form posts. JSON posts need a CORS preflight, which the API never grants.
  - Public bodies are capped at 64 kB with a 30 s timeout.
  - Rate limits key on the connection address, or the `TRUSTED_PROXIES` chain, never on a header a client can forge.
    Better Auth's limits get the same treatment (`withTrustedClientAddress`).
- **Auth.**
  - Better Auth: database-stored rate limits, a 15-character minimum password with the breach check, versioned
    secrets, secure cookies.
  - Staff need MFA proved in the session and a sign-in under 12 hours old.
  - Each admin route names its permission before validators run.
  - The owner role and the last admin are guarded, and impersonation and admin-set passwords are off.
  - Account and `/api/me` answers are `no-store`.
- **Injection and XSS.** No `sql.raw` or string-built SQL; Drizzle builds every query. No `dangerouslySetInnerHTML`,
  `eval` or `new Function` in the Web. CSV and Excel cells are neutralised against formulas (`FORMULA_START`).
- **Privacy.**
  - Searches and exports are POSTs, so names and coordinates stay out of URLs (except the GET export route, finding
    5).
  - The service worker never caches `/api/me`, `/api/auth/*` or `/api/admin/*`.
  - The offline copy keeps only allowlisted public queries.
  - Friend search matches an exact email or phone, or an opted-in name, and is rate-limited.
- **Supply chain.** `npm audit --omit=dev` is clean. CI runs on `pull_request` (not `pull_request_target`) with
  `contents: read` and no secrets.

## Considered and not planned

- **Splitting `domain/stores.ts` (1,682 lines).** It is large but mostly interfaces, and the stores behind it are
  split by area. It's a maintenance matter, not one for performance, security or usability.
- **Lighter land outlines.** 656 kB gzip, loaded only with the map, cached with an ETag and already simplified to
  about 10 m. Vector tiles would be smaller, but the work isn't worth it for about 200 lands. Revisit if more states
  come.
- **A client error reporter.** Browser errors aren't collected anywhere. The audience is small and the uptime check
  in the AWS plan covers outages, so this waits until users report problems the logs can't explain.
- **Doing the start-up harvest history work only when inputs change.** It costs a few seconds per start, which the
  deploy plan already absorbs.
