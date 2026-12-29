---
name: review-checklist
description: This repository's usual mistakes, to check in every code review of a branch or pull request, beside looking for bugs.
---

# Review a change against this repository's rules

Compare with the PR's base: `git diff origin/<base>...HEAD`. Look for ordinary bugs first, then go through the parts below that the
change touches. Report only what you confirmed in the code, with the file, the line, and an input or state that goes wrong.

## Who sees what

- A trip leaves the API only through `visibleTrip` (`API/src/domain/trips.ts`), and for someone at home through `followedTrip`. A plan the viewer may not see is left out, not flagged.
- No location, user or mark in a URL, a server log or a cache key. The rounded `near` a user chose to share is the one exception, and
  searches send the location rounded (`roundPoint`).
- Free days never reach the URL, offline storage or a friend's view.
- `/api/admin/*` checks permissions with `allow()`, never role names. Hunters' names from the Deer Registry are never kept anywhere.

## Who gets in, and what they send

The full rules are in `.claude/rules/security-boundaries.md`; a change to a trust boundary also gets the `security-review` skill.

- A preview for someone ineligible is zeroed or empty, and runs no location or recipient lookup.
- A moderated or uploaded record is written once: overwriting it, or changing a closed or reported one, answers `409`, and a
  replayed `client_id` changes and sends nothing.
- The per-IP rate limit runs before sign-in is checked, whatever headers are sent, and its in-memory maps are bounded.
- An uploaded file is untrusted: size, dimensions, metadata after the first scan and trailing bytes are all checked, with a test.

## Data that goes stale

- A new table is in `PUBLIC_TABLES` or `PRIVATE_TABLES` (`API/src/infra/db/sqlite/data-version.ts`), and a public one has its three
  `data_version` triggers in the same migration. A rebuilt table got its triggers back.
- An applied migration is never edited, and the previous release still works on the new schema.
- Everything a cached answer depends on is in its key (`cachedJson`); an answer that depends on a place or a person passes `null`.
- A new sort key has its value in `HuntFacts`.

## Web

- A new URL key in `searchSchema` is classified in `SAVED_KEYS` (`Web/src/search/saved.ts`).
- Only public queries are kept offline (`shouldDehydratePublicQuery`): nothing about an account, marks, friends or trips.
  The one exception is the trip store (`Web/src/trips/phoneStore.ts`), which signing out empties.
- Signing out clears every private cache bucket, IndexedDB store and query, always, never only when a flag such as
  `tripsOnPhone` is set. A new store or personal query key is cleared by it, with a test.
- Public answers never go stale by themselves: a query that depends on the day has it in its key, from `useToday`.
- Mantine styles come from the component's `.layer.css`, never `@mantine/*/styles.css`.
- New code loads with the page that needs it, so `scripts/bundle-budget.mjs` still passes without a higher budget.
- Screens follow rules 1 to 11 in `DESIGN.md`, and their file in `docs/design/screens/` says what changed.

## Server and deployment

- A setting production changes is also in `deploy/compose.yaml`, `deploy/.env.example` and `.github/workflows/deploy.yml`.
- CPU-heavy work runs in a worker thread, not in a request handler.

## Documents and plans

- What the change made untrue in `AGENTS.md`, `API/AGENTS.md`, `Web/AGENTS.md`, `.claude/rules/`, `.agents/rules/` or `docs/architecture/` is fixed.
- If the PR changes `CLAUDE.md`, `GEMINI.md`, `.claude/`, `.agents/`, `.gemini/`, `docs/architecture/*-sessions.md`, or `scripts/agent-*`, the counterpart for the other AI tools (Claude Code ↔ Antigravity / Gemini CLI) was investigated and either implemented in the same PR, explained as N/A in the PR description, or tracked in a plan (`.claude/rules/agent-tooling.md`).
- The plan's `plan` block is current, `npm run plans` was run, and anything left for later has its own plan.
- A PR that struggled for want of a stronger model has its lesson in `docs/architecture/model-choice.md`, with the guide changed or a reason
  why not. A serious mistake found in this review counts, if a stronger setting would likely have avoided it: say so in the review.
- New behaviour has a test that fails without the change.
