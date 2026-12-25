---
paths:
  - 'AGENTS.md'
  - 'CLAUDE.md'
  - 'GEMINI.md'
  - 'API/AGENTS.md'
  - 'API/CLAUDE.md'
  - 'Web/AGENTS.md'
  - 'Web/CLAUDE.md'
  - '.claude/**'
  - '.agents/**'
  - '.gemini/**'
  - '.githooks/**'
  - 'docs/architecture/claude-code-sessions.md'
  - 'docs/architecture/antigravity-sessions.md'
  - 'scripts/agent-*'
  - 'scripts/session-start.mjs'
---

# Agent tooling rules

## Dual-agent parity rule

1. **Share first:** put improvements in shared layers (`AGENTS.md`, `API/AGENTS.md`, `Web/AGENTS.md`, `.agents/skills/`,
   `scripts/`, `.githooks/`) whenever possible so every AI gets them automatically.
2. **Investigate the counterpart:** whenever changing tool-specific config (`CLAUDE.md`, `GEMINI.md`, `.claude/`,
   `.agents/`, `.gemini/`, `*-sessions.md`, `scripts/agent-*`), check whether an equivalent capability exists and helps
   in the other AI tools (Claude Code ↔ Antigravity / Gemini CLI) — checking current docs rather than guessing.
3. **Ship together or record why not:** implement the counterpart in the **same PR** when feasible and beneficial;
   otherwise either open/link a follow-up plan in `docs/plans/` or note explicitly in the PR description (and capability
   matrix below) why it is N/A.

## Dual-agent capability matrix

| Capability             | Shared layer                                                   | Claude Code                                         | Antigravity / Gemini CLI                                       |
| ---------------------- | -------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------- |
| Core & workspace rules | `AGENTS.md`, `API/AGENTS.md`, `Web/AGENTS.md`                  | `CLAUDE.md` (`@AGENTS.md`) + subfolder auto-load    | `GEMINI.md` + `.agents/rules/{api,web}.md`                     |
| Path-scoped rules      | Canonical prose in `.claude/rules/*.md`                        | Auto-loaded via `paths:`                            | Auto-loaded via `.agents/rules/*.md` (`trigger: glob` + `@[]`) |
| Reusable skills        | `.agents/skills/*/SKILL.md`                                    | `.claude/skills/*/SKILL.md` shims                   | Native `.agents/skills/`                                       |
| Guardrails             | `.githooks/` + `npm run check:docs`                            | `PreToolUse` hook (`scripts/agent-guard.mjs`)       | `.githooks/` (N/A for `PreToolUse`)                            |
| Parallel isolation     | `scripts/worktree.mjs` + per-worktree ports                    | `EnterWorktree` / `remote-control --spawn worktree` | `New worktree mode` / subagents / `/swarm`                     |
| Session & token guides | `docs/architecture/README.md`                                  | `docs/architecture/claude-code-sessions.md`         | `docs/architecture/antigravity-sessions.md`                    |
| Plan model tiers       | `docs/architecture/model-choice.md`, `scripts/plans-index.mjs` | `build:`                                            | `gemini:`                                                      |
