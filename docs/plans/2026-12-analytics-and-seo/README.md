# Plan: analytics and SEO

<!-- plan
index: Analytics and SEO
status: In progress
next: Parts 1 to 4 are built; what is left is the owner's, once the site is live (part 5 and the checks by hand)
mockups: yes
build: none
gemini: none
-->

Status: **In progress** (Dec 25, 2026): parts 1 to 4 are built. Part 5 and the checks by hand are the owner's, after launch. The owner approved the mockups. Claims no migration.

Mockups: [season page, phone](mockups/AnimalPagePhone.html), [season page, desktop](mockups/AnimalPageDesktop.html),
[Google and shared links](mockups/SearchAndShare.html). Open them in a browser; they need no network.

## Why

The owner wants hunters to find the site, and a way to see whether they do. The site can't do either yet.

Checked against the production build on Dec 22, 2026 (`npm run build`, `npm start`), before parts 1 and 2:

| Address                     | Answer today                                                      |
| --------------------------- | ----------------------------------------------------------------- |
| `/`, `/area/1`, `/harvest`  | 200, the same 3.4 kB empty page, titled "Georgia Hunting Seasons" |
| `/area/999999`, `/nonsense` | 200, the same page, where a search engine needs a 404             |
| `/robots.txt`               | 200, the same page as HTML                                        |
| `/sitemap.xml`              | 200, the same page as HTML                                        |

- **Google** can run the JavaScript, but says rendering on the server
  [is still a great idea](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics),
  as not all bots can.
- **ChatGPT's and Claude's crawlers don't run JavaScript**, by
  [Vercel's December 2024 study](https://vercel.com/blog/the-rise-of-the-ai-crawler). To them every page is blank.
- **Shared links** all preview the same way, with no picture.
- **Nothing links to the area pages** in the HTML. They are reached from search results the browser draws.

## Decided

By the owner on Dec 22, 2026:

- **Audience:** any Georgia hunter, free. In practice mostly the owner and friends at first; it may grow. Money is a
  welcome extra one day, not the goal.
- **Launch:** by about July 2027, before archery deer. Approved features come before launch work.
- **Visit counter:** GoatCounter on our own server.
- **Pages for Google:** the 200 area pages, and one season page per animal. No county pages until traffic shows a need.
- **AI companies:** may cite the pages and train on them.
- **Addresses:** the site may one day cover other states, and trips other than hunting, so pages live under
  `/hunt/georgia`.
- **"Georgia"** may be used freely in page text. This ends the naming limit in design rule 11; the name still comes from
  the state profile, so another state needs no text changes.
- **What is counted:** which search features people use, in detail (part 4).
- **Where it is shared:** the Georgia Outdoor News forum, possibly Facebook, and friends in Georgia.
- **Domain, for now:** likely `huntgeorgia.rovingcodemonkey.io`. It may change later, so the plan has to survive a move.

**If time is short,** parts 1, 2 and 4 are the ones to have at launch. They make shared links look right and show what
friends use. The season pages (part 3) only matter for strangers arriving from Google, so they can follow.

## Part 1: addresses that leave room (`feat/state-addresses`)

**Built** (Dec 23, 2026, [#191](https://github.com/RovingCodeMonkey/GeorgiaHuntSchedule/pull/191)). How it differs from the text below:

- The shared address code is `API/src/domain/addresses.ts`, which the server and the Web both use; `parseLandId` moved there.
- Redirects for good (301) are sent with `Cache-Control: no-cache`. Browsers otherwise keep them for ever, and a land
  renamed and later named back would loop.
- Emails and calendar files needed no change: they link only to whole-site pages (friends, trips, sign-in).
- A land the server doesn't know isn't redirected; the app says "not found". Part 2 makes that a 404.

Do this before launch: moving pages later means redirects, and weeks of unsettled search results.

| Today                                               | New                                      |
| --------------------------------------------------- | ---------------------------------------- |
| `/`                                                 | `/hunt/georgia`                          |
| `/area/8`                                           | `/hunt/georgia/area/8-allatoona-wma`     |
| `/harvest`                                          | `/hunt/georgia/harvest`                  |
| (new, part 3)                                       | `/hunt/georgia/seasons/turkey`           |
| `/login`, `/account`, `/friends`, `/admin`, `/help` | Unchanged: they belong to the whole site |

- **Routes:** put the public hunt routes under one parent, `/hunt/$state`, in `Web/src/app/router.tsx`. The state's web
  name (`georgia`) is a new field in the state profile; any other name is "not found".
- **The bare `/`** sends people to `/hunt/georgia` with a temporary redirect (302), because it may become a page for
  choosing a state or a kind of trip.
- **Old addresses** redirect permanently (301) and keep their query, so bookmarks and shared searches still work. The
  installed app answers from its offline copy, so the router needs the same redirects.
- **Area pages:** the number still finds the land, so no migration is needed and a rename breaks nothing. An address with
  no name or an outdated one redirects to the current one. `parseLandId` (`Web/src/area/schema.ts`) accepts both forms.
  Every link to an area uses one helper that adds the name.
- **The remembered search** is restored only on the bare address (`Web/src/search/useSavedSearch.ts`). That now means
  `/hunt/georgia` with no query. Update design rule 4 and AGENTS.md.
- **The installed app:** the manifest's `start_url` becomes `/hunt/georgia`, with `id` set to `/` so existing installs
  stay the same app. `scope` stays `/`.
- **Links in emails and the calendar file** use the new addresses.
- **Not now:** the API, the database and the filters stay for one state. This only reserves the addresses.

### If the domain changes later

The site can start on `huntgeorgia.rovingcodemonkey.io` and move. Keep `/hunt/georgia` in the addresses even though the
name repeats it: a move then changes only the host, and every page has an exact new address.

- **Only `APP_URL` names the host.** Canonical addresses, the sitemap, share pictures, emails and calendar files all read
  it. No other file has the host typed in.
- **To move:** Caddy answers the old host with a 301 to the same path on the new one. Then use Search Console's Change of
  Address tool and submit the sitemap again. Google asks that
  [redirects stay for at least a year](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes).
- **What a move costs people:** they sign in again and reinstall the app, and lose settings kept in the browser. Google and
  Microsoft sign-in need the new callback address, and email needs the new domain verified.
- **When:** the cheapest time is before the site is posted on the forum in August. A name that doesn't say Georgia or
  hunting leaves room for other states and trips.

## Part 2: pages a search engine can read (`feat/server-page-heads`)

**Built** (Dec 23, 2026). How it works now is in
[Pages for search engines](../../architecture/api-search-and-ranking.md#pages-for-search-engines). How it differs from the text below:

- **Pictures** are drawn with `@napi-rs/canvas` and the font that comes with `pdfjs-dist`, both already on the server, so
  there is no new package and no font to bundle.
- **`/og/site.png`** was added, for the search page and harvest results.
- **Left to part 3,** with the pages they belong to: links to the season pages, `/og/season/:animal.png`, and an A to Z
  list of areas. Until then only the sitemap leads to every area page.
- **Only addresses that exist are listed.** `/link-assistant`, `/about`, `/privacy`, `/terms` and `/help` answer 404 until
  their own plans build them; a test fails until a new page is listed.
- **The app uses the server's titles** on these pages, because Google reads the title again after the app has run.
- **The canonical address is taken out at the first tap or key.** A phone browser's Share button sends it instead of the
  address bar's, which would lose the filters.

Build with: Opus, medium (Antigravity: Orchestrator (Neon)).

The server fills in `index.html` for each public page before sending it. React still takes over in the browser; there
is no server-side React.

### Page contents

New `API/src/http/pages/`, used by `mountWeb` (`API/src/http/web.ts`) in place of the plain fallback. For each public
page it builds:

- **In the head:** title, description, canonical address, Open Graph and Twitter card tags.
- **In `#root`:** a short, plain HTML version of the page: heading, summary sentence, dates table, and links to other
  pages. React replaces it on mount.
- **Structured data:** `BreadcrumbList` on area and season pages, `WebSite` on the home page (for the site name). No FAQ
  markup: Google
  [stopped showing FAQ results in May 2026](https://patrickstox.com/technical-seo/on-page/structured-data/schema-deprecations/).

| Page (under `/hunt/georgia`) | Title                                          | Body                                                   |
| ---------------------------- | ---------------------------------------------- | ------------------------------------------------------ |
| `/hunt/georgia` itself       | Georgia Hunting Seasons 2026–27: Map and Dates | What the site does; links to the seasons pages         |
| `/area/8-allatoona-wma`      | Allatoona WMA Hunting Seasons 2026–27          | Counties, dates by animal and weapon, links to seasons |
| `/harvest`                   | Georgia WMA Harvest Results                    | What the results are, seasons covered                  |

Rules:

- **Same facts as the app.** Build the text from the services the API already uses, such as `areaLand`. Showing crawlers
  something different is against Google's rules.
- **Escape everything** placed in the HTML. Land names and booklet notes are data.
- **Season text comes from the data**, so titles move on by themselves when a new booklet is imported.
- **Keep it in memory** per page, and clear it when an import or a staff edit changes hunts or lands. Send
  `Cache-Control: no-cache`, as today.
- **Share the `#root` slot** with [faster first load](../../history/2026-12-web-first-load.md) (done), which put a static first
  paint in the same place: its header strip stays, and this text goes under it.
- **The CSP** needs no new hash for structured data, because browsers don't run it. Confirm this in the e2e test.

### Status codes and canonical addresses

- The canonical address never has a query, so filtered searches and `?season=` links all count towards the main page.
- Unknown lands and unknown addresses answer **404** with the app page, so people still see "not found".
- The list of public routes lives in one place, and a test compares it with `Web/src/app/router.tsx`.
- Sign-in, account, friends and admin pages carry `X-Robots-Tag: noindex`.

### robots.txt and sitemap.xml

- **`robots.txt`:** allow everyone, AI crawlers included, and name the sitemap. **Don't block `/api/`:** Google needs it to
  draw the pages.
- **`sitemap.xml`:** built from the database: the hunt search, harvest, the seasons pages and every area page with a hunt.
  Leave out `priority` and `changefreq`, which
  [Google ignores](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap). Leave out
  `lastmod` too, unless it can be the true date of a page's last data change.
- Both use `APP_URL` for the host. When it isn't set to an `https` address, `robots.txt` disallows everything, so a test
  site is never listed.
- Add both paths and `/og/` to `navigateFallbackDenylist` in `Web/vite.config.ts`. Otherwise the service worker answers
  them with the app.

### Share pictures

`GET /og/area/:id.png` and `GET /og/season/:animal.png`, 1200 × 630, as in the mockup.

- Draw an SVG and turn it into a PNG with `@resvg/resvg-js`.
- Bundle a font, because the server image has none.
- Keep recent pictures in memory, and put these routes behind the public rate limit.
- If that package gives trouble in the Docker image, ship one fixed picture for the whole site and leave the rest.

## Part 3: season pages (`feat/season-pages`)

**Built** (Dec 25, 2026). How it works now is in
[Pages for search engines](../../architecture/api-search-and-ranking.md#pages-for-search-engines) and
[Season pages](../../design/screens/seasons.md). How it differs from the text below:

- **Feral hog** has a page although the booklet gives it no statewide dates: the page says so and lists the areas.
- **Ducks** also cover "Waterfowl", the only word 11 areas use.
- **A second small route,** `GET /api/seasons`, has the A to Z list of areas.

Build as in the approved mockups.

- **`/hunt/georgia/seasons/$animal`** for deer, turkey, bear, dove, ducks, quail, rabbit, squirrel and feral hog. Each has:
  1. a first sentence that answers "when is the season?";
  2. buttons to the map and the search, already filtered;
  3. statewide or zone dates;
  4. every public area with that hunt, linked;
  5. the other seasons, and the booklet as the authority.
- **`/hunt/georgia/seasons`:** a plain list of the animals, then every area A to Z. This is the page that links to all the area pages.
- The list of animals and their web names goes in the state profile (`API/src/config/profiles/georgia.ts`). An animal
  joins it only when it has statewide dates and enough areas to make a useful page.
- **Left over from part 2:** list both addresses in `PAGE_ROUTES` as public, give them their text and sitemap lines, add
  `/og/season/:animal.png`, and link to them from the server's text of the search and area pages.
- One new route, `GET /api/seasons/:animal`, feeds both the React page and the server's HTML. Lazy-load the page, so the
  search page doesn't grow.
- **Never merge rules away.** Where dates look the same but the rules differ, such as either-sex days or quota weeks, say
  so and link to the hunts.
- **Ducks** cover Duck, Merganser and Coot rows, whose dates can differ. Show each separately when they do.
- **Between seasons:** from June 1 until the August booklet import no public-land hunt is open. Keep the address and last
  dates, say the season has ended, and say when the new booklet is expected. Follow the site review's [between-seasons
  plan](../../history/2026-12-between-seasons/README.md#wording) for the wording.
- **Links to a filtered search** need plain addresses such as `?animal=Deer` to work. Today that filter is silently
  dropped. The site review's [fixes plan](../../history/2026-12-review-fixes.md) covers it, so it comes first.
- Link the area page's animal headings to the season pages, and add "Seasons" to the ⋮ menu.
- **Left over from part 4:** count both pages with `useCountPage` (`Web/src/stats/useCountPage.ts`).

## Part 4: counting visits (`feat/visit-counts`)

**Built** (Dec 24, 2026), switched off until the owner sets `STATS_URL`. How it works now is in
[Web features](../../architecture/web-features.md#visit-counts), and the owner's steps are in the
[runbook](../../ops/runbook.md#visit-counts). How it differs from the text below:

- **The screen size** isn't kept either.
- **The one-tap buttons of an empty search or calendar** ("Show any dates", "Deer") count nothing, and neither does the location
  type, which isn't in the table.
- **Directions from a trip's pin** aren't counted: trips are personal.
- **Memory:** Caddy's and Litestream's limits went down to make room for the counter's 192 MB.
- **A home address** isn't ignored: "Don't count this device" does that without keeping one.

### The counter

GoatCounter 2.7.0 as one more Compose service behind Caddy, at `stats.` in front of the site's own host. Tried on Dec 22: it used about 125 MB of
memory after 300 page views, and keeps an SQLite file in WAL mode. It fits the 2 GB server at no extra cost.

- **Deploy:** add the service, a volume, a Caddy host and a DNS record to the
  [AWS deployment](../2026-12-aws-deployment.md). Pin the version.
- **Backups:** add its database to `litestream.yml` under its own path, and restore it before it starts, as for the app.
  Lost counts are a pity, not an outage: the site never waits for the counter.
- **Access:** the dashboard is private, with its own sign-in.
- **Settings:** turn off collecting the region, keeping country only.

### What the site sends

`Web/src/stats/track.ts`, about 40 lines of our own, in place of GoatCounter's script. Its script sends the page's query
string, which can hold `near=` (a visitor's location).

**Pages**

- The page's address without its query, and the host of the site the visitor came from.

**Search features**, each as its own count, such as "Animal: Deer" or "Sort: Distance":

| Feature         | What is counted                                                                   |
| --------------- | --------------------------------------------------------------------------------- |
| Animal          | Each animal or group picked, and whether a quick filter button was used           |
| Weapon          | Each weapon picked                                                                |
| Date chip       | Open now, This weekend, Open soon, Any time or Pick dates; never the dates picked |
| Rut             | Each stage picked                                                                 |
| Hunt specifics  | Each one: Bonus, the antler rules, New area and so on                             |
| Specialty hunts | Each one: Quota, Youth and so on                                                  |
| Sort            | Each sort picked, and its direction                                               |
| View and side   | List, Map, Both or Calendar; Public land or Statewide                             |
| Hunt year       | Latest or an older one                                                            |
| Location        | Only that a place, a county or a distance was used; never which                   |

**Other actions:** calendar file, export, share, Directions, the Corps permit link, and an account created.

**Never sent:** location, distance, place names searched for, anything typed, friends, marks, invites, account pages, or
the full set of filters together. Nothing at all is sent when the browser asks sites not to track it (Global Privacy
Control).

- **Count choices, not defaults.** Send a feature only when the visitor changes it, so "Open now" isn't top just because
  every search starts there. Restoring a remembered search or opening a shared link counts nothing.
  `noteUserSearchChange()` already marks the visitor's own changes; hook in there.
- **Clearing a filter** isn't counted.
- **The owner's own visits:** with few visitors, one keen user hides everyone else. Add a "Don't count this device" switch
  in the ⋮ menu for staff, kept in the browser. GoatCounter can also ignore a home address.
- Names come from fixed lists, so free text can't slip in. Each feature counts at most once per value per visit, so flicking between two
  sorts doesn't swell the numbers.
- Turned on by a new `STATS_URL` setting, off by default. The server passes it to the page and adds that one host to
  `connect-src` in `documentCsp`. No other CSP change.
- Send with `navigator.sendBeacon`, after the page is idle. A blocked or failed count is ignored.
- GoatCounter sets no cookies and recognises repeat visits by a short-lived hash. The privacy page, which the site review
  lists as launch work, must describe this in plain words.
- Visits made offline aren't counted. Say so beside the numbers rather than building a queue.

### Google and Bing

- **Google Search Console** shows which searches show and open the site. Verify the site's host with a DNS record in
  Terraform, then submit the sitemap. Its
  [AI report](https://developers.google.com/search/blog/2026/06/gen-ai-performance-reports) counts appearances in AI
  answers.
- **Bing Webmaster Tools** is also free, and
  [shows when Copilot cites a page](https://www.braindonors.agency/blog/search-console-vs-bing-webmaster-tools-ai) and
  for what question.

### What to look at, once a month

| Question                      | Where                                              | If it is poor                                       |
| ----------------------------- | -------------------------------------------------- | --------------------------------------------------- |
| Are the pages listed?         | Search Console, Pages                              | Check the sitemap, then the reasons Google gives    |
| What do people search for?    | Search Console, Performance                        | Often shown, rarely opened: rewrite that title      |
| Which features get used?      | GoatCounter, filtered by "Sort:", "Rut:" and so on | Hardly used: make it easier to find, or simplify it |
| Which areas and animals lead? | GoatCounter, pages                                 | Improve those first                                 |
| Where do people come from?    | GoatCounter, referrers                             | Post again where it worked                          |
| Do people ask by county?      | Search Console, queries with "county"              | Regular demand: plan county pages                   |

Set no targets before launch. Use the first full month as the baseline. While it is mostly friends, small numbers prove
little: ask them too.

## Part 5: bringing people in

Most of this is the owner's to do. A new site has no links to it, and search engines take time to trust one.

| When                    | What                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| As soon as it is live   | Verify Search Console and Bing, submit the sitemap, check five pages with Google's URL inspection |
| July 2027               | Ask a few hunters to try it; fix what confuses them before posting widely                         |
| August, booklet import  | The busiest news of the year: post "2027–28 dates are searchable" the same day                    |
| September to November   | Post links that answer a question, such as a WMA's dates or the rut in a county                   |
| February and March 2028 | Turkey: the same again                                                                            |

- **Places:** friends in Georgia first, then the Georgia Outdoor News forum, then perhaps Facebook groups. Read each one's
  rules on self-promotion first, and say you made the site.
- **Tag the links you post** with `?utm_source=<place>`. The tracker sends that one value from a fixed list.
- **Say plainly that the site isn't DNR's.** It builds trust and avoids confusion.
- Don't buy links or publish filler. Google treats
  [large numbers of low-value pages](https://developers.google.com/search/docs/essentials/spam-policies) as spam.

Also helping search, in their own plans: the [Help and FAQ page](../2026-12-help-page.md), whose questions match what
people ask, and [faster first load](../../history/2026-12-web-first-load.md) (done). When `/help` ships, add it to the sitemap and the
page builder.

**Money, later.** Nothing here stands in its way. The least intrusive routes are a donation link or affiliate links to gear;
both work without ad trackers. Look again after a full fall season of numbers, and check first what each data source
allows a site that earns money to do.

An `llms.txt` file isn't part of this plan:
[Google doesn't use it](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide). The AI hunt
planner work can add one if its assistants need it.

## Order

1. Part 1, after the approved features and before the AWS deployment gives the site a public address. Features built
   before it use the old addresses, and this PR moves them.
2. [Faster first load](../../history/2026-12-web-first-load.md) (done), then part 2.
3. The Web half of part 4, switched off.
4. The [AWS deployment](../2026-12-aws-deployment.md) with the counter's server half.
5. Part 3, once the site review's plain-link fix is in. Aim for launch, but it can follow.

## Tests

- **Part 1:** every old address reaches its new one with its query, on the server and in the router; an unknown state is
  "not found"; the remembered search is restored on `/hunt/georgia` only; the offline spec still passes.
- **Part 2 (API):**
  - each public page has its own title, description, canonical address and one `<h1>`;
  - an outdated area name answers 301, and an unknown land or address 404;
  - a land named `<script>` comes out escaped;
  - `robots.txt` and `sitemap.xml` have the right types, and every sitemap address answers 200;
  - without an `https` `APP_URL`, `robots.txt` disallows everything;
  - a staff rename changes the page's title without a restart.
- **Part 2 (e2e):** with JavaScript off, an area page shows its name and dates. With it on, there is no CSP error in the
  console, and the page looks as it does today.
- **Part 3:** each animal's page renders from the seeds, its dates match the API's search, and its buttons open a search
  with the filter set. Add phone and desktop screenshots to their files in `docs/design/screens/`.
- **Part 4:** each feature in the table sends its count once when changed, and nothing for defaults, a restored search or a
  shared link; a page address with `near=`, a friend's page and an unlisted event name send nothing they shouldn't; Global
  Privacy Control sends nothing at all; with `STATS_URL` unset there are no requests and the CSP is unchanged.
- **By hand, after launch:** Google's Rich Results Test and URL inspection on an area page, and a shared link in Facebook
  and in a text message.
- **Docs:** `docs/design/screens/` (addresses, season pages), `DESIGN.md` (rules 1, 4 and 11), `docs/architecture/web-features.md`, `API/AGENTS.md`
  (page builder, `STATS_URL`), `README.md`, and the deployment runbook.

## Not covered

- A second state or another kind of trip: each needs its own plan.
- County pages, a blog, email alerts and paid ads.
- Recording individual visits, replays or A/B tests.
- Counting AI crawlers' own visits, which GoatCounter leaves out. The server's request log could show them later.

## Notes from the Dec 23 review

- **Build tiers:** Part 2 `Opus, medium` / `Orchestrator (Neon)`; Part 3 `Opus, medium` / `Orchestrator (Neon)`; Part 4
  `Opus, medium` / `Orchestrator (Neon)` (borderline `Opus, high` / `Neon, high` due to infra + privacy).
- **Part 2 (`feat/server-page-heads`):** Key SSR page caches off `Stores.dataVersion()` (merged in #192) instead of
  manual invalidation; exclude `<script type="application/ld+json">` from `documentCsp`'s `inlineScripts()` hashing;
  validate `/og/area/<id>.png` strictly before calling `@resvg/resvg-js` with a bounded LRU cache; add `/plan`,
  `/trips/*`, `/link-assistant`, `/about`, `/privacy`, and `/terms` to `noindex`/public routes as appropriate.
- **Part 4 (`feat/visit-counts`):** Pass `STATS_URL` via `/api/hunts/filters` (decoupling Part 4 from Part 2's `<meta>`
  tags), and track the GoatCounter container (~125 MB), volume, `litestream.yml`, Caddy host, `STATS_URL`, and
  `mem_limit` in `deploy/compose.yaml` and `deploy/.env.example`.
