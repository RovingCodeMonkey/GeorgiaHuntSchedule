# Trips, JPEG sanitizer, and MCP security & reliability hardening

Status: **Done** (Dec 28, 2026, PR #274, migration `0055_trips_hardening`).

> Historical record, kept for the reasoning and how the PR differed from the plan. The current rules are in
> [Trips](../architecture/trips.md), [API: auth and social](../architecture/api-auth-and-social.md) and
> [the security boundary rules](../../.claude/rules/security-boundaries.md). File and line numbers are those of Dec 27.

## How the build differed

- **Sessions that end (section 6):** no longer list of paths. `SESSION_REVOKE_PATHS` is gone: the auth library's own event for
  a deleted session (`AuthService.onSessionEnded`) closes the connections opened with it, and only those. The list closed all
  of a user's connections, on every device, when one signed out.
- **Frames:** every frame counts toward one limit (120 a minute for a connection), before it is read, instead of separate
  counts. A connection that was ended is no longer listened to: before, the other side could go on sending for 30 seconds by
  not answering the goodbye.
- **`sayTx`** returns the stored line of the log and whether it was new, so the live message and the log can't differ. Its
  author's page still hears of a replay, or the message would wait on the phone for good.
- **`WS_MAX_TOTAL` stayed at 2,000:** the memory measured with the smaller heap left room.
- **`/mcp`:** batches are refused, and `GET /mcp/plan-card` is gone; assistants read the card as a resource.
- **Photos:** the same picture sent twice at once gets 429 with `Retry-After`. The page takes `ALREADY_UPLOADED` as sent.
- **After the security review of the finished build:**
  - Taking back a mistaken "home safe" opens the request to hunters nearby again, and their all-clear waits out the undo time.
  - A scan full of fill bytes no longer costs a write for every 3 bytes.
  - A picture on its way when its message is reported is refused and deleted, and its sender isn't told of the report.
  - A socket whose other side doesn't answer the goodbye is cut after 2 seconds, because its place is free at once.
  - The photo key can still list its bucket when it names no prefix: S3 needs that to answer "not found" for a missing photo.
- **Not built:** the optional storage-size alarm for the photo bucket. Each photo has a size limit, each user an hourly one,
  and photos go 90 days after everyone is home.

## Why this exists

The Dec 27 backend, security, and infrastructure audit through PR #267 confirmed **4 High**, **5 Medium**, and several Low
findings concentrated in Trips Stage 4 (`nearby-store.ts`), the streaming JPEG sanitizer (`domain/photos.ts`), `/mcp`
rate-limiting and `/mcp/plan-card`, write-once photo uploads, WebSocket lifecycle hardening, Drizzle snapshots, and 2 GB
Lightsail memory headroom.

## High-severity fixes

### 1. Privacy & anti-stalking bypass in `SqliteNearbyStore.preview()`

- **File:** `API/src/infra/db/sqlite/nearby-store.ts:695-725` (exposed via `trips.ts:980-989`, `trip-followers.ts:139-150`,
  and `follow.ts:99-109`).
- **Issue:** `preview()` runs `publicLandForPoint()` on the hunter's private `trip_phone_places` GPS fix, returns
  `vehicleLine` (including last 3 tag characters gated until 3 hours overdue), and executes `findRecipients()` (live nearby
  hunter counts) even when `evalResult.eligibility.ok === false` (`NOT_OVERDUE`, `NOT_OPTED_IN`, `DISABLED`, `SOLO_TRIP`).
- **Fix:** When `!evalResult.eligibility.ok`, skip `publicLandForPoint()` and `findRecipients()` and return empty/zero
  `areaLabel`, `vehicleLine`, `otherGroups`, `hunters`, and `recipientCount`.

### 2. Stage 4 Nearby Asks logic & abuse fixes

- **File:** `API/src/infra/db/sqlite/nearby-store.ts:342-366, 782-995`.
- **Daily re-alert loop:** `evaluateWithDb` loads `existingAskId` but never passes it into `checkNearbyEligibility()`. After
  24 h (`ASK_COOLDOWN_MS`), `runDueAsks` creates a new ask and alerts up to 100 nearby hunters again indefinitely for the same
  `dueNonce`. **Fix:** reject ask creation (manual or auto) if any ask already exists for `(tripId, aboutId, dueNonce)`.
- **Closed/stopped asks still accept sightings:** `answer()` never checks `rec.ask.status === 'open'`. **Fix:** reject with
  conflict/not-open once an ask is cleared or stopped.
- **Unpersisted nearby-ask reports:** `report()` performs no DB write and `getForRecipient` hardcodes `reported: false`,
  allowing one recipient to email the overdue hunter up to 30 times per 10 minutes with no moderation trail. **Fix:** persist
  reports (migration `0055`), deduplicate per `(ask_id, user_id)`, return real `reported` status, and expose to staff review.

### 3. Streaming JPEG sanitizer bypasses

- **File:** `API/src/domain/photos.ts:85-97, 271-285, 343`.
- **Post-SOS metadata stripping bypass:** after the first `SOS` (`0xFF 0xDA`), `createJpegSanitizer` switches permanently to
  raw `scan` pass-through until `EOI`. Because progressive/multi-scan JPEGs (`SOF2`) are accepted, `APP1` (EXIF/GPS/XMP) or
  `COM` segments after the first scan pass straight into S3. **Fix:** parse entropy-coded byte stuffing (`0xFF 0x00`) and RST
  markers (`0xFF 0xD0–0xD7`) so inter-scan markers return to `marker_code` and strip metadata between scans.
- **No SOF dimension / decompression-bomb check:** `len_lo` sets `hasSof = true` without parsing actual height/width bytes,
  letting a 65,535×65,535 JPEG bomb (<100 KB compressed, >12 GB decoded) pass. **Fix:** parse SOF width/height and enforce
  bounds (`1..MAX_PHOTO_DIM` and a max total pixel count); strip embedded thumbnails from `APP0`.

### 4. Unauthenticated `/mcp` rate-limit bypass & `/mcp/plan-card` hardening

- **Files:** `API/src/http/mcp/route.ts:35-52, 73-87, 136-227`, `API/src/http/mcp/plan-card.ts:13-14, 361-379, 488-509`,
  `API/src/app.ts:141-157`.
- **Pre-auth rate-limit bypass:** `publicMcpRateLimit` is skipped whenever `Authorization` is truthy, deferring to
  `allowLinkedUser()` _after_ token verification. **Fix:** apply a per-IP cap even when `Authorization` is present, and
  cap/prune `createUserRateLimiter`'s `buckets` Map (`MAX_COUNTED_KEYS`).
- **JSON-RPC batch challenge:** `inspectJsonRpcToolCall` inspects only the first item in a batch array. **Fix:** inspect
  every item (enforcing the strictest required scope) or reject batches.
- **`/mcp/plan-card` on main origin:** serves HTML with `script-src 'unsafe-inline'`, no `frame-ancestors`, no rate limit,
  and unvalidated `postMessage` `review_url`. **Fix:** remove `GET /mcp/plan-card` if hosts only consume
  `ui://georgiahunts/plan-card` via `registerResource`; otherwise validate `https://` / same-origin `review_url`, check
  `ev.source === window.parent`, replace `'unsafe-inline'` with a script hash, set `frame-ancestors`, and rate-limit it.
- **OAuth discovery:** add `publicRateLimit` and `apiSecurityHeaders` to `/.well-known/oauth-*` in `API/src/app.ts`.

## Medium-severity fixes

### 5. Write-once photo uploads (evidence tampering & race deletion)

- **Files:** `API/src/http/routes/trips.ts:752-773`, `API/src/infra/db/sqlite/trip-photos.ts:185-208`,
  `API/src/infra/db/sqlite/trip-store.ts:754-768`.
- Reject `PUT /:tripId/photos/:photoId` with `409 Conflict` once `uploadedAt !== null` (`full`) or `thumbBytes !== null`
  (`thumb`), or if the parent message is removed or has an open report. Avoid deleting a live key when `completePhotoUpload`
  returns `null` after a concurrent write.

### 6. Live WebSocket `client_id` replay & lifecycle hardening

- **Files:** `API/src/services/trips/live.ts:165-187, 233-267, 303-336, 354-383`, `API/src/http/routes/trips.ts:606-626,
683-718, 843`, `API/src/infra/db/sqlite/trip-messages.ts:29-38`, `API/src/app.ts:27-31, 105-109`.
- Return `{ id, rev, photos, text, at, receivedAt, created }` from `sayTx`, broadcast DB-stored fields, and skip broadcast
  when `created === false` (stops `client_id` replay spoofing and unclamped `at`).
- Re-check `canAccept` inside `attach()` (fixes cap TOCTOU); rate-limit `beat` and malformed JSON frames before Zod parsing;
  use `terminate()` + immediate `removeConn()` on 256 KB backpressure; expand `SESSION_REVOKE_PATHS` to include
  `/api/auth/revoke-session`, `/api/auth/change-password`, `/api/auth/delete-user`, and admin auth endpoints.
- Minor sync fixes: call `tripLive.broadcastNews()` from `API/src/http/routes/home-shortcut.ts:98-104`; fix off-by-one
  `rev + 1` broadcast in `API/src/http/routes/trip-followers.ts:117, 133`; fetch only the deleted message instead of the full
  log in `DELETE /:tripId/messages/:eventId`.

### 7. Migrations, snapshots, `.tmp` sweep, 2 GB memory headroom, & Terraform hardening

- **Drizzle snapshots:** reconcile missing `API/drizzle/sqlite/meta/` snapshots (`0048`, `0051–0054`) so the next
  `drizzle-kit generate` does not attempt to recreate them.
- **Missing FK indexes:** in migration `0055`, add secondary indexes on `ON DELETE SET NULL` FKs from `0053_trip_reports.sql`
  (`reporter_id`, `resolved_by`) and `0054_nearby_asks.sql` (`public_land_id`, `requested_by`, `nearby_answers.user_id`,
  `nearby_answers.event_id`).
- **Temp upload leak:** sweep files >1 h old from `${tripPhotosDir}/.tmp` during daily housekeeping.
- **2 GB Lightsail memory & startup reload:** lower `NODE_OPTIONS=--max-old-space-size=1024` in `deploy/compose.yaml:67, 75`
  to `768` (and/or lower `WS_MAX_TOTAL` from `2000` to ~`500`). Note that reloading all 4 changed hunt-year seed files on
  cold start took **44 s** locally (above Caddy's 30 s `lb_try_duration`); verify healthcheck/readiness behavior on deploy.
- **Terraform S3/IAM hardening:** tighten `infra/terraform/base/server-keys.tf:24-31` (`trip_photos` to `/photos/*` with
  `s3:prefix: ["photos/*"]`), and add a TLS-only bucket policy (`aws:SecureTransport = false`) plus an optional lifecycle or
  storage-size alarm in `infra/terraform/base/storage.tf`.

## Verification

- `npm run check` with new unit/integration tests covering:
  - `preview()` returning zeroed/empty fields when ineligible;
  - no 24 h auto-ask re-alert loop, closed/stopped asks rejecting answers, persisted/deduped nearby-ask reports;
  - multi-scan JPEG post-SOS `APP1`/`COM` stripping, SOF dimension/pixel-bomb rejection, `APP0` thumbnail stripping;
  - `/mcp` pre-auth per-IP limit with fake `Authorization` header, batch challenge handling, `/mcp/plan-card` validation;
  - write-once photo `409 Conflict`, `sayTx` replay skipping broadcast, WS `canAccept` cap & frame rate-limiting;
  - `.tmp` orphan cleanup sweep.
- Verify migration `0055` applies cleanly on fresh and existing seeded DBs (`API/test/infra/db/`).
