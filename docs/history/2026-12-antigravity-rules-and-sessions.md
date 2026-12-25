# Antigravity glob-scoped rules and session optimization guide

Status: **Done** (Dec 24, 2026), on branch `chore/antigravity-rules-and-sessions` (no migration).

> Historical record, kept for the reasoning. The current rules are in [GEMINI.md](../../GEMINI.md),
> [Antigravity sessions](../architecture/antigravity-sessions.md), and [`.agents/rules/`](../../AGENTS.md#rules-by-path).

## Why this exists

Phase 0 #1 (#204, #209) landed the shared `AGENTS.md`, `API/AGENTS.md`, `Web/AGENTS.md`, `GEMINI.md`, `.gemini/settings.json`,
`.agents/skills/`, `.claude/rules/`, `docs/architecture/README.md`, and `docs/architecture/claude-code-sessions.md`. Two
Antigravity-specific gaps remain on `main`:

1. **No auto-loaded path rules in Antigravity.** When opened at the repo root, Antigravity does not auto-load subfolder
   `AGENTS.md` files (`API/AGENTS.md`, `Web/AGENTS.md`) and does not read `.claude/rules/*.md`. Today `GEMINI.md` asks the
   agent to read them manually, which costs extra tool turns and is easy to skip.
2. **No Antigravity session guide.** There is no counterpart to
   [`docs/architecture/claude-code-sessions.md`](../architecture/claude-code-sessions.md) covering how to run Antigravity
   sessions for high quality without wasting tokens or quota.

This plan closes both gaps with zero duplicated rule prose and adds guard tests so future rule edits cannot drift or silently
fail to load.

## 1. Flat glob-scoped rules in `.agents/rules/*.md`

Create six flat rule files directly under `.agents/rules/` (one directory level only: Antigravity ignores nested subfolders
unless registered in `.agents/rules.json`). Each file uses YAML frontmatter with `trigger: glob` and Antigravity's native
`@[label](path)` inline include, which strips target YAML frontmatter and splices in the Markdown body so the single source of
truth stays in `API/AGENTS.md`, `Web/AGENTS.md`, and `.claude/rules/*.md`:

| File                              | Target included                                     | Target size | Globs (expanded, no braces)                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------- | --------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.agents/rules/api.md`            | `@[API guide](../../API/AGENTS.md)`                 | ~4.3 KB     | `"API/**"`                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `.agents/rules/web.md`            | `@[Web guide](../../Web/AGENTS.md)`                 | ~8.3 KB     | `"Web/**"`                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `.agents/rules/api-database.md`   | `@[API DB](../../.claude/rules/api-database.md)`    | ~3.3 KB     | `"API/src/infra/db/**, API/drizzle/**, API/drizzle.config.ts, API/src/bootstrap.ts, API/test/infra/db/**"`                                                                                                                                                                                                                                                                                                                                                      |
| `.agents/rules/api-http.md`       | `@[API HTTP](../../.claude/rules/api-http.md)`      | ~6.2 KB     | `"API/src/http/**, API/src/app.ts, API/src/infra/auth/**, API/src/infra/workers/**, API/src/domain/addresses.ts, API/src/domain/hunt-order.ts, API/src/domain/stores.ts, API/src/services/export.ts, API/src/services/hunt-export.ts, API/src/services/hunt-lists.ts, API/src/services/hunt-search.ts, API/test/http/**, Web/src/app/router.tsx"`                                                                                                               |
| `.agents/rules/booklet-import.md` | `@[Booklet](../../.claude/rules/booklet-import.md)` | ~3.3 KB     | `"API/src/parser/**, API/src/config/profiles/**, API/src/config/profile.ts, API/src/infra/llm/**, API/src/infra/pdf/**, API/src/infra/db/sqlite/hunt-store.ts, API/src/services/pipeline.ts, API/src/services/import-booklet.ts, API/src/services/verify.ts, API/src/services/fill-gaps.ts, API/src/services/normalize.ts, API/src/services/state-seasons.ts, API/src/services/booklet.ts, API/src/services/triage.ts, API/test/parser/**, API/test/config/**"` |
| `.agents/rules/deployment.md`     | `@[Deploy](../../.claude/rules/deployment.md)`      | ~1.3 KB     | `"deploy/**, infra/**, Dockerfile, .dockerignore, .github/workflows/**, API/src/config/env.ts, API/.env.example"`                                                                                                                                                                                                                                                                                                                                               |

Frontmatter and budget constraints to enforce:

- **`trigger` must be exact snake_case (`glob`).** Antigravity silently discards rules with missing frontmatter or invalid
  `trigger` values (such as camelCase `alwaysOn`). Include a short `description:` field on each wrapper too.
- **Quote `globs` and expand brace expressions.** `globs` is a comma-separated string. Always quote it in YAML (especially
  any pattern starting with `*`). Expand brace expressions from `.claude/rules/*.md` (like
  `API/src/domain/{addresses,hunt-order,stores}.ts` and `API/src/services/{...}.ts`) into explicit comma-separated paths so
  Antigravity's glob matcher does not miss them.
- **Respect Antigravity size and token budgets.** Keep every rule file strictly under Antigravity's **24 KB per-file limit**
  after `@[label](path)` expansion (the largest wrapper above is `web.md` at ~8.3 KB). Keep aggregate always-on plus loaded
  rules well inside the **20,000-token customization budget**: always-on `AGENTS.md` (~8.7 KB) + `GEMINI.md` (~1.4 KB) total
  ~10 KB, leaving comfortable headroom for the 1–2 glob rules typically triggered per task.

## 2. Create `docs/architecture/antigravity-sessions.md`

Add an Antigravity counterpart to [`docs/architecture/claude-code-sessions.md`](../architecture/claude-code-sessions.md) with
clean `## ` sections (so `docs/architecture/README.md` indexes them directly):

- **## Model and tier selection**
  - Follow the `gemini:` column in [`docs/plans/README.md`](../plans/README.md):
    - `Helium, high`: routine edits, docs, config, and small mechanical fixes.
    - `Orchestrator (Neon)`: default for standard multi-file features.
    - `Neon, high`: complex architecture, cross-cutting refactors, and tricky debugging.
    - `Neon, extra`: high-risk migrations, auth/security, parser edge cases, or subtle concurrency/data bugs.
    - `none`: manual, ops, or owner-decision items with no build work.
  - Pick the tier at the start of the conversation instead of switching mid-thread.
- **## Session lifecycle and isolation**
  - One conversation per PR (including between stacked PRs of one plan). Record anything the next PR needs inside the plan file
    before closing.
  - Use Antigravity's **New worktree mode** or `npm run worktree -- <type>/<name>` when building in parallel so each branch
    keeps its own checkout, ports, and databases.
  - Start fresh after long idle gaps or if the agent gets the same thing wrong twice.
  - Run `/review-checklist` in a **fresh conversation** (not the builder thread) before merging.
- **## Context and token hygiene**
  - Seed the first prompt with the exact plan section and `docs/architecture/README.md` section names instead of asking the
    agent to scan whole docs.
  - Use `@` mentions and Quote (`Ctrl+L` / `Cmd+L`) to pass targeted snippets instead of broad file reads.
  - Delegate broad read-only codebase exploration to `research` subagents so search noise stays out of the main thread.
  - Use `/btw` for quick side questions without polluting conversation history.
  - Use `/compact <focus>` only at pauses in long PRs (for example keeping plan section numbers, changed files, and failing
    tests).
  - Use `/rewind` or Revert instead of arguing through wrong turns.
  - Use `/fork` for risky side experiments without muddying the main branch thread.
  - Check `/context` and `/usage` periodically to spot bloated context or wasted quota.
- **## Customization budget and workspace hygiene**
  - Disable unused MCP servers and connectors in this workspace: MCP tool schemas, loaded rules, and skill descriptions all
    share Antigravity's 20,000-token customization budget.
  - Use `/learn` to persist recurring workflow corrections instead of repeating them in prompts.

## 3. Update `GEMINI.md` and `docs/architecture/README.md`

- In `GEMINI.md`, note that Antigravity auto-loads workspace and path rules via `.agents/rules/*.md` (while Gemini CLI still
  reads `API/AGENTS.md`, `Web/AGENTS.md`, and `.claude/rules/*.md` manually), and link
  `docs/architecture/antigravity-sessions.md`.
- Add the `antigravity-sessions.md` row to [`docs/architecture/README.md`](../architecture/README.md) with the exact `## `
  headings joined by `·` and its rounded KB size (enforced by `scripts/agent-docs.test.mjs`).

## 4. Tooling, CI classifier, and guard tests

- **`package.json`:** add `.agents/rules` to `format:check`.
- **`scripts/ci-changes.mjs`:** change `/^\.claude\/rules\//` to `/^\.(agents|claude)\/rules\//` so PRs that only touch
  `.agents/rules/` stay on the fast docs-only CI path (`scopes: []`). Add a matching test case in `scripts/ci-changes.test.mjs`.
- **`scripts/agent-docs.test.mjs`:**
  - Add `.agents/rules/*.md` to the `MAX_LINE` (≤ 800 characters) check.
  - Verify `.agents/rules/` is flat (no nested subdirectories).
  - Verify every `.agents/rules/*.md` has valid YAML frontmatter: `trigger` in
    `always_on | glob | model_decision | manual`, non-empty `globs` when `trigger: glob`, and non-empty `description` when
    `trigger: model_decision`.
  - Verify every `@[label](path)` inline target exists on disk and that the expanded size (wrapper + inlined file bytes) is
    strictly under 24 KB (24,000 bytes).
  - Verify every directory prefix in `globs` exists on disk (same check as `.claude/rules/*.md`).
  - Verify parity: `API/AGENTS.md`, `Web/AGENTS.md`, and every file in `.claude/rules/*.md` are included by a wrapper in
    `.agents/rules/` so future rule additions cannot drift.

## Verification

- **Automated:** run `npm run check:docs` (executes `node --test "scripts/*.test.mjs"`, including `agent-docs.test.mjs` and
  `ci-changes.test.mjs`, plus `npm run format:check`).
- **Manual smoke test in Antigravity:** open a fresh conversation at the repo root, inspect `/context` for baseline token
  usage, then read/edit a file under `API/src/infra/db/` and one under `Web/src/` to confirm the matching
  `.agents/rules/*.md` glob rules load cleanly without exceeding budget.

## How the build differed from the plan

- Also updated `AGENTS.md`'s "Rules by path" line to note that Antigravity (`.agents/rules/`) auto-loads path rules
  alongside Claude Code (`.claude/rules/`), leaving Gemini CLI and other tools to open them manually.
