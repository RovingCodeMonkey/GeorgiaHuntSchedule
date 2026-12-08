# Plan: ports per worktree, and servers that stop when the work does

Status: **done** (Dec 8, 2026), as `chore/worktree-ports` (PR #82). The owner asked for the build on Dec 8 without
changing the recommendations in section 8, so the build follows them; "How the build differed" is at the end.

> Historical record, kept for why ports come in slots and how servers are stopped. The current rules are in the root
> [CLAUDE.md](../../CLAUDE.md) (Git workflow, "Ports"), [API/CLAUDE.md](../../API/CLAUDE.md) (`npm run dev`) and the
> [README](../../README.md); read those, not this, before changing them.

## 1. Context

Every session works in its own worktree (`.claude/worktrees/<name>`, see `CLAUDE.md`), but every worktree uses the
same fixed ports, so two sessions collide, and a server a session started is often still running after it ends. The
owner most often finds a stray API on **:3000**, which then blocks their own `npm run dev`.

What picks a port today:

| What                       | Port | Where it is set                                                                                                    |
| -------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------ |
| API (`npm run dev`, start) | 3000 | `PORT` in `API/src/config/env.ts` (default 3000); `API/.env.example` repeats it                                    |
| Vite dev server            | 5173 | `Web/vite.config.ts`, `strictPort: true`; proxies `/api` to `API_URL` (default `http://localhost:3000`)            |
| Vite preview               | 4173 | `Web/vite.config.ts`                                                                                               |
| e2e public API             | 3200 | `PUBLIC_E2E_PORT` in `Web/e2e/support/public-env.ts`                                                               |
| e2e staff API              | 3100 | `ADMIN_E2E_PORT` in `Web/e2e/support/admin-env.ts`                                                                 |
| Sign-in origins (dev)      | 5173 | `DEV_APP_URL` and `devOrigins` in `API/src/config/env.ts` (`APP_URL` default, trusted origins)                     |
| Unit tests                 | none | API tests that need a socket already use port 0 (`test/http/client-address.test.ts`); Web tests use msw, no socket |

Three findings beyond the ports themselves:

1. **The e2e servers share a temp folder across worktrees.** `public-server.ts` and `admin-server.ts` delete
   `tmpdir()/ga-hunts-e2e-public` and `tmpdir()/ga-hunts-e2e` at start-up. Two e2e runs at once would delete each
   other's database even on different ports.
2. **Why servers outlive the session.** A session starts `npm run dev` in the background (npm → `concurrently` →
   npm → `tsx watch` → node, and the same for Vite). When the session ends, or the background shell is stopped, the
   shell is killed but its grandchildren aren't, which is the usual outcome on Windows (no process groups; killing
   `npm` leaves `node` running). `concurrently --kill-others-on-fail` only reacts to a child failing, not to its own
   parent going away. Nothing stops the servers when a session ends.
3. **Sign-in assumes 5173.** A Vite server on another port would get sign-in cookies and OAuth callbacks for
   `localhost:5173`. The API has to learn the Web port.

## 2. Goals

- Two or more worktrees can run `npm run dev`, `npm start` and `npm run test:e2e` at the same time.
- A worktree never uses :3000, :5173, :3100 or :3200: those stay the main checkout's, so the owner's habits and
  bookmarks don't change.
- Servers stop when the command that started them stops, however it is stopped, and when the Claude Code session
  ends.
- One command shows, and one command stops, what a worktree has running, including leftovers from before this change.
- No change in production: `PORT` from the environment, as today.

## 3. Ports: a slot per checkout

**Slots.** The main checkout is slot 0 and keeps today's ports. Each worktree gets a slot from 1 to 99, and a slot
is a block of ten ports from 4000:

| Port            | Slot 0 (main) | Slot _n_ (worktree) |
| --------------- | ------------- | ------------------- |
| API             | 3000          | 4000 + 10n          |
| Vite dev        | 5173          | 4000 + 10n + 1      |
| Vite preview    | 4173          | 4000 + 10n + 2      |
| e2e public API  | 3200          | 4000 + 10n + 3      |
| e2e staff API   | 3100          | 4000 + 10n + 4      |
| (spare, 5 to 9) |               |                     |

So slot 1 is 4010–4014, slot 2 is 4020–4024. 4000–4999 has no common development tool on it. Slot 0's block
(4000–4009) is never used, so nobody confuses it with the main checkout.

**Allocation: a small registry, not a hash.** `git rev-parse --git-common-dir` is the main checkout's `.git` folder,
shared by every worktree, so the registry lives there: `.git/ga-hunts/slots.json`, mapping a worktree's absolute
path to its slot. The first command that needs ports in a worktree takes the lowest free slot, under a lock file
(`fs.openSync(…, 'wx')`, retried for a few seconds), and the worktree keeps that slot for life. Entries whose folder
no longer exists are pruned whenever the registry is written, so a removed worktree's slot is reused.

A hash of the path would need no file, but with 99 slots two live worktrees collide a few percent of the time, and a
collision is exactly the failure this plan removes. The registry is never committed, never inside a worktree, and
`git worktree remove` can't lose it.

**Overrides.** An explicit environment variable always wins (`PORT`, `WEB_PORT`, `API_URL`, …), and `GA_SLOT=n`
pins a slot, for example to run a worktree on the main ports for a demo (`GA_SLOT=0`).

**Where it is computed: one module, one launcher.**

- `scripts/ports.mjs` (root, plain Node, no dependencies): `slotFor(dir)` (main checkout → 0, worktree → registry),
  `portsFor(slot)`, and a CLI: `npm run ports` prints this checkout's slot, ports and URLs.
- `scripts/with-ports.mjs <command…>`: resolves the ports, puts them in the environment of the command it runs, and
  owns that command's process tree (section 4). Root scripts go through it:

  ```json
  "dev": "node scripts/with-ports.mjs concurrently --kill-others --names api,web … \"npm run dev -w API\" \"npm run dev -w Web\"",
  "start": "node scripts/with-ports.mjs npm run start -w API",
  "test:e2e": "node scripts/with-ports.mjs npm run test:e2e -w Web",
  "ports": "node scripts/ports.mjs",
  "stop": "node scripts/stop.mjs"
  ```

  (`--kill-others` replaces `--kill-others-on-fail`: if either server stops, both stop.)

- The environment it sets: `PORT` (API), `WEB_PORT`, `WEB_PREVIEW_PORT`, `API_URL` (`http://localhost:<PORT>`),
  `E2E_PUBLIC_PORT`, `E2E_ADMIN_PORT`, `GA_SLOT`, and `GA_PARENT_PID` (section 4). dotenv never overrides a variable
  that is already set, so a `PORT=3000` in a copied `API/.env` can't pull a worktree back onto :3000.

**What reads it.**

- `Web/vite.config.ts`: `server.port = Number(process.env.WEB_PORT ?? 5173)`, `preview.port` likewise; `strictPort`
  stays, so a clash fails loudly instead of drifting to another port. `API_URL` is already read.
- `API/src/config/env.ts`: a `WEB_PORT` key (default 5173); the dev `APP_URL` default and `devOrigins` use it
  (`http://localhost:<WEB_PORT>`, `http://127.0.0.1:<WEB_PORT>`, `http://localhost:<PORT>`). Production ignores it,
  as it ignores `devOrigins` today.
- `Web/e2e/support/public-env.ts` and `admin-env.ts`: ports from `E2E_PUBLIC_PORT` / `E2E_ADMIN_PORT` (defaults
  3200 / 3100), and the temp folders get the slot: `ga-hunts-e2e-public-<slot>`, `ga-hunts-e2e-<slot>` (finding 1).
  Playwright evaluates its config again in each worker; the variables come from the launcher's environment, which
  workers inherit, so every process agrees.
- Running `npx playwright test` or `npm run dev -w API` directly, without the launcher, gets the old fixed ports.
  `CLAUDE.md` says to use the root scripts; the e2e env files print a one-line warning when they fall back to
  3100/3200 inside a worktree (`process.cwd()` contains `/.claude/worktrees/`).

**Why not port 0 for e2e.** Playwright needs each `webServer.url` before it starts the server, and the config is
re-evaluated in worker processes, so a free port picked in the config would differ between processes. A slot gives
a stable port without that problem. The unit tests already use port 0 and need no change.

## 4. Stopping servers

Four layers, each covering what the one before can miss.

1. **The launcher owns its tree.** `with-ports.mjs` starts the command (POSIX: `detached: true`, its own process
   group; Windows: a normal child) and, on its own exit, `SIGINT`, `SIGTERM`, `SIGHUP` or the child's exit, kills
   the whole tree: `process.kill(-pgid, 'SIGTERM')` then `SIGKILL` after 5 s on POSIX, `taskkill /PID <pid> /T /F`
   on Windows. The API's `SIGTERM` handler already closes the database cleanly.
2. **Servers exit when the launcher is gone.** When the launcher itself is killed hard (the session's shell is
   force-killed, which runs no handlers), its children are orphaned. So it passes `GA_PARENT_PID=<its pid>`, and
   both servers watch it in development: every 2 s `process.kill(pid, 0)`; once that throws, they shut down as on
   `SIGTERM`. The API does this in `src/index.ts` (skipped when `NODE_ENV=production` or the variable is unset);
   Vite through a small plugin in `vite.config.ts` (`configureServer`, closing the server). `tsx watch` restarts
   don't matter: the variable is inherited by every restart. This is what makes cleanup reliable on Windows.
3. **A run file says what is running.** The launcher writes `.git/ga-hunts/run/<slot>.json` (its pid, the command,
   the ports, the worktree path, the start time) and deletes it on a clean exit. It is next to the slot registry,
   so `npm run stop` from anywhere can see every worktree's servers.
4. **Session end stops them.** `.claude/settings.json` (committed) gets a `SessionEnd` hook that runs
   `node scripts/stop.mjs --session-end` with a 15 s timeout. It stops this checkout's servers when the checkout is a
   worktree, and does nothing in the main checkout, where the owner may have left `npm run dev` running on purpose.
   `GA_KEEP_SERVERS=1` in the session's environment skips it, for when the owner wants to click through a branch
   after the session closes.

**`npm run stop`** (`scripts/stop.mjs`), the manual tool and what the hook calls:

- With no argument: this checkout's servers. First the run file's pid tree (as in layer 1). Then anything still
  listening on this slot's ports, found by port (`netstat -ano -p tcp` on Windows, `lsof -iTCP:<port> -sTCP:LISTEN`
  elsewhere), but only if its command line contains this checkout's path (Windows: `Get-CimInstance Win32_Process`,
  elsewhere `ps -o args=`), and, for the main checkout, not a path under `.claude/worktrees/`. A port held by
  something else is reported, never killed.
- `--all`: every slot in the registry, plus the main checkout's ports if the holder's command line is under the
  repository. This is the one-line cleanup for "something is on :3000 again".
- `--list`: what each slot is, whether its folder still exists, and what is listening on its ports. `npm run ports`
  shows the same for one checkout.
- It prunes registry entries and run files of worktrees that no longer exist.

**When a port is taken anyway.** `with-ports.mjs` checks its ports before starting (a quick `net.createServer`
listen and close on each). If one is held, it stops with the holder's pid and command line and the hint
`npm run stop` (when the holder is this checkout's) or `npm run stop -- --all`, instead of Vite's or Node's bare
`EADDRINUSE`.

## 5. Changes

One PR, `chore/worktree-ports`.

- New, root `scripts/` (plain `.mjs`, no dependencies, Node ≥ 24 as the root `engines` says):
  - `ports.mjs`: registry, lock, slot and port maths, prune, CLI.
  - `proc.mjs`: `killTree(pid)`, `listenersOn(port)`, `commandLineOf(pid)`, per platform.
  - `with-ports.mjs`: environment, port check, run file, tree ownership.
  - `stop.mjs`: as section 4.
  - Unit tests as `scripts/*.test.mjs` run by `node --test` (slot allocation and reuse, prune, port blocks,
    overrides, `netstat`/`lsof` output parsing with recorded samples). Root `check` adds `node --test scripts/`.
- `package.json` (root): the scripts in section 3.
- `Web/vite.config.ts`: `WEB_PORT`, `WEB_PREVIEW_PORT`, the parent watchdog plugin.
- `API/src/config/env.ts`: `WEB_PORT`, used for the dev `APP_URL` default and `devOrigins`; `API/.env.example`
  documents it. `API/src/index.ts`: the parent watchdog. Tests in `API/test/config/env.test.ts` for the origins.
- `Web/e2e/support/public-env.ts`, `admin-env.ts`: ports and temp folders from the environment.
- `.claude/settings.json`: the `SessionEnd` hook. Check at build time how the hook's command finds the checkout on
  the owner's Windows machine (`$CLAUDE_PROJECT_DIR` or the hook's working directory) and write the command to suit.

## 6. Docs (same PR)

- `CLAUDE.md`, Git workflow: replace the **Ports** bullet ("only one session at a time…") with: each worktree has its
  own ports (`npm run ports`); start servers only through the root scripts; run `npm run stop` when done (the
  `SessionEnd` hook is the safety net). Commands: add `npm run ports` and `npm run stop`; the e2e bullet names the
  slot's ports instead of :3100/:3200.
- `README.md`: the commands table gets `ports` and `stop`; the e2e row and the `npm start` / `APP_URL` note say the
  ports differ in a worktree.
- `API/CLAUDE.md`: `npm run dev` (port from `PORT`, or the slot when started from the root).
- Comments in `Web/playwright.config.ts` and the e2e env files that name 3100/3200.

## 7. Testing

- `npm run check` (with the new `node --test` step).
- By hand, on the owner's Windows machine as well as Linux:
  1. Two worktrees: `npm run dev` in both; each prints its own URLs; sign in works on both.
  2. Kill one launcher hard (`taskkill /F /PID <launcher>`, or `kill -9`): its API and Vite exit within a few
     seconds, and `npm run ports` shows nothing listening.
  3. `npm run test:e2e` in two worktrees at once: both pass (slowly: two software-WebGL browsers share the CPU).
  4. End a Claude Code session in a worktree with servers running: nothing is left on its ports.
  5. Start a stray `node` on :3000 from the main checkout; `npm run stop -- --all` stops it; a non-repository
     process on a slot port is reported and left alone.
- `npm run test:e2e` once through the launcher in the main checkout (slot 0 = today's ports).

## 8. Open questions

Each has a recommendation; the build follows it unless the owner says otherwise.

1. **Should the main checkout keep 3000 / 5173 / 3100 / 3200?** Recommended: yes. Nothing changes for the owner's
   own `npm run dev`, and since worktrees never touch :3000, a session can't leave anything there.
2. **Registry or a hash of the worktree path?** Recommended: the registry (section 3). It never collides, and the
   owner can read which worktree has which ports.
3. **Should the `SessionEnd` hook stop a worktree's servers, or leave them?** Recommended: stop them, with
   `GA_KEEP_SERVERS=1` to opt out. A server outliving its session is the problem being fixed; the owner can always
   run `npm run dev` in the worktree again.
4. **Is a small dev-only watchdog in the API's `index.ts` acceptable?** Recommended: yes. It is the only reliable way
   on Windows to stop an orphaned server, it is off unless the launcher sets `GA_PARENT_PID`, and production never
   sets it.
5. **Allow two e2e runs at once?** Recommended: allow it. Each run is about twice as slow while they overlap, but
   neither breaks. The `workers: 1` rule stays per run.

## How the build differed

- **One run file per launcher**, `.git/ga-hunts/run/<slot>-<pid>.json`, not one per slot: a worktree may run
  `npm run dev` and `npm run test:e2e` at once, and each launcher keeps its own file.
- **The launcher checks only its own ports** (`--ports api,web`, `--ports api`, `--ports e2ePublic,e2eAdmin`), so a
  dev server and an e2e run in the same worktree don't block each other.
- **`npm run stop` also stops servers by command line**, not only by port: any launcher, `concurrently`, the API
  under `tsx` (`src/index.ts` or an e2e server), Vite (not a build) or Playwright's runner whose command line runs
  files inside the checkout (`isServerCommand`, `commandInCheckout` in `scripts/proc.mjs`). A port holder alone would
  leave its parents (`tsx watch`, `npm`, `concurrently`) behind. Processes are read once per step
  (`Get-CimInstance Win32_Process` on Windows, `ps` elsewhere), which took listing from 14 s to about 1 s.
- **`--all` covers the whole repository folder**, worktrees without a slot too, which is how servers started before
  this change are found. The main checkout alone never claims a worktree's process.
- **A port Windows reserves** (`EACCES`, Hyper-V's excluded port ranges) is reported with a hint to pin another slot
  with `GA_SLOT`.
- **`vite preview`** got `strictPort` too.
- **The `SessionEnd` hook** is `node "$CLAUDE_PROJECT_DIR/scripts/stop.mjs" --session-end`; the script takes the
  session's folder from the hook's JSON on stdin (`cwd`), so a hook defined in the main checkout stops the worktree
  the session was in. It always exits 0.
- **Found while testing:** under Claude Code's background shell on Windows, `npm run dev`'s API never starts, with
  or without the launcher: `concurrently` always gives its commands a piped stdin, and `tsx watch` waits on it there
  (as Playwright's webServer did, which is why e2e uses plain `tsx`). The owner's own terminal is unaffected. Left as
  is; noted in `CLAUDE.md`.

### Tested

- `npm run check`, now with `node --test "scripts/*.test.mjs"` (slot allocation and reuse, pruning, overrides, port
  blocks, `netstat` and `lsof` parsing from recorded samples, command-line ownership, argument quoting).
- On Windows: `npm run ports` gave this worktree slot 1 (4010–4014). `npm run dev` started Vite on 4011 and wrote a run
  file; `taskkill /F` on the launcher alone left nothing running six seconds later (test 2). `npm run stop` stopped a
  second `npm run dev` in 4 s. `npm run stop -- --list` found a stray main-checkout API on :3000 (left alone).
- `npm run test:e2e` through the launcher in this worktree, on 4013 and 4014: 111 passed, 3 skipped; the run file
  and both ports were clear afterwards.
- The hook's command run by hand with the hook's JSON on stdin: a main-checkout session stopped nothing,
  `GA_KEEP_SERVERS=1` stopped nothing, and a worktree session stopped a running `npm run dev` in 2 s.
- Not tested here: two worktrees running e2e at once (test 3), a real Claude Code session ending (test 4: which
  shell runs the hook, and `$CLAUDE_PROJECT_DIR`) and Linux.
