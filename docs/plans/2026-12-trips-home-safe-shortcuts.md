# Plan: Automatic "home safe" via iOS Shortcuts and Samsung Routines

<!-- plan
index: Automatic "home safe" via iOS Shortcuts and Samsung Routines
status: Todo
next: After Trips stage 2, build as `feat/trip-home-shortcut` (next free migration)
mockups: no
build: Opus, medium
gemini: Orchestrator (Neon)
-->

Status: **Todo** (Dec 23, 2026). Integrated into Phase 5 (right after Trips Stage 2). One PR, next free migration
(revocable personal shortcut token).

## Why

Promoted from section 5 of [2026-12-trips-5-phone-app.md](2026-12-trips-5-phone-app.md). A full native Capacitor /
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
