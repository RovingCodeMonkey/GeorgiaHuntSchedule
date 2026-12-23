# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Layout

npm-workspaces monorepo, one git repository:

- **`API/`** (`@ga-hunts/api`): Node/Hono API. Extracts Georgia DNR hunting booklets, stores them in SQLite, and serves search. **Read [`API/CLAUDE.md`](API/CLAUDE.md)** for its commands and rules.
- **`Web/`** (`@ga-hunts/web`): React + Vite front end for searching hunts on phones, tablets, and PCs.
- **Detailed architecture specs:** [`docs/architecture/`](docs/architecture/web-features.md) holds per-feature reference docs ([Web features](docs/architecture/web-features.md), [API search & ranking](docs/architecture/api-search-and-ranking.md), [API data sources](docs/architecture/api-data-sources.md), [API auth & social](docs/architecture/api-auth-and-social.md), [API domain features](docs/architecture/api-domain-features.md), [Trips](docs/architecture/trips.md)).

Run `npm install` once at the root; dependencies are hoisted to the root `node_modules`.

- **Data:** hunt data is committed as `API/seed/hunts-YYYY.json` (and DNR summaries/outlines in `API/seed/`) and loaded into `API/data/hunts.db` at start-up, so a fresh clone works without a Gemini key or network calls.
- **Yearly booklet import:** steps are in [`README.md`](README.md).
- **Design brief:** [`DESIGN.md`](DESIGN.md) is the brief for visual and UX work. Keep it current when screens, filters, themes, or rules change.
- **Plans and history:** [`docs/plans/README.md`](docs/plans/README.md) lists unfinished plans with status (`Todo`, `In progress`, `Parked`). The table is generated from each plan's hidden `<!-- plan … -->` block by `npm run plans` (`scripts/plans-index.mjs`); never edit it by hand, and `npm run check` fails while it is stale. Finished plans move to [`docs/history/`](docs/history/README.md) once their PR merges; they record reasoning, not current rules.
  - **Nothing is left for later without a plan.** Any follow-up a change knowingly leaves undone gets a plan in `docs/plans/` (with its `plan` block, then `npm run plans`), in the same PR ("Work left for later" in `docs/plans/README.md`).

## Git workflow

Every change goes through a pull request; the owner reviews and merges.

- **Worktree per session:** before changing any file, start a new worktree (`EnterWorktree`, named after the task, e.g. `fix-zone-popup`). It is created under `.claude/worktrees/` on a new branch from `origin/main`.
  - Never edit, commit, or push on `main`. Read-only sessions need no worktree.
- **First steps in a new worktree:** run `npm ci`, because `node_modules` isn't shared.
  - Install scripts follow `allowScripts` in root `package.json` (npm 11). `better-sqlite3` is denied (prebuilt binaries; avoid `node-gyp`). New dependencies with install scripts surface in `npm approve-scripts --allow-scripts-pending`.
  - `overrides` in root `package.json` pin patched versions of transitive dependencies (`unzipper` and `uuid` under `exceljs`, `glob` under `archiver-utils` and `workbox-build`, `esbuild` under `@esbuild-kit/core-utils`). Drop an entry once its parent ships the fix; run `npm update <package>` after changing one.
  - `API/.env` isn't there (git-ignored). The API runs without it, seeding from `API/seed/`. Copy `.env` only when Gemini or sign-in is needed, and never commit it.
- **Branch names:** `feat/…`, `fix/…`, `docs/…`, `chore/…`. Rename the worktree branch with `git branch -m` before first push. Use small commits with Conventional Commit messages.
- **Sync with main before every push** (several worktrees run PRs at once): commit, then `npm run sync` (`scripts/sync-main.mjs`).
  - Fetches, pulls any remote branch updates, rebases an unpushed branch onto `origin/main` or merges `origin/main` into a pushed one (pushes are never forced). Conflicts inside the plans table auto-regenerate via `npm run plans`.
  - On any other conflict, resolve keeping **both** sides' intent, `git add`, `git rebase --continue` / `git commit --no-edit`, then re-run `npm run sync` until up to date. Run checks after syncing.
- **Before pushing:** run `npm run check`. Also run `npm run test:e2e` when UI, map, or API behaviour changes; CI runs it on every PR too (the `e2e` job in `.github/workflows/check.yml`, report and traces uploaded on failure).
- **Open the PR:** `git push -u origin <branch>` and `gh pr create` (summary, reason, verification, follow-up links).
  - **Right after `gh pr create`**, re-run `npm run sync` (main may have moved while checks ran). Don't trust GitHub's `mergeable` flag; it lags.
  - Whenever picking up an open PR later, run `npm run sync` first.
  - Keep [`DESIGN.md`](DESIGN.md), both `CLAUDE.md` files, [`docs/architecture/`](docs/architecture/web-features.md), and [`README.md`](README.md) current in the same PR.
  - Any follow-up links its plan in `docs/plans/`, added in the same PR; finished plans move to `docs/history/`.
- **Never merge, and never push to `main`.** Don't run `gh pr merge`, push to `main`, or force-push reviewed branches (enforced by GitHub ruleset and `.claude/settings.json`).
- **Ports:** each checkout owns a slot (`main` uses `:3000`, `:5173`, `:3200`, `:3100`; worktrees get slots 1–99 on ports `4000 + 10 × slot` to `+4`). `npm run ports` inspects them.
  - Start servers only via root scripts (`npm run dev`, `npm start`, `npm run test:e2e`), which use `scripts/with-ports.mjs` and stop trees automatically (`GA_PARENT_PID`, `GA_SLOT=n` to pin).
  - Run `npm run stop` when done (`SessionEnd` hook runs it automatically for worktrees; `--all` stops all checkouts, `--list` inspects).
  - Slot registry lives beside `.git` (`.git/ga-hunts/`), never in a checkout. On Windows under Claude Code, `npm run dev`'s API (`tsx watch`) never starts listening; `npm start` and `npm run test:e2e` work normally.
  - On Windows `with-ports.mjs` gives the servers no console input (`childStdio`), so Ctrl+C leaves no `Terminate batch job (Y/N)?` prompt from `npm.cmd`/`tsx.cmd`/`vite.cmd` reading the user's console after the shell takes it back. Vite's keyboard shortcuts are off there for the same reason.
- **After merge:** remove the worktree (`git worktree remove <path>`, then `git branch -d <branch>`).

## Commands (from the root)

- `npm run dev`: API + Web on this checkout's ports (Vite proxies `/api`).
- `npm run ports` / `npm run stop`: inspect slots / stop this checkout's servers.
- `npm run sync`: sync branch with `origin/main`. `npm run plans` rebuilds the plans table (`-- --check` verifies).
- `npm run check`: `scripts/` tests (including the screenshot guard) + root Prettier check (`npm run format:check`: root `*.md`, `docs/`, `scripts/`, `.github/`) + typecheck + lint + unit tests for **both** workspaces.
- `npm run build` then `npm start`: production build where the API serves `Web/dist` on the same origin.
- `npm run test:e2e`: builds Web and runs Playwright (`phone` + `desktop`) against throwaway public and staff APIs on isolated e2e ports and temp DBs (never touches dev DBs). First time only: `npx playwright install chromium` in `Web/`.
- Web only (`cd Web`): `npm run dev:lan` (HTTPS on `:5173` for phone geolocation); `npm test -- test/search/request.test.ts` (single test file).

## Web architecture (durable rules)

Detailed feature behavior, helpers, component inventory, and MSW/E2E catalogs live in [`docs/architecture/web-features.md`](docs/architecture/web-features.md). Keep these invariants across every change:

- **State & Privacy:**
  - Filters live in the URL via TanStack Router search params (`Web/src/search/schema.ts`, Zod). Invalid values fall back to unset so old/edited links never break.
  - zustand (`Web/src/state/ui.ts`, persisted) holds only UI preferences/state (user location, basemap, accent, share preference, desktop sidebar visibility, transient modes). **Never put the user's location in the URL**; "Share" opts in via rounded `near=lat,lon`. Friends' names never enter the URL or storage either: the calendar's Friends filter lives in the in-memory `useCalendarFriends` (`Web/src/state/calendarFriends.ts`), reset on sign-out. Free days (the calendar's Availability) live only on the account (`GET`/`PATCH /api/me/free-days`, `useFreeDays`): never in the URL, offline storage or friends' views.
  - Trips are personal: they say where a person sleeps and when their home is empty. `visibleTrip` (`API/src/domain/trips.ts`) is the only way a trip leaves the API, and a plan a viewer may not see is left out of the answer, never sent with a flag. A pin's place travels only in a request body. In the Web a trip's URL holds only its id, and `['trips']`/`['trip', id]` are never persisted and are dropped on sign-out.
  - A signed-in user's last search is kept on the account (`me.user.saved_search`), restored only on a bare `/` (`Web/src/search/useSavedSearch.ts`), and saved only after the user's own change (`noteUserSearchChange()`); a URL key added to `searchSchema` must be classified in `SAVED_KEYS` (`Web/src/search/saved.ts`), and `near`, `season`, `page`, `on` are never saved.
- **Server data & RPC:**
  - TanStack Query (`Web/src/api/queries.ts`) consumes Hono RPC `hc<ApiRoutes>` (`Web/src/api/client.ts`). Import DTO/vocabulary types from `@ga-hunts/api/*` (`API/src/http/rpc.ts`); never hand-write API response types in `Web/`.
  - Searches and exports POST JSON (`POST /api/hunts/search`, `POST /api/hunts/export` + `saveBlob`) so location names with commas and user coordinates never enter URLs or server logs.
  - Auth gating in UI uses `can(user, permissions)` (`@ga-hunts/api/permissions`); API enforces real authorization. Never import `Web/src/auth/client.ts` or `@mantine/dates` in eagerly loaded public bundles (`vite.config.ts` code-splits React, Mantine, and TanStack; keep heavy chunks lazy).
- **Navigation, A11y & Offline Hygiene:**
  - Internal links use typed `AnchorLink` / `ButtonLink` (`createLink`), never untyped `Anchor component={Link}`. Interactive labelled groups need `role="group"` and `aria-labelledby` with `useId()`, never duplicate fixed IDs or duplicate `<h1>`s; skip link targets `#main-content`.
  - Mantine 9 differs from v7/v8 (e.g., `Collapse` uses `expanded`, not `in`); verify types in `node_modules/@mantine/*`.
  - Offline field mode (`Web/src/app/queryPersist.ts`) persists **only** allowlisted non-personal public queries (`shouldDehydratePublicQuery`); never persist auth, marks, free days or Availability's counts (`['hunts', 'calendar-ranges', …]`), friends, trips, invites, admin, `marks` queries, or signed-in `recommended` searches (anonymous `'anon'` recommended searches persist safely offline).

## Web testing notes

- **Unit/component tests (`Web/test/`):** Vitest + Testing Library + MSW (`test/setup.ts` stubs phone `matchMedia`, `ResizeObserver`, `document.fonts`, and sets a 10s async timeout for parallel lazy-chunk imports).
  - Mantine inputs have role `combobox`; dropdown/menu options are hidden in jsdom (query with `{ hidden: true }`). Required labels include `*` (match with regex `/^Password/`). Place `Tooltip` _outside_ `Menu.Target` so `aria-expanded` stays on the trigger.
  - `userEvent.setup()` stubs `navigator.clipboard` (read back via `navigator.clipboard.readText()`). MSW v3 uses `onUnhandledFrame` (put route overrides before default handlers).
  - Router components need `InRouter` (`test/router.tsx`, pre-seeded signed-out `['me']` unless passed) and `findBy…` queries. Mock lazy MapLibre components in jsdom (no WebGL). Feature-specific MSW/E2E helpers are listed in [`docs/architecture/web-features.md`](docs/architecture/web-features.md#feature-test-setup-msw--e2e-flows).
- **Playwright E2E (`Web/e2e/`):** runs against the production build (`workers: 1`, `127.0.0.1` IPv4 binding on Windows, plain `tsx` server — never `tsx watch` over stdin). Use `when=any` or `page.clock.setFixedTime`, wait on `data-rendered-points` / `data-map-idle="true"` (area names: `data-visible-labels`, `data-map-zoom`) before assertions or screenshots, and document screenshot files in `DESIGN.md` under `docs/design/screenshots/`.
  - `e2e/a11y.spec.ts` runs `@axe-core/playwright` on search, statewide, calendar, harvest, area, sign-in and register, and (signed in, on the staff server) the calendar with marks and a friend, My hunts, account, Friends, New trip, a trip with its pin placer and pin sheet, Trips and the staff Hunts, Change history and Public lands pages, in light and dark, and fails on "serious"/"critical"; a failing test writes the full list to its output folder (`axe.json`). jsdom can't measure colour, so contrast is only checked there.

## Shared rules

Same standards in both workspaces:

- strict TypeScript ~6.0 (`typescript-eslint` does not support TS 7);
- ESLint `strictTypeChecked` plus React hooks rules (avoid `!`, use `String(n)` in templates);
- Prettier (`singleQuote: true`, width 120; the root `.prettierrc.json` matches the workspaces'). Design screenshots in `docs/design/screenshots/` must each be named in DESIGN.md and stay under 1.25 MB (`scripts/screenshots.test.mjs`): git keeps every committed picture for good.

Edit code containing regexes or backslashes with the Edit/Write tools, never with shell heredocs or `sed`; they silently corrupt escapes on Windows.
