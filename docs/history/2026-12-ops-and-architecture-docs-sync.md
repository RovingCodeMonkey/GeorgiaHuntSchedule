# Ops, runbook, architecture, and design docs sync

Status: **Done** (Dec 28, 2026, PR #272, `docs/ops-and-architecture-sync`, no migration).

> Historical record, kept for the reasoning. The current rules are in the files it changed; how the build differed is at the end.

## Why this exists

Runtime configuration (`API/src/config/env.ts`, `deploy/compose.yaml`, `deploy/.env.example`, `.github/workflows/deploy.yml`,
and `infra/terraform/base/*.tf`) stayed in sync through PR #267, but several operator guides, architecture docs, design
briefs, and agent-tooling notes drifted behind PRs #239–#267.

Most importantly, `infra/terraform/README.md` omits the 4th S3 bucket (`ga-hunts-trip-photos`) and the `TRIP_PHOTOS_*` /
`VAPID_*` deployment keys — following it on first deploy would silently write production trip photos to ephemeral local disk.

## Scope

### 1. Operator & deployment guides (fix before first deploy)

- **`infra/terraform/README.md`:**
  - Change `"Three S3 buckets"` (line 8) to **four** (`tfstate`, `db`, `sources`, `trip-photos`).
  - Add `trip-photos` to the pre-apply `head-bucket` 404 check (lines 27, 30).
  - Add `TRIP_PHOTOS_ACCESS_KEY_ID`, `TRIP_PHOTOS_SECRET_ACCESS_KEY`, and `VAPID_PRIVATE_KEY` to **Secrets, in the production
    environment** (lines 86–93).
  - Add `TRIP_PHOTOS_BUCKET`, `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`, `ASSISTANTS`, and `NEARBY_ASKS` to **Variables**
    (lines 96–111), and align variable scope instructions (environment vs. repository) with `docs/ops/runbook.md`.
- **`docs/ops/runbook.md`:**
  - Add `["trip_photos"]` key rotation (`TRIP_PHOTOS_ACCESS_KEY_ID` / `TRIP_PHOTOS_SECRET_ACCESS_KEY`) to `Change a key or
secret` (lines 485–486).
  - Document toggling `ASSISTANTS` (enabling `/mcp` after the tunnel test) and the `NEARBY_ASKS=off` emergency kill switch.
  - Add `TRIP_PHOTOS_BUCKET` + keys to `First deploy` (lines 65–93).
  - Add lookup-table rows at the top (lines 7–25) for `Notifications on phones`, trip photo key rotation, and feature switches.
  - Note in `Requests about an account` (lines 430–433) that deleting an account deletes trip photos immediately from the
    unversioned S3 bucket and unlinks AI assistants.
- **`docs/ops/launch-checklist.md`:**
  - Check off the 4 merged items in `Built and merged` (lines 12–16): Phase 0, Open registration, About/privacy/terms/alarms,
    and Caching/hunt-seed drift/security follow-ups.
  - Update `The words` (lines 22–24) to note that `API/src/domain/site-pages.ts` gained Trips Stage 3–4 (messages, photos,
    moderation, nearby asks) and AI assistant copy after Dec 25 and needs owner re-approval (also check `SITE_TEXT_DATE`).
- **`docs/plans/2026-12-aws-deployment.md`:**
  - Add the 4th S3 bucket (`ga-hunts-trip-photos`) and `trip_photos` IAM user to Section 3.3 `base` summary (lines 166–170).
  - Update the Caddyfile snippet (line 218) from `lb_try_duration 15s` to `30s` to match `deploy/caddy/Caddyfile:13`.

### 2. Architecture docs

- **`docs/architecture/trips.md`:**
  - Add Stage 4 (`feat/ask-other-groups`, PR #267) to `Built so far` (lines 6–13), `## Routes` (`API/src/http/routes/nearby.ts`
    and `trips.ts:982-1001`), `## Web` (`/trips/seen/$askId` `SeenPage`, `/t/stop-ask` `StopAskPage`, `AskSheet`), and
    `## Tests`.
  - Replace the stale 30 s polling description of `useTripLive` (line 337) with live WebSocket sync plus polling fallback.
- **`docs/architecture/web-features.md`:**
  - Update `useTripLive` (line 158) from 30 s polling to WebSockets + fallback, note the `src/trips/core/` split, and add
    Stage 3 (Messages/WS/Photos/Reports) and Stage 4 (`SeenPage`, `StopAskPage`).
  - Add `/seasons` and `/seasons/$animal` to `useWholeTitle` / `/hunt/$state` children (lines 191, 193), and add `ReportsPage`
    (`/admin/reports`) under `Admin UI` (lines 249–258).
- **`docs/architecture/api-auth-and-social.md`:**
  - Note `stores.trips.suspendUser(id)` on disabling a user and add `/api/admin/reports` (line 30).
  - Add `allow_nearby_asks` and `receive_nearby_asks` to `GET/PUT /api/me/profile` (line 60) and `trip_invites` to
    `MeUser.notices` (line 61).
- Update `docs/architecture/README.md` sizes/headings if changed (enforced by `scripts/agent-docs.test.mjs`).

### 3. Design briefs (`DESIGN.md` and `docs/design/screens/`)

- Add screen briefs/entries for `/plan` (`Web/src/pages/PlanPage.tsx`), `/link-assistant`
  (`Web/src/pages/LinkAssistantPage.tsx`), and `LinkedAssistantsSection` (`Web/src/pages/account/LinkedAssistantsSection.tsx`
  in `docs/design/screens/accounts-and-admin.md`).
- Update `DESIGN.md` overview (line 30) to mention Season pages, `/ai-assistant`, `/plan`, `/about`, `/privacy`, and `/terms`,
  and update the Trips row (line 54) through Stage 4.
- Update `docs/design/screens/trips.md` (`Where things live`, line 218) to reflect `Web/src/trips/core/` plus `live.ts`,
  `photos.ts`, `nearby.ts`, and `copies.ts`.
- Add Stage 4 switches (`allow_nearby_asks`, `receive_nearby_asks`) to `docs/design/screens/marks-and-friends.md`
  (lines 103–105).

### 4. Dual-agent polish & local DX note

- Fix `API/AGENTS.md:7`, which still claims only Claude Code auto-loads path rules (contradicting `AGENTS.md:32` and
  `GEMINI.md:7` — Antigravity auto-loads `.agents/rules/`).
- Update `.agents/skills/build-plan/SKILL.md:39` to note Claude Code and Antigravity already auto-load workspace/path rules
  (avoiding redundant reads).
- Update `.agents/skills/ship-pr/SKILL.md:52` to include an Antigravity `Built with:` example alongside Claude Code's.
- Update `.claude/rules/api-http.md:7` and `.agents/rules/api-http.md:4` from barrel file `API/src/domain/stores.ts` to
  `API/src/domain/stores/**`.
- In `scripts/agent-docs.test.mjs`, add a glob-equality check between `.claude/rules/*.md` (`paths:`) and
  `.agents/rules/*.md` (`globs:`).
- Note in `docs/architecture/local-development.md` that `lint -w Web` can hit Node's default 2 GB heap under 5-way
  `check:static` locally (`NODE_OPTIONS=--max-old-space-size=4096` avoids local OOM).

## Verification

- `npm run check:docs` (runs all `scripts/*.test.mjs`, including `agent-docs.test.mjs`, plus `npm run format:check`).
- Docs-only PR (plus optional `scripts/agent-docs.test.mjs` guard): verify CI takes the fast docs path where expected.

## How the build differed

- Trip photos without the S3 settings are not on "ephemeral" disk: they sit in the server's data volume, and a rebuild loses them.
- `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT` and `CONTACT_EMAIL` stay in the `production` environment, as the runbook says; the README now
  names them as the exception to repository variables, and which variables must stay repository ones.
- Stage 4 has a section of its own in `trips.md`; its paragraph had stood under "Tables".
- The hook an open trip uses is `useTripLiveConnection`. The old `useTripLive` is unused, and the
  [trips frontend plan](../plans/2026-12-trips-frontend-privacy-and-reliability.md) removes it.
- The plan review page is briefed in `ai-assistant.md`, the linking page and the account section in `accounts-and-admin.md`.
- The note about lint running out of heap is as the plan reported it; it was not reproduced.
