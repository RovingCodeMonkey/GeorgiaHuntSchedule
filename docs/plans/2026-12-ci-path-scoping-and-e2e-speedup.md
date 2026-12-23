# Plan: Smarter CI scoping and faster parallel Playwright runs

<!-- plan
index: Smarter CI scoping and faster parallel Playwright runs
status: Todo
next: Build as `chore/ci-scoping-and-e2e-speedup` (no migration)
mockups: no
build: Opus, medium
gemini: Orchestrator (Neon)
-->

Status: **Todo** (Dec 23, 2026). Phase 0 #4 (do first). One PR, no database migration.

## Why

- `.github/workflows/check.yml` currently uses a single binary `docs_only` boolean (`scripts/docs-only.mjs`). Touching
  any non-Markdown file — even docs-tooling scripts like `scripts/plans-index.*` (PR #202), or `infra/terraform/` —
  forces `API` and `Web` builds, the full ~20-minute Playwright suite, Docker build + practice deploy, and Terraform +
  `bootstrap.sh` to run.
- Pure `Web/` or `API/` PRs also run Terraform + `bootstrap.sh`, and Playwright currently runs both `phone` and
  `desktop` serially on one runner.
- Running `checkout` + `docs-only.mjs` separately across 4 jobs duplicates setup work on every PR.

## Changes

Files: `scripts/ci-changes.mjs`, `scripts/ci-changes.test.mjs`, `.github/workflows/check.yml`, `scripts/docs-only.mjs`
(replaced/removed with its test), `docs/architecture/local-development.md`

### 1. Multi-scope change classifier (`scripts/ci-changes.mjs` + `scripts/ci-changes.test.mjs`)

- Replace the single `docs_only` boolean with per-domain outputs (`app`, `image`, `infra`), while
  `npm run check:docs` (`scripts/*.test.mjs` + `format:check`) **always** runs on every PR (~25 s):
  - **`app`:** `API/**`, `Web/**`, root `package*.json`, `.nvmrc`, `tsconfig*`, runtime/build scripts
    (`scripts/bundle-budget.mjs`, `scripts/precompress.mjs`, `scripts/ports.mjs`, `scripts/proc.mjs`,
    `scripts/with-ports.mjs`), `.github/workflows/check.yml`.
  - **`image`:** `app == true` **or** `Dockerfile`, `.dockerignore`, `deploy/**`, `.github/workflows/*.yml`.
  - **`infra`:** `infra/**`, `deploy/**`, `.github/workflows/*.yml`.
  - Pure docs & docs-tooling PRs (`docs/**`, `*.md`, `(API|Web)/(CLAUDE|AGENTS).md`, `.claude/skills/**`,
    `.claude/rules/**`, `.agents/skills/**`, `.gemini/**`, `scripts/plans-index.*`, `scripts/screenshots.*`,
    `scripts/ci-changes.*`, `scripts/sync-main.*`, `.prettierrc.json`) leave `app=false`, `image=false`, `infra=false`,
    so only `check:docs` runs.
- **Fail-safe rule:** On `workflow_call` (releases on `main`), stacked PRs (`github.base_ref != 'main'`), any
  unrecognized top-level file, empty diff, or git error, **all** flags default to `true`.

### 2. Single shared `changes` job in `.github/workflows/check.yml`

- Run `checkout` (`fetch-depth: 2`) + `node scripts/ci-changes.mjs` once in a ~5 s `changes` job outputting `app`,
  `image`, and `infra`.
- Have `check`, `e2e`, `image`, and `infra` depend on `needs: changes` and use step-level `if:` checks (never
  job-level skips or workflow `paths:` filters) so every required status check still completes green in seconds when
  skipped.

### 3. Parallel Playwright E2E runs (`e2e` job in `.github/workflows/check.yml`)

- Split full Playwright execution into parallel shards (`--project=phone` and `--project=desktop`, or `--shard=1/2` and
  `--shard=2/2`) when `needs.changes.outputs.app == 'true'` to cut full E2E wall clock roughly in half while keeping
  100% test coverage.
- **Branch-protection guardrail:** Preserve the exact required check name
  `Browser tests (Playwright, phone and desktop)` using a tiny aggregator `e2e` job depending on the shards, so no
  GitHub ruleset edits are required.

## Compatibility & constraints

- Zero application code or database migration changes.
- Never use workflow-level `paths:` or `paths-ignore:` filters (they leave required checks waiting forever).
- Keep all required check names identical to the GitHub ruleset.

## Verification & docs

- `node --test "scripts/*.test.mjs"` (including `scripts/ci-changes.test.mjs` covering fail-safe unknown files,
  docs-tooling PRs, infra-only PRs, deploy-only PRs, app-only PRs, stacked PRs, and `workflow_call`) and
  `npm run check:docs`.
- Verify `actionlint` passes on `.github/workflows/check.yml`, and confirm all 4 required checks stay green on:
  1. a docs / scripts-tooling PR (~25 s, Playwright/Docker/Terraform skipped),
  2. an app PR (parallel Playwright + Docker run, `infra` skipped), and
  3. an `infra/` PR (`infra` runs, Playwright + Docker skipped).
- Update `docs/architecture/local-development.md`; move this plan to `docs/history/` on merge and run `npm run plans`.
