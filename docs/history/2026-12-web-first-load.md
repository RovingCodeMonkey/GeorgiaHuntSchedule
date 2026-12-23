# Plan: faster first load on phones

Status: **Done** (Dec 23, 2026), as PR #@@PR@@ (no migration). Found by the
[architecture review](2026-12-architecture-review.md), priority **high**: hunters open the site on phones, often on weak
signal, and saw a blank page until about 343 kB of compressed JavaScript had arrived and run.

> Historical record, kept for what was measured and why the first load is built this way. The current rules are in
> [Web/CLAUDE.md](../../Web/CLAUDE.md) and [Web features](../architecture/web-features.md) (Bundles, First paint, First
> search, and the service worker).

## What it changed

Measured on the built site just before and after, on the same computer. The phone is a Pixel 7 in Chromium, slowed to
150 ms, 1.6 Mbit/s and a quarter of the processor; medians of five visits. Lighthouse is its mobile run, four times each.

| First visit to the search             | Before             | After             |
| ------------------------------------- | ------------------ | ----------------- |
| JavaScript, gzipped                   | 365.7 kB           | 315.3 kB          |
| Styles, gzipped                       | 40.3 kB            | 22.9 kB           |
| Everything loaded by then, compressed | 382 kB             | 313 kB            |
| Phone: first content on screen        | 3.1 to 3.2 s       | 1.0 s             |
| Phone: first hunts on screen          | 4.5 to 4.6 s       | 3.7 s             |
| Lighthouse: first content             | 1.06 to 1.08 s     | 0.91 s            |
| Lighthouse: largest content           | 4.0 to 4.1 s       | 3.2 to 3.5 s      |
| Lighthouse: speed index               | 2.4 to 2.5 s       | 1.9 to 2.1 s      |
| Lighthouse: ready to use              | 4.3 to 4.4 s       | 3.7 to 4.1 s      |
| Lighthouse: blocked by scripts        | 0.8 to 1.2 s       | 1.0 to 1.4 s      |
| Lighthouse: score                     | 63 to 68           | 66 to 71          |
| Kept for offline use                  | 3.1 MB (120 files) | 2.8 MB (95 files) |

The first content is now the site's name instead of the whole page. The time scripts block the page is not better: the same
React and Mantine code still runs.

## How the build differed

- **The goal of 250 kB wasn't reached,** and nothing is planned for it: what is left is React, the Mantine components of the
  search page, TanStack and Zod, which every visitor needs. Going lower means replacing a library, not splitting code.
  `scripts/bundle-budget.mjs` keeps it where it is.
- **The vendor groups stayed,** for the first load's modules only (`tags: ['$initial']`). Dropping them, as planned, split
  the same code into about 90 small files and made the download larger (380 kB).
- **The search always asks for `"latest"`** when the address has no year, also after the filter lists arrive. Its key never
  changes, so there is no second request; the plan expected one.
- **Searches with animals picked still wait for the filter lists** on the public side: whether they sort by Recommended
  depends on the animals those lists say are rated.
- **The first page's own code is fetched before React draws,** which the plan didn't have. Without it, a lazy page such as
  Harvest showed the static paint, then an empty page for about half a second, then itself.
- **The service worker's script tag is deferred,** because the plugin's plain one held the first paint back a round trip.
  That needs `skipWaiting` and `clientsClaim` set by hand; the offline browser test caught it.
- **The first hunts used to push the page down** once the search no longer waited for the filter lists: the year and the
  note about small game came after them. `ResultsPane` keeps room for the year, and takes the animal groups from the
  all-years lists, which arrive with the hunts.
- **Signed-in people's first search still waits for `/api/me`** (the code review). Starting without them showed hunts they
  ignore for a moment, then moved the map a second time. The browser remembers that someone was signed in.
- **The sign-in pages stayed in the precache:** they are small, and the sign-in page has its own offline message.
- **Account and staff addresses open from the network** (the code review). The service worker's copy of the app can be a
  release behind, and would ask for files that no longer exist anywhere. The API now answers 404 for such a file, instead
  of the app's page kept for a year.
- **What to leave out of the precache is read from the finished chunks** (`Web/vite.precache.ts`), not from `globIgnores`:
  chunk names don't say which pages use them.
- **The size check runs in the `check` job,** after its build.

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
