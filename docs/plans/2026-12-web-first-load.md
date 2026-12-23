# Plan: faster first load on phones

<!-- plan
index: Faster first load on phones
status: Todo
next: Build as `fix/web-first-load` (no migration); measure first, then each step in its own commit
mockups: no
build: Opus, high
-->

Status: **Todo** (Dec 18, 2026). Found by the [architecture review](../history/2026-12-architecture-review.md),
priority **high**: hunters open the site on phones, often on weak signal, and today they see a blank page until about
343 kB of compressed JavaScript has arrived and run.

## What happens today

Measured from the production build on Dec 18 (`npm run build`, `Web/dist`):

| Before anything shows                       | Raw     | Gzip   |
| ------------------------------------------- | ------- | ------ |
| JavaScript (entry plus 18 module preloads)  | 1.11 MB | 343 kB |
| `mantine` vendor chunk (part of the above)  | 407 kB  | 121 kB |
| `index` app chunk (part of the above)       | 231 kB  | 72 kB  |
| `react` vendor chunk (part of the above)    | 218 kB  | 67 kB  |
| CSS (`@mantine/core/styles.css`, all of it) | 253 kB  | 36 kB  |

Four things make it slower than it needs to be:

1. **Vendor chunks pull in code only lazy pages use.** The `codeSplitting.groups` in `Web/vite.config.ts` put every
   `@mantine/core` module that any page imports into one `mantine` chunk, which the entry preloads. So admin-only
   components ship to every visitor on first load; `FileInput` and `Timeline` are both in the eager chunk. The same
   applies to `@tanstack`.
2. **All of Mantine's CSS blocks the first paint.** `Web/src/main.tsx` imports `@mantine/core/styles.css` (styles for
   about 100 components). Mantine 9 ships per-component files (`@mantine/core/styles/Button.css` …) for exactly this.
3. **The page is empty until the JavaScript runs.** `Web/index.html` has only `<div id="root">`. On a slow line, that
   is several seconds of white, or black in dark mode.
4. **The first search waits an extra round trip.** `useResolvedSearch` (`Web/src/search/useSearchState.ts`) needs the
   latest hunt year from `GET /api/hunts/filters`. `useViewerScope` (`Web/src/marks/useMarks.ts`) waits for
   `GET /api/me`. Only after both answer does `POST /api/hunts/search` start. On a phone that adds one full round
   trip, often 300 ms or more, to the first results.

Also worth fixing while here: the service worker precaches **3.05 MB** on a first visit
(`globPatterns: ['**/*.{js,css,html,…}']`). That includes the admin, account and sign-in pages, which most visitors
never open. MapLibre (1.1 MB) has to stay, because offline field mode needs the map.

## What to change

1. **Measure, and keep it measured.**
   - Add `scripts/bundle-budget.mjs`. It reads `Web/dist/index.html`, follows the entry script and its
     `modulepreload` links plus the CSS, gzips each file, and fails above a budget kept in the script.
   - Run it in CI after the e2e job's build (`npm run check` doesn't build).
   - Set the first budget at today's size, then lower it with each step below.
2. **Vendor groups only for code the entry needs.**
   - Drop the `mantine` and `tanstack` groups and let Rolldown split by the import graph.
   - Keep `react` (stable across releases, so it caches well) and `maplibre`.
   - Check with the budget script and by searching the eager chunks for `FileInput`.
3. **Per-component Mantine CSS.**
   - Import `baseline`, `default-css-variables` and `global` once, then the styles of the components the public pages
     use.
   - Lazy pages import their own components' CSS, as `@mantine/dates/styles.css` already does. Use the `.layer.css`
     files so the order doesn't matter.
   - Check by eye in light and dark mode on the search, area, calendar, harvest and admin pages. The e2e screenshots
     catch most regressions.
4. **A static first paint in `index.html`.**
   - Inside `#root`: a header strip with the site name, a quiet loading line, and a `<noscript>` message. All of it uses
     inline styles that follow the dark-mode script already in the page.
   - React replaces it on mount. No new script, so the page CSP hash list is unchanged.
5. **Start the first search without waiting.**
   - Server: the search schema accepts `season: "latest"`, resolved to the newest stored hunt year.
     - Don't change what a missing season means: today it means every year, and staff pages and the CLIs rely on that.
   - Web: the default view sends `"latest"` until the filters answer, so the search starts in parallel.
     - The query key stays the same once the year is known: key on the resolved year when there is one, else
       `"latest"`. Accept one possible refetch when the filters arrive.
   - Viewer: anonymous and signed-in searches only differ for `marks` and the `recommended` sort. Requests with
     neither can start before `/me` answers. Keep the `anon` versus `signed-in` cache keys, so personal results never
     reach the offline cache (`shouldDehydratePublicQuery`).
6. **Precache only public pages.** Add `globIgnores` for the admin, account and sign-in chunks; they load on demand
   when opened. Keep MapLibre and its worker.

## Compatibility

- Shared links with `season=` behave as before, and so does a request with no season (every year). Only
  `"latest"` is new.
- The offline rules in `Web/src/app/queryPersist.ts` don't change. Check that a first search started before `/me`
  answers is still cached under the `anon` scope.
- Staff on a poor connection will download admin chunks on first open instead of from the precache. That's acceptable;
  they're small (about 80 kB raw in all).

## Tests

- The budget script runs in CI. The goal is under 250 kB of gzipped first-load JavaScript; adjust once measured.
- Unit tests: `season: "latest"` searches the newest year, and no season still searches every year (API). The search starts before `/me` resolves
  (Web, MSW with a delayed `/me`).
- e2e: existing suites unchanged; add one that throttles the network and checks the static first paint shows before
  the app.
- Lighthouse (mobile, throttled) before and after, with the numbers written into the PR.
- Docs: `Web/CLAUDE.md` "Web architecture" (bundle budget rule), `docs/architecture/web-features.md` (offline precache list).
