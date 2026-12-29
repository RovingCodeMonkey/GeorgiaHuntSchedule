# Claude Code sessions

How the owner runs sessions, and how one session leads others through the plans. The measurements behind it are in the
[finished plan](../history/2026-12-claude-code-setup.md). What each session must do is in [AGENTS.md](../../AGENTS.md), and what only Claude Code
needs in [CLAUDE.md](../../CLAUDE.md).

## Running a session

1. **One session per PR.** Start a new one, or run `/clear`, after each PR is open and its checks pass. Do this between
   stacked PRs of one plan too. Before leaving, anything the next PR must know goes into the plan file.
2. **`/compact` only at a pause inside a PR that has grown long,** with a focus, for example
   `/compact keep the plan's section numbers, changed files and failing tests`. Leave automatic compacting on. It runs
   near 367,000 tokens by default, so it is a safety net and not a routine.
3. **Coming back after more than an hour,** prefer a new session. The saved context has expired by then (after five minutes
   when paying by usage), so the first message pays full price for the whole conversation.
4. **Choose the model and effort at the start,** by [the shared guide](model-choice.md).
   Changing the model midway re-reads the whole conversation at full price.
   Changing effort on current models doesn't.
5. **If Claude gets the same thing wrong twice,** clear and write a better first message.
6. **A first message that saves searching:** "Build PR 2 of docs/history/2026-12-trophy-sort/README.md. Read section 6 and the
   parts it names, not the whole of DESIGN.md."
7. **Look once at the real numbers.** `/usage`, then `w`, shows the week and what to change first. `/context` in a new session
   shows what is loaded before any work. If plugins or connectors this project doesn't use show up there, turn them off.

Whether this saves anything is checked in [a follow-up plan](../plans/2026-12-claude-setup-follow-up.md).

## Working through the plans with a lead session

The owner wants one session to lead and others to build, in order, using most of the 5-hour limit without watching it. Decided
Dec 23, 2026: the claude.ai project leads, and the threads that build run **on the owner's computer** through Remote Control.

- **Setting it up:** in a terminal in the main checkout, `claude remote-control --spawn worktree`, left running (Claude Code
  2.1.302 or later). The computer must stay awake. The first thread asks to be allowed to use the folder.
- **Two plans are built at a time** (one until the owner raised it on Dec 23), so work goes on when they can't review. The
  lead session picks two that are unlikely to touch the same files, and tells each thread what the other is building.
  - Each build has its own worktree, and so its own ports and databases. It leaves the main checkout and the other build's
    worktree and servers alone.
  - Only one of the two may have a migration: both would take the same number.
  - A build that must touch a file the other is likely to change keeps that change small and names it in its PR.
- **Within one plan, PRs are stacked:** each new PR branches from the one before and has it as its base, so its diff shows only its
  own changes. The first PR of a plan branches from `main`, unless it needs an open one.
- **Order:** the build order in [`docs/plans/README.md`](../plans/README.md).
- **At most five PRs wait for review,** both builds counted together (three until the owner raised it on Dec 23). Then building stops. A change asked for in the first PR has to be merged up through
  every one above it, so a taller stack makes each correction dearer.
- **Before a build's next PR starts:** CI is green, and a fresh session has run `/code-review` on this one and its findings are
  dealt with. Otherwise the next PRs build on the mistake.
- **A `Careful` or `Critical` PR, or one that touches a trust boundary,** also gets `/security-review #N` in a fresh session before
  the next PR is stacked on it. On a new trust boundary, run it in Antigravity too: the other AI family sees other mistakes. In
  this repository the skill takes the place of Claude Code's built-in `/security-review`.
- **Stop the stack** when a choice is the owner's to make, or CI still fails after two real attempts.
- **Each PR gets a new thread,** started with the model and effort in the plan's build order (or its `build` line), set explicitly
  and named in the post that starts it. If the plan names none, [choose first](model-choice.md#choosing-for-a-pr).
- **Merging:** only the owner, from the bottom up, with "Create a merge commit". Squashing makes the PRs above conflict. GitHub
  deletes the merged branch, and the next PR then points at `main` by itself. A stacked branch syncs with
  `npm run sync -- --onto origin/<branch below>` until then.
- **Migrations** are safe in one stack, because each PR sees the number the one below took. Two stacks don't see each other.
- **The limit:** nothing in Claude Code aims for a percentage. Claude Code's guide says a session run through Remote Control doesn't
  start waiting for the reset by itself, so at the limit it may need a message, or `/rate-limit-options` on the computer. Find
  out on the first evening. The weekly limit counts too.
- **Start with one evening.** Note `/usage` before and after, then decide how much to line up.
