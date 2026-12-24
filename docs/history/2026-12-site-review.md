# Site review: architecture, security, usability and every open plan (Dec 22, 2026)

> **Historical record.** A review of `main` at `ec2c7d1` (after PR #160). The findings that need work are plans in
> [`docs/plans/`](../plans/README.md); the current rules are in [CLAUDE.md](../../CLAUDE.md),
> [API/CLAUDE.md](../../API/CLAUDE.md) and [`docs/architecture/`](../architecture/web-features.md).

The owner asked for a thorough review of the site and of every current plan, and a build order with anything missing.
It builds on the [architecture review](2026-12-architecture-review.md) of Dec 18 and doesn't repeat what that one checked.
Search engines, visitor counting and planning hunts with an AI assistant were looked at separately the same day.

## What the owner decided (Dec 22, 2026)

- **Who it is for:** any Georgia hunter, free.
- **Launch:** for fall 2027, before archery deer, so live by about July 2027.
- **Who will use it first:** mostly the owner and friends, reached through the GON forum and perhaps Facebook. Earning money
  some day would be welcome but isn't the goal. The site may later cover other states and other kinds of trips.
- **Order:** approved features first, then launch work.

## How it was done

- The production build, run locally on a fresh database seeded from the committed files, with `SIGNUP_MODE=open`.
- Requests against the API with `curl`, and the sign-up flow with made-up addresses.
- Chromium at 390 × 844 (phone) and 1366 × 850 (desktop) on eleven addresses: search, map, calendar, statewide,
  harvest, area, unknown page, unknown area, sign-in, register and friends (signed out). Each was also checked with
  axe-core.
- The browser's date set ahead to spring and summer 2027.
- Reading the auth, rate limit, serving, routing and search URL code, and every file in `docs/plans/`.

**Not covered:** signed-in pages and the admin area in a browser, dark mode, a real phone, base map tiles (blocked
where the review ran), and the end-to-end suite.

## Findings

| #   | Finding                                                                                                                                                                               | Area          | Priority | Where it went                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | -------- | --------------------------------------------------------------------------------------------------- |
| 1   | From June 1, 2027 until the August booklet is imported, no public-land hunt is open. A July launch opens on "0 hunts" and "Try removing a filter"                                     | Usability     | High     | New: [between seasons](../plans/2026-12-between-seasons.md)                                         |
| 2   | No privacy page, terms, contact or "not a DNR site" notice; deleted accounts leave their email in the audit log; nothing watches email bounces                                        | Public launch | High     | New: [launch readiness](../plans/2026-12-launch-readiness.md)                                       |
| 3   | With open sign-up, the answer shows whether an email already has an account (`"role":"user"` against `"role":null`), and a name holding a web address goes into invite email subjects | Security      | High     | Added to [open registration](../plans/2026-12-open-registration/README.md), section 5               |
| 4   | A plain link such as `/?animal=Deer` drops its filter and shows all 4,338 hunts instead of 493                                                                                        | Usability     | Medium   | New: [review fixes](../plans/2026-12-review-fixes.md)                                               |
| 5   | "WMA" badge contrast 3.07:1 (4.5:1 needed); page arrows with no name; no main landmark on sign-in pages                                                                               | Accessibility | Medium   | Same plan, with an axe check in the browser tests so it stays fixed                                 |
| 6   | Search and export limits count each full IPv6 address, so one connection can dodge them                                                                                               | Security      | Low now  | Added to [security follow-ups](2026-12-security-hygiene.md), item 7                                 |
| 7   | No way to search for an area by name, and the first results are three small-game rows for one area                                                                                    | Usability     | Medium   | [Open design questions](../plans/2026-12-design-open-questions.md) 7 and 8: they need designs first |
| 8   | Exports still slow everyone: `/health` took 242 ms while an Excel export ran                                                                                                          | Performance   | High     | Already planned: [exports](2026-12-export-off-main-thread.md)                                       |
| 9   | Unknown addresses, `/robots.txt` and `/sitemap.xml` all answer 200 with the app's page                                                                                                | Search        | Medium   | Analytics and search engine plan (PR #163)                                                          |

## Checked and found sound

- **Sign-up and accounts.** An unconfirmed account can't sign in. Signing in with Google or Microsoft doesn't attach to
  an account whose email was never confirmed (Better Auth 1.7.29's default), so registering someone else's address first
  gains nothing that way. New accounts get the plain `user` role.
- **Limits.** The export limit refused the 11th request in a minute from an address and left another address alone.
- **Layout.** No page scrolled sideways at 390 px. The area name cut short on phones ("Alap…") is caused by the
  "Sign in" text button, and the icon button in the open registration plan makes room for it.
- **Speed.** The default search answers in 20 to 30 ms and 1,000 rows in about 100 ms.
- **Supply chain.** `npm audit --omit=dev` reports 0 vulnerabilities.
- **Architecture.** The layers hold: services use store interfaces only, SQL stays in `infra/db/sqlite`, and the Web
  takes its types from the API. Nothing found asks for a restructure. One server process with SQLite suits this
  audience; the thing that would hurt it is long work on the request thread, which two plans already remove.

## What changed in the plans

- [Statewide bag notes](2026-12-statewide-bag-notes.md) had merged (PR #160) and moved to history.
- The AWS plan described an older `/health`, an older CI and the wrong next migration.
- Two plans both expected migration `0040`. Trophy scores takes it, and later plans take the next free number.
- The seed drift and staff jobs plans gained a deadline: the August 2027 booklet.
- A broken link in the open design questions was fixed.
- The build order was rewritten by phase, with a list of what must be true before the site opens.
