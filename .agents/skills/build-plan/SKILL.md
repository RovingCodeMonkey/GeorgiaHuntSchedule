---
name: build-plan
description: Build one PR of a plan in docs/plans, for example /build-plan trophy-sort 1.
---

# Build one PR of a plan

Use this only when the owner asks for it by name. They name the plan, then the PR's number in the plan's build order.

## 1. Find the plan and the PR

- The plan is the one file in `docs/plans/` (`*.md` or `*/README.md`) whose name contains the first word. If none or several match,
  list them and stop.
- Without a number, take the PR its `plan` block names in `next`. A plan that is a single PR has only PR 1.
- Read the plan's opening, its build order, and the sections that PR names. Not the whole of a long plan.

## 2. Check the model before anything else

- The PR's model and effort are beside it in the plan's build order. Where the build order doesn't say, use the block's `build` line
  (Claude Code) or `gemini` line (Gemini CLI, Antigravity), which are for the **next** PR only.
- **If neither names one,** don't guess: choose by [Choosing a model and effort](../../../docs/architecture/model-choice.md#choosing-for-a-pr),
  which means reading that PR's part of the plan first, and the higher level in doubt. Write it into the plan in this PR.
- Tell the owner which model and effort the plan asks for.
- **In Gemini CLI or Antigravity,** say what the `gemini` line asks for and go on, whatever model this is.
- **In Claude Code, stop if this session runs on another model than the plan asks for.** Compare the family (Opus, Sonnet), not the version. Say how to start again, for
  example `claude --worktree trophy-sort-1 --model opus --effort medium`. Don't switch the model yourself: that re-reads the
  whole conversation at full price.
- In Claude Code, if only the effort differs, say so with the command that changes it (`/effort medium`), and go on.
- Stop if `build` is `none` or starts with `later:` (unless the owner says that what it waited for has happened: then drop `later:` from
  both lines), if the PR is already open or merged (`gh pr list --state all --head <its branch>`; the plan can be out of
  date), or if the plan says the owner must decide or approve
  something first. Say what it waits for.

## 3. List what to read, then read only that

- `DESIGN.md`, and the files in `docs/design/screens/` for the screens the PR changes.
- The sections of `docs/architecture/` that cover the services the PR changes. Pick them from its `README.md`, post the list, and
  read those sections.
- `API/AGENTS.md` or `Web/AGENTS.md`, for the workspaces the PR touches, and the files in `.claude/rules/` that cover what it changes.
  Claude Code and Antigravity load these by themselves once you open a file they cover: don't read them a second time. Gemini CLI
  and other tools must open them.
- The plan's mockups for the screens in this PR.

## 4. Build

- Work in a worktree (see "Git workflow" in the root `AGENTS.md`), on the branch the plan names. A new worktree starts from
  `origin/main`.
- **When the PR builds on an earlier one,** find that one first. If it isn't built, stop. If it is still open, start from its branch
  before changing anything: `git fetch origin <branch below>`, then `git switch --no-track -c <this branch> origin/<branch below>`.
  If it is merged, `origin/main` is right.
- **If the work struggles** (the same step fails twice, the approach has to be thrown away), stop and ask whether a stronger model or more
  effort would have avoided it. If so, follow
  [When the choice was wrong](../../../docs/architecture/model-choice.md#when-the-choice-was-wrong) now, not at the end.
- **A `Careful` or `Critical` PR** ([levels](../../../docs/architecture/model-choice.md#levels): `Opus, high`, or `Neon, high` and up)
  needs a `## Abuse and failure cases` section in its plan: who could misuse it or what could go wrong, and what must happen
  instead. If there is none, write it first, in this PR. Every case listed for this PR gets a negative test in this PR.
- Build this PR only. What the next PR must know goes into the plan file before the session ends.
- Finish with the `ship-pr` skill.
