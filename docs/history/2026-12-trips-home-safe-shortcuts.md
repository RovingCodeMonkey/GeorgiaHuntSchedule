# Plan: Automatic "home safe" via iOS Shortcuts and Samsung Routines

Status: **Done** (Dec 25, 2026), as one PR (#PRNUM, migration `0050_home_shortcuts`). Left for the owner: trying it on a real iPhone and a real
Samsung, and whether it may ever end an alarm (step 5 of [Trips on real phones](../plans/2026-12-trips-on-real-phones.md)).

> Historical record, kept for the reasoning and how the build differed from the plan. The current rules are in
> [Trips](../architecture/trips.md#home-safe-from-a-phone-apisrcdomainhome-shortcutts-pure) and the screen files for
> [trips](../design/screens/trips.md) and [the account page](../design/screens/accounts-and-admin.md).

## How the build differed

- **It doesn't always mark home safe.** A phone comes home without its owner too: back for something forgotten, still on the Wi-Fi while loading the truck, or carried
  home by someone else. So someone who only said "Leaving" less than 2 hours ago is asked, and someone who never checked in is left alone.
- **It never ends an alarm the others were told about.** They hear that the phone is home, and a person confirms. A wrong "home safe" would stop a search. The owner was asked
  whether it may, and hadn't answered when this was built.
- **A way back for a day** ("We told everyone you're home. Not home?"), which the plan didn't have. Whoever heard it is told that it was wrong.
- **The key only in a header.** The plan also allowed it in the address or the body. Addresses end up in logs and browsers.
- **No "Send test ping".** A test from the page would only show that the page works. The page waits for the phone's own first call instead.
- **Samsung's routines can't call a web address,** as the plan assumed. The steps use the free app HTTP Shortcuts, which a routine can open.
- **The answer is always `{ received: true }`,** so that a found key doesn't tell whether its owner is out.

## Why

Promoted from section 5 of [2026-12-trips-5-phone-app.md](../plans/2026-12-trips-5-phone-app.md). A full native Capacitor /
React Native app requires Apple \$99/yr, Google Play 12-tester/14-day review, macOS code-signing CI, and fragile
background geofencing. By contrast, a personal webhook URL called by **iOS Shortcuts** ("Arrive Home" / "Join Home
Wi-Fi") or **Samsung Routines** delivers ~80% of the primary goal — marking a hunter home safe automatically — in one
small PR with OS-level reliability and zero App Store friction.

## Changes

Files: next migration in `API/drizzle/sqlite/`, `API/src/infra/db/sqlite/data-version.ts`,
`API/src/http/routes/trips.ts`, `API/src/domain/trips.ts`, `Web/src/pages/account/` (or Trips settings section),
`Web/src/trips/`

### 1. Revocable personal shortcut endpoint

- Add a non-public table (or hashed token column on `user_settings`, classified non-public in `data-version.ts`) storing
  a per-user SHA-256 hash of a high-entropy random shortcut token (shown once at creation, revocable and rotatable).
- Add `POST /api/trips/home-shortcut` (accepting the token via `Authorization: Bearer <token>` or URL path/body, never
  query-string logging; strict per-token + per-IP rate limiting).
- Behaviour: idempotently marks the caller "home safe" on their currently active out-trip using Stage 2's check-in
  service; returns a minimal `200`/`204` response leaking no trip names, places, or member info (safe no-op when not
  currently out).

### 2. Settings UI & phone setup guide

- Add a compact section in Account / Trips settings to create, copy (with one-time display), test ("Send test ping"),
  and revoke the personal URL/token.
- Include concise step-by-step instructions for **iOS Shortcuts** (Personal Automation: Arrive Home or Join Home Wi-Fi →
  Get Contents of URL `POST`) and **Samsung Routines** / Android equivalents, plus a clear note that this complements
  (never replaces) manual check-in when leaving a no-signal camp.

## Compatibility & constraints

- Depends on Trips Stage 2 (`feat/trip-checkins` and `feat/trip-overdue`).
- Token is strictly scoped to marking **only the token owner** home safe — never exposes trip reads, member info, or
  other actions.
- Never log the raw token or include it in URLs logged by Caddy/API (prefer header or hash/redact path segment in logs).

## Verification & docs

- API tests: valid token marks active out-trip home safe idempotently, safe no-op when not out, revoked/wrong token
  returns `401`, rate limit enforced, minimal response body, `data-version.test.ts` passes.
- Web component test: create/copy/revoke flow and test ping feedback.
- Manual check on a real iPhone Shortcut and Android routine.
- Update `docs/architecture/trips.md` and `docs/design/screens/trips.md`; move this plan to `docs/history/` on merge
  and run `npm run plans`.
