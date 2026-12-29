# Results

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

- **Summary line:** "897 hunts in 2026–2027"; with a group picked, "12 results · 31 hunts in 2026–2027"; with area cards,
  "152 areas · 1,864 hunts in 2026–2027".
- **Area cards:** on public land with no animal or group picked, whatever else is set, the cards are **areas**, not hunts.
  Otherwise squirrel, raccoon and opossum at one area fill the first screen in season. Picking an animal gives hunt cards.
  The wide desktop table keeps a row for each hunt. Screenshots: `area-cards-phone.png`, `area-cards-desktop.png`.
  - The area's name (a link to its page), its badges (**Last season**, land flag, notices, type) and its distance with a location.
    On every card the badges stand at the right of a short name, and together on a line of their own under a long one.
    **Area page** is there as well as the name: a name doesn't look like a link.
  - A line for each animal or group: its icon, its name in bold, the weapons for one animal ("Archery") or up to three
    animals for a group ("Squirrel, Rabbit, Quail +5 more"), then the days. The header buttons' animals come first, in their
    order, then other groups, then animals in no group (alligator). An animal in two groups counts in the first.
  - **Days** read "until Jan 10", or "until Dec 22 – Feb 28" when the hunts end on different days. When a hunt on the line isn't open
    yet on the first day searched, or every date is searched, they are the dates instead ("Sep 12 – Jan 10").
  - **"15 hunts"** opens the area's hunts in place, in the search's order, 25 at a time: animal and weapon, dates, the booklet's own
    name for a part of the area, last season's success, tags, a Corps permit when one is needed, the **Booklet text**, and the star and **Plan** when signed in.
    Screenshot: `area-cards-open-phone.png`. Beside it: Area page, Directions, onX and, in Both, Show on map.
  - An area takes the place of its first hunt in the chosen sort, so with a location the nearest is first. Pages count areas; Export
    and Ask AI take every hunt. A booklet listing over several places (two Corps ones) is a card without an area page.
- **Crowded page note:** in the desktop table with no animal or group picked, when one group other than big game (`crowdingGroup`) fills at
  least half of a page of six or more hunts, a dimmed note above the results reads "Small game seasons fill most of
  this page. Pick an animal, or see what opens when in the Calendar." with **Open the Calendar**. The order stays the
  sort's (rule 9): the note only points elsewhere.
- **Last season's hunts:** once the latest hunt year is over ([Between seasons](header-and-layout.md#between-seasons)), a note above the list
  reads "**These are last season's hunts.** The 2027–28 dates come with Georgia DNR's new booklet, usually in August." Each card has a
  **Last season** badge beside its dates; the desktop table has one beside the year in the summary line. Screenshot:
  `season-last-deer-phone.png`.
- **Clusters** (a whole animal group picked): hunts of the group at one place, on the same dates, with the same
  weapon and tags, are **one result**. The card's title is "Small game: Squirrel, Raccoon, Opossum · Small Game
  Weapons"; a data line shows only when every species has the same one; **Details** lists each species with its own
  lines, booklet text, friends and mark controls. The card's star and **Plan** button mark every hunt in it (the
  sheet's days too) and the button reads **Mixed** while they're marked differently; inviting friends stays per
  species (an invite is about one hunt). Friends on any of them show once. In the desktop table a cluster is one row (values only where every
  species agrees, else "—") whose animal cell expands to a row per species. Paging counts results, so a cluster never
  splits across pages. Animals picked alone stay separate.
- **Sort:** presets Recommended, Nearest, Soonest, Latest start, Ending soonest, Location A–Z, Animal, Best success rate, plus a custom multi-field sort.
  **Recommended** is offered on the public-land side only when every animal searched is one it rates (Deer, Bear,
  Turkey; a group counts as its animals, so Big game gets it and Small game doesn't), and is then the default, kept out
  of the URL. It weighs past success over the typical rate (deer) or harvest around the area (bear, turkey), distance
  (40 miles costs 40%; 60% for deer hunts under 35 hunters), the hunts the user marked, and a small lift for new
  (+30%) and expanded (+20%) land, halved the next hunt year. Its menu line says
  what it weighs, plus "Add your location to include distance" without a location. Elsewhere the default stays
  Nearest with a location, else Soonest.
  **Trophy bucks**, **Trophy bucks + success** and **Best buck on record** are offered on the public-land side only
  when Deer is the only animal searched; a link whose search no longer qualifies falls back to the default. The two
  trophy sorts reuse Recommended's distance curves, mark lift and new or expanded lift, with the best buck on record in
  place of past success (every 40″ above or below 135″ doubles or halves a hunt's weight; an estimate counts half as
  far), and "+ success" also weighs how often hunters take a buck, never a doe. Antlerless Only hunts go last. Their
  menu lines say what they weigh, never odds. "Best buck on record" ignores distance.
  In the desktop table, column headers sort too (harvest columns sort highest first on the first click).
- **Both and List differ on purpose:** beside the map there is room for cards only; List has the width for a table to compare in.
- **Desktop table** columns: Location (with the land flag and "CWD area" badges under the type and counties), Animal, Weapon, **Dates** (one cell, "Sep 12 – Oct 16, 2026", breaking only after the dash; its header sorts by the first day, and "Ending soonest" in Sort sorts by the last), Specifications (with a small **Booklet** button at the right, an icon named "Booklet text: Deer · Firearms at Allatoona WMA" for screen readers, that opens the hunt's booklet entry in a dialog), Distance (with a search point), Rut (Public land: each part's stage on the
  dates searched, sortable by the earliest peak week), **Bears nearby** (Public land with Bear in the Animal filter: the
  card's bear line without its lead-in, sortable by the highest county level, most bears first; **Gobblers nearby**
  with Turkey, **Harvest nearby** with both), then the harvest history: **Hunters**, **Harvest**, **Success** (last season) and **Avg success**. Headers explain them in a tooltip (hover, keyboard focus or a tap); "—" means no history. When the latest figures are older than last season, that season shows dimmed under Success. Avg success has a tooltip naming the seasons it covers.
  - Columns that tell no hunt on the page apart are left out: Animal when every hunt is the same animal, and Rut and each harvest column when no hunt on the page has a value (a small-game page is not a wall of dashes). The column the table is sorted by always stays.
  - The header row sticks under the app header as the page scrolls. The table fits a 1280px screen with the filters sidebar open: cells wrap and a header's sort arrow drops under its label when space is short. Only a table still too wide for its space scrolls sideways, and then its header scrolls with it.
- **Export or ask AI** (words on phones too; the sort control beside it shrinks): CSV, Excel and **Ask an AI about these
  hunts**. The last opens a dialog (the whole screen on a phone) with three steps for any assistant that reads files:
  **Download spreadsheet**, attach it to a new chat, and paste the prompt, with **Copy prompt** under it.
  - The prompt says in words which hunts the file holds (the search's filters, by the chips' names, with "This weekend" as
    dates), and tells the assistant to use only those and to ask where the hunter is driving from. A location is never in
    it; with one set, the dialog says that the file has each hunt's distance.
  - The dialog says that a plan can't come back this way, so hunters mark hunts themselves. Over 500 hunts it suggests
    narrowing the search first. If copying fails, the prompt is selected.
  - When `ASSISTANTS=on` (`assistantUrl` is set), the dialog starts with **"Is your assistant connected to this site?"**
    (**Yes** / **No, or not sure**, defaulting to **Yes** for the connected prompt) and links to `/ai-assistant`.
  - Screenshots: `ask-ai-phone.png`, `ask-ai-desktop.png`.
- **Active filter chips**, each removable, plus "Clear all".
- **Best buck in the table:** a **Best buck** column (sortable) when a hunt on the page has a score: "162 4/8″ NT"
  with "County-wide: Pulaski 189″" under it; an estimate reads "~123″" with "Estimate". **Buck success** shows only
  while "Trophy bucks + success" is on and can't be sorted by.
- **Hunt card:**
  - a Deer hunt on public land with a score carries a badge before the others, a trophy and whole inches rounded down
    ("162″", "~123″" for an estimate), whatever the sort. Its accessible name is the meaning in words, which
    **Details** repeats with the highest county record. With "Trophy bucks + success" on, the harvest line counts bucks
    ("2025: 105 bucks by 417 hunters (25%) · avg 26% over 6 seasons"). The badges wrap under each other on a narrow card.
  - location name and a location-type badge; before the type badge, a yellow **"CWD area"** badge (warning icon and
    text) on deer hunts whose place has a county in Georgia DNR's Chronic Wasting Disease Management Area (the land's
    counties, else the hunt's listed counties, else its zone's; a Statewide hunt always). Tapping or clicking it
    opens the rule: "Part of this area is in Georgia's Chronic Wasting Disease Management Area (Lowndes County).
    Carcass transport and testing rules apply. DNR's CWD rules ↗" ("this zone" on zone hunts; "This hunt includes…"
    on Statewide hunts). A rule, not an estimate: no "County-wide" label, and "My marks" never hides it.
    Screenshot: `cwd-phone.png`;
  - before that, the **land flag** on hunts at a land new to hunting or grown by 10% and 100 acres (the API decides,
    from the booklet; staff can add and remove flags): an ink outline badge with a sparkle, **"New"**, **"Expanded"**,
    **"New last season"** or **"Expanded last season"** (a flag shows for two hunt years). Ink because every colour
    nearby already means something (location types, Specialty, rut, CWD). Tapping or clicking it says what changed:
    "First open to hunting in 2026–27." or "About 770 acres added for 2026–27 (now 7,589).", staff's note, and "More
    from DNR ↗" when staff gave a link. It sits in the badge row, so it never costs a data line. Cluster cards show
    their place's flag. Screenshot: `land-change-badge-phone.png`;
  - animal · weapon;
  - dates (italic "Dates not published" when the booklet has none);
  - specification badges. The four **deer bag rules** come first, in the API's order: **Bonus**, **Antler
    Restricted**, **Antlerless Only**, **Buck Only**, each its own badge, filled deep red (`red.9`) with white text
    and its icon (circle plus, ruler, circle minus, deer), the text as the booklet's tag. The same size as the
    other badges. They decide which deer a hunter may take, so they are the loudest badges on a card. Then the
    specialty tags with their icon and colour; **Archery only area** violet with a target, the colour archery-only
    areas have on the area map; the others plain. The same badges show on cluster cards, desktop table rows and the
    area page's season list. Screenshot: `bag-rule-badges-phone.png`;
  - distance when a location is set;
  - the **rut line** for deer hunts at an area with rut data: each part's stage on the days described, with the
    part's counties when there are several, and a **"Less certain"** tag (tooltip, tap on phones) on low-sample
    counties. It describes the user's Going days when they set some, else the dates searched (inside the hunt), else
    the whole hunt; undated hunts show each part's peak week;
  - harvest history, when there is any: "2025: 85 deer by 461 hunters (18%) · avg 21% over 6 seasons" (the average is left out when it covers only that season);
  - the **bear line** for bear hunts at a public land with DNR bear figures (never on deer or other hunts there): "Bears
    taken on this WMA: about 23 a year (2019–25)" when DNR's WMA table lists the land, else "Bears taken nearby:
    ● Moderate – High" (the range of its counties' levels, never an average), else the zone's total ("Southern Zone:
    about 147 bears a year (2021–25)"). A visible **"ⓘ County-wide"** / **"ⓘ Zone-wide"** label (or **"ⓘ More"** for
    the WMA's own figure) opens the detail: the WMA's seasons, each county's level, bears per 100 sq mi and seasons,
    the zone total, the private-land note, and DNR's source. Screenshot: `bear-phone.png`;
  - the **turkey line** for turkey hunts at a public land with Game Check figures (feather icon): "Gobblers reported on
    this WMA: about 22 a spring (springs 2022–26)" when DNR's Game Check counts five or more a spring there on average;
    "A few gobblers reported on this WMA; nearby: ● Low – Moderate" below five; else "Gobblers taken nearby: ● Moderate"
    from its counties. Its detail adds gobblers per sq mi on the WMA only with ten or more a spring on at least 5 sq mi,
    each county's gobblers per sq mi, and the **brood survey** of the land's DNR regions ("Blue Ridge, 2026: 1.7 poults
    per hen (5-year average 1.6)", labelled **"Region-wide"**). Screenshot: `turkey-phone.png`;
  - the **acorn line** for bear hunts at a north Georgia land, in the hunt year DNR surveyed (acorn icon):
    "Acorns this fall ● Poor · ● Good" (the total oak rating of each of the land's own routes, once each), or "Acorns
    nearby this fall ● Fair" when only a region route covers it. A visible **"ⓘ Survey"** button opens each route's
    total oak (region routes marked "(nearby route)"), the land's ecoregion's, north Georgia's, the note and DNR's
    PDF. A land without a route but inside a surveyed ecoregion reads "Acorns in this region ● Good" with a
    **"ⓘ Region-wide"** button, whose popover starts "No DNR survey route on this area: DNR's rating for its
    ecoregion." It comes after the bear line, so on most bear cards it sits in Details;
  - the **hog line** on a feral hog hunt made by DNR's rule (stacked-layers icon): "During deer archery season", or
    "During deer archery and turkey seasons" when it follows several. On WMAs and National Forest land hogs may be
    taken during the other seasons there, with those seasons' weapons, so the site makes these hunts from the land's
    seasons at places known to have hogs (staff's mark, else the booklet saying so). They show **only while Feral Hog
    is picked** in the Animal filter (else every season at a hog land would show twice); the booklet's own printed hog
    hunts (refuges, Ossabaw) show as any hunt. Details lists **Seasons it follows** with their dates instead of the
    booklet text, and the bag limit "No limit. No hunting at night or over bait on public land." The desktop table
    shows the same line, dimmed, under the tags. It leads the card's data lines;
  - **Corps of Engineers lakes:** every hunt at a Corps lake (Allatoona, Hartwell, West Point…) leads its data lines
    with the project's permit: "Corps permit needed", "Corps permit needed in some areas" or "Corps lake rules apply"
    (a permit icon; the desktop table shows it dimmed under the tags). Details adds the project's permit sentence and
    rules in brief, **Get the permit ↗**, **Project page ↗** and its phone. The booklet barely lists these lakes, so
    the site makes the hunts each project's published rules allow from Georgia's seasons for the lake's counties
    (only days every zone of the lake is open; never where the booklet lists that animal there); those say
    "Listed from the Corps project's rules and Georgia's seasons; it isn't in DNR's booklet. Check the project's
    rules and hunting map before you go." and show **Seasons it follows** instead of booklet text;
  - expandable **Details**: counties, specifications, notes, then **From the booklet** ("2025–2026 booklet, page
    30"): the booklet's whole entry for the hunt, loaded when Details opens (a short skeleton). A listing shows the
    area's name as printed, its icons as small outlined badges with their legend names ("Youth Hunt", "Quota Hunt
    (60)"), acres and phone, each box heading (DEER & BEAR) and weapon label (FIREARMS) in bold, the season lines as a
    list, then AREA NOTES as paragraphs. **The hunt's own line is highlighted** (accent background and bar,
    "This hunt" for screen readers; one printed line that makes several of our hunts is highlighted on each).
    **Directions** fold behind a "Directions" link. A listing that says "same season dates and regulations as X"
    shows its own lines, then "From the listing it refers to, page 47:" and X's lines. A statewide or zone hunt shows
    the table's title, the hunt's row with each column heading beside its cell, and the table's notes. A hunt staff
    corrected reads "Staff corrected this hunt; the booklet printed:" above the entry. Hunts without a stored entry
    (staff-added, a row the AI read) keep the one line "Booklet (PDF page N): …"; a hunt the hog or Corps rule made shows
    **Seasons it follows** instead. In a
    cluster card each species gets a **Booklet text** link that opens the entry in a dialog, so a shared listing
    isn't repeated. Screenshot: `booklet-excerpt-phone.png`;
  - **Area page** link, when the hunt belongs to a public land (not on that area page itself). In the desktop table
    the location name is that link.
  - **Directions** and **onX** links, after "Area page", when the hunt's land has a point (`land_map`): driving
    directions in Google Maps, and the land in the onX Hunt web map, fitted to its outline (zoom 10–16; zoom 15 for
    a land with only a point). Both point at the same place as the area page's Directions (the locations-list access
    point when it lies at the outline, else a point inside it) and name only the land, never the user's location.
    They open in a new tab, outside the app, and need a connection. Statewide, zone and county rows have neither. Cluster
    cards have them too; the area page's own cards keep them. Not in the map popup or the desktop table. Screenshot:
    `hunt-card-map-links-phone.png` (a Chattahoochee WMA bear card on a phone);
  - **Show on map** link, only in the desktop Both view on the Public land side, when the hunt's area is on the map.
    Clicking the card itself (anywhere but its links, buttons and popovers) does the same: see [Map](map.md). Cluster cards
    have it too (their species share one place).
  - **Line budget:** below the dates and badges, a card shows at most **two data lines** (today: harvest history and
    the rut line or the bear or turkey line, then the acorn line; distance shares the animal · weapon row). Lines (the rut stage, harvest nearby)
    each take one of the two by priority: the line the active filter is about (rut while a rut stage is picked), then
    harvest history. The rut line is deer only and the bear and turkey lines their own animal only, so they never compete; the hog line is on rule-made hog hunts only, which have none of the others. The Corps permit line comes first at a Corps lake: it says whether you may go at all. Rule notices (CWD) are badges beside the location, not lines. Whatever doesn't fit goes in **Details**, never a third line, so a phone still shows two or three cards a
    screen.
  - Details ends with **Report a problem**, a link that starts an email about this hunt
    ([how](about-pages.md#where-people-read-dates)). The booklet window that the table opens has it too.
- **Pagination**, with 25, 50 or 100 per page.
- Under it, in small dimmed text: "Not a Georgia DNR site. Check the **official regulations** before you hunt." Not shown when nothing was
  found.
- **Nothing found, but specialty hunts would match:** the empty state says how many ("4 quota, youth or other
  specialty hunts would match. They're hidden unless picked under Specialty hunts.") and offers **Include specialty
  hunts (4)**, which picks every Specialty hunts chip the year has.
- **Nothing found with Only these:** the empty state offers **Show regular hunts too**, which turns Only these off
  (the kinds stay picked). "Include specialty hunts" doesn't show there.

Screenshots:

- phone list: `home-phone.png`;
- a deer card with its bag rules first, filled red: `bag-rule-badges-phone.png`;
- desktop list: `home-desktop.png`;
- deer hunts by trophy bucks and success, on a phone and in the desktop table: `trophy-sort-phone.png`,
  `trophy-sort-desktop.png`;
- desktop table with its one Dates column: `dates-table-desktop.png`;
- the desktop table at 1280px with every Deer column, scrolled, its header row stuck under the app header: `table-desktop.png`;
- nearest-first on a phone: `nearest-phone.png`;
- the desktop table filtered to Peak breeding, with the Rut column and the Deer rut filter: `rut-desktop.png`;
- Small game picked at one WMA, its hunts clustered: `animal-groups-phone.png`, `animal-groups-desktop.png`;

## Where things live

| Area                                   | Files                                                                                                                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cards, table, results                  | `Web/src/components/results/` (harvest labels: `harvest.ts`; the AI prompt: `Web/src/assistant/prompts.ts`)                                                                          |
| CWD notice                             | `Web/src/notices/notices.ts` (wording), `Web/src/components/notices/` (badge, area banner), `Web/src/map/notices.ts` (county map outline)                                            |
| Bear and turkey harvest around an area | `Web/src/nearby/nearby.ts` (wording, table column), `Web/src/components/nearby/` (card line, detail, area panel)                                                                     |
| Corps of Engineers lakes               | `Web/src/corps/corps.ts` (wording), `Web/src/components/corps/CorpsProject.tsx` (card line, Details, area panel), `Web/src/admin/corps.ts`, `Web/src/pages/admin/data/CorpsForm.tsx` |
| Feral hogs                             | `Web/src/hogs/hogs.ts` (card line), `Web/src/components/area/AreaFeralHogs.tsx`, `Web/src/admin/feral-hogs.ts`, `Web/src/pages/admin/lands/FeralHogsSection.tsx`                     |
| Deer rut                               | `Web/src/rut/rut.ts`, `Web/src/components/rut/` (filter, lines, About dialog), `Web/src/map/rut.ts` (County map layer)                                                               |
