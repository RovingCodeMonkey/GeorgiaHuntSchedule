# Security review skill, trust-boundary rules, and automated CI ratchets

Status: **Done** (Dec 29, 2026), in two PRs without a migration: #270 (the rules and the `/security-review` skill) and
`chore: guard the security rules with tests` (the CI ratchets).

> Historical record, kept for the reasoning. The current rules are in
> [the security boundary rules](../../.claude/rules/security-boundaries.md), [the request rules](../../.claude/rules/api-http.md) and
> [the plans' README](../plans/README.md#a-model-and-effort-for-each-pr).

## How PR 2 differed

- **The rate-limit test found a gap, closed in the same PR:** `/api/auth/*` had only Better Auth's limits, which count each path
  apart. Someone who made up a new path every time was never refused. Those addresses now have the public limit too, with a count
  of their own. The PR's security review then found that Better Auth still keeps a row for each path, 33 KB for the longest, so
  one address could write 14 GB a day: a path of over 200 characters now gets a 404 first.
- **Staff addresses** (`/api/admin/*`) have no limit per address, as before: they refuse everyone but staff first, and staff changes
  are counted per user. The test asks each of them as a stranger, and names the few public addresses without a limit by method and
  path, each with its reason.
- **The sign-out test runs the real thing:** it fills every database and cache, signs out in the app's own menu, and gives the page's
  messages to the real service worker. It covers all of `Web/src`, not only the two folders the plan names.
- **Migrations:** also that each snapshot was made from the one before, and that the journal's times go up, as a migration older than
  the last one that ran is skipped without a word.
- **GitHub's settings:** every workflow's secrets and variables, not only the deploy's, and both ways, so a row whose setting is gone
  doesn't stay either.
- **Abuse cases** are checked in a file of their own, `scripts/plan-abuse-cases.test.mjs`. The only plan without them was
  [staff imports as background jobs](../plans/2026-12-staff-background-jobs.md), which has them now.

## Why this exists

The Dec 27 architecture and security audit through PR #267 showed that existing automated ratchets
(`admin-permissions.test.ts`, `shouldDehydratePublicQuery`, `mantineStyles.test.ts`, `scripts/deploy-settings.test.mjs`) kept
**100%** of their guarded areas clean. Every High-severity bug appeared on brand-new trust boundaries added in PRs #240–#267
(Stage 4 nearby asks, streaming JPEG parsing, `/mcp` rate-limiting, live WebSockets, and client photo caching) due to three
gaps:

1. **Happy-path-only specs and tests** instead of explicit negative/abuse cases (ineligible previews, multi-scan JPEGs, fake
   `Authorization` headers, closed asks, 24 h re-alerts, sign-out without active trips).
2. **Checklist anchoring:** `.agents/skills/review-checklist/SKILL.md` only listed four historical privacy checks, so newer
   threat classes were easy to miss.
3. **Manual opt-in / allowlist patterns** (`dropPersonalQueries` prefix lists, `tripsOnPhone`-gated sign-out cleanup,
   `SESSION_REVOKE_PATHS` URL lists, header-skipped rate limiting) instead of default-deny chokepoints.

## What is automatic vs. manual

| Layer                          | Trigger                                            | What runs                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CI & local `npm run check`** | **Automatic** on every PR                          | Route pre-auth rate-limit inventory, client sign-out storage cleanup ratchet, Drizzle snapshot parity, `deploy.yml` ↔ `infra/terraform/README.md` / `runbook.md` env-doc parity, and `Careful`/`Critical` plan `## Abuse and failure cases` lint.                                                                                                                                                                                     |
| **Rules & agent workflow**     | **Automatic** during editing / shipping            | Path-scoped `.claude/rules/security-boundaries.md` + `.agents/rules/security-boundaries.md` auto-load whenever a trust-boundary file is touched (0 tokens on routine UI PRs). `build-plan` enforces negative tests for `Careful`/`Critical` plans. `ship-pr` detects trust-boundary diffs and adds a **"Security review required before merge"** block to the PR body. Claude's lead session runs `/security-review` before stacking. |
| **Cross-model red-team pass**  | **Manual** (1 line, `Careful`/`Critical` PRs only) | Run `/security-review #N` in a fresh thread of the _other_ AI family (Claude ↔ Antigravity) before merging — one vendor's tool cannot spawn the other automatically.                                                                                                                                                                                                                                                                  |

## Build order

Two PRs, no migration:

1. `chore/security-review-gates` (Sonnet, high / Helium, high) — **do first**, before the Priority 1 hardening PRs so its
   rules and `/security-review` skill protect them.
2. `chore/security-ratchet-guards` (Opus, medium / Orchestrator (Neon)) — **right after** the Priority 1 ops-docs, backend
   hardening, and frontend privacy PRs merge (so the new ratchet tests start green without bundling unrelated fixes).

### PR 1: `chore/security-review-gates` (Sonnet, high / Helium, high)

1. **Path-scoped trust-boundary rule (`.claude/rules/security-boundaries.md` + `.agents/rules/security-boundaries.md`):**
   - Register `.claude/rules/security-boundaries.md` in the `Rules by path` table in `AGENTS.md` and wrap it via
     `.agents/rules/security-boundaries.md` (`trigger: glob` + `@[Security boundaries](../../.claude/rules/security-boundaries.md)`).
   - Scope strictly to trust-boundary paths (0 tokens on routine UI/search PRs):
     - `API/src/http/mcp/**`, `API/src/infra/auth/**`, `API/src/services/trips/**`
     - `API/src/http/routes/trips.ts`, `API/src/http/routes/trip-followers.ts`, `API/src/http/routes/follow.ts`,
       `API/src/http/routes/nearby.ts`, `API/src/http/routes/home-shortcut.ts`
     - `API/src/domain/photos.ts`, `API/src/infra/db/sqlite/nearby-store.ts`, `API/src/infra/db/sqlite/trip-photos.ts`,
       `API/src/infra/db/sqlite/trip-messages.ts`, `API/src/infra/db/sqlite/trip-report-store.ts`
     - `Web/src/sw/**`, `Web/src/trips/**`, `Web/src/components/layout/AccountMenu.tsx`, `Web/src/marks/useMarks.ts`
   - Encode the **default-deny chokepoint rules**:
     - Ineligible, disabled, or non-member previews return zeroed/empty fields without running location or recipient lookups.
     - Baseline per-IP rate limits run _before_ auth (never skipped when an `Authorization` header is present); in-memory
       rate-limit/tracking maps must be bounded/pruned.
     - Session revocation hooks auth lifecycle events rather than hardcoded URL path lists.
     - Sign-out unconditionally clears all non-precache Cache Storage buckets, user IndexedDB stores, and personal query
       caches (never gated on UI flags like `tripsOnPhone`).
     - Mutations touching moderated/uploaded records enforce write-once and closed-state checks (`409` on overwrite/closed).
     - Avoid hand-rolling binary parsers for untrusted uploads without adversarial fixtures (multi-scan, trailing bytes,
       dimension bombs) or a battle-tested decoder (e.g., `sharp` with `limitInputPixels`).
2. **New `/security-review` skill (`.agents/skills/security-review/SKILL.md` + `.claude/skills/security-review/SKILL.md`):**
   - Register `'security-review'` in `SKILLS` in `scripts/agent-docs.test.mjs`.
   - Focused adversarial red-team checklist run in a fresh session (ideally cross-model: Claude ↔ Antigravity) against
     `git diff origin/<base>...HEAD`.
   - Explicitly hunts for:
     - Privacy/anti-stalking leaks on ineligible previews and follower/link endpoints.
     - Auth, scope, and rate-limit bypasses via spoofed headers, JSON-RPC batches, or unguarded `.well-known` routes.
     - Replay, duplicate, closed-state, and evidence-tampering mutations (uploads, `client_id` replays, reports, webhooks).
     - Untrusted binary, URL (`javascript:`), XSS, and iframe/`postMessage` inputs.
     - Sign-out and offline residue across Cache Storage, IndexedDB, and in-memory query caches.
     - 2 GB Lightsail resource bounds (unbounded Maps, WebSocket caps/backpressure, repeat alert loops, `.tmp` leaks).
3. **Update shared workflow skills, session guides, and plan rules:**
   - **`.agents/skills/review-checklist/SKILL.md`:** expand `## Who sees what` and `## Web` with concise checks for ineligible
     preview zeroing, write-once/closed-state mutations, pre-auth IP rate limits + bounded Maps, unconditional sign-out
     cleanup, and untrusted upload validation.
   - **`.agents/skills/build-plan/SKILL.md`:** for `Careful` or `Critical` plans, verify a `## Abuse and failure cases`
     section exists and require negative tests covering every listed case in the same PR.
   - **`.agents/skills/ship-pr/SKILL.md`:** detect diffs touching trust-boundary paths (or `Careful`/`Critical` plans),
     insert a visible **"Security review required before merge"** block in the PR body, and remind the author to run
     `/security-review` in a fresh (ideally cross-model) session before merging or stacking.
   - **`docs/architecture/claude-code-sessions.md` & `docs/architecture/antigravity-sessions.md`:** document running
     `/security-review` on `Careful`/`Critical` PRs before stacking the next PR, recommending cross-model review
     (Claude ↔ Antigravity) on new trust boundaries.
   - **`docs/plans/README.md`:** document the required `## Abuse and failure cases` section for active `Careful`/`Critical`
     plans under `## Status` / `## A model and effort for each PR`.

PR 1 also covers `API/src/app.ts` (the session revocation list) and `API/src/http/middleware/**` (sign-in checks and rate
limits), which the list above left out though two of its rules are written there.

### PR 2: `chore/security-ratchet-guards` (Opus, medium / Orchestrator (Neon))

1. **API route rate-limit inventory test (`API/test/http/`):** introspect registered HTTP routes and assert every
   non-health/non-static public, auth, MCP, and `.well-known` route enforces pre-auth per-IP rate limiting that cannot be
   skipped by sending an arbitrary `Authorization` header.
2. **Client sign-out storage cleanup ratchet test (`Web/test/`):** scan all Cache Storage bucket names and IndexedDB database
   names declared in `Web/src/sw/` and `Web/src/trips/` and assert every non-precache private store is cleared
   unconditionally on sign-out (independent of `tripsOnPhone`).
3. **Drizzle snapshot parity test (`scripts/`):** verify every `API/drizzle/sqlite/00*.sql` migration has a matching entry
   in `API/drizzle/sqlite/meta/_journal.json` and a corresponding `meta/00*_snapshot.json` file.
4. **Ops-doc env parity test (`scripts/deploy-settings.test.mjs`):** extend the existing `deploy.yml` ↔ `compose.yaml` ↔
   `env.ts` check so every production secret/variable in `.github/workflows/deploy.yml` is also documented in
   `infra/terraform/README.md` (permanently preventing missing deploy keys like `TRIP_PHOTOS_*` and `VAPID_*`).
5. **Plan abuse-matrix lint (`scripts/plans-index.mjs` or `scripts/agent-docs.test.mjs`):** require active (`Todo` or
   `In progress`, non-`later:`) plans rated `Careful` or `Critical` (`Opus, high` + `Neon, high`/`Neon, extra`) to include a
   `## Abuse and failure cases` heading, adding it to any remaining active `Todo` `Critical` plan (such as
   `docs/plans/2026-12-staff-background-jobs.md`) in the same PR.

## Verification

- **PR 1:** `npm run check:docs` (validates `scripts/agent-docs.test.mjs` for the new `security-review` skill,
  `.claude/rules/security-boundaries.md`, `.agents/rules/security-boundaries.md`, and `AGENTS.md` table, plus Prettier).
- **PR 2:** `npm run check` (all new ratchet tests pass and demonstrably fail when a route, private cache, migration,
  deploy secret/var, or `Critical` plan omits the required safeguard).
