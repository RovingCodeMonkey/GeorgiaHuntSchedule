# Antigravity sessions

How to run Antigravity conversations for high quality without wasting tokens or quota. It is the counterpart to
[Claude Code sessions](claude-code-sessions.md). What every session must do is in [AGENTS.md](../../AGENTS.md), and
what only Gemini CLI and Antigravity need is in [GEMINI.md](../../GEMINI.md).

## Model and tier selection

Follow the `gemini:` column (the Antigravity column) in [`docs/plans/README.md`](../plans/README.md). What each setting is for, how
to choose when a plan names none, and what to do when the setting proves too weak are in
[Choosing a model and effort](model-choice.md), shared with Claude Code. "Later" and "No PR" in the table mean there is
nothing to build now.

Pick the tier at the start of the conversation instead of switching mid-thread.

## Session lifecycle and isolation

- **One conversation per PR** (including between stacked PRs of one plan). Record anything the next PR needs inside the
  plan file before closing.
- **Worktree isolation:** use Antigravity's **New worktree mode** or `npm run worktree -- <type>/<name>` when building
  in parallel so each branch keeps its own checkout, ports, and databases.
- **Start fresh** after long idle gaps or if the agent gets the same thing wrong twice.
- **Review separately:** run `/review-checklist` in a **fresh conversation** (not the builder thread) before merging.
- **Security review:** a `Careful` or `Critical` PR, or one that touches a trust boundary, also gets `/security-review #N` in a
  fresh conversation before the next PR is stacked on it. On a new trust boundary, run it in Claude Code too: the other AI
  family sees other mistakes.

## Context and token hygiene

- **Seed the first prompt** with the exact plan section and `docs/architecture/README.md` section names instead of
  asking the agent to scan whole docs.
- **Use `@` mentions and Quote** (`Ctrl+L` / `Cmd+L`) to pass targeted snippets instead of broad file reads.
- **Delegate broad read-only exploration** to `research` subagents so search noise stays out of the main thread.
- **Use `/btw`** for quick side questions without polluting conversation history.
- **Use `/compact <focus>`** only at pauses in long PRs (for example keeping plan section numbers, changed files, and
  failing tests).
- **Use `/rewind` or Revert** instead of arguing through wrong turns.
- **Use `/fork`** for risky side experiments without muddying the main branch thread.
- **Check `/context` and `/usage`** periodically to spot bloated context or wasted quota.

## Customization budget and workspace hygiene

- **Disable unused MCP servers and connectors** in this workspace: MCP tool schemas, loaded rules, and skill
  descriptions all share Antigravity's 20,000-token customization budget (and each rule file is capped at 24 KB after
  `@[label](path)` expansion).
- **Keep `.agents/rules/*.md` flat and thin** (`trigger: glob` inlining `API/AGENTS.md`, `Web/AGENTS.md`, and
  `.claude/rules/*.md`) so only the rules matching touched paths load.
- **Use `/learn`** to persist recurring workflow corrections instead of repeating them in prompts.
  A lesson about the model or effort goes in [the shared guide](model-choice.md#lessons) instead, where Claude Code reads it too.
