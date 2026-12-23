# Header and layout

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

## Screen sizes

| Width            | Filters                                                                       | Views                                      | Results                                                                               |
| ---------------- | ----------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------- |
| Phone (< 36em)   | Drawer (☰ button with an active-filter count badge)                          | List / Map / Calendar toggle in the header | Cards; short header title "GA Hunts"; the calendar's labels sit above their bars      |
| Tablet (36–75em) | Drawer                                                                        | List / Map / Calendar                      | Cards (two columns from 48em); the calendar's labels sit above their bars             |
| Desktop (≥ 75em) | 340px sidebar, hideable from the ☰ Filters button (remembered on the device) | List / Map / **Both** (split) / Calendar   | Sortable **table** in List; cards beside the map in Both; calendar labels in a column |

The search and harvest pages also have **quick filters** (see [Header](#header)): in the header bar on desktop, and in a
scrolling row (48 px, scrolls sideways with a subtle right-edge fade) at the top of the main content on phones and tablets.

## Header

- **Filters button** (☰ with an active-filter count badge, "Hide filters" / "Show filters" tooltip; left of the title
  on every screen size, except hidden on My hunts where filters don't apply): opens the filters drawer on phones and
  tablets, and hides/shows the 340px sidebar on desktop (remembered on this device).
- Title.
- **Quick filters** (search and harvest pages): Deer, Bear, Feral hog, Turkey, Migratory birds, Small game (the API's
  profile lists them), each a pill with its animal icon and name. On desktop they sit between the title and the year picker
  (icon only, with a tooltip, from 75 to 90em, so the header fits at 1200 px); on phones and tablets they sit in a
  scrolling row above the results, buttons 40 px tall. Tapping an already-active quick filter toggles it off. What one does is in [Filters](filters.md).
  - A button shows only when its search finds at least one hunt; the pressed one always shows. Nothing shows until
    the counts arrive, so buttons never appear and then vanish. If the counts fail, every button shows.
  - Feral hog rarely hides: its search includes the hunts made by the hog rule, open during most other seasons.
  - With no button to show, the phone and tablet row reads "Nothing open in the next 2 weeks." with a **Season
    calendar** link (keeping the row's height); the desktop slot stays empty.
  - The pressed button is filled (`aria-pressed`), the others light.
- **Hunt year** picker: the latest season is the default.
- View toggle.
- **Account avatar** (signed-in users only): menu with the **My marks** choice ([Hunt marks](marks-and-friends.md#hunt-marks-signed-in-users)), **Add my Going hunts to my
  calendar** (an `.ics`, see [Hunt marks](marks-and-friends.md#hunt-marks-signed-in-users)), Friends, Account and security, Admin area (staff only) and Sign out. A dot on the avatar means My marks isn't the default.
  - Signed out, the header shows a "Sign in" button only when registration is open. While accounts are invite-only,
    the public header has no sign-in entry; staff go to `/admin` or `/login`.
- **⋮ menu**, containing the share item, Light/Dark/System, and accent colour swatches. The share item reads "Share
  this search" on the search page and "Share this page" on the harvest results and area pages. Account, friends,
  sign-in and admin pages leave it out, and the button is named "Settings" there: their links help no one else, and
  invitation and reset links carry one-time tokens.
- **Phones (below 36em):** "GA Hunts" in a 16px title, a 96px year picker ("2026–27"), the view switch's icons with
  tight padding, and 4px gaps. Everything fits a 390px screen signed in or out, and the year picker never covers the
  title (`e2e/header.spec.ts`).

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
- Migratory birds picked from the quick filters in mid-December (no Turkey button): `quick-filters-phone.png`,
  `quick-filters-desktop.png`;

## Where things live

| Area                                     | Files                                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Page layout and views                    | `Web/src/pages/SearchPage.tsx`; the frame shared with harvest results: `Web/src/components/layout/FilteredPageShell.tsx` |
| Header, year picker and ⋮ menu           | `Web/src/components/layout/`                                                                                             |
| Account menu                             | `Web/src/components/layout/AccountMenu.tsx`                                                                              |
| Public land / Statewide / Harvest switch | `Web/src/components/layout/ScopeSwitch.tsx`                                                                              |
