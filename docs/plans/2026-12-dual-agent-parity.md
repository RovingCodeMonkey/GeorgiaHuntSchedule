<!-- plan
index: Cross-agent parity rule, capability matrix, and review/ship gates
status: Todo
next: After Phase 0 #5 merges, build as `chore/dual-agent-parity` (no migration)
mockups: no
build: Sonnet, high
gemini: Helium, high
-->

# Cross-agent parity rule, capability matrix, and review/ship gates

Status: **Todo** (Dec 24, 2026). Phase 0 #6 (follow-up to Phase 0 #5,
[`2026-12-antigravity-rules-and-sessions.md`](2026-12-antigravity-rules-and-sessions.md)). One PR, no migration.

## Why this exists

Phase 0 #1 (#204, #209) and Phase 0 #5 (`2026-12-antigravity-rules-and-sessions.md`, already underway) put Claude Code and
Antigravity / Gemini CLI on equal footing for rules, skills, and session guides. Without a built-in parity mechanism, future
improvements made for one AI (new rules, hooks, session optimizations, skill conventions, or model-tier tweaks) can easily
leave the other behind again.

This follow-up plan adds zero-overhead guardrails that activate automatically whenever either AI edits agent tooling, plus
updates the shared `review-checklist` and `ship-pr` skills and `scripts/agent-docs.test.mjs`.

**Depends on:** Phase 0 #5 ([`2026-12-antigravity-rules-and-sessions.md`](2026-12-antigravity-rules-and-sessions.md)), because
this plan adds a `.agents/rules/agent-tooling.md` wrapper and references `docs/architecture/antigravity-sessions.md`.

## 1. Path-scoped parity rule: `.claude/rules/agent-tooling.md` + `.agents/rules/agent-tooling.md`

Create `.claude/rules/agent-tooling.md` scoped strictly to agent-tooling paths so it adds **0 tokens** during normal `API/` or
`Web/` work, and auto-loads in both Claude Code and Antigravity the moment either edits AI configuration:

- `paths:` in `.claude/rules/agent-tooling.md`:
  - `'AGENTS.md'`, `'CLAUDE.md'`, `'GEMINI.md'`
  - `'API/AGENTS.md'`, `'API/CLAUDE.md'`, `'Web/AGENTS.md'`, `'Web/CLAUDE.md'`
  - `'.claude/**'`, `'.agents/**'`, `'.gemini/**'`, `'.githooks/**'`
  - `'docs/architecture/claude-code-sessions.md'`, `'docs/architecture/antigravity-sessions.md'`
  - `'scripts/agent-*'`, `'scripts/session-start.mjs'`
- Create the matching `.agents/rules/agent-tooling.md` (`trigger: glob`, quoted comma-separated `globs` matching the same
  paths, body `@[Agent tooling rules](../../.claude/rules/agent-tooling.md)`), following Phase 0 #5's pattern.
- Add `.claude/rules/agent-tooling.md` to the `Rules by path` table in `AGENTS.md` (required by `scripts/agent-docs.test.mjs`).

Contents of `.claude/rules/agent-tooling.md`:

### Dual-agent parity rule

1. **Share first:** put improvements in shared layers (`AGENTS.md`, `API/AGENTS.md`, `Web/AGENTS.md`, `.agents/skills/`,
   `scripts/`, `.githooks/`) whenever possible so every AI gets them automatically.
2. **Investigate the counterpart:** whenever changing tool-specific config (`CLAUDE.md`, `GEMINI.md`, `.claude/`, `.agents/`,
   `.gemini/`, `*-sessions.md`, `scripts/agent-*`), check whether an equivalent capability exists and helps in the other AI
   tools (Claude Code ↔ Antigravity / Gemini CLI) — checking current docs rather than guessing.
3. **Ship together or record why not:** implement the counterpart in the **same PR** when feasible and beneficial; otherwise
   either open/link a follow-up plan in `docs/plans/` or note explicitly in the PR description (and capability matrix below)
   why it is N/A.

### Dual-agent capability matrix

Keep this compact matrix inside `.claude/rules/agent-tooling.md` so neither tool forces awkward symmetry where mechanisms
intentionally differ:

| Capability             | Shared layer                                                   | Claude Code                                         | Antigravity / Gemini CLI                                       |
| ---------------------- | -------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------- |
| Core & workspace rules | `AGENTS.md`, `API/AGENTS.md`, `Web/AGENTS.md`                  | `CLAUDE.md` (`@AGENTS.md`) + subfolder auto-load    | `GEMINI.md` + `.agents/rules/{api,web}.md`                     |
| Path-scoped rules      | Canonical prose in `.claude/rules/*.md`                        | Auto-loaded via `paths:`                            | Auto-loaded via `.agents/rules/*.md` (`trigger: glob` + `@[]`) |
| Reusable skills        | `.agents/skills/*/SKILL.md`                                    | `.claude/skills/*/SKILL.md` shims                   | Native `.agents/skills/`                                       |
| Guardrails             | `.githooks/` + `npm run check:docs`                            | `PreToolUse` hook (`scripts/agent-guard.mjs`)       | `.githooks/` (N/A for `PreToolUse`)                            |
| Parallel isolation     | `scripts/worktree.mjs` + per-worktree ports                    | `EnterWorktree` / `remote-control --spawn worktree` | `New worktree mode` / subagents / `/swarm`                     |
| Session & token guides | `docs/architecture/README.md`                                  | `docs/architecture/claude-code-sessions.md`         | `docs/architecture/antigravity-sessions.md`                    |
| Plan model tiers       | `docs/architecture/model-choice.md`, `scripts/plans-index.mjs` | `build:`                                            | `gemini:`                                                      |

## 2. Update shared workflow skills (`review-checklist` and `ship-pr`)

- **`.agents/skills/review-checklist/SKILL.md`** (`## Documents and plans`):
  - Add `.agents/rules/` alongside `.claude/rules/` in the docs-freshness bullet.
  - Add a dual-agent parity bullet: if a PR changes `CLAUDE.md`, `GEMINI.md`, `.claude/`, `.agents/`, `.gemini/`,
    `docs/architecture/*-sessions.md`, or `scripts/agent-*`, verify the counterpart for the other AI tools was investigated and
    either implemented in the same PR, explained as N/A in the PR description, or tracked in a plan.
- **`.agents/skills/ship-pr/SKILL.md`** (`## 1. Documents, in the same PR`):
  - Add `.agents/rules/` alongside `.claude/rules/` in the keep-current list.
  - The `plan` block reminder already lists `gemini` beside `build` (done with
    [Choosing a model and effort](../architecture/model-choice.md)).
  - Add a bullet reminding the author to run the dual-agent parity check before pushing whenever agent-tooling files changed.

## 3. Automated test coverage in `scripts/agent-docs.test.mjs`

- Ensure `agent-tooling.md` is covered by the existing `.claude/rules/`, `AGENTS.md` table, and `.agents/rules/` parity checks
  (updating `RULES` if hardcoded in `scripts/agent-docs.test.mjs`).
- Add a lightweight test checking that every `docs/architecture/*-sessions.md` file is referenced in
  `.claude/rules/agent-tooling.md` so any future session guide for a new tool is automatically added to the capability matrix.

## Verification

- **Automated:** run `npm run check:docs` (executes `node --test "scripts/*.test.mjs"`, including `agent-docs.test.mjs`, plus
  `npm run format:check`).
- Confirm `.claude/rules/agent-tooling.md` and `.agents/rules/agent-tooling.md` stay well under 800 characters per line and
  Antigravity's 24 KB per-file limit.
