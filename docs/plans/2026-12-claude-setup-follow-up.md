# Plan: check that the leaner Claude Code setup works

<!-- plan
index: Check that the leaner Claude Code setup works
status: Todo
next: See the short CI path on the next PR with only documents; the owner compares `/usage` on January 6, 2027
mockups: no
build: none
-->

Status: **Todo** (Dec 23, 2026). Left by the [Claude Code setup](../history/2026-12-claude-code-setup.md), PR #185, because neither
check could be made there. No migration, and no PR unless a check fails.

1. **CI's short path.** On the next PR into `main` that changes only documents, both jobs should finish green in a minute or two,
   with `check:docs` run and the browser tests skipped, and GitHub should allow the merge. If not, fix
   `.github/workflows/check.yml` or `scripts/docs-only.mjs`.
2. **`/usage` (the owner).** Two weeks on, compare it with the figures from before PR #182. If long context is still named as a main
   cost, look again at a smaller automatic compact limit.

When both are done, move this file to `docs/history/`.
