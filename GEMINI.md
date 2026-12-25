# Gemini CLI and Antigravity only

The rules every tool shares are in [`AGENTS.md`](AGENTS.md), which both tools load by themselves beside this file. Change them there,
never here. This file doesn't import it, or it would be loaded twice.

- **Read the workspace's own guide first.** Before working in `API/` or `Web/`, read `API/AGENTS.md` or `Web/AGENTS.md`: Antigravity
  opened at the root doesn't load a subfolder's guide.
- **Rules by path:** `.claude/rules/*.md` don't load by themselves here. Before changing a file, read the one that covers it (the table
  in `AGENTS.md`).
- **Find the right section:** start at [`docs/architecture/README.md`](docs/architecture/README.md), then read only the sections the
  task touches.
- **Worktree:** `npm run worktree -- <type>/<name>`. It copies `API/.env` by itself, if there is one: never read or copy that file.
- **Claude Code's hook doesn't run here.** `git config core.hooksPath .githooks` (the owner's choice, once per clone) has git itself refuse
  commits on `main`, pushes to it and forced pushes.
- **Model:** a plan's `gemini:` line (the Antigravity column in [`docs/plans/README.md`](docs/plans/README.md)) is the recommendation
  for its next PR. Say what it asks for, then go on; the `build:` line is for Claude Code. When it names none, or the setting proves too
  weak, follow [Choosing a model and effort](docs/architecture/model-choice.md), and write its lessons as Claude Code does.
- **Skills:** `build-plan`, `ship-pr` and `review-checklist` are in `.agents/skills/`.
