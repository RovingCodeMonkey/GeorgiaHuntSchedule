# Local Development

Setting up a checkout, dependencies, and the servers' ports. The rules every session follows are in
[AGENTS.md](../../AGENTS.md).

## A new worktree

- `npm run worktree -- <type>/<name> [base]` (`scripts/worktree.mjs`) makes `.worktrees/<name>` on the new branch `<type>/<name>` from
  `origin/main` (or `base`, for a stacked pull request), copies the files below, takes a port slot and runs `npm ci`.
- Claude Code's `EnterWorktree` makes its own under `.claude/worktrees/`. Run `npm ci` there first: `node_modules` isn't shared.
  Dependencies are hoisted to the root `node_modules`.
- `API/.env` is git-ignored. Both copy it from the main checkout, when there is one, because `.worktreeinclude` names it (the script
  takes only plain paths there, no patterns). The API runs without it, seeding from `API/seed/`: only Gemini and sign-in need it.
  - The copied values apply in the worktree too. In the main checkout's file, leave `APP_URL` and `PORT` unset (each checkout has its
    own ports) and `DATABASE_URL` unset or relative, or a worktree's migrations reach the main checkout's database. With
    `SMTP_URL` set, a worktree sends real email.
- Never read or commit `.env` (see [Guards](#guards)).

### Removing one

`npm run worktree -- --list` says what keeps each worktree, and `-- --remove <name>` removes a finished one with its branch. It never
forces, and keeps a worktree that:

- is locked. Claude Code locks the worktree of each session, and Remote Control leaves the lock on after the session ends. The lock names
  Remote Control's own process, so a running process doesn't prove that the session is. Only the owner decides to
  `git worktree unlock` it.
- is in use: a program's command line names it, or (Windows and Linux) a program was started in it. A Git Bash window that
  changed into it with `cd` isn't noticed on Windows.
- holds work: uncommitted or untracked files, commits not on `origin/main`, or ignored files that no command makes again. A copied
  `API/.env` counts only when it differs from the main checkout's. The worktree's own `API/data/` goes with it.

## Guards

What `AGENTS.md` says never to do is refused in four places. All but the first are against mistakes, not a security boundary:

| Where                                        | Covers                | Refuses                                                                                                                                     |
| -------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub's ruleset on `main`                   | Everyone              | Pushes to `main`, forced pushes                                                                                                             |
| `deny` in `.claude/settings.json`            | Claude Code           | Those, merging, `terraform apply` and `destroy`, opening `.env`, Terraform state, `*.tfvars` and `ga-hunts-*` keys                          |
| `scripts/agent-guard.mjs`, run before a tool | Claude Code           | The same commands in other spellings (`git -C …`, `terraform -chdir=…`), edits and commits on `main`, `sed -i` and heredocs that write code |
| `.githooks/`, opt-in                         | Every tool and person | Commits on `main`, committed secrets, pushes to `main`, forced pushes                                                                       |

- **Turning on the git hooks** is the owner's choice, once per clone: `git config core.hooksPath .githooks`. It covers every worktree
  whose branch has the folder. `git config --unset core.hooksPath` turns them off.
- **The guard lets through what it can't read,** and a call when it fails itself. A new rule gets a case in `scripts/agent-guard.test.mjs`.
- **`.env.example` stays readable** through `Read(!**/.env.example)`, which must stand after the rules it makes an exception to.
  It can't make one to a rule for the whole computer (`//**/`), so those name the usual
  files (`.env.local`, `.env.production` and so on) one by one.
- **At the start of a session** `scripts/session-start.mjs` tells Claude Code the branch, the port slot, and whether `npm ci` is missing.

## Local checks

`npm run check` runs the document checks, typechecks and lints of both workspaces at the same time (`check:static`: one core each), then
the API's tests, then the Web's. Never run both test suites at once: each already uses every core, and together they took ten minutes and
timed out on the owner's computer. With all five of `check:static` running, `lint -w Web` can reach Node's default heap limit of about
2 GB and stop with "JavaScript heap out of memory": set `NODE_OPTIONS=--max-old-space-size=4096` for that run.

## What CI runs

`.github/workflows/check.yml` runs on every pull request, and `release.yml` calls it after a merge. Its `changes` job asks
`scripts/ci-changes.mjs` once what a pull request into `main` touches, and the other jobs skip their steps by the answer:

| Changed                                                             | `check`      | Browser tests | Image and practice deploy | Terraform and server set-up |
| ------------------------------------------------------------------- | ------------ | ------------- | ------------------------- | --------------------------- |
| Documents, agent instructions and the scripts for them              | `check:docs` | –             | –                         | –                           |
| `API/`, `Web/`, `package*.json`, the scripts that build or run them | all          | yes           | yes                       | –                           |
| `Dockerfile`, `.dockerignore`                                       | `check:docs` | –             | yes                       | –                           |
| `deploy/`, workflows other than `check.yml`                         | `check:docs` | –             | yes                       | yes                         |
| `infra/`                                                            | `check:docs` | –             | –                         | yes                         |
| `check.yml`, `scripts/ci-changes.*`, or a file no rule names        | all          | yes           | yes                       | yes                         |

- **Everything runs** after a merge, for a pull request stacked on another branch, and when the script can't tell. A new kind
  of file runs everything until it gets a rule in `scripts/ci-changes.mjs`, with a case in its test.
- **Skip steps, never a job or the workflow** (`paths:` filters): a required check that is never reported blocks the merge, and a
  skipped job counts as passed.
- **Browser tests run on phone and desktop at the same time,** one machine each. The `e2e` job is green only when both are, and keeps the
  name the check always had. A new project in `Web/playwright.config.ts` also goes in that job's `matrix`
  (`scripts/workflows.test.mjs` checks). On a failure the report is `playwright-report-phone` or `playwright-report-desktop`.
- **Changing a job's name** breaks the ruleset on `main` if the check is required there. Only the owner changes the ruleset.

## Dependencies

- Install scripts follow `allowScripts` in root `package.json` (npm 11). `better-sqlite3` is denied (prebuilt binaries;
  avoid `node-gyp`). New dependencies with install scripts surface in `npm approve-scripts --allow-scripts-pending`.
- `overrides` in root `package.json` pin patched versions of transitive dependencies (`unzipper` and `uuid` under
  `exceljs`, `glob` under `archiver-utils` and `workbox-build`, `esbuild` under `@esbuild-kit/core-utils`). Drop an entry
  once its parent ships the fix; run `npm update <package>` after changing one.
- **Dependabot** (`.github/dependabot.yml`) opens the pull requests for new versions
  ([what the owner sees](../../README.md#package-updates)). A package that must stay on its major version is named under
  `ignore` there; packages that only work at the same major version share a group.
- **`audit.yml`** checks the live site's packages for known serious holes every Wednesday. It isn't part of `check.yml`, so npm being
  down or a hole without a fix holds up no pull request.

## Ports and servers

- **Slots:** each checkout owns a slot (`main` uses `:3000`, `:5173`, `:3200`, `:3100`; worktrees get slots 1–99 on ports
  `4000 + 10 × slot` to `+4`). `npm run ports` inspects them. The slot registry lives beside `.git` (`.git/ga-hunts/`),
  never in a checkout.
- **Starting:** only via root scripts (`npm run dev`, `npm start`, `npm run test:e2e`), which use `scripts/with-ports.mjs`
  and stop trees automatically (`GA_PARENT_PID`, `GA_SLOT=n` to pin). In `npm run dev`, Vite proxies `/api`. After
  `npm run build`, `npm start` has the API serve `Web/dist` on the same origin.
- **Stopping:** run `npm run stop` when done (the `SessionEnd` hook runs it automatically for worktrees; `--all` stops all
  checkouts, `--list` inspects).
- **Browser tests** run against throwaway public and staff APIs on isolated e2e ports and temp DBs, never the dev DBs.
- **Windows under Claude Code:** `npm run dev`'s API (`tsx watch`) never starts listening; `npm start` and
  `npm run test:e2e` work normally.
- **Windows consoles:** `with-ports.mjs` gives the servers no console input (`childStdio`), so Ctrl+C leaves no
  `Terminate batch job (Y/N)?` prompt from `npm.cmd`/`tsx.cmd`/`vite.cmd` reading the user's console after the shell takes
  it back. Vite's keyboard shortcuts are off there for the same reason.

## Testing AI assistants through a tunnel

Claude and ChatGPT connect to `/mcp` from **their own cloud servers**, not from your browser, and they require **HTTPS**.
Because of that, they cannot reach `http://localhost:3000/mcp` on your machine. A temporary HTTPS tunnel gives your local
server a short-lived public `https://` address that forwards traffic to your machine so you can test the real prompts and
MCP tools before deploying. (If you already have a live HTTPS deployment with `ASSISTANTS=on`, test against that directly
instead of using a tunnel.)

1. **Start a tunnel** pointing at your local API port (`3000` on the main checkout, or the API port shown by `npm run ports`
   in a worktree — for example `4040` on slot 4):
   - **Cloudflare Quick Tunnel (no account needed):** `cloudflared tunnel --url http://localhost:3000`
   - **ngrok:** `ngrok http 3000`
   - **Tailscale Funnel:** `tailscale funnel 3000`

   Copy the public `https://<tunnel-host>` URL it prints.

2. **Point your local server at that URL** in `API/.env` (never commit `.env`):
   - Set `ASSISTANTS=on`
   - Set `APP_URL=https://<tunnel-host>`
   - Build and start the single-origin server with `npm run build` and `npm start`, so both the Web UI and `/mcp` are served
     on that HTTPS origin.

   Setting `APP_URL` makes `GET /api/hunts/filters` return `https://<tunnel-host>/mcp`, pre-fills **Add to Claude** with your
   tunnel address, and generates `plan_season` review links against your tunnel.

3. **Run the checks:** open `https://<tunnel-host>/ai-assistant`, follow step 1 (**Add to Claude**, or paste
   `https://<tunnel-host>/mcp` into ChatGPT), and try the prompts listed in
   [the assistant guide plan](../plans/2026-12-assistant-guide/README.md#try-the-prompts-for-real) or the live linking and
   plan-card checks in [the planning plan](../plans/2026-12-ai-hunt-planning/README.md).

4. **Clean up:** stop the tunnel with `Ctrl+C` when finished so your local server is no longer exposed, and revert `APP_URL`
   and `ASSISTANTS` in `API/.env` as needed.
