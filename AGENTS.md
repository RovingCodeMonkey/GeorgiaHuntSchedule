# AGENTS.md

The rules for every coding agent in this repository. Claude Code's own notes are in [`CLAUDE.md`](CLAUDE.md), and Gemini CLI's and
Antigravity's in [`GEMINI.md`](GEMINI.md): a rule both need goes here, once.

## Layout

npm-workspaces monorepo, one git repository. Run `npm install` once at the root.

- **`API/`** (`@ga-hunts/api`): Node/Hono API. Extracts Georgia DNR hunting booklets, stores them in SQLite, and serves search. **Read
  [`API/AGENTS.md`](API/AGENTS.md)** before working there.
- **`Web/`** (`@ga-hunts/web`): React + Vite front end for phones, tablets, and PCs. **Read [`Web/AGENTS.md`](Web/AGENTS.md)** before
  working there.
- **[`deploy/`](deploy/compose.yaml)** and the root `Dockerfile`: the production server
  ([plan](docs/plans/2026-12-aws-deployment.md)). **[`infra/terraform/`](infra/terraform/README.md):** the AWS side.
  **[`docs/ops/runbook.md`](docs/ops/runbook.md):** what the owner does with the live site.
- **[`docs/architecture/`](docs/architecture/README.md):** how each feature is built. Its README lists every file's sections. Read the
  sections a task touches, not whole files.
- **[`DESIGN.md`](DESIGN.md):** the brief for visual and UX work: the product, design system and rules, with one file per screen in
  `docs/design/screens/`. Read the screens a task touches.
- **Data:** hunt data is committed as `API/seed/hunts-YYYY.json` (and DNR summaries/outlines in `API/seed/`) and loaded into
  `API/data/hunts.db` at start-up, so a fresh clone works without a Gemini key or network calls. The yearly booklet import is in
  [`README.md`](README.md).
- **Plans:** [`docs/plans/README.md`](docs/plans/README.md) lists unfinished plans; finished ones move to
  [`docs/history/`](docs/history/README.md), which records reasoning, not current rules. `npm run plans` lists the unfinished
  ones with their status and model. NEVER save that list in a file, and NEVER add a row to the history table: each made other PRs conflict.
  - **Nothing is left for later without a plan.** Any follow-up a change knowingly leaves undone gets a plan in `docs/plans/`, in the
    same PR ("Work left for later" in `docs/plans/README.md`).
- **Model and effort:** [Choosing a model and effort](docs/architecture/model-choice.md), for every tool. Read it before naming a model in
  a plan and before building a PR whose plan names none. When the work struggles because the model or effort was too weak, say so,
  and write the lesson there in the same PR.

## Rules by path

Before changing a file, read the rule file that covers it. Claude Code (`.claude/rules/`) and Antigravity
(`.agents/rules/`) load them by themselves; Gemini CLI and other tools must open them.

| Before changing                                                                                                                            | Read                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| The database: `API/src/infra/db/`, `API/drizzle/`, start-up seeding                                                                        | [`.claude/rules/api-database.md`](.claude/rules/api-database.md)               |
| The booklet: `API/src/parser/`, `API/src/config/profiles/`, `API/src/infra/llm/`, imports, re-imports                                      | [`.claude/rules/booklet-import.md`](.claude/rules/booklet-import.md)           |
| Requests: `API/src/http/`, `API/src/infra/auth/`, `API/src/infra/workers/`, sort keys (`API/src/domain/hunt-order.ts`), `Web/`'s router    | [`.claude/rules/api-http.md`](.claude/rules/api-http.md)                       |
| The server and AWS: `deploy/`, `infra/`, `Dockerfile`, `.github/workflows/`, a setting in `API/src/config/env.ts`                          | [`.claude/rules/deployment.md`](.claude/rules/deployment.md)                   |
| Trust boundaries: `/mcp`, sign-in, rate limits, Trips on the server, uploads, `Web/`'s service worker, trip store and sign-out             | [`.claude/rules/security-boundaries.md`](.claude/rules/security-boundaries.md) |
| Agent tooling: `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.claude/`, `.agents/`, `.gemini/`, `.githooks/`, `*-sessions.md`, `scripts/agent-*` | [`.claude/rules/agent-tooling.md`](.claude/rules/agent-tooling.md)             |

## Git workflow

Every change goes through a pull request; the owner reviews and merges.

- **NEVER merge, and NEVER push to `main`.** Don't run `gh pr merge`, push to `main`, or force-push. NEVER edit or commit on `main` either.
  A GitHub ruleset, Claude Code's settings and hook, and the opt-in git hooks refuse these ([Guards](docs/architecture/local-development.md#guards)):
  a refusal is the rule, never something to work around.
- **Worktree per session:** before changing any file, start a new worktree named after the task: `npm run worktree -- fix/zone-popup`, which also
  runs `npm ci` (in Claude Code `EnterWorktree`, then `npm ci`). Read-only sessions need none. Set-up details:
  [Local development](docs/architecture/local-development.md).
- **Branch names:** `feat/…`, `fix/…`, `docs/…`, `chore/…`. Rename the worktree branch with `git branch -m` before the first push. Use
  small commits with Conventional Commit messages.
- **Use the `ship-pr` skill before pushing**, when opening a PR, and when picking up an open one: it holds the steps for syncing with
  `main`, checks, documents, and finished plans.
- **After merge:** `npm run worktree -- --remove <name>`, from the main checkout. It keeps a worktree that is locked, in use or holds work, and
  says why. NEVER force it or take off a lock without the owner's yes.

## Commands (from the root)

- `npm run dev`: API + Web on this checkout's own ports. `npm start` serves the production build after `npm run build`. Start servers
  only through the root scripts, and run `npm run stop` when done ([ports](docs/architecture/local-development.md#ports-and-servers)).
- `npm run sync`: bring the branch up to date with `origin/main`. `npm run plans`: list the plans (`-- --check` only checks their blocks).

## What to run

| The change                                           | Before pushing                                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Only Markdown, or pictures and mockups under `docs/` | `npm run check:docs` (the `scripts/` tests and the format check, seconds)             |
| `API/`                                               | `npm run check`; the browser specs for what changed, when an answer or a page changes |
| `Web/`                                               | `npm run check:ci`; the browser specs for what changed                                |
| `deploy/`, `Dockerfile`, `.github/workflows/`        | `npm run check:docs`; CI's `image` job is the test (it needs Docker)                  |
| `infra/`                                             | `npm run check:docs`; CI's `infra` job is the test                                    |
| `scripts/`, or settings at the root                  | `npm run check`                                                                       |

- `npm run check` is the `scripts/` tests, the format check, then typecheck, lint and unit tests for **both** workspaces.
  `npm run check:ci` adds the build and the first-load budget, as CI does.
- Browser specs: `npm run test:e2e -- e2e/marks.spec.ts`. It builds Web and runs Playwright (`phone` + `desktop`) against throwaway
  servers and databases. `npm run test:e2e:run` skips the build: only when
  nothing under `Web/` or `API/src` but the specs changed since the last one. Don't run the full suite: CI does, on every PR that changes code.

## Rules for both workspaces

- **Privacy:**
  - NEVER put the user's location in a URL or a server log. The one exception is the rounded `near=lat,lon` a user chooses to share.
  - Free days live only on the account: NEVER in the URL, offline storage, or friends' views.
  - Trips are personal: `visibleTrip` (`API/src/domain/trips.ts`) is the only way a trip leaves the API, but for the part someone at home
    follows (`followedTrip`, `API/src/domain/trip-followers.ts`), and a plan a viewer may not see is left out of the answer, never sent with a flag.
  - A change to what the site stores about people, shows to others or sends to another server also changes the Privacy page's words
    (`API/src/domain/site-pages.ts`) in the same PR, and says so in the PR: the owner approves them.
- **Help page:** a change to what a hunter sees or does also changes the words of `/help` (`API/src/domain/help-page.ts`) in the same PR, and
  retakes a picture there that shows the changed screen (`npm run help:shots`; [Help and FAQ](docs/design/screens/help.md)).
- **Secrets:** NEVER read or commit `.env` (`.env.example` is fine), Terraform state or `*.tfvars`, or a `ga-hunts-*` key.
- **AWS:** NEVER run `terraform apply` or `terraform destroy` from a session: nearly any change to `infra/terraform/box` replaces the
  server.
- **Settings:** one that production changes (`API/src/config/env.ts`) is also named in `deploy/compose.yaml`, `deploy/.env.example` and
  `.github/workflows/deploy.yml`.
- **TypeScript:** strict, ~6.0 (`typescript-eslint` does not support TS 7). ESLint `strictTypeChecked` plus React hooks rules (avoid
  `!`, use `String(n)` in templates).
- **Prettier:** `singleQuote: true`, width 120; the root `.prettierrc.json` matches the workspaces'.
- **Regexes and backslashes:** edit code containing them with your file-editing tool, NEVER with shell heredocs or `sed`; they
  silently corrupt escapes on Windows (Claude Code's hook refuses both for code files).
- **Long lines in guides:** no line over 800 characters in these guides, the rules, the skills or `docs/architecture/`
  (`scripts/agent-docs.test.mjs`): a search prints the whole line.
