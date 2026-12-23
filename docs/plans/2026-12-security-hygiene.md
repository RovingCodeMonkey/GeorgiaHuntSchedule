# Plan: security and housekeeping follow-ups

<!-- plan
index: Security and housekeeping follow-ups
status: Todo
next: Build as `chore/security-hygiene` (no migration); item 6 needs the owner's answer
mockups: no
build: Opus, medium
-->

Status: **Todo** (Dec 18, 2026). Found by the [architecture review](../history/2026-12-architecture-review.md),
priority **low to medium**. The review found no exploitable hole: no raw SQL, no `dangerouslySetInnerHTML`, staff
routes check permissions before reading the body, and `npm audit --omit=dev` reports 0 vulnerabilities. These items
close smaller gaps before the site goes public.

## Items

1. **Remove `GET /api/hunts/export`** (`API/src/http/routes/hunts.ts`).
   - The Web only uses `POST`. The GET route still answers with `near=lat,lon` in the query string, which breaks the
     rule that the user's location never enters a URL.
   - Once Caddy, or later CloudFront, writes access logs, coordinates end up in them, and in browser history.
   - Shared with [hunt exports off the request thread](2026-12-export-off-main-thread.md); whichever PR lands first
     does it.
2. **Add a `Permissions-Policy` header** for pages and the API:
   `geolocation=(self), camera=(), microphone=(), payment=(), usb=()`. Pass it as
   `secureHeaders({ permissionsPolicy: … })` in `API/src/app.ts`. The site's own geolocation use keeps working;
   third-party frames, of which there are none today, get nothing.
3. **Automate dependency updates.**
   - Add `.github/dependabot.yml`:
     - npm, weekly, grouped (minor and patch in one PR per workspace; majors on their own);
     - `github-actions`, monthly.
   - Add `npm audit --omit=dev --audit-level=high` to the CI `check` job.
   - The AWS deploy workflows hold the deploy key and OIDC roles, so their third-party actions get pinned to commit
     SHAs. That rule is now in the [AWS deployment](2026-12-aws-deployment.md) plan's secrets section.
4. **Clear expired sign-in rows** in the daily timer (`API/src/services/data-sources/check-timer.ts` or a sibling).
   Better Auth deletes an expired session only when that session is read, so these build up:
   - sessions past `expires_at`;
   - `verification` rows past `expires_at` (password reset, invite and trusted-device tokens);
   - `rate_limit` rows not hit for longer than the longest window (15 minutes).

   Log the counts. This is not personal data retention policy, just housekeeping.

5. **Production request logs: drop static files.**
   - The request logger in `API/src/app.ts` writes a line for every `/assets/*` and other static file. That is most
     of the lines on a first visit, and once logs go to CloudWatch, they cost money.
   - In production, log `/api/*`, `/health` failures, and any response with status ≥ 400. Keep everything at
     `LOG_LEVEL=debug`.
   - While there, keep `index.html` in memory in `mountWeb` (`API/src/http/web.ts`). It is already read once for the
     CSP, but the SPA fallback reads it from disk on every navigation.
6. **`/health` detail (owner decides).**
   - `GET /health` is public and reports the build version, the latest migration time and the AI provider name. That
     is low value to an attacker, and the [hardening plan](../history/2026-12-api-hardening-and-observability.md)
     accepted it.
   - Option: answer only `status` and `db.ok` to the public, and the full body to requests from `TRUSTED_PROXIES` or
     with a header holding a deploy token (for `deploy.sh`).
   - The default is to keep it as it is.

7. **Count IPv6 visitors by network, not by address** (added Dec 22, 2026 by the
   [site review](../history/2026-12-site-review.md)).
   - `byAddress` (`API/src/http/middleware/rate-limit.ts`) uses the whole address. One home or phone connection usually
     holds a /64, so a visitor can change address for every request and never reach the search or export limit.
   - Key IPv6 on its first 64 bits. Better Auth already does this for its own sign-in limits.
   - Only matters once the site answers on IPv6. The [AWS deployment](2026-12-aws-deployment.md) publishes an A record
     only, so do this before anyone adds an AAAA record.

## Tests

- **Item 1:** `GET /api/hunts/export` returns 404, and the POST download test still passes.
- **Item 2:** the header is present on `/`, on `/api/hunts/filters` and on a 404.
- **Item 4:** seed an expired session, an expired verification row and an old `rate_limit` row. One run deletes all
  three and leaves a live session alone.
- **Item 5:** in production mode, a static asset request logs nothing at `info`, and an API request logs one line.
- **Item 7:** two addresses in one /64 share a limit, two in different /64s don't, and IPv4 is unchanged.
- **Docs:** `docs/architecture/api-auth-and-social.md` (cleanup), API/CLAUDE.md (logging rule), README (Dependabot
  PRs to expect).
