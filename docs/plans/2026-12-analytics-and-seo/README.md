# Plan: analytics and SEO

<!-- plan
index: Analytics and SEO
status: Todo
next: Owner approves the season page mockups, then build as three stacked PRs, `feat/server-page-heads` first (no migration)
mockups: yes
-->

Status: **Todo** (Dec 22, 2026). Claims no migration.

Mockups: [season page, phone](mockups/AnimalPagePhone.html), [season page, desktop](mockups/AnimalPageDesktop.html),
[Google and shared links](mockups/SearchAndShare.html). Open them in a browser; they need no network.

## Why

The owner wants hunters to find the site, and a way to see whether they do. The site can't do either yet.

Checked against the production build on Dec 22, 2026 (`npm run build`, `npm start`):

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

- **Audience:** any Georgia hunter, free. No ads, so no ad trackers.
- **Launch:** by about July 2027, before archery deer. Approved features come before launch work.
- **Visit counter:** GoatCounter on our own server.
- **Pages for Google:** the 200 area pages, and one season page per animal. No county pages until traffic shows a need.
- **AI companies:** may cite the pages and train on them.

Assumed until the owner says otherwise (asked Dec 22):

1. **Georgia only.** Addresses have no `/georgia/` part. If more states are coming, add it before launch: moving pages
   later costs ranking.
2. **Pages may say "Georgia"** in titles, headings and descriptions. This relaxes design rule 11. The name comes from
   the state profile, never typed into a component.
3. **What is counted** is the list in part 3, and nothing else.
4. **The owner posts the site** in hunting communities. Which ones is still open.

Also open: the **domain name** (asked in the site review). Nothing here can go live without it.

## Part 1: pages a search engine can read (`feat/server-page-heads`)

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

| Page                    | Title                                          | Body                                                     |
| ----------------------- | ---------------------------------------------- | -------------------------------------------------------- |
| `/`                     | Georgia Hunting Seasons 2026–27: Map and Dates | What the site does; links to `/seasons` and season pages |
| `/area/8-allatoona-wma` | Allatoona WMA Hunting Seasons 2026–27          | Counties, dates by animal and weapon, links to seasons   |
| `/harvest`              | Georgia WMA Harvest Results                    | What the results are, seasons covered                    |

Rules:

- **Same facts as the app.** Build the text from the services the API already uses, such as `areaLand`. Showing crawlers
  something different is against Google's rules.
- **Escape everything** placed in the HTML. Land names and booklet notes are data.
- **Season text comes from the data**, so titles move on by themselves when a new booklet is imported.
- **Keep it in memory** per page, and clear it when an import or a staff edit changes hunts or lands. Send
  `Cache-Control: no-cache`, as today.
- **Share the `#root` slot** with [faster first load](../2026-12-web-first-load.md), step 4. That plan adds a static first
  paint in the same place: its header strip stays, and this text goes under it. Build that plan first.
- **The CSP** needs no new hash for structured data, because browsers don't run it. Confirm this in the e2e test.

### Addresses

- Area pages become **`/area/8-allatoona-wma`**. The number still finds the land, so no migration is needed and a rename
  breaks nothing.
- `/area/8` and an outdated name answer **301** to the current address. `parseLandId` (`Web/src/area/schema.ts`)
  accepts both forms, and every link to `/area/$publicLandId` uses one helper that adds the name.
- The canonical address never has a query, so filtered searches and `?season=` links all count towards the main page.
- Unknown lands and unknown addresses answer **404** with the app page, so people still see "not found".
- The list of public routes lives in one place, and a test compares it with `Web/src/app/router.tsx`.
- Sign-in, account, friends and admin pages carry `X-Robots-Tag: noindex`.

### robots.txt and sitemap.xml

- **`robots.txt`:** allow everyone, AI crawlers included, and name the sitemap. **Don't block `/api/`:** Google needs it to
  draw the pages.
- **`sitemap.xml`:** built from the database: home, harvest, `/seasons`, season pages and every area page with a hunt.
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

## Part 2: season pages (`feat/season-pages`)

Build as in the approved mockups.

- **`/seasons/$animal`** for deer, turkey, bear, dove, ducks, quail, rabbit, squirrel and feral hog. Each has:
  1. a first sentence that answers "when is the season?";
  2. buttons to the map and the search, already filtered;
  3. statewide or zone dates;
  4. every public area with that hunt, linked;
  5. the other seasons, and the booklet as the authority.
- **`/seasons`:** a plain list of the animals, then every area A to Z. This is the page that links to all the area pages.
- The list of animals and their web names goes in the state profile (`API/src/config/profiles/georgia.ts`). An animal
  joins it only when it has statewide dates and enough areas to make a useful page.
- One new route, `GET /api/seasons/:animal`, feeds both the React page and the server's HTML. Lazy-load the page, so the
  search page doesn't grow.
- **Never merge rules away.** Where dates look the same but the rules differ, such as either-sex days or quota weeks, say
  so and link to the hunts.
- **Ducks** cover Duck, Merganser and Coot rows, whose dates can differ. Show each separately when they do.
- **Between seasons:** from June 1 until the August booklet import no public-land hunt is open. Keep the address and last
  dates, say the season has ended, and say when the new booklet is expected. Follow the site review's between-seasons
  plan (`2026-12-between-seasons.md`) for the wording.
- **Links to a filtered search** need plain addresses such as `/?animal=Deer` to work. Today that filter is silently
  dropped. The site review's fixes plan (`2026-12-review-fixes.md`) covers it, so it comes first.
- Link the area page's animal headings to the season pages, and add "Seasons" to the ⋮ menu.

## Part 3: counting visits (`feat/visit-counts`)

### The counter

GoatCounter 2.7.0 as one more Compose service, at `stats.<domain>` behind Caddy. Tried on Dec 22: it used about 125 MB of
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

| Counted                                         | Never sent                                             |
| ----------------------------------------------- | ------------------------------------------------------ |
| Page opened, by its address without the query   | Location, distance or anything typed                   |
| The site the visitor came from, host only       | Friends, marks, invites or any account detail          |
| Animal, weapon and view chosen in a search      | The full set of filters together, or a shared link     |
| Calendar file, export, share, directions tapped | Account, friends and admin pages                       |
| Account created (the count only)                | Anything when the browser sends Global Privacy Control |

- Names come from fixed lists, so free text can't slip in. A search is counted once it settles, not on every tap.
- Turned on by a new `STATS_URL` setting, off by default. The server passes it to the page and adds that one host to
  `connect-src` in `documentCsp`. No other CSP change.
- Send with `navigator.sendBeacon`, after the page is idle. A blocked or failed count is ignored.
- GoatCounter sets no cookies and recognises repeat visits by a short-lived hash. The privacy page, which the site review
  lists as launch work, must describe this in plain words.
- Visits made offline aren't counted. Say so beside the numbers rather than building a queue.

### Google and Bing

- **Google Search Console** shows which searches show and open the site. Verify the whole domain with a DNS record in
  Terraform, then submit the sitemap. Its
  [AI report](https://developers.google.com/search/blog/2026/06/gen-ai-performance-reports) counts appearances in AI
  answers.
- **Bing Webmaster Tools** is also free, and
  [shows when Copilot cites a page](https://www.braindonors.agency/blog/search-console-vs-bing-webmaster-tools-ai) and
  for what question.

### What to look at, once a month

| Question                      | Where                                 | If it is poor                                      |
| ----------------------------- | ------------------------------------- | -------------------------------------------------- |
| Are the pages listed?         | Search Console, Pages                 | Check the sitemap, then the reasons Google gives   |
| What do people search for?    | Search Console, Performance           | Often shown, rarely opened: rewrite that title     |
| Do visitors use the site?     | GoatCounter, search counts            | Season pages opened but no search: fix the buttons |
| Which areas and animals lead? | GoatCounter, pages                    | Improve those first                                |
| Where do people come from?    | GoatCounter, referrers                | Post again where it worked                         |
| Do people ask by county?      | Search Console, queries with "county" | Regular demand: plan county pages                  |

Set no targets before launch. Use the first full month as the baseline.

## Part 4: bringing people in

Most of this is the owner's to do. A new site has no links to it, and search engines take time to trust one.

| When                    | What                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| As soon as it is live   | Verify Search Console and Bing, submit the sitemap, check five pages with Google's URL inspection |
| July 2027               | Ask a few hunters to try it; fix what confuses them before posting widely                         |
| August, booklet import  | The busiest news of the year: post "2027–28 dates are searchable" the same day                    |
| September to November   | Post links that answer a question, such as a WMA's dates or the rut in a county                   |
| February and March 2028 | Turkey: the same again                                                                            |

- **Places to consider:** the Georgia Outdoor News forum, Georgia hunting groups on Facebook and Reddit, clubs and local
  shops. Read each one's rules on self-promotion first, and say you made the site.
- **Tag the links you post** with `?utm_source=<place>`. The tracker sends that one value from a fixed list.
- **Say plainly that the site isn't DNR's.** It builds trust and avoids confusion.
- Don't buy links or publish filler. Google treats
  [large numbers of low-value pages](https://developers.google.com/search/docs/essentials/spam-policies) as spam.

Also helping search, in their own plans: the [Help and FAQ page](../2026-12-help-page.md), whose questions match what
people ask, and [faster first load](../2026-12-web-first-load.md). When `/help` ships, add it to the sitemap and the
page builder.

An `llms.txt` file isn't part of this plan:
[Google doesn't use it](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide). The AI hunt
planner work can add one if its assistants need it.

## Order

1. The review's plain-link fix, and [faster first load](../2026-12-web-first-load.md).
2. Part 1, then part 2.
3. The [AWS deployment](../2026-12-aws-deployment.md) and the domain name.
4. Part 3, with the deployment or right after it. The Web half can be built earlier, switched off.

## Tests

- **Part 1 (API):**
  - each public page has its own title, description, canonical address and one `<h1>`;
  - `/area/8` answers 301, and an unknown land or address 404;
  - a land named `<script>` comes out escaped;
  - `robots.txt` and `sitemap.xml` have the right types, and every sitemap address answers 200;
  - without an `https` `APP_URL`, `robots.txt` disallows everything;
  - a staff rename changes the page's title without a restart.
- **Part 1 (e2e):** with JavaScript off, an area page shows its name and dates. With it on, there is no CSP error in the
  console, and the page looks as it does today.
- **Part 2:** each animal's page renders from the seeds, its dates match the API's search, and its buttons open a search
  with the filter set. Add phone and desktop screenshots to DESIGN.md.
- **Part 3:** a page address with `near=`, a friend's page and an unlisted event name send nothing they shouldn't; Global
  Privacy Control sends nothing at all; with `STATS_URL` unset there are no requests and the CSP is unchanged.
- **By hand, after launch:** Google's Rich Results Test and URL inspection on an area page, and a shared link in Facebook
  and in a text message.
- **Docs:** `DESIGN.md` (season pages, rule 11, privacy rule 1), `docs/architecture/web-features.md`, `API/CLAUDE.md`
  (page builder, `STATS_URL`), `README.md`, and the deployment runbook.

## Not covered

- County pages, a blog, email alerts and paid ads.
- Recording individual visits, replays or A/B tests.
- Counting AI crawlers' own visits, which GoatCounter leaves out. The server's request log could show them later.
