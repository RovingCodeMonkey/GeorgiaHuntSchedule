# Plan: Improve CI E2E coverage, workspace scripts, and docs hygiene

<!-- plan
index: Improve CI E2E coverage, workspace scripts, and docs hygiene
status: Todo
next: Build as `chore/ci-scripts-and-repo-hygiene` (no migration)
mockups: no
-->

Status: **Todo** (Dec 16, 2026). Branch: `chore/ci-scripts-and-repo-hygiene` (no database migration).

## Problem & Goals

Repository tooling, CI gates, and documentation assets on `main` (`9eb7db6`) have accumulated several maintenance gaps:

- **No Playwright E2E gate in CI (`.github/workflows/check.yml`):** `check.yml` runs `npm ci`, `npm run check`, and `npm run build` without `npm run test:e2e`, so layout, offline service-worker, or browser regressions can merge unnoticed unless run manually locally.
- **Root formatting relies on workspace hoisting (`package.json`):** `prettier` is listed in `API/package.json` and `Web/package.json` rather than root `package.json`, so formatting/checking root markdown (`docs/plans/*.md`) assumes npm hoisted `./node_modules/.bin/prettier`.
- **Root script blind spots & missing test coverage (`scripts/proc.mjs`, `scripts/stop.mjs`, `scripts/sync-main.mjs`):**
  - `isServerCommand` in `scripts/proc.mjs` matches `tsx` dev/e2e servers, `vite`, and `playwright`, but misses `node dist/index.js` processes launched by `npm start`.
  - `scripts/stop.mjs` has no dedicated unit tests beside `plans-index.test.mjs`, `ports.test.mjs`, and `proc.test.mjs`.
  - `scripts/sync-main.mjs` exits `false` silently when a rebase hits its `step < 200` guard instead of printing diagnostics.
- **Screenshot bloat & documentation overlap (`docs/design/screenshots/`, `DESIGN.md`, `docs/plans/README.md`):**
  - `docs/design/screenshots/` holds 59 committed PNG captures (~16 MB) inflating repository clones.
  - `DESIGN.md` (`~94.5 KB`) still carries a partial `## Where it's going` future roadmap alongside [`docs/plans/README.md`](README.md).

## Changes to make

Files: `.github/workflows/check.yml`, `package.json`, `scripts/proc.mjs`, `scripts/stop.mjs`, `scripts/stop.test.mjs`, `scripts/sync-main.mjs`, `scripts/sync-main.test.mjs`, `docs/design/screenshots/`, `DESIGN.md`

1. **Add Playwright E2E job to `.github/workflows/check.yml`:**
   - Run `npm run test:e2e` on PRs and pushes to `main` (reusing the built artifacts or clean checkout), cache `~/.cache/ms-playwright`, set explicit job `timeout-minutes`, and upload `Web/playwright-report` / `Web/test-results` traces when `failure()`.
2. **Declare root `prettier` & format check (`package.json`):**
   - Add `prettier` to root `devDependencies` matching workspace versions (`^3.10.1`) and add a root formatting check script covering `docs/` and `scripts/` in `npm run check` or `check.yml`.
3. **Harden root lifecycle scripts (`scripts/proc.mjs`, `scripts/stop.mjs`, `scripts/sync-main.mjs`):**
   - Extend `isServerCommand` in `scripts/proc.mjs` to match `node ... dist/index.js` inside the active checkout so `npm run stop` terminates orphaned `npm start` processes reliably.
   - Add `scripts/stop.test.mjs` covering `stop.mjs` slot/PID matching and safety boundaries (never stopping non-checkout listeners).
   - Emit a clear stderr message in `scripts/sync-main.mjs` if the 200-step rebase loop aborts, plus unit coverage for `rebase` step-limit handling.
4. **Trim `docs/design/screenshots/` and consolidate future-roadmap docs (`DESIGN.md`, `docs/`):**
   - Audit the 59 screenshots in `docs/design/screenshots/`: remove obsolete/redundant captures (moving active references to compact PNG/WebP or pruning pre-redesign duplicates) so future clones stay lean.
   - Move remaining future-only notes in `DESIGN.md`'s `## Where it's going` section cleanly into [`docs/plans/`](README.md) so `DESIGN.md` remains the authoritative record of shipped UI behavior and invariants.

## Compatibility & coordination

- Zero runtime application, SQLite, or API changes.
- Coordinate `.github/workflows/check.yml` changes with [`2026-12-aws-deployment.md`](2026-12-aws-deployment.md) (which calls `check.yml` as a reusable workflow in `release.yml`), and coordinate [`2026-12-friends-e2e-timeout.md`](../history/2026-12-friends-e2e-timeout.md) (done) BEFORE making `test:e2e` blocking in CI so known flaky tests do not block PRs!

## Verification & docs

- Run `node --test "scripts/*.test.mjs"` (confirming new `stop.test.mjs` / `sync-main.test.mjs` cases pass).
- Run `npm run check`, `npm run build`, and `npm run test:e2e`, and validate `.github/workflows/check.yml` via a real PR run on GitHub Actions.
- Move this plan to `docs/history/` once merged and run `npm run plans`.
