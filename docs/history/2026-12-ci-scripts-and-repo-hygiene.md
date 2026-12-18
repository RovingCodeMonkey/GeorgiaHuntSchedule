# Plan: Improve CI E2E coverage, workspace scripts, and docs hygiene

Status: **Done** (Dec 17, 2026), as `chore/ci-scripts-and-repo-hygiene`, stacked on `fix/friends-e2e-timeout` (no
database migration).

> Historical record, kept for why CI, the root scripts and the screenshot rules work the way they do. The current rules
> are in [CLAUDE.md](../../CLAUDE.md), [README.md](../../README.md) and the scripts' own tests; read those, not this,
> before changing them.

## How the build differed

- **No screenshots were pruned.** The audit found all 67 pictures in `docs/design/screenshots/` (17 MB) named in
  DESIGN.md, so none was obsolete. Deleting or recompressing them would not make clones smaller either: git keeps
  every committed version, and a recompressed copy only adds a new one. Instead, `scripts/screenshots.test.mjs`
  (run by `npm run check`) stops the folder from growing: every picture must be named in DESIGN.md, every name there
  must exist, and each must be 1.25 MB or less. Shrinking what is already in history would need a history rewrite,
  which pushes here never do.
- **`npm start`'s server has a relative command line** (`node dist/index.js`, run from `API/`), so it can't say which
  checkout it belongs to. `isServerCommand` (`scripts/proc.mjs`) now matches `node [<…>/API/]dist/index.js`, but never
  a package's own `node_modules/<pkg>/dist/index.js`. `npm run stop` stops such a server only when it holds one of the
  checkout's own slot ports. Anything else on those ports is still reported and left alone.
- **`stop.mjs` gained pure helpers for its tests:** `orphanServers`, `portHolders` and the exported `portsOf`.
  `scripts/stop.test.mjs` covers slot ports, this process, editors, other folders, the main checkout against
  worktrees, and unreadable command lines.
- **`sync-main.mjs`'s rebase loop is `continueRebase`,** which takes its git steps as arguments so the 200-step guard
  can be tested. When the limit is reached it writes to stderr that the rebase is still in progress, and how to
  finish it or abort it.
- **Root Prettier** has its own `.prettierrc.json` (the workspaces' settings) and `npm run format:check`, run by
  `npm run check`. It checks the root `*.md` files, `docs/`, `scripts/` and `.github/`.
- **The e2e job** caches `~/.cache/ms-playwright` by Playwright version. On a cache hit it only installs Chromium's
  system libraries. It has a 45-minute timeout and uploads `Web/playwright-report/` (written only on CI) and
  `Web/test-results/` when it fails. Whether the job blocks merging is a GitHub ruleset setting, not part of the repo.
- **Fonts on the runner.** The first CI run failed three layout tests: the phone header with the account menu, on
  both projects, and the desktop table at 1280px. Ubuntu resolves the app's `system-ui` to DejaVu Sans, which is far
  wider than any phone's font. The job now installs Roboto (Android's font) and makes fontconfig prefer it for
  `system-ui` and `sans-serif`, so the layout tests measure the text a phone shows. Everything else passed on the
  first run (150 tests, 13 minutes), including the friends test in 12 s.
- **DESIGN.md's "Where it's going"** now only points to `docs/plans`. Its open questions moved to
  [the open design questions plan](../plans/2026-12-design-open-questions.md), which is Parked. The "don't name
  Georgia" rule became rule 11 under "Rules a design must keep".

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
  - `DESIGN.md` (`~94.5 KB`) still carries a partial `## Where it's going` future roadmap alongside [`docs/plans/README.md`](../plans/README.md).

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
   - Move remaining future-only notes in `DESIGN.md`'s `## Where it's going` section cleanly into [`docs/plans/`](../plans/README.md) so `DESIGN.md` remains the authoritative record of shipped UI behavior and invariants.

## Compatibility & coordination

- Zero runtime application, SQLite, or API changes.
- Coordinate `.github/workflows/check.yml` changes with [`2026-12-aws-deployment.md`](../plans/2026-12-aws-deployment.md) (which calls `check.yml` as a reusable workflow in `release.yml`), and coordinate [`2026-12-friends-e2e-timeout.md`](2026-12-friends-e2e-timeout.md) (done) BEFORE making `test:e2e` blocking in CI so known flaky tests do not block PRs!

## Verification & docs

- Run `node --test "scripts/*.test.mjs"` (confirming new `stop.test.mjs` / `sync-main.test.mjs` cases pass).
- Run `npm run check`, `npm run build`, and `npm run test:e2e`, and validate `.github/workflows/check.yml` via a real PR run on GitHub Actions.
- Move this plan to `docs/history/` once merged and run `npm run plans`.
