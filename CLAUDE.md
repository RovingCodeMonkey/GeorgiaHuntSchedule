# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Layout

npm-workspaces monorepo, one git repository:

- **`API/`** (`@ga-hunts/api`): Node/Hono API. It extracts Georgia DNR hunting booklets, stores them in SQLite and serves search. **Read `API/CLAUDE.md`** for its commands and rules.
- **`Web/`** (`@ga-hunts/web`): React + Vite front end for searching hunts on phones, tablets and PCs.

Run `npm install` once at the root; dependencies are hoisted to the root `node_modules`.

- **Data:** the hunt data is committed as `API/seed/hunts-YYYY.json` (and DNR harvest summaries as `API/seed/harvest-YYYY.json`) and loaded into `API/data/hunts.db` at start-up, so a fresh clone works without a Gemini key or network calls.
- **Yearly booklet import:** the steps are in `README.md`.
- **Design brief:** `DESIGN.md` is the brief for visual and UX work. Keep it current when screens, filters, themes or rules change.
- **Plans and history:** `docs/plans/README.md` lists every unfinished plan with its status (Todo, In progress, Parked). Finished plans move to `docs/history/` (listed in its README) once their PR merges; they record reasoning, not current rules. The steps are in `docs/plans/README.md`.

## Git workflow

Every change goes through a pull request; the owner reviews and merges.

- **Worktree per session:** before changing any file, start a new worktree (EnterWorktree, named after the task, e.g. `fix-zone-popup`). It is created under `.claude/worktrees/` on a new branch from `origin/main`.
  - Never edit, commit or push on `main`.
  - Read-only sessions (questions, reviews) need no worktree.
- **First steps in a new worktree:** run `npm ci`, because `node_modules` isn't shared.
  - Install scripts follow `allowScripts` in the root `package.json` (npm 11). `better-sqlite3` is denied: it ships prebuilt binaries, and the `node-gyp rebuild` npm would otherwise run needs a C++ toolchain. A new dependency with install scripts shows in `npm approve-scripts --allow-scripts-pending`; review its script, then approve or deny it.
  - `API/.env` isn't there (it's ignored). The API runs without it, seeding a fresh `API/data/hunts.db` from `API/seed/`.
  - Copy `.env` in only if the task needs the Gemini key or sign-in, and never commit it.
- **Branch names:** `feat/…`, `fix/…`, `docs/…`, `chore/…`. Rename the worktree's branch with `git branch -m` before the first push. Use small commits with Conventional Commit messages.
- **Before pushing:** run `npm run check`. Also run `npm run test:e2e` when UI, map or API behaviour changes.
- **Open the PR:** push the branch (`git push -u origin <branch>`) and run `gh pr create`. The description says what changed, why, how it was tested, and any follow-ups.
  - Keep documentation (`DESIGN.md`, both CLAUDE.md files, `README.md`) current in the same PR.
  - A PR that finishes a plan also sets it to Done and moves it to `docs/history/` (see `docs/plans/README.md`).
- **Never merge, and never push to `main`.**
  - Don't run `gh pr merge`, don't push to `main`, and don't force-push a branch someone has reviewed.
  - GitHub's ruleset on `main` and `.claude/settings.json` enforce this too.
- **Ports:** only one session at a time can run the dev servers or e2e, because the ports are fixed (:3000, :5173, :3100, :3200). Stop yours when done.
- **After merge:** the owner removes the worktree (Claude asks "keep or remove" when the session ends; otherwise `git worktree remove <path>`, then `git branch -d <branch>`).

## Commands (from the root)

- `npm run dev`: API on :3000 and Web on http://localhost:5173 (Vite proxies `/api` to the API; set `API_URL` to proxy elsewhere).
- `npm run check`: typecheck + lint + unit tests for **both** workspaces. Run it before calling work done; a Web typecheck failure after an API change means the API contract broke.
- `npm run build` then `npm start`: production. The API serves `Web/dist` from the same origin on :3000.
- `npm run test:e2e`: builds Web, then runs Playwright (phone + desktop) against the API serving the build. Two throwaway servers, each with a fresh database in the temp folder seeded from the committed data: public search on :3200 (`e2e/support/public-server.ts`), staff flows on :3100. The developer's database and any server on :3000 are never used.
  - First time only: `npx playwright install chromium` in `Web/`.
- Web only (`cd Web`):
  - `npm run dev:lan` serves https://<pc-ip>:5173 with a self-signed certificate, so a phone on the same Wi-Fi gets geolocation (it needs HTTPS).
  - `npm test -- test/search/request.test.ts` runs one test file.

## Web architecture

- **State:**
  - **Filters live in the URL** via TanStack Router search params (`src/search/schema.ts`, Zod). Invalid values fall back to "unset" so old or edited links still load.
  - zustand (`src/state/ui.ts`, persisted) holds only UI state: the user's location, basemap, share preference, transient modes.
  - **Privacy:** the user's location is never put in the URL. "Share" adds `near=lat,lon` rounded to 2 decimals (about 1 km), and only when the user opts in.
- **Server data:** TanStack Query (`src/api/queries.ts`), using the typed Hono RPC client `hc<ApiRoutes>` (`src/api/client.ts`). Types come from the API's `src/http/rpc.ts`; never hand-write API types in Web.
  - Searches are POSTed as JSON, because location names contain commas and selections can be long.
  - Exports too: `downloadExport` (`src/api/queries.ts`) POSTs `/api/hunts/export` and saves the file with `saveBlob` (`src/api/download.ts`), so the user's location never appears in a URL.
- **URL to request mapping:** `src/search/request.ts` is pure and unit-tested.
  - The hunt year defaults to the latest season.
  - Dates come from the URL's `when` (`src/search/when.ts`): `now`, `weekend`, `week` (today + 7 days), `any`, or `dates` (`start_date`/`end_date`, either may be empty).
    - The quick choices are relative to the user's local "today" whenever the link is opened.
    - Without `when`: given dates mean `dates`; otherwise the latest hunt year opens on "open now" and older years on "any". "Clear all" sets `when=any`.
    - The API matches hunts open on any day in the window: a start alone means "on or after", an end alone "on or before".
  - "Any distance" sends no `radius_miles`, so statewide and zone hunts stay in the results (nearest first, unmeasured last). A radius is sent only together with a search point.
  - A distance sort is dropped when there is no search point.
  - Harvest history comes with each hunt (`last_season`, `last_hunters`, `last_harvest`, `last_success`, `avg_success`, `avg_seasons`, `avg_first_season`; null without history). The desktop table shows Hunters, Harvest, Success and Avg success, sortable (`DESCENDING_FIRST` in `src/search/sort.ts`: highest first on the first click); cards add one line. The hunt's history line is in `src/components/results/harvest.ts`; wording shared with the harvest pages (`percentLabel`, `gameNoun`, `bucksDoesLabel`, `HARVEST_SOURCE_NOTE`) is in `src/harvest/labels.ts`.
  - **Harvest results page** (`/harvest`, lazy route, `src/pages/HarvestPage.tsx`): DNR check-in rows as reported. URL state is `harvestSchema` (`src/harvest/schema.ts`: `season`, `animal`, `weapon`, `public_land`, `location_name`, `hunt_type`, `sort`, `compare`, `page`, `page_size`). `useHarvestStats(season)` fetches one season (absent = latest; `staleTime: Infinity`, the API revalidates by ETag); the compare season is a second query. A season is a few hundred rows, so filter, sort, totals and paging run in the browser (`src/harvest/rows.ts`, pure). `compareTotals` is like-for-like: only areas both seasons report. Components: `src/components/harvest/`.
    - Row links (`placeLink` in `src/harvest/links.ts`, `components/harvest/PlaceLink.tsx`): a public land's row opens its area page on the Harvest tab; a place without one opens the search (`huntsHere`).
    - `ScopeSwitch` has a third choice, Harvest, which navigates (`src/harvest/links.ts`): search → harvest keeps animal (Deer/Bear), weapon and public land, and opens hunt year − 1; harvest → search keeps the same. `scope=harvest` is never sent to the API.
    - `Header` takes `yearLabel` ("Harvest season" there; "Hunt year" by default) and optional view props. Its year picker is `SeasonSelect` (`components/layout/SeasonSelect.tsx`), which the area page uses too.
    - The search and harvest pages share `FilteredPageShell` (`components/layout/FilteredPageShell.tsx`: header, scope switch row, filters as a desktop sidebar or a phone/tablet drawer with a "Show N …" button); the page keeps the drawer's state. Sizes are in `components/layout/sizes.ts`, breakpoints in `useBreakpoints()`, shared CSS (`safeBottom`, `scopeBar`) in `layout.module.css`.
    - URL updates on every page go through `withPatch` / `compactSearch` (`src/search/url.ts`, pure): merge, back to page 1, drop empty values. The pager under results is `PagerRow` (`components/results/`).
  - **Area page** (`/area/$publicLandId`, lazy route, `src/pages/AreaPage.tsx`): one public land. URL state is `areaSearchSchema` (`src/area/schema.ts`: `season`, `tab` = `seasons` | `harvest` | `notes`, `animal` Deer/Bear/Turkey, `AREA_ANIMALS`); `parseLandId` turns a bad id into the "We don't know this area" state.
    - Data: `useAreaLand(id)` (`GET /api/public-lands/:id`), the season's hunts via the normal search (`areaHuntsBody` in `src/area/seasons.ts`: `public_land=[id]`, no date filter, up to 1000), and, only on the Harvest tab, the latest season (`useHarvestStats`, for its list of seasons) then `useAreaHarvest(id, seasons)` (every season for this land in one request, `season` repeated).
    - Pure helpers, unit-tested: `src/area/seasons.ts` (open now / coming up / past / undated sections, booklet page labels, notes, Directions URL), `src/area/timeline.ts` (Aug–May window, bar positions, `monthTicks`, `todayAt`), `src/area/harvest.ts` (per-season trend), `src/area/rut.ts` (`rutBands` on a timeline window, `rutMonths` for phones, `showsRut`).
    - The Seasons tab's `AreaRut` panel (rut strip per part and stage dates) shows when `showsRut(land.rut, hunts)`.
    - The summary's boundary line is `outlineNote(land.outlineSource)` (`src/area/outline.ts`): who published the outline, and what a guessed one (`parent`, `split`) really shows; nothing for staff shapes. `AreaMap` exposes `data-outline-shapes`.
    - The summary's `AreaDnrInfo` (`components/area/`) shows `land.dnrInfo` (DNR's property layer: Camping / ADA access / Boat ramp chips, DNR page and Nearby lodging links) when `showsDnrInfo` (`src/area/dnr.ts`); nothing when DNR doesn't list the area.
    - Components: `src/components/area/`. `AreaMap` is lazy, like the other maps, and exposes `data-map-idle`.
    - Back uses `router.history.back()` when `useCanGoBack()`, else `/`.
    - Entry points: `HuntCard` and `HuntsTable` (location name), the map popup, and harvest rows (`placeLink`). The area page's own cards pass `areaLink={false}`.
  - **Season calendar** (`view=calendar`, `src/components/calendar/`): what opens and closes per day, grouped by animal · weapon. `on` (YYYY-MM-DD, absent = today) picks the days: phones and tablets show its Sunday-first week, desktop its 42-day month grid (`src/calendar/window.ts`). `events` = `open` | `close` (absent = both) is filtered in the browser.
    - Data: `useCalendarEvents` (key `['hunts', 'calendar', body]`, so `refreshAfterWrite` covers it) POSTs `/api/hunts/calendar/search` with `toCalendarBody(allBody, range)` (`src/calendar/events.ts`): the search's filters without its dates, sort or paging, plus `from`/`to`. The list search doesn't run while the calendar shows.
    - The Date filter is hidden there (`FilterPanel` `showDates`) but `when`/`start_date`/`end_date` stay in the URL. "Clear all" keeps `view`, `on` and `events`.
    - A row links to the List view (`eventSearch`: `when=dates` on that day, its animal and weapon, and its area names when the API lists them, ≤ 5).
  - `public_land` (ids) is set by the map popup's "Show these hunts". It covers sub-areas listed under other names. Chip labels come from `filterOptions.publicLands` (`src/search/options.ts`).
  - **Two sides:** `scope` (`public` | `statewide`; absent = public) is always sent, and filter options are fetched per side (`useFilterOptions(season, scope)`; staff pages pass no scope and get everything). The statewide side (the API decides which location types belong to it: `STATEWIDE_LOCATION_TYPES` in its `domain/vocabulary.ts`) sends no search point. Switching side (`ScopeSwitch`) clears only the location filters; "Clear all" keeps the side.
- **Deer rut** (`src/rut/rut.ts`, pure; components in `src/components/rut/`): stage dates come from the API's own `rutStages` (`@ga-hunts/api/rut`), never re-implemented here.
  - URL `rut` (stage keys) applies only on the public-land side with Deer in `animal` (`rutFilterAvailable`); `toApiBody` then sends `rut_stage`. `withoutStaleRut` runs inside `useSearchController().update`, so removing Deer or switching side drops it, and `SearchPage` drops it from a link that opens without Deer. "Clear all" drops it too.
  - `RutFilter` (stage chips, each a swatch and its name; "About the rut map" opens `AboutRutModal`, which reads `useRut()`: `GET /api/rut`, key `['rut']`, `staleTime: Infinity`) shows only while it applies; `ActiveChips` adds "Rut: …".
  - The days a hunt's rut describes (`rutWindow`): the user's Going days, else the search's dates inside the hunt, else the whole hunt. `RutLine` (cards and the map popup, one line, every part of the area, "Less certain" on low-sample parts) and `RutCell` (the table's Rut column, sortable by API key `rut`; parts that read the same are merged by `rutCellRows`).
  - Cards keep DESIGN.md's two-line budget: the rut line comes before harvest history while a rut stage is picked (`rutFiltered`), else after it; a line past the budget goes in Details.
  - Colours: `RUT_COLORS`, cream to rust, always beside the stage's name.
- **CWD notice** (`src/notices/notices.ts`, pure wording; components in `src/components/notices/`): `HuntDto.notices` and `PublicLandDto.notices` (`PlaceNotice[]`, today only `cwd`) come from the API, which decides which hunts they apply to (deer only).
  - `NoticeBadges` (a "CWD area" badge per notice, a popover with `noticeSentence` and `CWD_RULES_URL`) sits before the type badge on `HuntCard` and under the type line in `HuntsTable`; `noticePlaceOf(location_type)` picks "this area" / "this zone" / Statewide wording.
  - The area page shows `NoticeBanner` under the summary when `noticesForAnimals(land.notices, hunt animals)` keeps one.
  - `ZoneMap` reads `useCountyNotices()` (`GET /api/county-notices`, key `['county-notices']`, `staleTime: Infinity`) and adds `cwdLayer` (a dashed outline, `src/map/notices.ts`) on every layer but bear zones (`showsCwdOn`), with a legend entry.
- **Bear and turkey harvest around an area** (`src/nearby/nearby.ts`, pure wording; components in `src/components/nearby/`): `HuntDto.nearby_harvest` (`NearbyHarvest` = `NearbyBearHarvest` | `NearbyTurkeyHarvest`, told apart by `animal`; Bear and Turkey hunts at a public land only, the API decides) and `PublicLandDto.nearbyHarvest` (`{ bear, turkey }`).
  - `nearbyLine` picks the headline: `bearLine` (bears on the WMA itself from DNR's WMA table, else the counties' level range, else the zone's total) or `turkeyLine` (Game Check on the WMA as a number from 5 gobblers a spring, "a few" below that followed by the counties' level, else the counties' level). `NearbyHarvestLine` shows it with a visible "ⓘ County-wide" / "Zone-wide" / "More" button whose popover is `NearbyHarvestDetail` (DESIGN.md rule 9: county, zone and region figures say "nearby", never a chance of success). The turkey detail adds the brood survey (`broodLine`, "Region-wide").
  - Cards add it as a data line after harvest history (bear and turkey only, so it never competes with the rut line). `HuntsTable` takes `nearby` (`nearbyColumn(animal, publicSide)`: "Bears nearby", "Gobblers nearby" or "Harvest nearby", or null), sorted by API key `nearby_harvest` (`DESCENDING_FIRST`).
  - The area page passes `land.nearbyHarvest.bear` / `.turkey` to `AreaHarvest` when the season has bear / turkey hunts there; Bear then leads with `AreaNearbyPanel`, even without bear check-ins, and Turkey shows only that panel (no turkey check-ins exist).
  - Level colours: `LEVEL_COLORS`, always beside the level's name; level meanings differ per animal (`BEAR_LEVEL_MEANINGS`, `TURKEY_LEVEL_MEANINGS`).
- **Acorn survey** (`src/mast/mast.ts`, pure wording; components in `src/components/mast/Acorns.tsx`): `HuntDto.acorns` (`HuntAcornsDto`, Bear hunts only, the hunt year's survey; total oak per route) and `PublicLandDto.mast` (`LandMastDto`, the latest survey: five ratings per route, `previous`, ecoregions, north Georgia). Routes have `relation` `own` or `nearby` (a region route over the land's counties). Both carry `region`, the land's own survey ecoregion (the API places lands with EPA's outlines), or null; a land without a route may have only that.
  - Cards add `AcornsLine` after the bear line (`acornsValue` → `{ ratings, scope }`: the own routes' total oak ratings once each, else the nearby ones', else the region's; labels `ACORNS_LABELS`); it usually lands in Details. Its "ⓘ Survey" popover (region scope: "ⓘ Region-wide", starting with `REGION_NOTE`) lists the routes, the region and DNR's PDF.
  - The area page's Seasons tab shows `AreaAcorns` when `showsMast(land.mast, season)` (only the survey's own hunt year), for every animal. Columns are `MAST_COLUMNS` (Total oak first, then DNR's order). The land's region row comes first among the ecoregions, marked "This area's region"; without routes the panel shows `REGION_NOTE`.
  - Rating colours: `MAST_RATING_COLORS`, always beside the word.
- **Hunt marks** (`src/marks/`, components in `src/components/marks/`): signed-in users mark hunts Interested or Going, and the account's "Show hunts" choice (`all` | `interested` | `going` | `both`) hides unmarked hunts on every page.
  - Marks come from `GET /api/me/marks` (`useMyMarks`, key `['marks']`, only when signed in); cards, table rows and area season rows read them through `useMarkLookup()` (`statusOf`, `markOf`) and show `MarkButton` (`mark` prop). Writes (`useSetMark(hunt, status, days?)`) are optimistic, roll back with a toast, and re-read the searches sent with `marked` when the choice isn't All.
  - A mark may cover some of a dated hunt's days (`from`/`to` on `HuntMarkDto`, both null = the whole hunt). `useSetMark` sends them only when `days` is given (`null` clears them); left out, the mark keeps its days. `MarkButton`'s "Set my days…" opens `MarkDaysModal` (lazy: `@mantine/dates`). Labels: `markLabel`/`markDays` (`src/marks/marks.ts`), `daysLabel` (`src/search/format.ts`).
  - The choice is `me.user.hunt_filter` (`useHuntFilter`; saved with `useSetHuntFilter`, optimistic on `['me']`), never the URL (DESIGN.md rule 4). `RequestContext.marked` (from `useMarkedParam()` in `useResolvedSearch`) puts `marked` in every search body, so list, map, zone counts, calendar and export follow it and their query keys change with it; `areaHuntsBody(id, season, marked)` does the same for the area page. The harvest page filters rows with `harvestRowFilter` (place and animal of each marked hunt).
  - `useMarksOwner()` (in the root route, `src/app/Root.tsx`) drops `['marks']` and every query whose key holds a body with `marked` when the signed-in user changes; sign-out calls `dropPersonalQueries`. `refreshAfterWrite` refreshes `'marks'` too.
  - UI: the "Show hunts" control is in `AccountMenu` (a dot on the avatar while it isn't All); `MarkedChip` leads `ActiveChips` and `HarvestChips`; empty states and the area page use `markedOnlySentence` and `ShowAllHuntsButton`.
- **Friends** (`src/friends/`, page `src/pages/FriendsPage.tsx` at `/friends` under the `signed-in` layout, lazy): find people, requests, friends, site invitations.
  - Queries: `useFriends()` (key `['friends']`, `GET /api/me/friends`, only when signed in), `useFriendProfile()` (key `['friend-profile']`, `GET /api/me/profile`); search is a mutation (`useFriendSearch`), never cached.
  - Writes (`useFriendActions`: request, accept, decline, cancel, remove, invite) put the returned lists in `['friends']`, call `refreshMe` (for `me.user.notices`), and toast; `friendErrorText` shows only our own plain messages (offline, limits, caps).
  - The account menu shows `me.user.notices.friend_requests` on the avatar and the Friends item. `dropPersonalQueries` also drops the friend queries (`dropFriendQueries`).
  - Hunt invites: `useHuntInvites()` (key `['hunt-invites']`, `GET /api/me/invites`, only when signed in) and `useInviteActions()` (send, accept, decline, cancel; `src/friends/useInvites.ts`) put the returned lists in the cache; accept also calls `refreshMarks` (the user's marks and marked searches) and `refreshMe`. `MarkButton` offers "Invite friends…" on a Going mark (lazy `InviteFriendsModal`, limits from `@ga-hunts/api/invites`); the Friends page lists them (`components/friends/HuntInvites.tsx`, labels in `src/friends/invites.ts`). The avatar counts `notices.friend_requests + notices.hunt_invites`. Dropping a Going mark invalidates `['hunt-invites']` (the server withdrew them).
  - Friends' marks: `useFriendMarks(season)` (key `['friend-marks', season]`, `GET /api/me/friends/marks?season=`, only when signed in); `useFriendsOnHunt(hunt)` indexes them once per response (`friendsByHunt`, `src/friends/friendMarks.ts`, pure). `FriendBubbles` (`src/components/friends/`) shows them on `HuntCard`, the `HuntsTable` location cell and the area page's `SeasonRow`. Friend writes invalidate `['friend-marks']`; `refreshAfterWrite` refreshes it too (staff date changes move what days read as).
  - Avatars everywhere are `UserAvatar` (`src/components/UserAvatar.tsx`): `me.user.image` / `FriendDto.image` when set, else `initials()` (`src/friends/people.ts`).
  - Friend settings are `FriendSettingsSection` on the account page (phone, findable by name, share marks, emails).
- **Internal links** (every page): typed router links styled as Mantine components, built with `createLink`: `AnchorLink` (`src/components/AnchorLink.tsx`) and `ButtonLink` (`src/components/ButtonLink.tsx`). `Anchor component={Link}` loses the typing of `params` and `search`. External URLs use a plain `Anchor`/`Button component="a"`.
- **Shared page pieces** (public pages): a bordered, named page section is `Section` (`src/components/Section.tsx`; account and Friends pages); a failed query shows `QueryErrorAlert` (`src/components/QueryErrorAlert.tsx`: message, request id, offline note, "Try again"); "nothing to show" is `EmptyState` (`src/components/EmptyState.tsx`); sortable table headers are `SortableTh` (`src/components/results/SortableTh.tsx`, with `aria-sort`). Each page names the browser tab with `useDocumentTitle` (`src/hooks/useDocumentTitle.ts`: the area's name, "Harvest results", "Season calendar"; the search keeps the site's name).
- **Accessibility:** a labelled `div` needs a role (`role="group"` on chip rows and totals); a section names itself with `aria-labelledby` and a `useId()` heading id, never a fixed id.
- **Shared links** (`src/search/share.ts`): without `near`, a shared URL also drops `radius_miles` and any distance sort, so the recipient doesn't get a dangling radius.
- **Scroll:** the router's `scrollToTopSelectors` includes the split view's results list (`#results-list`). Scroll restoration otherwise copies the old scroll position onto the new page.
- **Map:** MapLibre GL via `react-map-gl/maplibre`, lazy-loaded (`React.lazy`) so list-only users never download it.
  - The statewide side shows `ZoneMap` instead of `HuntMap`: county outlines and a year's layers from `GET /api/statewide/zones?season=` (deer zones, bear zones, county-list hunt names), picked in the legend's "Map shows" select. Areas are faded where `POST /api/hunts/names/search` (counts per location name, without the Location and County filters) has none. Helpers and layers: `src/map/zones.ts`. It exposes `data-zone-counties` for e2e tests.
    - "Peak rut week" is a client-side choice (`RUT_MAP_CHOICE`, from `useRut()`): `rutMapLayers` (`src/map/rut.ts`) keeps the zone fill's layer id, so hover and click work unchanged, and hatches low-sample counties with the `RUT_HATCH_IMAGE` pattern, which `ZoneMap` registers on load and again on `styleimagemissing` (a base map switch drops images). Its popup is `RutCountyPopup`.
    - "Bears taken by county" and "Gobblers by county" are client-side choices too (`HARVEST_MAP_CHOICES`, `src/map/harvest.ts`): `useCountyHarvest(animal)` (`GET /api/county-harvest?animal=`, key `['county-harvest', animal]`, `staleTime: Infinity`, fetched only while the layer shows), `harvestMapLayers` (fill by `LEVEL_COLORS`, the zone fill's layer id), `harvestLegend`, and the popup `HarvestCountyPopup`. No CWD outline on them.
  - `county` (names) is set by a county-list layer's "Show these hunts", together with `location_name`: those hunts each list their own counties. Switching side clears it.
  - Free base maps with no keys: OpenFreeMap streets, plus USGS Topo and Imagery (`src/map/basemaps.ts`). Keep the attributions visible.
  - Every map (`HuntMap`, `ZoneMap`, `AreaMap`, admin `LandShapesMap`) shares the same set-up:
    - `import '…/map/setup'` loads MapLibre's CSS and sets the worker URL (`maplibre-gl-worker.mjs?url`), because MapLibre can't find its worker once bundled. Import it only from lazy map modules.
    - `BasemapSwitch` (`src/components/map/`) is the Streets/Topo/Satellite control.
    - `useBasemapFallback(mapRef)` (`src/map/useBasemapFallback.ts`) is the map's `onError`: it switches to Topo only when the street style itself failed to load, not on a later tile error.
    - Each map also has a scale bar and compact attributions on narrow screens.
  - Pure layer and geometry helpers are in `src/map/layers.ts`; `geometryBounds` fits GeoJSON geometries of any type.
- **Auth (Better Auth client):**
  - `GET /api/me` is the one source of who is signed in: site auth config plus the user (`meQuery` in `src/auth/session.ts`, key `['me']`). Call `refreshMe(queryClient)` after anything that changes the session.
  - The router has `createRootRouteWithContext<{ queryClient }>`. Guards in `beforeLoad` use `queryClient.query(meQuery)` (`ensureQueryData` is deprecated): the pathless `signed-in` layout sends visitors to `/login?redirect=`; `/admin` also needs `staff`, MFA (`mfaEnrolled`, else `/account?mfa=required`), a sign-in that used it (`mfaVerified`, else `/account?mfa=verify`, where `ConfirmMfaSection` takes a code) and a session under 12 hours.
  - Redirect targets go through `safeRedirect` (`src/auth/redirect.ts`): same-site paths only.
  - `src/auth/client.ts` (Better Auth with admin and twoFactor clients) is only imported by lazy auth/account/admin pages, or dynamically (AccountMenu's sign out), so public pages never download it.
  - UI gating uses `can(user, permissions)` with the API's `@ga-hunts/api/permissions` statements. Hiding is not security: the API enforces every permission.
  - Forms use `@mantine/form` with `schemaResolver(zodSchema, { sync: true })`; toasts use `@mantine/notifications`.
  - Error text for users comes from `authErrorMessage` / `oauthErrorMessage` (`src/auth/messages.ts`); never show raw server messages.
- **Admin UI** (`src/pages/admin/`, lazy routes under `/signed-in/admin/...`, read with `getRouteApi`):
  - Queries and writes are in `src/admin/api.ts`. Every query key starts with `'admin'`; after any write call `refreshAfterWrite(queryClient)`, which also refreshes the public search, map, filter lists, zone map, area pages and harvest statistics. A new public query key that reads hunts or lands belongs in its list.
  - Edits send the `version` they were read at; a 409 shows the "changed while you were editing" alert (`isConflict`, `adminErrorMessage` in `src/admin/messages.ts`). Edit forms are keyed on `version`, so Reload resets them.
  - Shared pieces: `AdminPageHeader`, `QueryView`, `ErrorAlert`, `OriginBadge`, `ConfirmButton` (`src/admin/ui.tsx`); `saved()` toast and date labels (`src/admin/format.ts`).
  - Pending import data: `GET /api/admin/hunts/:id` returns `AdminHuntDetailDto` with `pending_import` (the booklet version waiting on a staff row). `PendingImportPanel` (`pages/admin/hunts/`) compares it with `compareWithPending` (`src/admin/pending.ts`, pure) and accepts or dismisses it (`adminWrites.acceptPendingImport` / `dismissPendingImport`). The hunts list filters on `pending=true`; list rows carry `has_pending_import`.
  - Nav items in `AdminLayout` are gated by permission, as the API routes are.
  - Data sources (`pages/admin/data/`: `DataSourcesPage`, `SourcePage`, `SourceFormPage`, `LoadPage` at `/admin/data`, `/admin/data/$key`, `/admin/data/$key/edit`, `/admin/data/loads/$loadId`; `data: ['read']`): queries `useDataSources`, `useSourceLoads(key)`, `useSourceCurrent(key)`, `useDataLoad(id)`, `useAliases` (keys `['admin', 'data', …]`); writes `adminWrites.fetchLoad`, `uploadLoad`, `stageForm`, `applyLoad`, `discardLoad`, `previewLoad`, `restoreLoad`, `createAlias`, `deleteAlias`; download links `seedFileUrl`, `sourceFileUrl`. Apply calls `refreshAfterWrite` (the public harvest figures change); the others invalidate `['admin', 'data']`. Wording is in `src/admin/data.ts` (pure: `STATUS_BADGES`, `BADGE_COLORS`, `sourcesToReview`, `checkResultText`, `originLabel`, `countsLabel`, `seasonLabel`, `seasonsHeld`, `latestCompletedSeason`, `changeColumns`, `cellText`, `cellChanged`; the season helpers take the source's `seasonUnit`: a `spring` source (turkey) shows "Spring 2026" for hunt year 2025, and its fetch form asks for the spring and sends the hunt year before it). Each source's `badge` (worked out by the API) shows as `SourceBadgeView` (badge plus detail, no tooltip) on the list and source pages; a source with `ways` including `check` gets "Check now" (`adminWrites.checkSource`: a toast with the result, opening a load it staged). `AdminLayout` counts sources waiting for review beside "Data sources" (`useDataSources(enabled)`, only with `data: ['read']`). A 409 on apply shows "Another load was applied since this preview" with Preview again; Apply is disabled while the preview has errors. A source with `ways` including `form` gets "Edit the list": the CWD form (`CwdForm` in `SourceFormPage`, pure helpers in `src/admin/cwd.ts`: `withCounty`, `withoutCounty`, `withSince`, `countyChoices`, `cwdChanges`) starts from `useSourceCurrent`, and "Preview changes" stages it and opens the load page. `refreshAfterWrite` refreshes `'county-notices'` too. A source with `ways` including `upload` gets `UploadForm` on its page (a file of `uploadExtensions`; for the rut map's CSV also the map's name, key and DNR link, started from the map in use: `needsMapFields`). The rut map's form ("Fix a county", `RutForm` in `SourceFormPage`, pure helpers in `src/admin/rut.ts`: `isRutMap`, `peakWeekLabel`, `rutWeeks`, `withPeak`, `withLowSample`, `filterCounties`, `rutChanges`) sets each county's peak week (one of the map's weeks) and its Less certain flag; a new week or a new map is an upload. The acorn survey's two forms are in `pages/admin/data/MastForms.tsx` (pure helpers in `src/admin/mast.ts`): "Enter a survey" (`MastForm`: a Survey year select of the held years and the next, `useSourceCurrent('mast', season)`; a new year starts from the route table, `blankSurvey`; a grid of `NativeSelect`s per route, region and the total, `withRating`; "Paste from a spreadsheet", `pasteRatings`; `ratingsTyped`) and "Edit the routes" (`MastRoutesForm`: each route's WMA or counties as typed, `RouteDraft`, sent with `routesBody`; `routeChanges`). `useSourceCurrent(key, season?, load?)` takes a season for seasonal sources, or a load id to start from that load's input. The bear harvest summary's form is `BearForm` (`pages/admin/data/BearForm.tsx`, pure helpers in `src/admin/bear.ts`: `isBearSummary`, `blankBearSummary`, `rowName`, `withCount`, `withSubtotal`, `tableSums`, `blankRows`, `pasteCounts`, `withWma`, `withoutWma`): a Season select (held seasons and the next, which starts from the latest one's names with nothing typed), or, with the edit route's `load` search param, a staged PDF read (the load page's "Finish in the form" link, bear loads only); Counties and WMAs tables of legal Female and Male `NumberInput`s (blank rows highlighted), the column sums against the SubTotal row typed from the PDF, paste from a spreadsheet. Its upload asks for DNR's link to the PDF (`sourceUrl`). The forms share `useStage` (`pages/admin/data/useStage.ts`). `SourceFormPage` picks the form by key (`isCwdList` / `isRutMap` / `isMastSurvey` / `isMastRoutes` / `isBearSummary`).
  - Land outlines (`src/admin/outline.ts`, pure): `outlineState` (Published / Guessed / Staff / None) drives the lands list's Outline column and `outline` URL filter; the edit page labels the `seed` row (`seedSourceLabel`, `guessCaption`), hides it through `deleteShapes(…, 'seed')` after a confirmation, and offers `adminWrites.restoreOutline` while `outline.hiddenByStaff`. `LandShapesMap` filters `Polygon`/`MultiPolygon` (published outlines are MultiPolygons).
  - Amenities (`pages/admin/lands/AmenitiesSection.tsx`, pure helpers in `src/admin/amenities.ts`: `amenitiesFormSchema`, `amenitiesValues`, `amenitiesBody`, `amenitiesLabel`, `setByLabel`): `useLandAmenities(id)` (key `['admin', 'public-lands', id, 'amenities']`, `LandAmenities`: DNR's values and staff's) and `adminWrites.setAmenities(id, version, values | null)`; the write moves the land's version, so it invalidates the land's queries; a 409 goes to the page's conflict alert.
- **Bundle:** `vite.config.ts` splits React, Mantine core/hooks and TanStack into their own chunks (`codeSplitting.groups`) so app-only releases keep them cached. Heavy, rarely used pieces stay lazy: the maps, auth/admin pages, the "Pick dates" pickers (`DateRangePickers`, which also imports `@mantine/dates/styles.css`) the mark days dialog (`MarkDaysModal`) and the invite dialog (`InviteFriendsModal`). Don't import `@mantine/dates` from an eagerly loaded module.
- **UI:** Mantine 9.
  - Breakpoints: phones and tablets get a filters Drawer and List/Map/Calendar views; desktop (≥ 75em) gets a fixed sidebar and List/Map/Both/Calendar views.
  - Mantine 9 differs from older docs; check the type definitions in `node_modules/@mantine/*` (e.g. `Collapse` uses `expanded`, not `in`).
- **Themes:** chosen from the header ⋮ menu (`src/components/layout/SettingsMenu.tsx`), which also holds Share.
  - Light/Dark/System is Mantine's own colour-scheme manager (localStorage `mantine-color-scheme-value`). Read the effective scheme with `useComputedColorScheme`.
  - An inline script in `index.html` applies the saved scheme before the bundle loads, so dark mode never flashes white. Keep its storage key in step with Mantine's.
  - The accent is in the zustand store; `src/app/themes.ts` builds the Mantine theme from it. Location-type colours on cards and the map are fixed, because they carry meaning.
  - The neutral palette ("Warm paper") replaces Mantine's `gray`, `dark` and `green` tuples and sets `black` (text). `cssVariablesResolver` (passed to `MantineProvider`) sets the light `--mantine-color-body` (panels, menus) and `--app-page` (the page behind cards, applied to `body` in `src/styles.css`). Cards stay white. `index.html`'s pre-paint style repeats the page colours; keep them in step with `PAGE_BACKGROUND`.
  - Map styles follow the scheme via `mapStyleFor(basemap, scheme)`: dark OpenFreeMap streets, dimmed topo, satellite unchanged. Styles are prebuilt objects, so the map doesn't reload its style on every render.
  - MapLibre's own controls are restyled for dark mode in `src/styles.css`.
  - `index.html`'s `theme-color` meta is a `%DEFAULT_THEME_COLOR%` placeholder, filled at build time by a plugin in `vite.config.ts` from `accentSwatch(DEFAULT_ACCENT)`. At runtime, `useThemeColorMeta` keeps it in step with the chosen accent (dark mode: the header colour, `DARK_BODY`).

## Web testing notes

- **Unit/component tests:** Vitest + Testing Library + msw (`test/`). `test/setup.ts` stubs `matchMedia` (phone-sized) and `ResizeObserver`.
  - Mantine inputs are `combobox` roles.
  - Dropdown options and menu contents are hidden in jsdom; query them with `{ hidden: true }`.
  - `userEvent.setup()` replaces `navigator.clipboard` with its own stub; read copied text back with `navigator.clipboard.readText()`.
  - Put a `Tooltip` _outside_ `Menu.Target`. Inside it, the menu's `aria-expanded` lands on the tooltip instead of the button.
  - msw 3 uses `onUnhandledFrame`, not `onUnhandledRequest`.
  - Every page renders the account menu, so any test that renders the app needs `meHandler()` from `test/msw/auth.ts` (`meUser()`, `INVITE_CONFIG` and `accountHandlers()` build the rest). Signed-in pages also read marks: `marksHandlers(initial)` answers `/api/me/marks` (with days) and `/api/me/settings` in memory (`huntMark()` builds one), and friends' marks empty; `friendMarksHandler(response)` overrides those. `meUser()` has `notices: { friend_requests: 0, hunt_invites: 0 }` and `image: null`; `invitesHandlers(initial)` answers the hunt invite routes in memory (`huntInvite()` builds one); `accountHandlers()` also answers `GET /api/me/profile`. msw uses the first matching handler, so put an override before a list that has the same route.
  - Components with router links (`HuntCard`, `HuntsTable`, harvest rows) need a router: render them inside `InRouter` (`test/router.tsx`) and query with `findBy…`, since the router renders asynchronously. `InRouter` also provides a query client with `['me']` filled in (signed out unless `me` is passed).
  - jsdom has no WebGL: page tests mock lazy maps, e.g. `vi.mock('../../src/components/area/AreaMap', () => ({ default: () => <div>Area map</div> }))`.
  - Admin pages also need `adminReadHandlers()` from `test/msw/admin.ts` (filters, lookups, public lands, audit, imports, and an empty data sources list for the menu's count); `adminHunt()` builds a hunt row.
  - `test/setup.ts` stubs `document.fonts` (Mantine's autosize Textarea) and raises Testing Library's async timeout to 10 s: lazy route chunks load slowly when every file runs in parallel.
  - Mantine marks required labels with an asterisk; find those inputs with a regex such as `getByLabelText(/^Password/)`.
- **End-to-end tests (`e2e/`):**
  - They run against the production build, not the Vite dev server. Dev-server dependency re-optimization reloads pages mid-test.
  - `workers: 1`: software WebGL is CPU-heavy.
  - Playwright starts the API with plain `tsx`, not `tsx watch`. Playwright gives the server an open stdin pipe, and on Windows `tsx watch` then never starts the app.
  - The browser uses the real clock. Tests that expect particular hunts use `when=any` or `page.clock.setFixedTime`.
  - The map exposes `data-rendered-points` (markers actually drawn) so tests wait on real rendering; the zone map exposes `data-map-idle="true"` once its county layer is drawn (wait on it before a screenshot).
  - Both e2e servers' env files (`public-env.ts`, `admin-env.ts`) raise `PUBLIC_REQUESTS_PER_MINUTE` and `EXPORTS_PER_MINUTE`, because every test comes from the same address.
  - Screenshots land in `Web/test-results/`; the ones named in `DESIGN.md` are copied to `docs/design/screenshots/` (every file there is named in `DESIGN.md`).
  - **Staff flows (`e2e/admin.spec.ts`)** run against a second API on :3100 (`e2e/support/admin-server.ts`). It has sign-in on and a fresh database in the temp folder, seeded from the committed data at start-up, so these tests may write.
    - `ADMIN_E2E_ENV` (`e2e/support/admin-env.ts`) sets every outward-facing setting, blank where it must be off. dotenv never overrides a set variable, so the developer's `API/.env` (SMTP, OAuth, AI key) can't leak in.
    - Tests invite accounts through the API's `user:invite` command and compute TOTP codes themselves (`e2e/support/accounts.ts`). Each project uses its own email addresses.
    - Each test sends its own `X-Forwarded-For` address (localhost is the trusted proxy there), so Better Auth's 5-a-minute sign-in limit applies per test.
    - Mantine marks required labels with `*`: find those fields by role (`getByRole('textbox', { name: 'Password', exact: true })`).
    - `e2e/marks.spec.ts` uses the same server, with a `user` account per project.
    - The data sources tests restore a seed load and apply it (fetching and the daily check are off there: `HARVEST_STATS_URL=off`, `DATA_CHECKS=off`; phone and desktop use different seasons), and add a county to the CWD list, check the notice on that land's deer hunts through the API, then restore the earlier list (phone Bartow, desktop Murray). Their API checks send `connection: close`: a reused idle keep-alive socket was reset by the server once.
    - `e2e/friends.spec.ts` too: two hunters per project, the second in its own browser context (`browser.newContext` with `baseURL` and its own `x-forwarded-for`).
- Vite binds to `127.0.0.1` (on this Windows machine `localhost` resolved to IPv6 only, which Playwright couldn't reach).

## Shared rules

Same standards in both workspaces:

- strict TypeScript ~6.0 (typescript-eslint doesn't support TS 7);
- ESLint `strictTypeChecked` plus React hooks rules;
- Prettier (single quotes, width 120).

Edit code containing regexes or backslashes with the Edit/Write tools, never with shell heredocs or sed; they have silently corrupted escapes here.
