---
name: ship-pr
description: Use before pushing a branch, when opening a pull request, and when picking up an open one. Covers syncing with main, checks, the documents to keep current, and moving a finished plan to history.
---

# Ship a pull request

Never merge, push to `main`, or force-push. The owner reviews and merges.

## 1. Documents, in the same PR

- Keep the screen files in `docs/design/screens/` (screens or filters changed), [`DESIGN.md`](../../../DESIGN.md) (themes or rules), the root, `API/` and `Web/` `AGENTS.md` files,
  `.claude/rules/`, `.agents/rules/`, [`docs/architecture/`](../../../docs/architecture/README.md), and [`README.md`](../../../README.md) current.
- Design screenshots in `docs/design/screenshots/` must each be named in `DESIGN.md` or a screen file and stay under 1.25 MB
  (`scripts/screenshots.test.mjs`): git keeps every committed picture for good.
- Anything knowingly left undone gets a plan in `docs/plans/` ("Work left for later" in
  [`docs/plans/README.md`](../../../docs/plans/README.md)).
- If the PR builds a plan, update its `plan` block (`status`, `next`, and `build` and `gemini` for the PR after this one, as
  its build order names them). If it finishes the plan,
  follow "When a plan's PR merges" in `docs/plans/README.md`, which moves it to `docs/history/`. Never add a row to the table in
  `docs/history/README.md`.
- If the PR changes agent-tooling files (`CLAUDE.md`, `GEMINI.md`, `.claude/`, `.agents/`, `.gemini/`, `*-sessions.md`, or
  `scripts/agent-*`), run the dual-agent parity check in `.claude/rules/agent-tooling.md` before pushing.
- Run `npm run plans -- --check` after any change to a `plan` block.
- **Was the model strong enough?** If the work struggled and a stronger setting would likely have avoided it, the lesson, the change to
  the guide and the raised plans go in this PR
  ([When the choice was wrong](../../../docs/architecture/model-choice.md#when-the-choice-was-wrong)).

## 2. Sync, before every push

Several worktrees have PRs open at once. Commit, then run `npm run sync` (`scripts/sync-main.mjs`). **For a PR stacked on another
branch still open, the sync command is always `npm run sync -- --onto origin/<branch below>`**, here and in every step below: plain
`npm run sync` would merge `main` into it.

- It fetches, takes any updates of the remote branch, then rebases an unpushed branch onto `origin/main` or merges `origin/main`
  into a pushed one (pushes are never forced).
- On a conflict, keep **both** sides' intent, `git add`, then `git rebase --continue` or `git commit --no-edit`, and run
  `npm run sync` again until it says the branch is up to date. A branch from before Dec 29, 2026 may still hold the table of plans
  in `docs/plans/README.md`: leave the table out.

## 3. Check, after syncing

- Run what the "What to run" table in [`AGENTS.md`](../../../AGENTS.md#what-to-run) names for the change; for several kinds, all of
  them. For a PR into `main`, CI skips the checks its files can't affect
  ([what CI runs](../../../docs/architecture/local-development.md#what-ci-runs)); a stacked PR runs everything.
- When UI, map, or API behaviour changes, also the browser tests **for what changed**, for example
  `npm run test:e2e -- e2e/marks.spec.ts` (several files may follow each other). Not the full suite, which takes about 20
  minutes: CI runs it on every PR that changes code (`.github/workflows/check.yml`; the report and traces are uploaded on failure).

## 4. Push and open

- Rename a `worktree-…` branch first (`git branch -m feat/…`), then `git push -u origin <branch>`.
- `gh pr create`, with a summary, the reason, how it was verified, links to the plans of any follow-ups, and a line such as
  `Built with: Claude Code, Opus, high (the plan asked for Opus, high). Strong enough: yes.` (from Antigravity,
  `Built with: Antigravity, Neon, high (the plan asked for Neon, high). Strong enough: yes.`) A "no" links to the lesson. A stacked PR takes
  the branch below as its base (`--base <branch below>`).
- **Security review block.** When the diff touches a path listed at the top of
  [the security boundary rules](../../../.claude/rules/security-boundaries.md) (compare with `git diff --name-only origin/<base>...HEAD`),
  or the PR is `Careful` or `Critical`, put this block high in the PR body, and tell the owner in your reply:
  `> **Security review required before merge.** Run /security-review #<number> in a fresh session, ideally with the other AI (Claude ↔ Antigravity).`
  Don't run the review in the session that built the change, and don't stack the next PR until its findings are dealt with. Once
  it has run, write under the block who reviewed and what became of the findings.
- Right after `gh pr create`, sync again, because `main` may have moved while the checks ran. If that changed anything, repeat
  step 3, then push. Don't trust GitHub's `mergeable` flag; it lags.
- When picking up an open PR later, sync first. If its fixes show that the model was too weak, correct the `Built with` line and add the
  lesson.
