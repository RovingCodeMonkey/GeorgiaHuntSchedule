# Local Development

Setting up a checkout, dependencies, and the servers' ports. The rules every session follows are in
[AGENTS.md](../../AGENTS.md).

## A new worktree

- It goes under `.claude/worktrees/`, on a new branch from `origin/main`. Claude Code's `EnterWorktree` does that; in any other tool
  (or by hand), `git worktree add .claude/worktrees/<name> -b <type>/<name> origin/main`.
- Run `npm ci` first, because `node_modules` isn't shared. Dependencies are hoisted to the root `node_modules`.
- `API/.env` is git-ignored. `.worktreeinclude` has Claude Code copy it from the main checkout, when there is one, into each
  worktree it creates; a worktree made with `git worktree add` doesn't get it. The API runs without it, seeding from
  `API/seed/`: only Gemini and sign-in need it.
  - The copied values apply in the worktree too. In the main checkout's file, leave `APP_URL` and `PORT` unset (each checkout has its
    own ports) and `DATABASE_URL` unset or relative, or a worktree's migrations reach the main checkout's database. With
    `SMTP_URL` set, a worktree sends real email.
- Never read or commit `.env`. `.claude/settings.json` refuses Claude Code any `.env` on the computer, copying one with `cp`
  included. `.env.example` stays readable.

## Dependencies

- Install scripts follow `allowScripts` in root `package.json` (npm 11). `better-sqlite3` is denied (prebuilt binaries;
  avoid `node-gyp`). New dependencies with install scripts surface in `npm approve-scripts --allow-scripts-pending`.
- `overrides` in root `package.json` pin patched versions of transitive dependencies (`unzipper` and `uuid` under
  `exceljs`, `glob` under `archiver-utils` and `workbox-build`, `esbuild` under `@esbuild-kit/core-utils`). Drop an entry
  once its parent ships the fix; run `npm update <package>` after changing one.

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
