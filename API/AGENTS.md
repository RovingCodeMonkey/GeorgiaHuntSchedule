# API/AGENTS.md

A TypeScript REST API (Node 24, Hono, Zod 4) that extracts hunting seasons from Georgia DNR's regulations booklet PDFs, verifies the results, stores them in SQLite (Drizzle ORM, WAL), and serves search. The React front end in `../Web/` consumes only the HTTP API. The root [`AGENTS.md`](../AGENTS.md) holds the Git workflow and the rules both workspaces share. Run the commands below from `API/`.

## Read before changing

- **Rules by path** (Claude Code and Antigravity load them by themselves; Gemini CLI and other tools must open them):
  - [`api-database.md`](../.claude/rules/api-database.md): SQLite, migrations, triggers, start-up seeding, backups.
  - [`booklet-import.md`](../.claude/rules/booklet-import.md): the parser, Gemini, verification, one row per animal, re-imports and staff rows.
  - [`api-http.md`](../.claude/rules/api-http.md): the RPC contract, the server cache, worker threads, staff access and MFA, limits, CSP, redirects.
- **How each feature is built:** [`../docs/architecture/README.md`](../docs/architecture/README.md) lists the files and their sections.

## Commands

- `npm run dev`: start API (`tsx watch`) on `PORT` (default 3000; worktree root scripts set slot ports via `scripts/with-ports.mjs` and watch `GA_PARENT_PID`).
- `npm run check`: typecheck + lint + unit/HTTP tests. **Run before calling work done.**
- `npm test -- test/infra/db/hunt-search.test.ts`: single test file (always runs via `scripts/vitest.mjs` for Windows drive-letter casing; NEVER call `vitest` directly). Tests time out at 15 s (`vitest.config.ts`: signed-in set-up runs scrypt). A test sign-in refused the right password prints `credentialReport` (`test/helpers/auth.ts`): NEVER add a retry there.
- **Everything else** (importing booklets and DNR data, seeds, migrations, backups, staff accounts): [`../docs/architecture/api-commands.md`](../docs/architecture/api-commands.md). Read it before running or adding one; a new command is listed there.

## Architecture (dependencies point down only)

- **`src/domain`**: types, Zod schemas, typed errors, pure domain logic, and **storage interfaces** (`stores.ts`). Zero I/O.
- **`src/parser`**: pure, profile-driven PDF parser tested against fixtures (XY-cut layout, listings state machine, unruled tables, dates, legend, county zones).
- **`src/services`**: orchestration (`pipeline.ts`, `import-booklet.ts`, `hunt-search.ts`, `verify.ts`, `export.ts`, and domain services). Calls store interfaces only.
- **`src/infra`**: adapters — `pdf/` (`pdfjs`, `pdf-lib`), `llm/` (Gemini with rotation + exhaustion TTL), `db/` (`createStores` + SQLite implementations under `db/sqlite/`), `data/`, `harvest/`, `data-checks/`, `auth/`, `workers/` (threads for CPU-heavy work).
- **`src/http`**: Hono sub-apps, `zValidator` + `rejectInvalid`, unified error handler. `src/app.ts` injects deps; `src/bootstrap.ts` wires stores, shared `dataSourceDeps`, and idempotent start-up seeding.
- **`src/config/profiles/georgia.ts`**: Georgia vocabulary, table specs, regexes, `animalGroups`, `recommendAnimals`, and `quickFilters`. New states add profiles, not parser forks.

## Always

- Services use async `stores.ts` interfaces only; dialect SQL stays inside `src/infra/db/sqlite/`. Dates are ISO `YYYY-MM-DD` text.
- NEVER edit an applied migration, hand-edit parser output, or add a setting that skips staff MFA.
- CPU-heavy work runs in a worker thread, NEVER in a request handler.
- **Daily clean-ups** are tasks in `housekeepingTasks` (`src/services/housekeeping.ts`, 1 to 2 AM Georgia time), NEVER a timer of their own. A task logs counts only; one that takes long checks its `signal`.
- **Shutdown** (`src/lib/shutdown.ts`): open requests get 7.5 s, then emails still going out (`finish`), then the database closes whatever happens. A new timer, long job or connection that stays open (WebSocket) says goodbye in the `stop` list in `src/index.ts`.
- **Hunters' names from the Deer Registry are NEVER stored, logged, previewed or archived:** only county, score, typical or not, method and year leave `parseRegistryHtml` (`test/services/antler-sources.test.ts` checks every place).
- A blank env value means unset. `DATA_CHECKS=on` only in production. `ASSISTANTS=on` mounts `/mcp` (default `off`). `GEMINI_API_KEY` is optional for serving (required without `--no-llm` for extraction).
- NEVER read or commit `.env`, `data/*.pdf`, `data/*.db*`, `data/*-output*`, or `data/source-archive/`.
