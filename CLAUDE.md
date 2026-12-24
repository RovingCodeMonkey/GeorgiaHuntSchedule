@AGENTS.md

## Claude Code only

The rules every tool shares are in `AGENTS.md`, imported above. Change them there, never here.

- **Worktree:** create it with `EnterWorktree`. It copies `API/.env` by itself; never read or copy that file.
- **Refused calls:** a hook (`scripts/agent-guard.mjs`) refuses what `AGENTS.md` says never to do, and names what to do instead.
- **Rules by path:** `.claude/rules/*.md` load by themselves when you read or edit a file they cover.
- **Skills:** `.claude/skills/` only points to the shared text in `.agents/skills/`. Change that one.
- **Reviews:** `/code-review` is Claude Code's own. Give the reviewer `review-checklist` too, for this repository's usual mistakes.
- **Sessions:** one per PR, then `/clear`. `/compact` only at a pause inside a long PR. `/effort` changes the effort without
  re-reading the conversation; changing the model re-reads all of it. More in
  [Claude Code sessions](docs/architecture/claude-code-sessions.md).
