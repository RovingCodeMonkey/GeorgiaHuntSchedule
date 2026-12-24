# Plan: Optimize repo for Claude Code and Antigravity (Gemini)

Status: **Done** (Dec 23, 2026), as PRs #204 and #PRNUM (no migration).

> Historical record, kept for the reasoning. The current rules are in [AGENTS.md](../../AGENTS.md) and
> [Local development](../architecture/local-development.md).

## Why

The Dec 23 review of the repo's AI-assisted workflow found strong Claude Code foundations (PRs #182, #184, #185), but
also concrete drift, guardrail holes, and hard blockers for Antigravity (Gemini):

- Only `CLAUDE.md` files and `.claude/skills/` exist — Gemini starts blind without `AGENTS.md` / `GEMINI.md` /
  `.gemini/settings.json` / `.agents/skills/`.
- `.claude/skills/build-plan/SKILL.md` commands agents to halt on any non-Opus/Sonnet model.
- `scripts/proc.mjs:54` hardcodes `.claude/worktrees/` and `EnterWorktree` / `.worktreeinclude` are Claude-only.
- `API/CLAUDE.md` crept back to 13.7 KB (10 lines >400 chars), `docs/architecture/web-features.md` regressed past the
  800-char line rule (3 lines >800 chars, max 1,257 chars), and there is no `docs/architecture/README.md` TOC.
- `.claude/settings.json` omits `terraform apply`/`destroy`, `.env.*`, `*.tfstate*`, `*.tfvars`, `ga-hunts-*`, and
  `--force-with-lease` from `deny`, and has no `PreToolUse` `main`-branch guard or `code-review` skill.
- Local `npm run check` runs API and Web sequentially (~4 min) and skips CI's `build` + `bundle-budget`.

## Changes

### PR 1: `chore/dual-agent-instructions`

Claude: `Opus, medium`. Antigravity: `Orchestrator (Neon)`. No migration.

- **Single source of truth for instructions (`AGENTS.md`, `API/AGENTS.md`, `Web/AGENTS.md`):**
  - Move vendor-agnostic rules into crisp `MUST`/`NEVER` bullets with deduplicated toolchain/privacy text and one
    unified Verification Matrix table (Docs / API / Web / Deploy / Infra / Pre-PR).
  - Replace `CLAUDE.md`, `API/CLAUDE.md`, and `Web/CLAUDE.md` with thin `@AGENTS.md` shims (plus brief Claude-only
    notes in root `CLAUDE.md` for `EnterWorktree`, `/clear`, `/compact`, `/effort`).
- **Gemini / Antigravity discovery (zero duplication):**
  - Add thin root `GEMINI.md` (`@./AGENTS.md` plus Gemini/Antigravity notes: `npm run worktree`, read
    `docs/architecture/README.md` first, read `gemini:` tier).
  - Add committed `.gemini/settings.json` (`context.fileName: ["GEMINI.md", "AGENTS.md", "CLAUDE.md"]` and a
    `SessionEnd` hook calling `node scripts/stop.mjs --session-end`).
  - Add `.geminiignore` excluding `.env*` (negating `!.env.example`), `API/data/*.db*`, `API/data/*.pdf`,
    `API/data/source-archive/`, `infra/terraform/*.tfstate*`, `infra/terraform/**/*.tfvars`, `**/ga-hunts-owner*`, and
    `**/ga-hunts-deploy*`. Update `.gitignore` to allow `!/.gemini/settings.json`.
- **Architecture doc hygiene (`docs/architecture/README.md`, `docs/architecture/web-features.md`, `scripts/`):**
  - Add `docs/architecture/README.md` routing table listing all 9 architecture files, their `##` headings, and sizes.
  - Break the >800-char lines in `docs/architecture/web-features.md` (lines 28, 157, 166) and add a `scripts/` test
    enforcing the 800-char line rule from #184.
- **Path-scoped Claude rules (`.claude/rules/`):**
  - Move narrow domain rules (migrations, parser, admin security, `infra/`/`deploy/`) out of `API/CLAUDE.md` /
    `API/AGENTS.md` into `.claude/rules/*.md` with `paths:` globs to bring `API/AGENTS.md` back down to ~5 KB.
- **Portable, Windows-safe skills (`.agents/skills/` + `.claude/skills/`):**
  - Store canonical `build-plan`, `ship-pr`, and new `code-review` skills under `.agents/skills/<name>/SKILL.md` (no
    raw git symlinks, which break on Windows). Keep thin `.claude/skills/<name>/SKILL.md` wrappers or add a parity
    check in `scripts/` run by `npm run check:docs`.
  - Update `build-plan/SKILL.md` so the strict Opus/Sonnet halt applies only inside Claude Code; on Antigravity/Gemini,
    report the `gemini:` recommendation and proceed without halting.
  - In `code-review/SKILL.md`, encode repo failure modes: `visibleTrip`, `PUBLIC_TABLES`/`data_version`, `SAVED_KEYS`,
    `shouldDehydratePublicQuery`, Mantine `.layer.css`, `bundle-budget`, `DESIGN.md` rules 1–11, `deploy/compose.yaml`
    env sync, and `plans` metadata.
- **Fast docs-only CI & formatting (`scripts/ci-changes.mjs`, `scripts/ci-changes.test.mjs`, `package.json`):**
  - Add `AGENTS.md`, `GEMINI.md`, `(API|Web)/AGENTS.md`, `.agents/skills/**/*.md`, `.gemini/skills/**/*.md`, and
    `.claude/rules/**/*.md` to `scripts/ci-changes.mjs` (+ tests).
  - Add `API/AGENTS.md`, `Web/AGENTS.md`, `.agents/skills`, `.claude/settings.json`, and `.gemini/settings.json` to
    root `format:check`.

#### How PR 1 differs from the list above

Checked against the tools' own documentation on Dec 23, 2026:

- **`GEMINI.md` doesn't import `AGENTS.md`, and `context.fileName` is `["AGENTS.md", "GEMINI.md"]`.** Gemini CLI loads every file named
  there, and Antigravity loads both by itself, so an import (or naming `CLAUDE.md` too) would load the same text two or three times.
- **The review skill is `review-checklist`, not `code-review`.** A project skill named `code-review` replaces Claude Code's own
  `/code-review`, which every PR here relies on.
- **Antigravity opened at the root doesn't load `API/AGENTS.md` or `Web/AGENTS.md`,** and neither Gemini tool loads `.claude/rules/`.
  `GEMINI.md` and the table in `AGENTS.md` tell them to open those files.
- **`.gemini/settings.json` and `.geminiignore` haven't been tried in the tools,** which aren't installed on the owner's computer as far
  as a session can tell. Run `/memory show`, `/skills list` and `/hooks panel` once in Gemini CLI before relying on them.

### PR 2: `chore/agent-guardrails-and-fast-checks`

Claude: `Opus, medium`. Antigravity: `Orchestrator (Neon)`. No migration.

- **Harden `.claude/settings.json`:**
  - Add `Bash(terraform apply*)`, `Bash(terraform destroy*)`, `Read(**/.env.*)` (keeping `.env.example` allowed),
    `Read(**/*.tfstate*)`, `Read(**/*.tfvars)`, `Read(**/ga-hunts-owner*)`, `Read(**/ga-hunts-deploy*)`,
    `--force-with-lease`, and `--force-if-includes` to `permissions.deny`.
  - Add a safe `permissions.allow` baseline (`npm run check*`, `npm run plans*`, `npm run ports`, `git status/diff/log`,
    `gh pr list/view/checks`).
  - Add `PreToolUse` hooks blocking `Edit|Write`/`git commit` on `main` and `sed -i`/heredocs targeting
    `.ts`/`.tsx`/`.mjs`.
  - Add a `SessionStart` hook printing current branch, port slot, and warning if `node_modules` is missing.
- **Tool-agnostic worktrees (`scripts/worktree.mjs`, `scripts/proc.mjs`):**
  - Add `npm run worktree -- <name> [base]` (`scripts/worktree.mjs`) creating `.worktrees/<name>`, copying
    `.worktreeinclude` (`API/.env`) without any model reading secrets, allocating a port slot, and running `npm ci`.
  - Fix `scripts/proc.mjs:54` to exclude all worktrees dynamically via `git worktree list --porcelain` instead of
    hardcoding `.claude/worktrees/`. `GEMINI.md` and `docs/architecture/local-development.md` give the `git worktree add`
    command until then: change both to `npm run worktree`.
- **Shared git hooks (`.githooks/`):**
  - Add opt-in `pre-commit` (block commits on `main`, warn/block staged `.env`) and `pre-push` (block pushes to `main`
    and force-pushes) protecting Claude, Gemini, and human sessions alike.
- **Faster local verification & CI parity (`package.json`, `Web/package.json`):**
  - Parallelize `API` and `Web` inside `npm run check` using `concurrently` (already a root devDependency).
  - Add `npm run check:ci` (`check` + `build` + `node scripts/bundle-budget.mjs`).
  - Add `test:e2e:run` in `Web/package.json` skipping redundant builds during local Playwright iteration.

#### How PR 2 differs from the list above

- **`npm run check` doesn't run the API and Web at the same time.** Tried on the owner's computer (8 cores, another build running), both test
  suites together took 10 minutes and five tests timed out. Only the document checks, typechecks and lints run together, 133 seconds
  instead of 196.
  The two test suites follow, one at a time, as before.
- **Worktrees can also be listed and removed** (`--list`, `--remove`), without ever forcing: clean-ups by hand kept stopping on npm's links
  and on Remote Control's locks.
- **The guard also reads pushes, merges and Terraform commands,** because `deny` rules match only the usual spelling:
  `terraform -chdir=… apply`, how this repository runs Terraform, got past `terraform apply*`.
- **`git status`, `diff` and `log` aren't in `allow`.** Claude Code runs them without asking already, and a rule would also let
  `git diff --output=<file>` write.
- **`proc.mjs` still names the two worktree folders** beside git's own list, for a worktree git has forgotten with a server still running.
- **The git hooks are off until the owner turns them on:** `git config core.hooksPath .githooks`.

## Compatibility & constraints

- Zero application code, API, or database migration changes.
- Avoid raw git symlinks so Windows checkouts stay clean.
- Keep all docs-only changes passing `npm run check:docs` and CI's short path.

## Verification & docs

- Run `npm run check:docs` (including new `ci-changes`, line-length, and skill-parity tests) and `npm run check:ci`.
- Exercise `npm run worktree`, `scripts/proc.mjs` worktree exclusion, and the `PreToolUse` / `.githooks/` guards.
- Move this plan to `docs/history/` once both PRs merge, and run `npm run plans`.
