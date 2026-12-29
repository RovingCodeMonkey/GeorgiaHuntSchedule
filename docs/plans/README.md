# Plans

Work that is planned but not finished. Finished plans move to [`docs/history/`](../history/README.md); the current
behaviour is always in [DESIGN.md](../../DESIGN.md), [the screen files](../design/screens), [AGENTS.md](../../AGENTS.md),
[API/AGENTS.md](../../API/AGENTS.md), [Web/AGENTS.md](../../Web/AGENTS.md), and [`docs/architecture/`](../architecture/README.md), never only in a plan.

**`npm run plans` lists them all,** with each one's status, next step, and model, read from the plans themselves (see
[Status](#status)). The list isn't saved here: nearly every pull request changed it, so nearly every merge made the others conflict.

## Build order across plans

Rewritten Dec 22, 2026 after the [site review](../history/2026-12-site-review.md). The owner decided that day: the site
is free and for any Georgia hunter, approved features come before launch work, and the public launch is about
**July 2027**, before archery deer. The dates below are targets worked back from that.

Completed waves (Phase 0 #1–#6, Phase 1 #1–#9, Phase 2 #1–#7, AI/MCP builds, map edge labels, booklet/seed fixes, and
Trips Stages 1–4 + Home Safe) have been removed from the active roadmap and live in
[`docs/history/`](../history/README.md).

Every plan with a migration takes the number after the last file in `API/drizzle/sqlite` when it is built (currently
`0055` after `0054_nearby_asks.sql`).

### Now, by the owner (waiting on these costs time later)

- **Set up contact email forwarding (`huntgeorgia@rovingcodemonkey.io`), check all 4 S3 bucket names, apply
  `infra/terraform/base`, delegate Route 53 NS, confirm SNS email, and request SES production access**
  ([AWS deployment](2026-12-aws-deployment.md), [launch readiness](2026-12-launch-readiness.md)).
- **Re-approve Dec 26–27 `API/src/domain/site-pages.ts` additions** (Trips Stages 3–4 & AI assistants;
  [launch readiness](2026-12-launch-readiness.md)), **check trophy sort weights**, and **decide what `/health` shows the
  public** ([plan](2026-12-security-hygiene.md); the default keeps it as it is).

### Priority 1: security, privacy, and Trips reliability (do first)

Added Dec 27, 2026 from the full architecture, security, UX, and live Playwright review. Do these **before the first live
deploy or announcing Trips**:

1. [Security review skill, trust-boundary rules, and automated CI ratchets](2026-12-security-review-ratchets.md) (two PRs, no
   migration): PR 1 (`chore/security-review-gates`) is built, so its path-scoped `security-boundaries.md` rules,
   `/security-review` skill, and updated `review-checklist` / `build-plan` / `ship-pr` gates are in place; build PR 2
   (`chore/security-ratchet-guards`, `Opus, medium` / `Orchestrator (Neon)`) next, now that the hardening it waited for is
   done, to lock in automated rate-limit, sign-out cleanup, Drizzle snapshot, ops-doc env, and abuse-matrix tests.

### Priority 2: pre-launch UX polish and Help page (before July 2027 public launch)

Built: the layout and map polish and the [Help and FAQ page](../history/2026-12-help-page.md).

### Priority 3: first live deploy, real-world drills, and feature gates (owner ops)

1. [AWS deployment](2026-12-aws-deployment.md) and [public launch readiness](2026-12-launch-readiness.md): run the first
   deploy by the [runbook](../ops/runbook.md), practise restore/rebuild/rollback, enable uptime checks, GoatCounter, and
   `seed-sync`, and complete the [launch checklist](../ops/launch-checklist.md).
2. [The load test on the real server](2026-12-load-test.md): run `scripts/load-test.mjs` once against Lightsail before
   opening in July.
3. **Trips gate — don't announce before this is done:**
   [Trips on real phones](2026-12-trips-on-real-phones.md) (notification keys + evening try on a real iPhone and Android
   covering Stages 2–4 and Home Safe shortcuts).
4. **AI Assistants gate:** run the manual live-tunnel check in Claude and ChatGPT for
   [Plan hunts with an AI assistant](2026-12-ai-hunt-planning/README.md) and
   [Guide and prompts for using an AI assistant](2026-12-assistant-guide/README.md) before setting `ASSISTANTS=on` in
   production and moving both plans to history.
5. **Post-deploy SEO, data, and tooling follow-ups:**
   - [Analytics and SEO](2026-12-analytics-and-seo/README.md) Part 5 (Search Console, Bing Webmaster Tools, sitemap check).
   - [Places still without a map of their own](2026-12-places-without-maps.md) (staff data: Hensen & Wayne State Farm VPAs,
     8 access points).
   - [Check that the leaner Claude Code setup works](2026-12-claude-setup-follow-up.md) (`/usage` comparison on Jan 6, 2027).

### Priority 4: before the August 2027 booklet

Built: [staff imports as background jobs](../history/2026-12-staff-background-jobs.md).

1. A practice import of the 2026 booklet on a copy of the live database before the new August 2027 booklet lands. On the $12
   server itself, as two limits can't be judged from another computer:
   - **It must fit in the memory a job may use:** 960 MB for the whole server (`SERVER_MEMORY_SHARE` in
     `API/src/infra/workers/job-thread.ts`). DNR's real PDF was never tried with it. The log's `job task ended` line has the
     figures (`beforeMb`, `mostMb`), also when it says "This needed more memory than the server can spare". Import twice in a
     row, as staff do after a refusal: `beforeMb` must not climb. Look through the page pictures too: an image over 16 million pixels is left out.
   - **How long everyone else's saves wait:** `lockedMs` in the log's `import stored` line, about 2,000 on the owner's computer.
     One save, sign-in or phone position in that time stops the whole site until it ends, and past 5,000 that save fails.
     Over 3,000, write the rows to tables of their own first, then copy them over in one short transaction.

### Priority 5: conditional and post-season (later)

- [Read an uploaded bear summary in a thread of its own](2026-12-bear-summary-off-main-thread.md) (`fix/bear-upload-thread`,
  `Opus, high` / `Neon, high`): once a year, so any quiet week before summer 2027.
- [What `/health` tells the public](2026-12-security-hygiene.md) (`chore/health-detail`, only if owner opts to show less).
- [Trips, stage 5: phone app](2026-12-trips-5-phone-app.md) (after a season of real trips).

### Parked (pick up only if asked)

- [Open design questions](2026-12-design-open-questions.md) (worth a look before launch: finding an area by name).
- [Corps hunting areas and rule checks](2026-12-corps-hunting-areas.md) (waits on maps only the owner can get).
- [New and expanded land from DNR's press releases](2026-12-land-change-press-releases.md) (waits on a readable source).
- [Harvest map and export](2026-12-harvest-map-export/README.md).
- [Read an archived source file again after a parser fix](2026-12-reparse-archived-files.md).
- [Trips: late notices by text message](2026-12-trips-texts.md) (only if a season shows late notices being missed).

## Status

Every plan has a hidden block right under its title, which `npm run plans` reads:

```markdown
<!-- plan
index: The plan's label in the list
status: Todo
next: The next step, e.g. Answer the open questions in its section 6, then build as `feat/x`
mockups: no
build: Opus, medium
gemini: Orchestrator (Neon)
-->
```

`status` is one of:

- **Todo:** agreed, not started.
- **In progress:** a branch or PR exists (name it in `next`).
- **Parked:** written down, not planned; pick it up only if asked.
- **Done:** merged. A done plan doesn't stay here (`npm run plans` refuses it).

`build` (Claude Code) and `gemini` (Antigravity) give the model and effort for the **next** PR, both from the same row of
[the levels](../architecture/model-choice.md#levels). Both change with `next` as each PR merges. In a plan with several PRs,
the build order names each one's. They are one of:

- **A setting,** such as `Opus, medium`: the next PR can be built. A plan that only waits for an answer names one too.
- **`later:` and a setting,** such as `later: Opus, high`: a PR may follow, but not now (a parked plan, or one that waits for
  something to happen first). `build-plan` stops there.
- **`none`:** no PR will come from this plan. What is left is for the owner or staff, or other plans build it. The list says
  "no PR".

Where a plan's tests say `npm run test:e2e`, run only the specs for what changed before pushing; CI runs them all.

The prose `Status: **…**` line under it, when a plan has one, gives the date and context and must say the same
status. A new plan, or a change to a block, is followed by `npm run plans -- --check`; `npm run check` fails while a block is
wrong.

## A model and effort for each PR

How to choose them, what to do when a choice proves too weak, and the lessons so far are in
[Choosing a model and effort](../architecture/model-choice.md). Claude Code and Antigravity both follow it. `npm run plans` refuses a plan
that names none, or whose two lines come from different levels.

A `Careful` or `Critical` plan (`Opus, high`, or `Neon, high` and up) also has a `## Abuse and failure cases` section: who could
misuse the feature or what could go wrong, and what must happen instead. The PR that builds it tests every case listed for it.

## Work left for later

Anything a change knowingly leaves undone (a follow-up, a clean-up, a field or path left unused, a step split off) gets
a plan here **in the same PR**, never only a line in the PR description or a chat reply:

1. Write `docs/plans/YYYY-MM-<slug>.md`: status **Todo**, where it came from (the branch or PR), why, what to change
   (files), compatibility concerns, and how to test it. A few lines is enough for a small follow-up.
2. Give it its `plan` block (status Todo, its next step, a model and effort) and run `npm run plans -- --check`.
3. Link the plan from the PR description's follow-ups.

A plan that is only partly built follows the same rule (see step 4 below).

## When a plan's PR merges

In the same PR (or the next one, if the plan was merged without it):

1. Check that everything still true about the built feature is in `DESIGN.md`, `docs/design/screens/`, the three `AGENTS.md` files, `.claude/rules/`, and
   `docs/architecture/`. A plan is never the only place a rule lives.
2. Set the plan's status to **Done** with the PR numbers, add the "Historical record" banner (see
   [docs/history](../history/README.md)), and add how the build differed from the plan.
3. `git mv` it to `docs/history/`, with its mockups, and fix links to it.
4. Add no row to the table in `docs/history/README.md`: it is closed. A plan that is only partly built is split: the
   built part goes to history, the rest stays here as its own plan (with its own block).
