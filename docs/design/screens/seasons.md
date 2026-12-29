# Season pages (`/hunt/georgia/seasons`)

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

For someone who asks a search engine "when is turkey season in Georgia?". They answer in the first sentence, then lead to
the hunts. The server sends the same words as plain HTML, so they read without JavaScript too.

## One animal (`/hunt/georgia/seasons/deer`)

Deer, turkey, bear, dove, ducks, quail, rabbit, squirrel and feral hog. Screenshots: `season-deer-phone.png`,
`season-deer-desktop.png`, `season-turkey-phone.png`.

- **Header:** Back, "Deer season", the **Hunt year** picker (`season` in the address; the latest by default) and the ⋮ menu.
- **Top:** "Hunts › Seasons › Deer", the heading "Georgia deer season 2026–27", then the answer in one or two sentences
  with the dates in bold.
- **Buttons:** **See deer hunts on the map** (main), **Hunts near me** (asks for the location, nearest first; when there is none, a message on the search says why) and, for deer,
  **Rut dates by county** (the Statewide map, on the peak rut layer). All open the search with the animal set.
- **Dates by zone** (deer and bear): a table with a column for each weapon; on phones a block for each zone. Days that
  follow each other read as one season. Where the rules change inside it (buck-only, then either-sex) it says **rules
  differ**, never as if one rule held throughout. The booklet's notes stand under the table, with a link to find a county's zone.
- **Statewide dates** (other animals, and what the zones leave out): a row for each season with the booklet's own notes.
- **Dates by area:** every public area with that hunt, A to Z, with its county and each range of days on its own line, its
  rules as badges beside it. A part of an area ("Buffalo Swamp Tract") is named once, over all its weapons. The first 20 show until **Show all N areas**. "rules differ" links to that area's hunts.
  Sign-in is needed nearly everywhere, so it is said once above the table instead of on every row.
- **Ducks** cover duck, merganser, coot and "waterfowl" listings, each on its own line.
- **Feral hog** has no statewide season in the booklet: the page says so, and lists the areas.
- **At the end:** the other animals, and that the booklet is the authority, with a link to it at DNR.
- **Between seasons** the page keeps its address and dates, says "The 2026–27 season has ended" and when the new booklet is
  expected, and its sentence is in the past. An older hunt year reads in the past too. Screenshot: `season-ducks-ended-desktop.png`.
- **An animal without a page:** "We have no season page for that animal", with a link to the list.

## The list (`/hunt/georgia/seasons`)

The animals as links, then every area with a hunt this year, A to Z, in as many columns as fit. It is reached from
**Seasons** in the ⋮ menu. Screenshot: `seasons-phone.png`.

## Links to them

The names of the rows in an area page's timeline lead to that animal's page, as do the server's plain text of the search and area pages.

## Where the code is

| What             | Where                                                                                         |
| ---------------- | --------------------------------------------------------------------------------------------- |
| Pages            | `Web/src/pages/SeasonPage.tsx`, `Web/src/pages/SeasonsPage.tsx`, `Web/src/components/season/` |
| Facts, sentences | `API/src/services/season-pages.ts`, `API/src/domain/season-pages.ts`, `season-summary.ts`     |
| The animals      | `API/src/config/profiles/georgia-seasons.ts`                                                  |
