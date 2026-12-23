# Plan: a leaner Claude Code setup

Status: **Done** (Dec 23, 2026), in three PRs: #182, #184 and #185 (no migration).

> Historical record, kept for the measurements and the reasons. The current rules are in [CLAUDE.md](../../CLAUDE.md), the skills in
> `.claude/skills/`, [docs/plans/README.md](../plans/README.md#a-model-and-effort-for-each-pr) (a model and effort for each PR) and
> [Claude Code sessions](../architecture/claude-code-sessions.md) (sections 1 and 6 below).

The owner asked whether the project makes good use of Claude Code: is context wasted, should
a session be cleared or compacted between plans, and should each plan name a model and effort. Claims no migration.

## The short answers

- **Clear or compact between plans?** Clear: one new session per PR, stacked PRs included. The plan file carries
  everything the next session needs. Compact only inside one long PR.
- **A model and effort on each plan?** Yes, set per PR, because one plan often mixes hard and easy PRs. Each plan's build order
  names them.
- **Are the instructions bloated?** Partly. They are sound, but about half of what loads belongs to one task only. The bigger
  waste is around them: `DESIGN.md` is one 122 KB file, and sessions that run on carry everything they ever read.

## What was measured (Dec 23, on `main` at d2c3294)

Tokens are estimated at four characters each. Nothing here comes from the owner's own computer: its usage figures, plugins,
personal settings and automatic memory weren't visible.

| What                                             | Size    | About        | When it is read                                |
| ------------------------------------------------ | ------- | ------------ | ---------------------------------------------- |
| `CLAUDE.md`                                      | 13 KB   | 3,300 tokens | Every session                                  |
| `API/CLAUDE.md`                                  | 15 KB   | 3,700        | Any session that opens a file in `API/`        |
| `DESIGN.md`                                      | 122 KB  | 31,000       | Most screen work; changed by most feature PRs  |
| `docs/architecture/web-features.md`              | 46 KB   | 11,000       | Most screen work                               |
| `docs/plans/README.md`                           | 23 KB   | 5,700        | Finding the next plan                          |
| One plan                                         | 3–42 KB | 800–10,000   | Building it                                    |
| Everything `npm run check` prints when it passes | 13 KB   | 3,400        | Each run, about 4 minutes in a cloud container |

What that shows:

1. **Long sessions cost far more than long instructions.** Each step sends the whole conversation again. At the listed price for
   re-reading with Opus 5.5 ($0.20 per million tokens), 100 steps at 300,000 tokens cost about $6, and at 60,000 about
   $1.20. Both `CLAUDE.md` files together add about $0.14. On a subscription the same proportions apply to the usage
   limit. Shorter instructions are still worth having, mainly because Claude follows them better.
2. **`DESIGN.md` is too big to read in one go.** One read stops at about 25,000 tokens. Its rules and design system are about
   10 KB; the other 103 KB describes screens, and one PR rarely touches more than two of them.
3. **`CLAUDE.md` passes the recommended 200 lines (94), but the lines are dense.** Its Git section is the largest (4 KB)
   and matters mostly at the end of a PR. Its Web sections (5 KB) load for API-only work too, although `API/` has its own
   file and `Web/` doesn't.
4. **A changing fact sits in a standing file.** The next free migration number is in `API/CLAUDE.md` and in the plans page.
   Every migration must edit both, and parallel branches can conflict there. The migrations folder already says it.
5. **All 106 commits credited to a model were by Opus** (5.5 and 5.6; the copy checked holds recent history only), and nothing
   in a plan says when a lighter model would do.
6. **PRs that change only documents run everything.** 23 of the last 49 merged PRs changed only documents. Each ran the whole
   CI suite, browser tests included, for about 10 to 20 minutes.
7. **Guard rails are good, with one gap.** The rules against pushing to `main` are enforced in `.claude/settings.json`. "Never
   read `.env`" is only a sentence.

Checked and fine as they are: what tests print; `docs/history/` (large, but nothing loads it unasked); the rule that `API/`
instructions live in `API/`; a worktree per session; one plan per file.

## 1. How to run sessions (nothing to build; start now)

1. **One session per PR.** Start a new one, or run `/clear`, after each PR is open and its checks pass. Do this between
   stacked PRs of one plan too. Before leaving, anything the next PR must know goes into the plan file.
2. **`/compact` only at a pause inside a PR that has grown long,** with a focus, for example
   `/compact keep the plan's section numbers, changed files and failing tests`. Leave automatic compacting on. It runs
   near 367,000 tokens by default, so it is a safety net and not a routine.
3. **Coming back after more than an hour,** prefer a new session. The saved context has expired by then (after five minutes
   when paying by usage), so the first message pays full price for the whole conversation.
4. **Choose the model and effort at the start.** Changing the model midway re-reads the whole conversation at full price.
   Changing effort on current models doesn't.
5. **If Claude gets the same thing wrong twice,** clear and write a better first message.
6. **A first message that saves searching:** "Build PR 2 of docs/plans/2026-12-trophy-sort/README.md. Read section 6 and the
   parts it names, not the whole of DESIGN.md."
7. **Look once at the real numbers.** `/usage`, then `w`, shows the week and what to change first. `/context` in a new session
   shows what is loaded before any work. If plugins or connectors this project doesn't use show up there, turn them off.

## 2. A model and effort for each PR

Moved by PR 1. The guide is in [docs/plans/README.md](../plans/README.md#a-model-and-effort-for-each-pr). Each plan's `build` line gives the
model and effort for its next PR, and its build order gives the later ones. For this plan: PR 1 and PR 3 with Opus, medium; PR 2
with Sonnet, medium.

## 3. PR 1: `chore/claude-setup`

**Shorter standing instructions.** Every rule moves; none is dropped.

- New `Web/CLAUDE.md`: "Web architecture", "Web testing notes" and the Web-only commands from the root file. Like `API/CLAUDE.md`, it
  loads when Claude opens a file in that folder. The root keeps one line on each privacy rule (location, free days, trips),
  because API work must keep them too.
- `CLAUDE.md` keeps: the layout, never edit or push `main`, a worktree per session, the main commands, the shared code rules, and
  "nothing left for later without a plan". Target: about 6 KB, from 13.
- `API/CLAUDE.md`: the list of data and maintenance commands (most of 4.5 KB) moves to `docs/architecture/api-commands.md`,
  with one line pointing to it. Remove the next migration number here and in `docs/plans/README.md`; say "the number after
  the last file in `API/drizzle/sqlite`". Target: about 10 KB, from 15.

**Two project skills** (`.claude/skills/<name>/SKILL.md`). Only their one-line descriptions load until used:

- **`build-plan`**, started by the owner: `/build-plan trophy-sort 1`. It reads that plan and the PR's section, says which model
  and effort the plan asks for and stops if the session runs on another model, lists the design and architecture sections to
  read, then builds. `disable-model-invocation: true`.
- **`ship-pr`**, which Claude may start itself: today's steps for syncing, checks, documents, opening the PR, and moving a finished
  plan to history. The root file says "use `ship-pr` before pushing".

A skill can set a model for one turn only, so `build-plan` checks the model and doesn't switch it. The owner starts with, for
example, `claude --worktree trophy-sort-1 --model opus --effort medium`.

**The model on each plan.** `scripts/plans-index.mjs` takes a new required line in the plan block, for the **next** PR:

```markdown
build: Opus, medium
```

- Allowed: `Opus` or `Sonnet` with `medium` or `high`, or `none` for a parked plan or one waiting on the owner.
- It shows as a "Build with" column. It changes with `next` as each PR merges, and the plan's own build order holds the later
  ones. Copy section 2's list into the plans. Its table then goes, but the guide above it moves to `docs/plans/README.md`.
- `scripts/plans-index.test.mjs`: a missing or unknown value is refused; the column shows.

**Settings.**

- `.gitignore` ignores everything under `.claude/` except `settings.json`. Add `!/.claude/skills/`, or the skills are never committed.
  (Tried: skills are then seen by git, while worktrees and local settings stay ignored.)
- `.claude/settings.json`: deny `Read(**/.env)`. Check that copying `.env` into a worktree still works; if it is blocked, use a
  `.worktreeinclude` file, which copies it without Claude reading it.

**How it was built.** Three things the plan left open or didn't foresee:

- Ports, dependencies and worktree set-up went to a new `docs/architecture/local-development.md`, and the steps for syncing and opening
  a PR to `ship-pr`. That is what brings the root file under 6 KB.
- The deny rule also blocks `cp` of an `.env` (tried), so `.worktreeinclude` copies `API/.env` into new worktrees. There are two deny
  rules, because `Read(**/.env)` starts at the session's folder and, from a worktree, misses the main checkout's file.
- `none` is also for a plan that only holds a shared design (`2026-12-trips/README.md`).

## 4. PR 2: `docs/split-design-brief`

- `DESIGN.md` keeps the product, the rules, the design system, and an index of screens. **Rule numbers stay**, because code
  comments name them ("DESIGN.md rule 9"). Target: about 14 KB.
- Each screen gets a file in `docs/design/screens/` (filters, results, map, calendar, harvest, area page, marks and friends, header
  and layout, accounts and admin), with its own rows from "Where things live". The largest is about 18 KB.
- `scripts/screenshots.test.mjs` reads only `DESIGN.md` today. It must read the screen files as well, or it fails.
- Fix links and instructions that name a moved section. About 34 files outside `docs/history/` mention `DESIGN.md`; most need no
  change.
- **Say each thing once.** The screen files say what the user sees; `docs/architecture/web-features.md` says how it is built.
  Where both tell the same story, keep one and link it.
- Break paragraphs over 800 characters in `docs/architecture/` into short lists (30 today, the longest 2,059). A search prints
  the whole line, so one match brings the whole paragraph.

A screen PR would then read about 20 to 35 KB of design brief instead of 122 KB.

**How it was built.** `DESIGN.md` is 14 KB and the largest screen file 18 KB. The text moved as it was, apart from links and
one "Summary" bullet the area page said twice. `docs/architecture/web-features.md` already says how things are built, so
nothing moved out of it; it now links to the screen files.

## 5. PR 3: `chore/faster-checks`

- **`npm run check:docs`**: the `scripts/` tests and the format check, 7 seconds against about 4 minutes. `CLAUDE.md` says a PR
  that changes only Markdown or pictures under `docs/` needs just this.
- **CI skips the browser tests and the code checks for such PRs.** Decide inside each job, and let the job finish green. A workflow
  skipped by a path filter leaves a required check waiting for ever. Anything unrecognised runs everything.
- **Browser tests before pushing** (the owner's choice, Dec 23): run the specs for what changed, for example
  `npm run test:e2e -- e2e/marks.spec.ts`. CI runs the full suite on every code PR as now. The full suite takes about 20
  minutes on a desktop. Passing a file name already works.

**How it was built.** `scripts/docs-only.mjs` decides, from the difference between GitHub's test merge and its base.

- "Documents" are named one by one: Markdown at the root, in `docs/` and in the skills, the two workspace `CLAUDE.md` files, pictures under
  `docs/`, and the HTML and CSS of mockups, which nothing builds or reads. The plan didn't name mockups, but most plans have them.
- A push to `main` still runs everything, and so does a PR stacked on another branch: GitHub doesn't check again when a PR's base
  changes, so a short check could otherwise stand for code it never saw.
- Sections 1 and 6 are working rules, so they moved to `docs/architecture/claude-code-sessions.md`.
- CI's short path could not be seen in this PR, which changes code. [A small plan](../plans/2026-12-claude-setup-follow-up.md) checks it,
  and holds the `/usage` comparison.

## 6. Working through the plans with a lead session

The owner wants one session to lead and others to build, in order, using most of the 5-hour limit without watching it. Decided
Dec 23, 2026: the claude.ai project leads, and the threads that build run **on the owner's computer** through Remote Control.

- **Setting it up:** in a terminal in the main checkout, `claude remote-control --spawn worktree`, left running (Claude Code
  2.1.302 or later). The computer must stay awake. The first thread asks to be allowed to use the folder.
- **One PR is built at a time, stacked,** so work goes on when the owner can't review (their suggestion, Dec 23). Each new PR
  branches from the one before and has it as its base, so its diff shows only its own changes.
- **Order:** PR 1 and PR 2 of this plan, then the build order in `docs/plans/README.md`. The Filters button goes before trophy
  scores, as the small Sonnet trial. Trips stage 1 follows when the hunt page plans are done, or sooner if the owner says.
- **At most three PRs wait for review.** Then building stops. A change asked for in the first PR has to be merged up through
  every one above it, so a taller stack makes each correction dearer.
- **Before the next PR starts:** CI is green, and a fresh session has run `/code-review` on this one and its findings are
  dealt with. Otherwise the next PRs build on the mistake.
- **Stop the stack** when a choice is the owner's to make, or CI still fails after two real attempts.
- **Each PR gets a new thread,** started with the model and effort in the plan's build order (or its `build` line).
- **Merging:** only the owner, from the bottom up, with "Create a merge commit". Squashing makes the PRs above conflict. GitHub
  deletes the merged branch, and the next PR then points at `main` by itself. A stacked branch syncs with
  `npm run sync -- --onto origin/<branch below>` until then.
- **Migrations** are safe in one stack, because each PR sees the number the one below took.
- **The limit:** nothing in Claude Code aims for a percentage. Claude Code's guide says a session run through Remote Control doesn't
  start waiting for the reset by itself, so at the limit it may need a message, or `/rate-limit-options` on the computer. Find
  out on the first evening. The weekly limit counts too.
- **Start with one evening.** Note `/usage` before and after, then decide how much to line up.

## Not proposed

- **Haiku or helper agents by default.** Each helper starts without context and reads it again. They pay off for wide
  searches and for a second look at a finished PR.
- **Always planning with Opus and building with Sonnet (`opusplan`).** Plans here are already written, and each switch re-reads the
  conversation.
- **A smaller automatic compact limit.** One session per PR should make it unnecessary. Look again if `/usage` still names long
  context after two weeks.
- **Splitting large code files only to save tokens.** `API/src/domain/stores.ts` (83 KB) is the one to split if it gets in the
  way, but Claude can read part of a file.

## How to test it

- `npm run check` passes after each PR.
- Every rule in today's two `CLAUDE.md` files is found in a new place: list them before and after, and put the list in the PR.
- In a new session, `/context` shows a smaller root file and both skills. Opening a file in `Web/` loads `Web/CLAUDE.md`.
- `/build-plan` on a small plan stops when the model differs, and names only the sections it needs.
- PR 3: one PR with only documents finishes CI in about a minute or two and can be merged; one that also changes a code file
  runs everything.
- After two weeks, compare `/usage` with the figures noted before PR 1.

## Decided

Before pushing, Claude runs only the browser tests for what changed, and CI runs them all (owner, Dec 23, 2026).

## Sources

Claude Code's guides, read Dec 23, 2026: [memory](https://code.claude.com/docs/en/memory),
[costs](https://code.claude.com/docs/en/costs), [prompt caching](https://code.claude.com/docs/en/prompt-caching),
[models and effort](https://code.claude.com/docs/en/model-config), [best practices](https://code.claude.com/docs/en/best-practices),
[what survives compaction](https://code.claude.com/docs/en/context-window), [skills](https://code.claude.com/docs/en/skills), and
the [price list](https://platform.claude.com/docs/en/about-claude/pricing). The copy of the price list read names Opus 5.5 and Sonnet
5.5, not 5.6.
