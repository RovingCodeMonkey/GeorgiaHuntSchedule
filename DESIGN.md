# Design brief: Georgia Hunting Seasons

This brief is for visual and UX work on the web app (`Web/`): what exists, the rules a design must keep, and where
the product is heading. The screenshots in [docs/design/screenshots](docs/design/screenshots) come from the
end-to-end tests. Re-run `npm run test:e2e` to regenerate them in `Web/test-results/`.

## The product

Georgia publishes its hunting seasons once a year as a long PDF booklet. Each booklet has thousands of rows across
Wildlife Management Areas, public fishing areas, parks, federal land, zones and statewide seasons. This app turns
the booklet into a searchable list and map.

The questions it answers:

- "What can I hunt **right now**?" This is the default view.
- "What's open **this weekend** near me?"
- "Where can I hunt **bear with archery** in **November**?"
- "When does the **deer season at a given WMA** start and end?"

**Users:**

- Hunters, mostly on phones, often outdoors with a weak signal (there is an offline notice).
- Desktop users planning a season, who compare many rows in a table and on a map, then export to CSV/Excel.

**Tone:** practical, outdoors, trustworthy. The official booklet is the authority. Each hunt shows the booklet's own
entry it came from (the area's listing or the statewide table row), with its page.

## Screens

The public app is a search page with four views (List, Map, Both, **Calendar**), plus an **Area page** per public land (`/hunt/georgia/area/8-allatoona-wma`), a **Harvest results** page (`/hunt/georgia/harvest`), **Season pages** (`/hunt/georgia/seasons`), the **AI assistant guide** (`/ai-assistant`) with its plan review (`/plan`), and **About, Privacy and Terms** (`/about`, `/privacy`, `/terms`). The search itself is at `/hunt/georgia`; the bare `/` leads there, and pages for the whole site (sign-in, account, friends, trips, admin) sit outside it. Staff screens have their own file. The search page's view is stored in the URL (`view=list|map|split|calendar`).

The search page has two separate sides, chosen by a **Public land | Statewide | Harvest** switch in a second header row (every screen size; stored as `scope=statewide`, absent = public land, the default). **Harvest** opens the harvest results page; there the same switch leads back:

- **Public land:** WMA, PFA, VPA, State Park and Federal Land hunts. The map shows each area's outline (a point where none is published); distance search applies.
- **Statewide:** location types Statewide and County Zone (statewide seasons, the deer and bear zones, Extended Archery Counties, Dog-Deer Permit Counties). No distance filter: these hunts belong to no single place. The map is the **county map** (deer zones, bear zones, county-list hunts).
- Each side has its own filter options (only values with hunts on that side). Switching clears Location type, Location and the map's chosen area; Animal, Weapon, Specialty, Hunt specifics and dates carry over (choices the other side lacks drop out, and the page says so).

Each screen's brief is in [docs/design/screens](docs/design/screens). Read the ones a change touches. A new screen gets a
new file there and a row here.

| Screen                                                                   | What it covers                                                                                                                    |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| [Header and layout](docs/design/screens/header-and-layout.md)            | Screen sizes, header, quick filters, loading, empty, error and offline states                                                     |
| [Filters](docs/design/screens/filters.md)                                | Every search filter and the remembered search                                                                                     |
| [Results](docs/design/screens/results.md)                                | List cards, desktop table, clusters, sort, export                                                                                 |
| [Map](docs/design/screens/map.md)                                        | The public-land map and the Statewide county map                                                                                  |
| [Calendar](docs/design/screens/calendar.md)                              | All hunts, My hunts and Availability                                                                                              |
| [AI assistant guide](docs/design/screens/ai-assistant.md)                | `/ai-assistant` and the plan review at `/plan`                                                                                    |
| [Harvest results](docs/design/screens/harvest.md)                        | `/hunt/georgia/harvest`                                                                                                           |
| [Area page](docs/design/screens/area-page.md)                            | `/hunt/georgia/area/<number>-<name>`                                                                                              |
| [Season pages](docs/design/screens/seasons.md)                           | `/hunt/georgia/seasons` and one for each animal                                                                                   |
| [About, privacy and terms](docs/design/screens/about-pages.md)           | `/about`, `/privacy`, `/terms`, the line under dates, Report a problem                                                            |
| [Help and FAQ](docs/design/screens/help.md)                              | `/help`                                                                                                                           |
| [Hunt marks and friends](docs/design/screens/marks-and-friends.md)       | Marks, the plan sheet, My marks, friends and invites                                                                              |
| [Trips](docs/design/screens/trips.md)                                    | The trips list, New trip, the trip page and its pins, checking in, following from home, messages and photos, asking nearby groups |
| [Accounts and the admin area](docs/design/screens/accounts-and-admin.md) | Sign-in, linking an assistant, account page, staff screens                                                                        |

## Design system

- **Components:** Mantine 9 (`@mantine/core`), with Tabler icons. Prefer theming Mantine (`createTheme`, CSS
  variables) over custom components, so accessibility and dark mode come for free.
- **Colour scheme:**
  - Light / Dark / System, saved in the browser.
  - An inline script in `Web/index.html` applies the scheme before the app loads, so there is no white flash.
- **Neutral palette, "Warm paper"** ([Web/src/app/themes.ts](Web/src/app/themes.ts)): gentler than plain white, still clean.
  - Light: a faint cream page (`#f9f7f3`) behind pure white cards; header, sidebar, menus and panels in warm white
    (`#fffefc`); warm greys for borders and controls; near-black text (`#25231f`) and muted text `#65605a`.
  - Dark: the same warmth: page `#1b1a17`, header and panels `#22201d`, cards and inputs `#2b2925`, text `#e5e1da`,
    muted `#a49e95`.
  - It replaces Mantine's `gray` and `dark` tuples, so every Mantine component picks it up. Use Mantine's variables
    (`--mantine-color-body`, `-text`, `-dimmed`, `-default-border`, `--app-page` for the page), never raw hex.
  - Every text colour passes WCAG AA (4.5:1) on the page, panels and cards; `Web/test/app/themes.test.ts` checks it.
- **Accent themes** ([Web/src/app/themes.ts](Web/src/app/themes.ts)) set the primary colour: buttons, links, active chips.
  - The themes are Forest (a calmer custom green, the default), Blaze orange, Slate blue (indigo) and River teal.
  - Light mode uses a dark enough shade for white text and links (Forest and Slate 7, Blaze and River 9); dark mode
    uses shade 5. Blaze orange at its darkest Mantine shade is still about 4.3:1 with white text, so its buttons
    take black text.
  - `autoContrast` picks readable text colours, at WCAG's crossover (`luminanceThreshold` 0.179, not Mantine's
    0.3). Filled primary buttons, chips and controls take the scheme's own contrast colour, so dark mode's lighter
    shade 5 gets black text instead of white.
    Filled badges and buttons in any other colour do the same, per scheme.
  - In light mode, coloured text, outline buttons and light badges that would fall under 4.5:1 (red, orange, teal,
    lime, yellow and others at the accent's shade) are darkened just enough to reach it. Form errors use that red text
    too (Mantine's own error red is below 4.5:1 in both schemes).
  - The browser's address-bar colour follows the accent.
- **Fixed meaning colours** ([Web/src/map/layers.ts](Web/src/map/layers.ts)): location types keep these colours under every theme, on badges and map points:
  - WMA `#2f9e44`;
  - PFA `#1c7ed6`;
  - VPA `#f08c00`;
  - State Park `#ae3ec9`;
  - Federal Land `#e03131`;
  - other `#495057`.

  A location-type badge keeps its type's colour as a pale tint, but its text is a shade of that colour with at least
  4.5:1 contrast, per scheme (`Web/src/map/typeBadge.ts`, the `--type-badge-*` theme variables): WMA's text is
  `#237532` in light mode and `#59b169` in dark. The map popup's filled badge uses the light-mode shade with white
  text. The map, the legend and the tint keep the colours above, so a badge still matches its pin.

  Cluster colours step with size: green, then yellow, then orange.

- **Specialty tags** ([Web/src/search/specifics.ts](Web/src/search/specifics.ts), icons in
  `Web/src/components/filters/HuntTagIcon.tsx`): Quota indigo (ticket), Youth teal (child), Specialty pink (star),
  Mobility impaired cyan (wheelchair), Veteran violet (medal), Hunt & Learn lime (school). Clear of the location-type,
  rut and CWD colours, and always beside the tag's name.

- **Deer bag rules** (`BAG_RULE_BADGE` in [Web/src/search/specifics.ts](Web/src/search/specifics.ts), icons in
  `Web/src/components/filters/HuntTagIcon.tsx`): filled `red.9` (`#c92a2a`), white text at 5.4:1 in both schemes
  (pinned by `Web/test/components/TagBadges.test.tsx`). The only filled red badge: keep it for the bag rules. Federal
  Land's location-type badge is a light red, and CWD is filled yellow.

- **Map styles** follow the colour scheme ([Web/src/map/basemaps.ts](Web/src/map/basemaps.ts)):
  - dark OpenFreeMap streets;
  - dimmed USGS Topo;
  - unchanged satellite.

  MapLibre's controls are restyled for dark mode in [Web/src/styles.css](Web/src/styles.css).

- **Type and shape:** system font stack, `md` radius.

## Rules a design must keep

1. **Privacy.**
   - The user's location is never put in the URL or sent anywhere except the search and export requests, both
     POSTed so it stays out of request URLs and logs, and rounded to about 0.6 miles (1 km) before it leaves the
     browser. So distances are shown in whole miles, never tenths.
   - A shared link includes it only if the user opts in, and then rounded to about 1 km.
   - Friends see each other's names, sign-in photos and (unless turned off) marks, never an email address or phone
     number. Finding someone needs their exact email or phone, or their consent to be found by name.
   - Free days (the calendar's Availability) are the user's alone and an assistant they link: never in the URL, offline
     storage or a friend's view.
   - A hunter may give an assistant their location; it reaches the site only in the request body, and is never stored,
     logged or put in a link. A town typed on the guide page stays in the page.
   - Visit counts go to our own counter only, without cookies: which public pages are opened and which search features are
     picked, never where someone is, a place they looked for, or who they are.
2. **Location-type colours carry meaning.** Don't tie them to the accent, and keep a legend wherever they appear.
   So do the calendar's **weapon colours**: Archery teal `#0c8599`, Primitive Weapons violet `#6741d9`, Firearms
   hunter orange `#e8590c`, every other weapon dark grey `#495057` (by position in the API's `weaponOrder`, so the
   Web doesn't name Georgia's weapons). Dark mode uses lighter shades (`#15aabf`, `#9775fa`, `#ff7a3d`, and a light
   grey `#dee2e6`); text on a bar is at least 4.5:1 in both. Weapon colours must stay apart for colour-blind
   hunters: every pair is at least 0.10 apart (OKLab) under simulated red- and green-blind vision and 0.08 under
   blue-blind vision, in both schemes (`Web/test/calendar/weapons.test.ts` checks it, and the text contrast). The
   calendar never shows location-type colours, so the two palettes don't meet.
3. **Map attributions stay visible:** OpenFreeMap / OpenMapTiles / OpenStreetMap, and USGS. Base maps must stay free and keyless.
4. **Everything is a link.** New filters or view state belong in the URL, so searches can be shared and bookmarked.
   The one exception is personal: hunt marks, the **My marks** choice and the remembered last search belong to the
   account, not the link, so a shared search never carries someone's marks. The remembered search is restored only on
   the bare address (`/hunt/georgia` with no query), so a link always wins.
5. **The booklet is the authority.**
   - Keep the path from any hunt to its booklet page and the booklet's own words for it (its listing or table row,
     the hunt's line marked). A staff-corrected hunt still shows what the booklet printed, and says staff corrected
     it.
   - Show undated hunts honestly ("Dates not published"); don't hide them.
6. **Phones first:** large tap targets, readable outdoors, and usable one-handed. Dark mode must work at night.
7. **Accessible:** labelled controls, keyboard operable, and colour never the only signal (badges have text).
   The tests find controls by their accessible names, so keep or update those names.
   - A control's spoken name starts with the words it shows ("Sep, September 2026, …"; a calendar bar's label,
     then its animal and days), so voice control finds it by what is on screen.
   - Links inside a sentence are underlined. Text passes 4.5:1 in both schemes, light badges included.
   - A table that scrolls sideways can be reached and scrolled by keyboard.
   - `Web/e2e/a11y.spec.ts` runs axe on the main pages, the signed-in calendar, account and Friends pages and three
     staff pages, phone and desktop, light and dark, and fails on "serious" and "critical" findings.
8. **Accounts stay out of the hunter's way.** Public pages never need sign-in and never load the sign-in code. The only
   sign-in entry is the header's Sign in button, shown while registration is open. Hiding a control is never the
   security: the API checks every permission.
9. **Harvest figures are the state's check-in results, labelled as such.** Success is harvest ÷ hunters who checked in.
   History only uses seasons before the hunt's own, and shows "—" rather than a guess when no earlier hunt matches.
   The average leans toward the typical rate for small hunts, and its tooltip says so; last season's figures are shown as reported.
   The harvest results page shows DNR's rows as reported: no averaging, "—" when nobody checked in, the "hunters" count
   named as check-ins, and season comparisons only over areas both seasons report.
   Figures **around** an area (bear by county and zone, turkey by county, the turkey brood survey by region) are
   labelled with where they were counted: "on this WMA" for DNR's WMA table and Game Check's WMA rows, else "nearby"
   with a visible "County-wide", "Zone-wide" or "Region-wide" label that explains private land is included. A WMA's
   own turkey count shows as a number only with five or more gobblers a spring, and per sq mi only with ten or more on
   at least 5 sq mi. They are levels or counts of animals taken, never a chance of success.
   A ranking may use them (the Recommended sort weighs bear and turkey hunts by harvest around the area), but its name
   and help text never call the order odds: they say what it weighs ("bears taken nearby").
   Antler scores are records, never a forecast: an estimate reads "~", a county's record is always marked County-wide,
   and the trophy sorts' words say what is weighed.
10. **Rut dates are estimates, labelled with their source.** Wherever stages show (filter help, area panel, County map),
    the text says they are estimates from Georgia DNR's county rut map and offers "About the rut map". Stages are our
    two-week estimate around each county's own peak week, never an average across an area's counties; low-sample
    counties carry "Less certain" (or a hatch on the map), so colour is never the only signal.
11. **Other states stay possible.** Everything Georgia-specific lives in one profile
    (`API/src/config/profiles/georgia.ts`), and the Web takes its vocabulary from the API. Page
    text may say "Georgia" freely (owner, Dec 22, 2026), but the name comes from the profile, so another state needs no
    text changes. Public hunt pages live under `/hunt/georgia` (the profile's `webName`), which leaves room for other
    states and other kinds of trip.
12. **The help page stays true.** A change to what a hunter sees or does also changes the words of `/help`
    (`API/src/domain/help-page.ts`), and retakes a [picture there](docs/design/screens/help.md#the-pictures) that shows the changed screen.

## Where it's going

This file describes what has shipped. Planned work, its status and build order are in
[docs/plans](docs/plans/README.md), and the open design questions (brand, booklet links, season alerts, onboarding,
more states) are in [one plan there](docs/plans/2026-12-design-open-questions.md). Finished plans are in
[docs/history](docs/history/README.md).

## Where things live (for implementation)

Each screen's file ends with its own code folders. The theme belongs to all of them:

| Area  | Files                                                           |
| ----- | --------------------------------------------------------------- |
| Theme | `Web/src/app/themes.ts`, `Web/src/styles.css`, `Web/index.html` |

Before calling a change done, run `npm run check` (unit tests) and the browser tests for what changed (`npm run test:e2e -- e2e/marks.spec.ts`, phone and desktop) from the repo root. CI runs every browser test.
