# Web/AGENTS.md

The rules for working in `Web/`. The root [`AGENTS.md`](../AGENTS.md) holds the
Git workflow, the main commands and the rules both workspaces share. Paths below start at the repository root.

## Commands (from `Web/`)

- `npm run dev:lan`: HTTPS on `:5173`, so a phone on the same network can share its location.
- `npm test -- test/search/request.test.ts`: a single test file.
- `npx playwright install chromium`: once, before the first `npm run test:e2e`.

## Web architecture (durable rules)

Detailed feature behavior, helpers, component inventory, and MSW/E2E catalogs live in [`docs/architecture/web-features.md`](../docs/architecture/web-features.md). Keep these invariants across every change:

- **State & Privacy:**
  - Filters live in the URL via TanStack Router search params (`Web/src/search/schema.ts`, Zod). Invalid values fall back to unset so old/edited links never break.
  - zustand (`Web/src/state/ui.ts`, persisted) holds only UI preferences/state (user location, basemap, accent, share preference, desktop sidebar visibility, transient modes). **Never put the user's location in the URL**; "Share" opts in via rounded `near=lat,lon`. Searches and exports send it rounded too (`roundPoint` in `toApiBody`, about 0.6 miles): **never send the exact position anywhere**. The location goes when a sign-in ends (`dropLastLocation` in `Web/src/marks/useMarks.ts`), and a new persisted field needs its reason in `Web/test/app/sign-out-storage.test.tsx` to stay.
  - The one exception to that is a trip's check-in with "Save where my phone is" ticked: in a request body of its own, and in no answer but the others' on the trip (and of those who follow from home) while its person is 3 hours overdue.
  - Friends' names never enter the URL or storage either: the calendar's Friends filter lives in the in-memory `useCalendarFriends` (`Web/src/state/calendarFriends.ts`), reset on sign-out. Free days (the calendar's Availability) live only on the account (`GET`/`PATCH /api/me/free-days`, `useFreeDays`): never in the URL, offline storage or friends' views.
  - Trips are personal: they say where a person sleeps and when their home is empty. `visibleTrip` (`API/src/domain/trips.ts`) is the only way a trip leaves the API (`followedTrip` for someone following from home), and a plan a viewer may not see is left out of the answer, never sent with a flag. The key of a follower's link stands only after a `#` and in request bodies. A pin's place travels only in a request body. In the Web a trip's URL holds only its id, and `['trips']`/`['trip', id]` are never in the saved copy of public answers and are dropped on sign-out.
  - A signed-in user's last search is kept on the account (`me.user.saved_search`), restored only on a bare `/hunt/georgia` (`Web/src/search/useSavedSearch.ts`), and saved only after the user's own change (`noteUserSearchChange()`); a URL key added to `searchSchema` must be classified in `SAVED_KEYS` (`Web/src/search/saved.ts`), and `near`, `season`, `page`, `on`, `notice`, `error` are never saved.
  - Visit counts (`Web/src/stats/`) carry only a public page's address without its query and names from fixed lists: never a place, a location, typed text or anything personal. A new public page calls `useCountPage`.
- **Server data & RPC:**
  - TanStack Query (`Web/src/api/queries.ts`) consumes Hono RPC `hc<ApiRoutes>` (`Web/src/api/client.ts`). Import DTO/vocabulary types from `@ga-hunts/api/*` (`API/src/http/rpc.ts`); never hand-write API response types in `Web/`.
  - Searches and exports POST JSON (`POST /api/hunts/search`, `POST /api/hunts/export` + `saveBlob`) so location names with commas and user coordinates never enter URLs or server logs.
  - Auth gating in UI uses `can(user, permissions)` (`@ga-hunts/api/permissions`); API enforces real authorization. Never import `Web/src/auth/client.ts` or `@mantine/dates` in eagerly loaded public bundles (keep heavy chunks lazy).
- **First load (hunters open the site on weak signal):**
  - `node scripts/bundle-budget.mjs` (from the root, after a build) fails CI when the scripts and styles `index.html` names outgrow `BUDGET`. Load new code with the page that needs it; raise the budget only when every visitor needs the code at once.
  - Mantine's styles are per component, from the `.layer.css` files: those the first pages use in `Web/src/app/mantineStyles.ts`, any other imported by the lazy file that renders the component. Never import `@mantine/*/styles.css`. `test/app/mantineStyles.test.ts` names a missing one.
  - `#root` in `index.html` holds a static first paint (site name, "Loading…", a no-JavaScript message) in the header's own sizes and colours: change them with `Header.tsx` and `themes.ts`. Keep the marks `<!--page-head-->` and `<!--page-body-->`: the server fills them in on public pages.
- **Navigation, A11y & Offline Hygiene:**
  - Internal links use typed `AnchorLink` / `ButtonLink` (`createLink`), never untyped `Anchor component={Link}`. Links to the search, harvest results and an area spread `SEARCH_LINK`, `HARVEST_LINK` or `areaPageLink(id, name)` (`Web/src/app/addresses.ts`), never a typed-in `/hunt/georgia`. Interactive labelled groups need `role="group"` and `aria-labelledby` with `useId()`, never duplicate fixed IDs or duplicate `<h1>`s; skip link targets `#main-content`.
  - Mantine 9 differs from v7/v8 (e.g., `Collapse` uses `expanded`, not `in`); verify types in `node_modules/@mantine/*`.
  - Public answers are kept until the data has another version (`Web/src/api/dataVersion.ts`), so a query that depends on the day has it in its key, from `useToday`.
  - Offline field mode (`Web/src/app/queryPersist.ts`) persists **only** allowlisted non-personal public queries (`shouldDehydratePublicQuery`); never persist auth, marks, free days or Availability's counts (`['hunts', 'calendar-ranges', …]`), friends, trips, invites, admin, `marks` queries, or signed-in `recommended` searches (anonymous `'anon'` recommended searches persist safely offline).
  - The trip store on the phone (`Web/src/trips/phoneStore.ts`) is the **one place** personal data is kept offline: the user's own trips that are on or near, and check-ins, messages and photos waiting for a signal. Signing out empties it, whatever `tripsOnPhone` says. A waiting check-in is never called "sent", goes before any message, and nothing may drop one but its user, the site's answer or 30 days. Every request for something kept names its user (`PAGE_USER_HEADER`), as someone else may be signed in by then.
  - **A page left open can be the last user's** ([Whose page it is](../docs/architecture/api-auth-and-social.md#whose-page-it-is-apisrcdomainpage-userts-websrcapipageuserts)): `Web/src/api/client.ts` names the page's user on every request, so send through `api`, `pageFetch` or the auth client, never a bare `fetch`. What writes to the cache or the page after an answer, puts something back after a refusal, or sends a second request of the same save, first asks `samePageUser()`. A form that opens on a public page goes in `WhileSameUser`.
  - The service worker is our own (`Web/src/sw/sw.ts`), and every visitor downloads it: it imports no React and no page. It keeps nothing the API answers.
  - The browser is asked for notifications only from a tap on "Turn on" (`Web/src/notify/`), never on page load. What the worker shows can stand on a locked screen.

## Web testing notes

- **Unit/component tests (`Web/test/`):** Vitest + Testing Library + MSW (`test/setup.ts` stubs phone `matchMedia`, `ResizeObserver`, `document.fonts`, and sets a 10s async timeout for parallel lazy-chunk imports).
  - Mantine inputs have role `combobox`; dropdown/menu options are hidden in jsdom (query with `{ hidden: true }`). Required labels include `*` (match with regex `/^Password/`). Place `Tooltip` _outside_ `Menu.Target` so `aria-expanded` stays on the trigger.
  - `userEvent.setup()` stubs `navigator.clipboard` (read back via `navigator.clipboard.readText()`). MSW v3 uses `onUnhandledFrame` (put route overrides before default handlers).
  - Router components need `InRouter` (`test/router.tsx`, pre-seeded signed-out `['me']` unless passed) and `findBy…` queries. Mock lazy MapLibre components in jsdom (no WebGL). Feature-specific MSW/E2E helpers are listed in [`docs/architecture/web-features.md`](../docs/architecture/web-features.md#feature-test-setup-msw--e2e-flows).
- **Playwright E2E (`Web/e2e/`):** runs against the production build (`workers: 1`, `127.0.0.1` IPv4 binding on Windows, plain `tsx` server — never `tsx watch` over stdin). Use `when=any` or `page.clock.setFixedTime`, wait on `data-rendered-points` / `data-map-idle="true"` (area names: `data-visible-labels`, `data-map-zoom`) before assertions or screenshots, and name each screenshot file in `docs/design/screenshots/` in its screen's file in `docs/design/screens/`.
  - `e2e/a11y.spec.ts` runs `@axe-core/playwright` in light and dark, and fails on "serious"/"critical". It covers search (with Ask an AI), statewide, calendar, harvest, area, Help, About, Privacy and Terms, sign-in and register.
  - Signed in, on the staff server, it covers the calendar with marks and a friend, My hunts, account, Friends, New trip, a trip with its pin placer, pin sheet, People and invite, checking in, Right now, Check-ins and the strip, the Notifications card and section, home safe from the phone (its set-up and "Not home?"), someone late (the question, "If you're overdue", the 3-hour notice, "You've heard from", the email's page), following from home (Share, the link, the followers' list, the page overdue and home), Trips and the staff Hunts, Change history and Public lands pages.
  - A failing one writes the full list to its output folder (`axe.json`). jsdom can't measure colour, so contrast is only checked there. A labelled Mantine `Loader` needs `role="status"` beside its `aria-label` (axe refuses a label on a role-less `span`); it only fails when axe catches the spinner on screen.
