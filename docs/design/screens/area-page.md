# Area page (`/hunt/georgia/area/8-allatoona-wma`)

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

The number in the address finds the land; the name is for people and search engines. A missing or outdated name is
corrected in place, so old links keep working after a rename.

One public land: where it is, its seasons this hunt year, and what DNR reported there. Screenshots: `area-phone.png`,
`area-desktop.png`.

- **Getting there:** "Area page" on a hunt card, the location name in the desktop table, the map popup, and a harvest
  row. URL state: `season` (hunt year; latest by default), `tab` (`seasons` default, `harvest`, `notes`) and `animal`
  (Deer, Bear or Turkey) for the Harvest tab; absent means the first the area has figures for, in that order.
- **Header:** Back (to the previous page, or the search when the page was opened directly), the area's name, the
  **Hunt year** picker, account and ⋮ menus.
- **Layout:** desktop has the map on the left (360–520px) beside the content; phones and tablets have a 200px map on
  top. On every screen size an expand toggle fills the window with the map (a dialog; Escape or the toggle shrinks it, with the focus back on the toggle):
  `area-map-expanded-desktop.png`.
- **Map:** the area's outline when it has one (plus the hand-collected `access` pin when present), otherwise its point; the Streets / Topo / Satellite switch. "No map
  position for this area yet" when it has neither. Outlines come from published GIS data (Georgia DNR, then USGS
  PAD-US), or from shapes staff uploaded instead. Screenshot: `area-outline-phone.png`.
- **Marked areas** on the map, only over the land's own published outline: DNR's designated areas inside it, a light
  fill and a dashed edge coloured by kind (no hunting red, restricted orange, archery only violet, others grey). A tap
  names one ("Lake · No Hunting Zone"). Under the boundary line, a small legend, "Marked areas on the map": a swatch
  per kind with DNR's own designations beside it, then "Areas as marked on Georgia DNR's hunting map. The booklet's
  rules for this area apply; check them before you go." Colour never stands alone: the legend names each kind. Screenshot:
  `area-marked-phone.png`. A Corps lake whose hunting maps we have (Allatoona, West Point, Hartwell, Thurmond,
  W.F. George) draws each of its hunting areas the same way, green ("Hunting area", or the map's own words: "Hunting
  area: shotguns, primitive weapons and rimfire rifles"; an archery-only one violet, "Archery only: deer, Dec 1–31"),
  a tap naming it ("Mill Creek · Hunting area"), and the legend's note reads "Areas as marked on the Corps of
  Engineers' hunting maps. Hunting is allowed only inside them, with the project's permit and rules; check them before
  you go." A lake whose map marks only the exceptions on land open around it (Russell) draws those (no hunting red,
  archery only violet), with "Areas as marked on the Corps of Engineers' hunting map: the exceptions on the project's
  land. Its permit and rules apply; check them before you go."
- **New or expanded** (under the season line, when the land is flagged for the hunt year shown or the one before):
  a sparkle, "New for 2026–27" or "Expanded for 2026–27" in bold, then the badge's sentence, staff's note and DNR's
  link. On the **Harvest tab** of an Expanded land, a dimmed line above the figures: "Expanded in 2026–27: earlier
  seasons were on a smaller area." (A New land has no history to qualify.)
- **Trophy bucks** (Seasons tab, under the season timeline and before the deer rut, for an area with a Deer hunt that
  year): the best buck on record (a trophy, the score in inches and eighths, "Non-typical"), its method and place among
  the areas with a scored buck, or "~123″", "Estimated best buck here"; beside it how often hunters took a buck on the
  area's best-attended deer hunt, naming its dates. Then a table of every county's record, each marked **County-wide**,
  with "County records include private land and may not reflect this area." The header reads "Record scores, not a
  forecast" with **About these scores** (sources, what an estimate is, that records can be decades old). An area with no
  score says "No scored buck on record here" and still shows its counties. Screenshot: `trophy-area-desktop.png`.
- **Boundary line** (small, dimmed, under the counties) for a published outline: "Boundary: Georgia DNR". A guess says
  what it really shows: "The outline shows all of Townsend WMA (Georgia DNR); this area's own boundary isn't
  published." (a tract with its parent WMA's outline) or "Approximate boundary: part of the Chattahoochee National
  Forest outline (USGS PAD-US)." (the national forest cut at I-75). A Corps lake's outline is worked out (the
  project's federal land minus the lake, its recreation areas and DNR's WMAs): "Corps land around the lake, worked
  out from federal maps (USGS PAD-US). Where you may hunt on it is the project's to say: check its rules and hunting
  map." Where we have the project's hunting maps and hunting is allowed only in its areas, the outline is those areas
  instead: "Boundary: the project's hunting areas, from the Corps of Engineers' hunting maps (US Army Corps of
  Engineers). Hunting is allowed only inside them; the project's permit and rules apply." When some of them were
  fitted by hand to a map without coordinates (a print map, an aerial photo), it says so: "Approximate boundary: the
  project's hunting areas, fitted to the Corps of Engineers' hunting maps (US Army Corps of Engineers). Close, not
  exact: hunting is allowed only inside the areas the project marks, and its permit and rules apply." A
  national forest listed "Outside of WMAs" is worked out too (the forest minus the WMAs on it): "The forest's land
  outside the WMAs in it, worked out from federal maps (USGS PAD-US). The WMAs have their own pages and rules." An army
  post's outline is the whole post: "Boundary: the whole post (US Department of Defense). Only the training areas the
  post opens for hunting are huntable: check them in iSportsman." Refuges read "Boundary: US Fish and Wildlife
  Service". No line for staff shapes.
- **Corps of Engineers panel** (a bordered section under the DNR row, at a Corps lake only), titled "Allatoona Lake: US
  Army Corps of Engineers": the permit sentence ("You need the project's hunting permit. $25 a season…"), **Hunting the
  project allows** ("Deer: archery only", "Feral Hog: archery only, during deer season", each with its note, then "The
  site lists these hunts with Georgia's seasons for the lake's counties, only where DNR's booklet doesn't list them."),
  or, when the rules name none, "The project's published rules don't name the hunts it allows: call the project office
  before you go."; the rules in brief; **Get the permit ↗**, **Project page ↗**, the phone; "Rules as of Dec 15,
  2026".
- **Summary:** the area's full name (even when the top bar truncates a long one), type badge (plus the violet **Archery only area** badge when the season's hunts carry it, and a grape
  **Feral hogs** badge when the land has hogs: staff's mark, else the booklet saying so; a "No hogs" mark never shows,
  since we never claim there are none), counties, "12 seasons in 2026–2027 · Booklet pages 37–38", for an archery-only
  area one line: "Archery equipment only for its seasons marked "Archery only area"." when every such season is
  archery (the booklet's notes say no firearms), else "Archery equipment only for some seasons or part of the area:
  check the booklet's notes for which.", then a "Georgia DNR lists:" row
  when DNR's property layer lists the area: outline chips **Camping**, **ADA access**, **Boat ramp** (only those DNR
  says yes to, each with an icon and its word) and the links **DNR page ↗** and **Nearby lodging ↗** (open outside the
  app); then **Directions** (Google Maps to the area's access point from the locations list when it lies at the outline, else to a point inside the outline; opens outside the app) and **Hunts in the search** (the
  search filtered to this land, any dates).
- **CWD area** banner under the summary (a yellow alert with the rule's sentence and DNR's link), on every tab, when
  the land has a county in the CWD Management Area and deer hunts in the hunt year shown.
- **Seasons tab:**
  - a **timeline**: one row per animal · weapon, bars from August to May (wider when a hunt falls
    outside), today as an orange line. Each bar is a button whose dates show in a tooltip on hover, keyboard focus
    or a tap (Escape or a tap elsewhere closes it), and the same text is its accessible name. Below 48em each
    row's name (a link to that animal's [season page](seasons.md)) sits above its bar and only the first six rows show until "Show all N rows": `area-timeline-phone.png`;
  - a **Deer rut** panel, at areas with rut data and deer hunts this year: "Estimates from DNR's county rut map ·
    About the rut map", the five stage swatches, a strip of stage bands per part of the area (its counties; one strip
    "Whole area" when every county shares a week; each band opens its dates like a timeline bar) with the today line,
    then a **Stage dates** table (a column per
    part, "Less certain" in a low-sample part's header) and "Peak breeding starts between Oct 27 and Nov 3". From 48em
    the strip uses the season timeline's axis so the two line up; phones show only the rut's own months. Screenshot:
    `area-rut-phone.png`;
  - an **Acorns this fall** panel, at areas with a survey route or inside a surveyed ecoregion (Blue Ridge, Ridge and
    Valley, the Inner Piedmont), in the hunt year DNR surveyed (every animal: deer and
    turkey use acorns too): "Georgia DNR survey, Sep 2026 · DNR's survey (PDF)", then a table with **Total oak** first
    (it stays on screen on phones; the rest scroll) and DNR's White oak, Red oak, Chestnut oak and Hickory, each a
    coloured dot beside its word, "–" where DNR left the cell blank. Rows: the land's own routes, region routes marked
    **Nearby route** (Burnt Mountain and Blue Ridge Lake cover areas, not one WMA: they show on every WMA sharing a
    county), then DNR's three ecoregions marked **Region-wide** (the area's own first, marked **This area's region**)
    and **North Georgia**. Under it, the previous survey's total oak on the same routes when DNR surveyed them, and
    DNR's wording, no rule. Screenshot: `area-acorns-phone.png`. An area without a route gets the caption "No DNR
    survey route on this area: DNR's rating for its ecoregion." and only the region rows, the first column headed
    **Region**. Screenshot: `area-acorns-region-phone.png`;
  - **Open now** (hunt cards), **Coming up** (first six by default with a **"Show all N upcoming seasons"** toggle), **Dates not published**. A past hunt year, with nothing open or
    coming up, lists **Seasons in YY** instead. A
    sub-area's name shows when a hunt is listed under it;
  - "All N seasons in 2026–27 in the search";
  - **Add to my calendar** (when any season is dated) with "12 openings · 1 season without published dates left out":
    saves `allatoona-wma-2026-27.ics`, made in the browser from the seasons the page shows (so Ignored hunts stay out
    unless shown, and the rule-made feral hog hunts below are never in it). One all-day event on each hunt's opening
    day, titled "Deer · Archery opens: Allatoona WMA" (the animal alone when the booklet names no weapon), giving the
    season's dates, specifics, notes and booklet page, and "Always confirm dates with the official Georgia DNR hunting
    regulations." Each event's id is fixed per hunt, so a newer file updates it instead of adding a copy;
  - a bordered **Feral hogs · N hunts** section, collapsed, at a land with hogs or any hog hunt this year: opened, it
    says "Feral hogs may be taken here during the area's other seasons, with those seasons' weapons." (when the rule
    made some), names sections staff marked without hogs ("Not in …"), then the hog hunts as cards (markable) and
    "Feral hog hunts here in the search". The seasons above never list the rule-made ones. Screenshot:
    `area-feral-hogs-desktop.png`.
- **Harvest tab** (loads only when opened): a Deer | Bear | Turkey control (the animals with figures there), the source note, a table of every season DNR reported
  for this land (Check-ins, Deer or Bears, Bucks · does, Success; "No figures" for a season without rows), then the latest
  season's rows with a link to them in harvest results. Figures as reported (rule 9). With **Bear**, where bear is
  hunted, a **"Bear harvest around this area"** panel comes first (the card's bear detail, always open), and Bear is
  offered even without bear check-ins ("DNR has published no check-in results for bears in this area").
  Screenshot: `area-bear-desktop.png`. **Turkey**, where turkey is hunted and DNR has Game Check figures, shows only
  the **"Turkey harvest around this area"** panel (Game Check on the WMA each spring, its counties, the brood survey):
  DNR publishes no turkey check-ins. Screenshot: `area-turkey-desktop.png`.
- **Notes tab:** the booklet's listings for this land's hunts that year, whole and in booklet order (a sub-area
  listed under another name shows its own), each in a bordered panel with its pages, directions shown in place,
  under "As printed in the 2025–2026 booklet of hunting regulations, pages 30–31." A year without stored listings
  shows the booklet pages, then the hunts' notes, each once, with the hunts it applies to.
- **Season rows** carry the same small **Booklet** button as the desktop table.
- **At the end of every tab:** "Not a Georgia DNR site. Check the **official regulations** before you hunt.", then **Report a problem**, a link
  that starts an email about this area ([how](about-pages.md#where-people-read-dates)).
- **Booklet page** is text: the DNR booklet PDF isn't hosted anywhere we can link to.
- **Unknown area:** "We don't know this area", with a way back to the search.

## Where things live

| Area      | Files                                                                                                                  |
| --------- | ---------------------------------------------------------------------------------------------------------------------- |
| Area page | `Web/src/pages/AreaPage.tsx`, `Web/src/components/area/`, `Web/src/area/` (URL state, seasons, timeline, harvest, rut) |
