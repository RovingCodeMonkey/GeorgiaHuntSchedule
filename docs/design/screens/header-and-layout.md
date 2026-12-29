# Header and layout

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

## Screen sizes

| Width            | Filters                                                                                                | Views                                      | Results                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------- |
| Phone (< 36em)   | Drawer (**Filters** button, first in the animals row)                                                  | List / Map / Calendar toggle in the header | Cards; short header title "GA Hunts"; the calendar's labels sit above their bars      |
| Tablet (36–75em) | Drawer                                                                                                 | List / Map / Calendar                      | Cards (two columns from 48em); the calendar's labels sit above their bars             |
| Desktop (≥ 75em) | 340px sidebar, hideable from the **Filters** button or the panel's **Hide** (remembered on the device) | List / Map / **Both** (split) / Calendar   | Sortable **table** in List; cards beside the map in Both; calendar labels in a column |

The search and harvest pages also have **quick filters** (see [Header](#header)): in the header bar on desktop, and in a
scrolling row (48 px, scrolls sideways with a subtle right-edge fade) at the top of the main content on phones and tablets.

## Header

- **Filters button** (search and harvest pages; hidden on My hunts, where filters don't apply): a pill with a sliders
  icon, the word "Filters" and the number of active filters (no number at 0).
  - **Desktop:** in the header, right after the title; hides or shows the 340px sidebar (remembered on this device).
    Filled while the sidebar shows, outlined otherwise, 32 px tall.
  - **Phones and tablets:** first in the animals row, always at its left while the animals scroll sideways past it;
    opens the drawer. Outlined, 40 px tall. It scrolls away with the results, like the rest of the row.
  - The sidebar has a 48 px heading that stays while the filters scroll: "Filters", the count and **Hide**, which does
    what the header button does and moves focus to it.
  - Screen readers hear "Filters" in every state, with the count as its description ("3 active"); "Hide" is "Hide
    filters".
- Title. Pages under the search (an area, the season pages, trips, About and the like) have Back instead, and beside it a home button,
  **Hunt search**: whoever came by a link has nothing to go back to. On phones a page with buttons of its own in the header
  leaves it out, and the ⋮ menu has **Hunt search** on every page but the search.
- **Quick filters** (search and harvest pages): Deer, Bear, Feral hog, Turkey, Migratory birds, Small game (the API's
  profile lists them), each a pill with its animal icon and name. On desktop they sit after Filters, lined up from the
  left; their names show only when there is room for all of them, else icons with tooltips (as at 1200 px). On phones
  and tablets they sit in a scrolling row above the results, buttons 40 px tall. Tapping an already-active quick filter
  toggles it off. What one does is in [Filters](filters.md).
  - A button shows only when its search finds at least one hunt; the pressed one always shows. Nothing shows until
    the counts arrive, so buttons never appear and then vanish. If the counts fail, every button shows.
  - Feral hog rarely hides: its search includes the hunts made by the hog rule, open during most other seasons.
  - With no button to show, the phone and tablet row reads "Nothing open soon." with a **Season
    calendar** link (keeping the row's height); the desktop slot stays empty.
  - Outside the season (below) the buttons search **Any time** instead of Open soon, so they all show and all lead somewhere.
  - The pressed button is filled (`aria-pressed`), the others light.
- **Hunt year** picker: the latest season is the default.
- View toggle.
- **Account avatar** (signed-in users only): menu with the **My marks** choice ([Hunt marks](marks-and-friends.md#hunt-marks-signed-in-users)), **Add my Going hunts to my
  calendar** (an `.ics`, see [Hunt marks](marks-and-friends.md#hunt-marks-signed-in-users)), Friends, Account and security, Admin area (staff only) and Sign out. A dot on the avatar means My marks isn't the default.
- **Sign in button** (signed out, in the avatar's place): plain, like the ⋮ button. On phones (below 36em) an icon of a person,
  as wide as the avatar, with the tooltip "Sign in or create an account"; from 36em up the words "Sign in". It brings the
  visitor back to the page they pressed it on.
  - It is the only sign-in entry (rule 8). A site whose accounts are invite-only (`SIGNUP_MODE=invite`), or with sign-in off,
    doesn't show it; staff go to `/admin` or `/login` there.
- **⋮ menu**, containing **Seasons** ([Season pages](seasons.md)), **Plan with an AI assistant** (when `ASSISTANTS=on`), **Help and FAQ** ([page](help.md)), **About, privacy and terms** ([pages](about-pages.md)), the share item, Light/Dark/System, and accent colour swatches. The share item reads "Share
  this search" on the search page and "Share this page" on the harvest results, area, and AI assistant guide pages. Account, friends,
  sign-in and admin pages leave it out, and the button is named "Settings" there: their links help no one else, and
  invitation and reset links carry one-time tokens.
  - **Staff** also get a switch at its end, "Don’t count this device", under the label "Visit counts": their own visits then
    stay out of the numbers. It is kept in the browser.
- **Phones (below 36em):** "GA Hunts" in a 16px title, a 96px year picker ("2026–27"), the view switch's icons with
  tight padding, and 4px gaps. Everything fits a 390px screen signed in or out, and the year picker never covers the
  title (`e2e/header.spec.ts`).

## Between seasons

From the last closing day of the latest hunt year until the next year's first opening, no public-land hunt is open (June 1 to about
August 14). The bare search page then shows the year at a glance instead of an empty list, in List and in the list half of Both. Any
filter, "Any time" included, leads to the list as usual. An older hunt year and Statewide never change.

- **After the season:** "The 2026–27 season has ended", when it closed, and when the next booklet usually comes out. Under "When each
  season was", with a **Last season · 2026–27** badge, a row for each quick filter: its icon, name, areas and dates.
- **Once the new dates are in:** "The 2026–27 dates are in" and the first hunt to open. Under "What opens first", the same rows with
  "Opens Sat, Sep 12", "in 33 days" (under 60 days) and what opens that day ("Archery · 142 areas"), earliest first.
- **A row is one link** (at least 60 px) to that animal's hunts at any time.
- **Buttons below:** all hunts, Calendar, Harvest results, and Map of areas where no map is beside the list. After the season also
  "Dates change every year. Don't hunt by these." with a link to DNR's regulations page.
- **Specialty hunts count** for whether a season is open, so the page never says that nothing is while a quota hunt is. The rows leave
  them out, as the lists they open do.
- **Never a flash of "0 hunts":** the loading cards stay until the page knows whether a season is open.
- Last season's hunts are marked as such in the [list](results.md), on the [map](map.md) and in the [calendar](calendar.md).

Screenshots: `season-ended-phone.png`, `season-ended-desktop.png`, `season-before-phone.png`.

## States

- Loading: card skeletons; map loading overlays.
- **Empty:** "No hunts match these filters", with one-tap fixes such as "Show any dates" (and "Show all hunts" while
  My marks isn't the default, and "Show ignored" while ignored hunts are hidden).
- **Error:** "Search failed" alert.
- **Offline:** "You're offline. Results shown may be out of date."
- Location prompts: "Tap the map to set your location".
- **Page still loading** (a page's code or the sign-in check taking over a second): a centred loader.
- **Unknown address** (an old link or a typo, anywhere including `/admin/…`): "Page not found" with **Search hunts**,
  **Season calendar** and **Harvest results**.
- **Browser tab:** every page names the tab ("Sign in · Georgia Hunting Seasons", "Account and security · …", "Hunts ·
  Admin · …" for the admin section); the search list keeps the site's name alone.
- **Reduced motion** (the system setting): no smooth scrolling, transitions or animations; the map jumps instead of
  flying.

Screenshots:

- desktop list with the filters sidebar hidden: `filters-hidden-desktop.png`;
- the Blaze orange accent on a desktop: `light-blaze-desktop.png`;
- signed out on a phone, with the Sign in button: `header-signed-out-phone.png`;
- Migratory birds picked from the quick filters in mid-December (no Turkey button): `quick-filters-phone.png`,
  `quick-filters-desktop.png`;

## Where things live

| Area                                     | Files                                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Page layout and views                    | `Web/src/pages/SearchPage.tsx`; the frame shared with harvest results: `Web/src/components/layout/FilteredPageShell.tsx` |
| Between seasons                          | `Web/src/components/season/`, `Web/src/search/seasonOverview.ts`                                                         |
| Header, year picker and ⋮ menu           | `Web/src/components/layout/`                                                                                             |
| Account menu and Sign in button          | `Web/src/components/layout/AccountMenu.tsx`                                                                              |
| Public land / Statewide / Harvest switch | `Web/src/components/layout/ScopeSwitch.tsx`                                                                              |
