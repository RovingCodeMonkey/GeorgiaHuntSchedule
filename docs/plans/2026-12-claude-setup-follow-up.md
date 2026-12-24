# Plan: check that the leaner Claude Code setup works

<!-- plan
index: Check that the leaner Claude Code setup works
status: Todo
next: The owner compares `/usage` on January 6, 2027 (CI's short path passed on PR #197)
mockups: no
build: none
gemini: none
-->

Status: **Todo** (Dec 23, 2026). Left by the [Claude Code setup](../history/2026-12-claude-code-setup.md), PR #185, because neither
check could be made there. The third was left by the [setup for Claude Code and Gemini](../history/2026-12-dual-agent-claude-gemini-setup.md). No migration, and no PR unless a check fails.

1. **CI's short path — verified on PR #197 (Dec 23, 2026).** All four jobs passed green in under 30 seconds
   (`Typecheck, lint and unit tests` 28s, `Browser tests` 6s, `Container image` 7s, `Terraform` 7s), with `check:docs`
   run and full browser/image/infra jobs skipped.
2. **`/usage` (the owner).** Two weeks on (Jan 6, 2027), compare it with the figures from before PR #182. If long
   context is still named as a main cost, look again at a smaller automatic compact limit.
3. **Gemini CLI (the owner, before relying on it).** `.gemini/settings.json` and `.geminiignore` were never tried in the tool, which isn't
   on the owner's computer as far as a session can tell. Run `/memory show`, `/skills list` and `/hooks panel` once.

When all are done, move this file to `docs/history/`.
