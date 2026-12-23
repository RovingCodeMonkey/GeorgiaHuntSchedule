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

## Screens and layouts

The public app is a search page with four views (List, Map, Both, **Calendar**), plus an **Area page** per public land (`/area/$publicLandId`) and a **Harvest results** page (`/harvest`), both below. Staff screens are under "Accounts and the admin area". The search page's view is stored in the URL (`view=list|map|split|calendar`).

The search page has two separate sides, chosen by a **Public land | Statewide | Harvest** switch in a second header row (every screen size; stored as `scope=statewide`, absent = public land, the default). **Harvest** opens the harvest results page; there the same switch leads back:

- **Public land:** WMA, PFA, VPA, State Park and Federal Land hunts. The map shows each area's outline (a point where none is published); distance search applies.
- **Statewide:** location types Statewide and County Zone (statewide seasons, the deer and bear zones, Extended Archery Counties, Dog-Deer Permit Counties). No distance filter: these hunts belong to no single place. The map is the **county map** (deer zones, bear zones, county-list hunts).
- Each side has its own filter options (only values with hunts on that side). Switching clears Location type, Location and the map's chosen area; Animal, Weapon, Specialty, Hunt specifics and dates carry over (choices the other side lacks drop out, and the page says so).

| Width            | Filters                                                                       | Views                                      | Results                                                                               |
| ---------------- | ----------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------- |
| Phone (< 36em)   | Drawer (☰ button with an active-filter count badge)                          | List / Map / Calendar toggle in the header | Cards; short header title "GA Hunts"; the calendar's labels sit above their bars      |
| Tablet (36–75em) | Drawer                                                                        | List / Map / Calendar                      | Cards (two columns from 48em); the calendar's labels sit above their bars             |
| Desktop (≥ 75em) | 340px sidebar, hideable from the ☰ Filters button (remembered on the device) | List / Map / **Both** (split) / Calendar   | Sortable **table** in List; cards beside the map in Both; calendar labels in a column |

The search and harvest pages also have **quick filters** (see Header): in the header bar on desktop, and in a
scrolling row (48 px, scrolls sideways with a subtle right-edge fade) at the top of the main content on phones and tablets.

The map attribution collapses below 62em, and MapLibre opens it expanded across the bottom. The scale sits in the bottom-right corner above the attribution, and the legend sits just above both (its height is measured, so it moves down when the attribution shrinks), keeping North Georgia, at the top of the map, clear. Map popups open on whichever side of the point has room, so one near the top edge opens downward. Screenshots:

- the phone map corners, legend open above the scale and attribution: `map-corners-phone.png`;
- a county popup near the top edge of the phone map, opening downward: `map-popup-top-phone.png`;

- phone list: `home-phone.png`;
- a deer card with its bag rules first, filled red: `bag-rule-badges-phone.png`;
- Statewide county map (deer zones) on a phone and on a desktop: `zones-phone.png`, `zones-desktop.png`;
- desktop list: `home-desktop.png`;
- desktop list with the filters sidebar hidden: `filters-hidden-desktop.png`;
- desktop map: `map-desktop.png`;
- the Blaze orange accent on a desktop: `light-blaze-desktop.png`;
- desktop table with its one Dates column: `dates-table-desktop.png`;
- the desktop table at 1280px with every Deer column, scrolled, its header row stuck under the app header: `table-desktop.png`;
- desktop map in dark mode: `dark-map-desktop.png`;
- phone filters in dark mode: `dark-filters-phone.png`;
- nearest-first on a phone: `nearest-phone.png`;
- season calendar, a week of bars on a phone and on a desktop: `calendar-phone.png`, `calendar-desktop.png`;
- the calendar by month, a cell per day: `calendar-month-phone.png`, `calendar-month-desktop.png`;
- a bar opened in place on a phone, its first ten hunts as rows: `calendar-open-bar-phone.png`;
- My hunts by month on a phone, a Going hunt in two batches of days: `calendar-mine-month-phone.png`;
- a My hunts bar's small calendar on a phone (a bottom sheet): `calendar-mine-plan-phone.png`;
- Availability by month, eleven free days split by a Going hunt, on a phone and on a desktop with My free dates:
  `calendar-availability-phone.png`, `calendar-availability-desktop.png`;
- hunt marks with "My marks" on Going only, the account menu open: `marks-phone.png`, `marks-desktop.png`;
- the plan sheet on a phone after First 5 days and All weekends: `mark-days-phone.png`;
- the Friends page after a request was accepted: `friends-phone.png`, `friends-desktop.png`;
- a friend's Going bubble on a hunt, its popover open with the day she marked: `friend-bubbles-desktop.png`;
- the Friends page with a hunt invite waiting (day and note): `hunt-invites-phone.png`;
- the desktop table filtered to Peak breeding, with the Rut column and the Deer rut filter: `rut-desktop.png`;
- Small game picked at one WMA, its hunts clustered: `animal-groups-phone.png`, `animal-groups-desktop.png`;
- the Specialty hunts section open in the phone filters, the other sections one line each: `specialty-filters-phone.png`;
- Migratory birds picked from the quick filters in mid-December (no Turkey button): `quick-filters-phone.png`,
  `quick-filters-desktop.png`;
- a hunt card's Details open on a phone, "From the booklet" with the hunt's line highlighted: `booklet-excerpt-phone.png`;
- New trip with two Going hunts ticked, the name and dates following them: `trip-new-desktop.png`;
- a trip's page, a camp for everyone and a stand of one's own, with an open day between the hunts:
  `trip-page-phone.png`, `trip-page-desktop.png`;
- putting a pin on the map, the pin fixed in the middle: `trip-pin-placer-phone.png`;
- the new pin sheet for a camp, from "Pin where you're staying": `trip-pin-sheet-phone.png`.

### Header

- **Filters button** (☰ with an active-filter count badge, "Hide filters" / "Show filters" tooltip; left of the title
  on every screen size, except hidden on My hunts where filters don't apply): opens the filters drawer on phones and
  tablets, and hides/shows the 340px sidebar on desktop (remembered on this device).
- Title.
- **Quick filters** (search and harvest pages): Deer, Bear, Feral hog, Turkey, Migratory birds, Small game (the API's
  profile lists them), each a pill with its animal icon and name. On desktop they sit between the title and the year picker
  (icon only, with a tooltip, from 75 to 90em, so the header fits at 1200 px); on phones and tablets they sit in a
  scrolling row above the results, buttons 40 px tall. Tapping an already-active quick filter toggles it off. What one does is under Filters.
  - A button shows only when its search finds at least one hunt; the pressed one always shows. Nothing shows until
    the counts arrive, so buttons never appear and then vanish. If the counts fail, every button shows.
  - Feral hog rarely hides: its search includes the hunts made by the hog rule, open during most other seasons.
  - With no button to show, the phone and tablet row reads "Nothing open in the next 2 weeks." with a **Season
    calendar** link (keeping the row's height); the desktop slot stays empty.
  - The pressed button is filled (`aria-pressed`), the others light.
- **Hunt year** picker: the latest season is the default.
- View toggle.
- **Account avatar** (signed-in users only): menu with the **My marks** choice (below), **Add my Going hunts to my
  calendar** (an `.ics`, see Hunt marks), Friends, Account and security, Admin area (staff only) and Sign out. A dot on the avatar means My marks isn't the default.
  - Signed out, the header shows a "Sign in" button only when registration is open. While accounts are invite-only,
    the public header has no sign-in entry; staff go to `/admin` or `/login`.
- **⋮ menu**, containing the share item, Light/Dark/System, and accent colour swatches. The share item reads "Share
  this search" on the search page and "Share this page" on the harvest results and area pages. Account, friends,
  sign-in and admin pages leave it out, and the button is named "Settings" there: their links help no one else, and
  invitation and reset links carry one-time tokens.
- **Phones (below 36em):** "GA Hunts" in a 16px title, a 96px year picker ("2026–27"), the view switch's icons with
  tight padding, and 4px gaps. Everything fits a 390px screen signed in or out, and the year picker never covers the
  title (`e2e/header.spec.ts`).

### Filters

All filters are in the URL, so any search can be bookmarked or shared.

**A signed-in user's last search is remembered** on their account ("Remember my last search", on by default). Opening
the site's bare address (`/`, or `/?view=map`) on any device shows it once the account has loaded: the default search
paints first and is replaced in place (Back doesn't return to the bare address). It is restored once a visit, so the
header title later opens the default search. A link with any filter of its own always opens as written and is never
replaced. What is saved is what the user changed (filters, Clear all, the side switch, a quick filter), a second
after the last change; a link only opened is never saved. The hunt year, the page, the calendar's day and a shared
location are never saved; picked dates that have fully passed come back as the default "Open now".

Order: **Animal** and **When** stay open at the top. Under them, one line each: Deer rut (conditional), Distance from
me, Weapon, Location, Location type, Specialty hunts and Hunt specifics. My marks (signed in), Reset all filters and the
map credits stay at the bottom.

- **The line** is the section's name, then what is picked in the accent colour (or a grey default), then a chevron.
  It is at least 44 px tall; a long summary is cut with "…" and never wraps. A screen reader hears the whole line,
  "Deer rut, Peak breeding, collapsed" ([Web/src/search/filterSummary.ts](Web/src/search/filterSummary.ts)).

  | Section          | Nothing picked | Picked, for example                                 |
  | ---------------- | -------------- | --------------------------------------------------- |
  | Deer rut         | Any stage      | Peak breeding, Post-rut                             |
  | Distance from me | Not set        | Within 50 mi; "Any distance" with a location only   |
  | Weapon           | All            | Archery, Firearms                                   |
  | Location         | All            | Ossabaw Island WMA, or "3 picked" for more than one |
  | Location type    | All            | WMA, State Park                                     |
  | Specialty hunts  | Hidden         | "Also quota" or "Only quota, youth"                 |
  | Hunt specifics   | Any            | Buck only, New area                                 |

  Location counts the map's "Show these hunts" picks (an area, a county) too. When the page couldn't find the device
  location, Distance from me reads **Location not found** in the error colour, closed or not.

- **Every section starts closed**, picks or not: the line already says what is picked. The ones the user opens stay
  open on this device (never in the URL or on the account).
- What hides a section still hides it: no rut without Deer or on Statewide, no distance on Statewide, no When on the
  calendar, no Specialty hunts or Hunt specifics when the year has none.

A **quick filter** (header) starts fresh, like "Clear all": it keeps only the view (and the calendar's week and choices), then
sets its animal (Deer, Bear, Feral hog, Turkey) or group (Migratory birds, Small game: clustered, below), **Open soon**, the
public-land side and the latest hunt year. Back undoes it. Its button stays pressed while the search is exactly that
animal or group, Open soon, on public land; other filters added since don't unpress it. Its count is the button's
own search, "My marks" included, so a shown button never opens an empty list.

- Location type, Location (one alphabetical list, no type headings), Weapon: multi-selects; a hunt matches _any_
  selected value. "Not Specified" (the booklet names no animal or weapon) is never offered.
- **Animal**: a searchable picker of **groups** (Big game, Small game, Trapping, Migratory birds, from the API's
  profile) above the animals in no group. Each group is a checkbox row, "Small game (all)", above its animals
  (indented); the row shows a dash when some of its animals are picked. An animal in two groups (Fox, Bobcat, Raccoon,
  Opossum are small game and trapping) is ticked wherever it appears. Picking a group row picks the **whole group**
  (`animal_group`, one pill, and its hunts come **clustered**, below); unticking one of its animals replaces the group
  with its other animals one by one, which ends the clustering. Picking every animal one by one never becomes the
  group: clustering stays an explicit choice. Searching keeps the group headers. **Feral hog** is among the animals in
  no group; picking it adds the hog hunts DNR's rule makes at lands with hogs (see Hunt card), each with the weapon of
  the season it follows (Turkey Weapons during turkey season, Small Game Weapons during small game seasons).
- **Specialty hunts** (chips, any of them): Quota, Youth, Other specialty, Mobility impaired, Veteran, Hunt & Learn
  ("Other specialty" is the booklet's Specialty tag; its badge on hunts keeps the booklet's word). These hunts are
  **hidden unless picked**. Help line: "Quota, youth and other specialty hunts are hidden unless you pick them." Each
  chip has its icon and colour (below). Statewide too. An old link's `specification=Quota` opens as an "Also" pick.
  - Once a kind is picked, a two-way switch shows under the chips: **With regular hunts** (the default: "Regular
    hunts, plus the kinds picked.", a hunt shows when it has no specialty tag or any picked one) or **Only these**
    ("Just the kinds picked, no regular hunts.", URL key `specialty_only`). Several kinds mean any of them either way.
  - Active chips: with regular hunts, one per kind, "Also: Quota"; Only these, one chip, "Only: Quota, youth",
    whose removal clears the kinds and goes back to hidden.
  - Removing the last kind drops Only these too, so the next pick starts with the regular hunts. A quick filter and
    Clear all drop both.
- **Hunt specifics** (chips, all of them): Bonus, Antler restricted, Antlerless only, Buck only (these four only while
  Deer is among the animals searched, alone or through Big game), Archery only, Dog hunting. The four deer bag rules
  carry their badges' icon, and their red once picked; unpicked they keep the plain outline. "Hunts must have every
  one picked." With other animals searched too, a deer choice adds "Only deer hunts are shown while a deer choice is
  picked." Removing Deer drops the deer ones; a link with them but no Deer opens without them.
  - Two more chips close the group, each with a sparkle: **New area** and **Expanded area** (Public land only, and
    only when the hunt year has such a land). They aren't booklet tags (URL key `land_change`), but to the hunter
    it is one filter: with the other specifics it is _all of_, between the two it is _either_ ("Hunts must have every
    one picked, but New area and Expanded area find either."). Each also finds lands flagged last season ("Areas
    new or expanded last season count too."). Active chips read "New area" / "Expanded area". "Clear all" and
    switching side drop them.
- **Deer rut** (Public land only, and only while Deer is among the animals searched): chips for Pre-rut, Seeking & chasing, Peak
  breeding, Post-rut and Second rut, each a colour swatch (cream to rust) and its name. A hunt matches when any part
  of its area is in a picked stage on a day it is open within the dates searched. Only deer hunts are shown while a
  stage is picked (the help line says so when other animals are picked too). The help line says stage dates are
  estimates, with "About the rut map" (source, method, stage offsets, "Less certain" counties, every county's peak
  week). Removing Deer, switching side or "Clear all" drops it; a link with `rut` but no Deer opens without it.
- **When**: chips for **Open now** (default), **This weekend**, **Open soon** (the next 14 days), **Any time** and **Pick dates**.
  - Pick dates shows optional Start and End pickers; either may be left empty.
  - "Also show hunts without published dates".
  - Hidden on the Calendar, whose days replace it; the URL keeps it for the other views.
- **Distance from me** (Public land only):
  - "Use my location" (device GPS) and "Set on map" (tap the map), side by side;
  - before there is a location, one help line: "Set your location to see distances and pick how far to look.";
  - then the source ("Using your device location (±12 m)") with **Clear**, and **Within** as chips: Any, 10, 25, 50,
    100, 250 mi;
  - "Include my approximate location when sharing".

### Hunt marks (signed-in users)

Any signed-in user can mark a hunt **Interested**, **Going** or **Ignored** (one at a time: a new mark replaces the
old one). Ignored is for hunts the user will never go to: they leave every search until the user asks to see them. No
sign-in entry is added for this: while accounts are invite-only, marks are for the people who have one (rule 8).

- **Mark controls** on hunt cards (bottom right), in a first **Mark** column of the desktop table, and on the area
  page's season rows: two side-by-side controls.
  - **Star** (shortlist toggle, `aria-pressed`): one tap marks the hunt Interested, another takes the mark off. It
    shows while the hunt is unmarked or Interested (a cluster: also while Mixed). Its name is "Interested: Allatoona
    WMA, Deer · Archery, Sep 12 – Oct 16".
  - **Plan button**: reads **Plan** (calendar-plus icon) while the hunt is unmarked or Interested for the whole hunt
    (the star already shows that), else the mark as a text badge: **Interested · 9 days** (light, star), **Going**
    (filled green, check), "Going · Oct 3–6", or **Ignored** (light gray, eye crossed out). Its accessible name says
    which hunt: "Plan Allatoona WMA, Deer · Archery, Sep 12 – Oct 16" or "Going: Allatoona WMA, …". It opens the plan
    sheet. A cluster's controls set all its hunts alike ("Plan all of …").
- **Plan sheet** ("Plan: Deer · Archery"): a bottom sheet on phones (up to 92% of the screen), a centred dialog from
  48em. It is loaded only when opened.
  - **Your mark:** Going, Interested, Ignore, Not marked (a segmented control; on phones words only, 44 px tall). It starts on the
    current mark, or Going for an unmarked hunt.
  - **Your days** (Going or Interested, dated hunts): hunts run for weeks, so the days come in as many batches as the
    hunter likes (the first five days, then every weekend).
    - **Quick picks:** **Whole hunt** (replaces the picks), then, each adding to what is picked: **Opening weekend**,
      **Next weekend** (the next Saturday and Sunday from today, when it differs from the opening one), **All
      weekends**, **First 5 days** (the number beside it goes from 1 to 14) and **Clear**. Buttons are 44 px tall on
      phones.
    - A calendar bounded by the hunt's dates, two months side by side from 48em and one on phones (larger days),
      Monday first; each tap picks or drops a day.
    - **Conflicts:** a day the user is already Going on another hunt has an amber bar under it, and its tooltip names
      the hunt ("Going: Allatoona WMA · Deer · Archery"). A line under the calendar explains the bar.
    - "Picked: 9 days · Sep 12–16, 19–20, 26–27" (said politely to screen readers; past six runs of days, "+N more",
      as on the badge and on invites), or "No days picked: the whole hunt." Picking every day saves the whole hunt.
  - **Overlap warning** (Going): "Overlaps Sep 19–20 with Allatoona WMA · Deer · Archery" for each Going hunt that
    shares a picked day (or a day of the hunt, with none picked). It warns, never blocks. Only Going marks count;
    undated hunts never conflict.
  - **Invite friends (optional)** (Going on one hunt): see Friends below.
  - Cancel and **Save** ("Save and invite" with friends picked). The sheet closes once saving works; on failure it
    stays open.

  The badge then reads "Going · Oct 3–6" for one run of days, or "Going · 9 days" for several. Changing Interested ↔
  Going keeps the days; Ignored always covers the whole hunt. Runs of days that a booklet change puts outside the hunt
  drop out; when none is left, the mark covers the whole hunt. A mark keeps at most 60 runs of days (a season's
  weekends are about 22).

- The change shows at once; if saving fails it goes back and a message says so.
- **Ignoring** a hunt that then leaves the page shows "Hunt ignored: hidden from your searches." with **Undo**, which
  puts back the previous mark and its days.
- Ignored marks are private: friends never see them, they give no Recommended boost, and they don't count as plans.
- **My marks:** four tick boxes, **Not marked**, **Interested**, **Going**, **Ignored**; a hunt shows when its mark (or
  no mark) is ticked. The default ticks the first three, so Ignored hunts are hidden. The last ticked box can't be
  unticked. It sits in the account menu (on every page) and, signed in, at the end of the search filters; both edit the
  same choice. It is **saved on the account** (it follows the user to other devices) and is never in the URL: a shared
  link shows the recipient their own choice. While it isn't the default:
  - it _hides_ hunts with an unticked mark from the list, map, county map counts, calendar, export, quick filter counts
    and the area page's seasons;
  - with Not marked unticked, the harvest results keep only the places and animals of the user's shown marked hunts;
  - a chip leads the active filters: "Only going", "Only interested & going", "Hiding interested", "Including
    ignored"…; its × puts back the default. "Clear all" leaves it, because it isn't a URL filter;
  - empty states say "Only your going hunts are shown." (or what is hidden) and offer **Show all hunts**; with ignored
    hunts hidden they also offer **Show ignored**. The area page shows the same sentence and button above its tabs.
- The area page counts the ignored hunts it hides: "2 ignored hunts hidden" with **Show ignored**.
- **Add my Going hunts to my calendar** (account menu; the same file as **Export .ics** in the calendar's My season)
  saves `my-going-hunts.ics`, made in the browser: one all-day event per range of days of each Going hunt, or one for
  the whole hunt when the mark has no days, titled "Going: Deer · Archery at Allatoona WMA". Each event gives the
  user's days, the season's dates and the booklet page, and says to confirm dates with the official regulations. Going
  hunts without published dates are left out. Each event's id is fixed per hunt and range, so importing a newer file
  updates the events (where the calendar app supports it) instead of adding copies. Disabled without Going hunts.
- Signing out, or another user signing in, drops the previous user's marks from the page.

### Friends (signed-in users)

Signed-in users find people they know and become friends. Like marks, this adds no sign-in entry (rule 8).

- **Friends page** (`/friends`, from **Friends** in the account menu):
  - **Hunt invites** (first, only when there are any): each says "Ann invited you" or "You invited Bob", the hunt
    ("Deer · Archery · Allatoona WMA", linking to its area page), the days ("Oct 3–6", "Sep 12–16, 19–20", or "Whole
    hunt · Sep 12 – Oct 16, 2026") and the note in quotes. Incoming ones have **Accept** (marks the hunt Going for those days, replacing
    any mark) and Decline; sent ones show Waiting, Accepted or Declined, with Withdraw (or Remove once answered).
    Unlike a friend request, a declined invite says so: it answers a plan, not a person. Invites on hunts that have
    ended drop off, and so do invites from accounts that were disabled.
  - **Find people:** one box, "Email, phone or name". An email or a 10-digit US phone number must match exactly; a
    name (3 letters or more) finds only people who turned on "Let people find me by name". Results show the name and
    avatar, never an email or phone, with **Add friend**, **Accept request**, "Request sent" or "Friends".
  - When an email finds no one: "Invite them to the site" (with an optional name). We email them a link; once they
    join, the two are friends. The reply is the same whether or not the address had an account.
  - **Friend requests:** incoming ones with Accept and Decline, outgoing ones with Cancel request. A declined request
    still looks sent to its sender.
  - **Your friends:** each with a ⋯ menu, "Remove from friends". Empty: "No friends yet".
- **Avatars** are round: the Google or Microsoft photo when the account has one, else coloured initials (the colour
  follows the name). Photo upload is not offered yet.
- **The account avatar** shows the number of waiting friend requests and hunt invites (red), else the marks dot; the
  **Friends** menu item repeats the number. Its accessible name says so: "Account menu (1 friend request, 1 hunt
  invite)".
- **Account page, Friends section:** phone number (optional, unverified), "Let people find me by name" (off), "Share my
  Interested and Going marks with friends" (on), "Email me about friend requests and invitations" (on).
- **Friend bubbles** on hunt cards (left of the mark controls), under the location in the desktop table, and on the area
  page's season rows: up to three small avatars and "+N" for friends **going**, then for friends **interested**, each
  group followed by its word (colour is never the only signal). Its accessible name lists them: "2 friends going: Ann,
  Bob. 1 friend interested: Cy." Tapping opens a popover, Going then Interested, each friend with their days ("Ann ·
  Oct 3–6", or "Ann · Sep 12–16, 19–20 +1 more" past two runs). Nothing shows when no friend marked the hunt, or for friends who turned off "Share my … marks".
- **Invite friends** sits in the plan sheet while the choice is Going on one hunt: a checklist of friends with avatars
  (each marked "going" or "interested" when they already are; up to 20), "They're invited for your days; those who
  accept are marked Going.", then, once a friend is picked, an optional note (200 characters). **Save and invite** saves
  the mark first and sends the invites only once it is saved, for the user's days. At 20, the other friends are
  disabled and the list says "Up to 20 friends at a time". No friends yet: a link to the Friends page. An ended hunt
  can't be shared ("This hunt has ended", from the server). Stopping going (Interested, Not marked) withdraws the waiting invites to that hunt; so does
  unfriending. Narrowing your Going days narrows waiting invites to the days they still share (or withdraws them).
- Emails: a friend request (at most one a day from the same person), a site invitation, and a hunt invite (the
  hunt, the days and the note; at most one a day per hunt and friend). All but the site invitation follow "Email me
  about friend requests and invitations".
- Signing out, or another user signing in, drops the previous user's friends from the page.

### Trips (signed-in users)

A trip puts a person's Going hunts and free days together and says where they sleep and what they do each day. Trips
are personal (they say when a home is empty), so they never enter the URL beyond their id, offline storage or search.
This first version is for one person; inviting friends, the People tab and joining come next
([trips plan](docs/plans/2026-12-trips-1-plan.md)).

- **Trips list** (`/trips`, from **Trips** in the account menu): **Coming up** (on now first) and **Past trips**. A card
  shows the name, "Sat, Dec 26 – Wed, Dec 30 · 5 days", the areas, "Starts in 4 days" or "On now · day 2 of 5", and
  who is going; the whole card opens the trip. Empty: "No trips yet" with **New trip**.
- **New trip** (`/trips/new`, `?hunt=` ticks the hunt it was opened from):
  - **Hunts you're going on**: Going hunts not yet over, soonest first, each a tick box with its days (from today for a hunt under way) and **Change
    days** (the plan sheet, so the calendar agrees).
  - **Your free days**: the saved free days from today, less the days Going hunts book, each with **Change days** (a
    small day picker; "1 of the 5 days you're free, …").
  - **Somewhere else** ("Add a place"): after Create, the trip opens with the pin placer.
  - **Name and dates** follow what is ticked ("Lake Seminole WMA and Silver Lake WMA", the first to the last day)
    until the user changes them. A trip is at most 60 days. Nothing ticked: "Tick a hunt, some free days, or a place."
- **The trip's page** (`/trips/$tripId`): the map (top on phones, left on desktops, as the area page) and the plan.
  - Header: the name, the dates with the year, faces and names, **Add a pin**, and ⋯ (**Add hunts or free days**,
    **Change name or dates**, **Add to my phone's calendar** (one all-day `.ics` event with the link, no places), and
    for its maker **Delete trip**).
  - **Day row**: "All 5 days", then a button per day ("Sat 26"). A day filters the plan and the map, and shows that
    day's sunrise and sunset.
  - **Stops**: days with the same plans form one stop ("Sat, Dec 26 – Mon, Dec 28"). Inside: the hunts (the area
    links to its page; ⋯ **Change my days**, **Take off the trip**) with the pins in their area under them, other
    pins, then where they sleep ("Tent · 3 nights", "night 2 of 3"). With more than one person going, **Everyone**
    and **Own plans** ("You · Hunting spot") are headed; alone, they aren't.
  - **Gaps** ask for one thing each, in a dashed box: "No place to stay yet · 3 nights" with **Pin where you're
    staying** (the last day has no night), and "Open day" with **Find hunts for this day** (the List for those days)
    and **Add a hike or stop**.
  - **The map**: the trip's areas in their type colours, general areas as dashed circles, pins as dark markers (a
    place to sleep filled, others outlined, one's own smaller with a name). Below zoom 12, pins other than places to
    sleep are dots. A pin opens its card.
- **Adding a pin**: first where, then what.
  - **The placer** (full screen): the pin is fixed in the middle and the map moves under it. **Exact spot** or
    **General area** (a circle of ¼, ½, 1 or 2 miles, "About 500 acres": people guess the middle, so it says to keep
    the spot off to one side). The readout says "In Lake Seminole WMA" or "Outside your hunting areas". **I'm here
    now** asks for the location once. The map takes the keys at once (arrows pan).
  - **The pin sheet** (bottom sheet on phones, dialog on desktops): the place with **Change**; **What is it?** in two
    rows (Where you're staying: Tent, RV, Hotel, Cabin; Where you'll be: Hunt, Hike, Parking, Meet up); Name; **Nights**
    for a place to stay ("From the day you arrive to the morning you leave") or **Days** buttons for anything else (none
    pressed: every day); **Who's it for?** (Everyone, Some of us, Just me), and for some or one **Who can see it?**;
    **Add a note**. A place to stay starts as everyone's, anything else as just this person's.
- **A pin's card**: what it is, its dates or nights, its area and county (else its coordinates), the note, who it's
  for, **Stay elsewhere** / **Not going** for a plan for everyone, who can change it ("You can change it.", "Only Dale
  can change it."), **Directions** and **Change**.
- **Someone else's change first**: a change made on an old copy says "Someone changed this a moment ago. Here it is as
  it is now: check it, then try again." and shows the trip as it is now; the open sheet stays, so nothing typed is lost.
- A trip the user isn't on (deleted, left, or removed): "You're not on this trip" with a link to **Your trips**.

### Results

- **Summary line:** "897 hunts in 2026–2027"; with a group picked, "12 results · 31 hunts in 2026–2027".
- **Crowded page note:** with no animal or group picked, when one group other than big game (`crowdingGroup`) fills at
  least half of a page of six or more hunts, a dimmed note above the results reads "Small game seasons fill most of
  this page. Pick an animal, or see what opens when in the Calendar." with **Open the Calendar**. The order stays the
  sort's (rule 9): the note only points elsewhere.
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
  Nearest with a location, else Soonest. In the desktop table, column headers sort too (harvest columns sort highest first on the first click).
- **Desktop table** columns: Location (with the land flag and "CWD area" badges under the type and counties), Animal, Weapon, **Dates** (one cell, "Sep 12 – Oct 16, 2026", breaking only after the dash; its header sorts by the first day, and "Ending soonest" in Sort sorts by the last), Specifications (with a small **Booklet** button at the right, an icon named "Booklet text: Deer · Firearms at Allatoona WMA" for screen readers, that opens the hunt's booklet entry in a dialog), Distance (with a search point), Rut (Public land: each part's stage on the
  dates searched, sortable by the earliest peak week), **Bears nearby** (Public land with Bear in the Animal filter: the
  card's bear line without its lead-in, sortable by the highest county level, most bears first; **Gobblers nearby**
  with Turkey, **Harvest nearby** with both), then the harvest history: **Hunters**, **Harvest**, **Success** (last season) and **Avg success**. Headers explain them in a tooltip; "—" means no history. When the latest figures are older than last season, that season shows dimmed under Success. Avg success has a tooltip naming the seasons it covers.
  - Columns that tell no hunt on the page apart are left out: Animal when every hunt is the same animal, and Rut and each harvest column when no hunt on the page has a value (a small-game page is not a wall of dashes). The column the table is sorted by always stays.
  - The header row sticks under the app header as the page scrolls. The table fits a 1280px screen with the filters sidebar open: cells wrap and a header's sort arrow drops under its label when space is short. Only a table still too wide for its space scrolls sideways, and then its header scrolls with it.
- **Export** menu: CSV and Excel.
- **Active filter chips**, each removable, plus "Clear all".
- **Hunt card:**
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
    Clicking the card itself (anywhere but its links, buttons and popovers) does the same: see Map. Cluster cards
    have it too (their species share one place).
  - **Line budget:** below the dates and badges, a card shows at most **two data lines** (today: harvest history and
    the rut line or the bear or turkey line, then the acorn line; distance shares the animal · weapon row). Lines (the rut stage, harvest nearby)
    each take one of the two by priority: the line the active filter is about (rut while a rut stage is picked), then
    harvest history. The rut line is deer only and the bear and turkey lines their own animal only, so they never compete; the hog line is on rule-made hog hunts only, which have none of the others. The Corps permit line comes first at a Corps lake: it says whether you may go at all. Rule notices (CWD) are badges beside the location, not lines. Whatever doesn't fit goes in **Details**, never a third line, so a phone still shows two or three cards a
    screen.
- **Pagination**, with 25, 50 or 100 per page.
- **Nothing found, but specialty hunts would match:** the empty state says how many ("4 quota, youth or other
  specialty hunts would match. They're hidden unless picked under Specialty hunts.") and offers **Include specialty
  hunts (4)**, which picks every Specialty hunts chip the year has.
- **Nothing found with Only these:** the empty state offers **Show regular hunts too**, which turns Only these off
  (the kinds stay picked). "Include specialty hunts" doesn't show there.

### Map

- **Base maps:** Streets / Topo / Satellite switch.
- Areas drawn as their outlines (a light fill and an edge, coloured by location type), with a collapsible legend (collapsed by default on phones, expanded on desktop) that adds
  "Area boundary" when any is drawn. Maps also provide **"Locate me"** and **"Fit results"** controls. Zoomed out, clustered points sit on top of the outlines; past the cluster zoom, an
  area with an outline shows only its outline. Areas without a published outline stay points, and so do sub-area tracts
  whose only outline is their parent WMA's whole shape (their point lies inside it). Hovering an outline thickens its
  edge; clicking it opens the area's popup where you clicked (an area's pin can be off screen, in another of its
  pieces; the popup adds a target line, "Archery only area", for an archery-only area). Dots are small (5 px across
  statewide, 7 px as the clusters break up, back down to 5 px close in) with a thin white ring, and clusters 28 to 44 px
  across, so they don't bury the outlines and roads; each dot still takes a tap 28 px across. The map credits the
  outlines' publishers (Georgia DNR, US Fish and
  Wildlife Service, US Department of Defense, USGS PAD-US). Screenshot:
  `map-outline-phone.png`.
- **Area names on the map:** as the clusters break up, each area in the results is named inside its outline ("Rich
  Mountain WMA"), once in each of its bigger pieces (a lake's or a national forest's separate tracts each carry the
  name, so a piece far from its pin is still named), in its type colour darkened for contrast with a white halo (white text on a halo of that colour in
  dark mode and on satellite imagery; 4.5:1 either way). The type word stays: colour alone isn't enough for everyone.
  A trailing note in brackets is dropped ("(Outside of WMAS)"), and long names wrap.
  - **Fades as the area fills the map:** a name fades in between zoom 9 and 9.5 and fades out as its piece grows from
    about 300 to 600 px across (never before zoom 10.5), so it names small areas and is gone by the time a hunter has
    zoomed in to read the ground. A big WMA keeps its name further out than a small one, and a small tract keeps its
    name after its land's big block has lost its own; zooming back out brings names back.
  - **Never crowded:** where names would overlap, the bigger piece's name wins; a faded name gives its room to the
    next.
  - The hovered area, or the one a card focused in the Both view, keeps all its names one zoom step past its smallest
    named piece's.
  - Areas drawn as a dot (no outline) get their name beside the dot, fading out between zoom 14 and 15.
  - Names take no clicks (a click reaches the shape below) and sit under the dots, clusters and popup. They repeat
    what the list and popup say, so nothing is only on the map. The street map's own park names stay.
  - Screenshots: `map-labels-desktop.png` (WMAs around Ellijay at zoom 10), `map-labels-phone.png` (one WMA),
    `map-piece-popup-phone.png` (Allatoona Lake's pieces each named, and the popup opened on a piece far from its pin).
- Popup per area, with its land flag as a line ("✦ New: First open to hunting in 2026–27.", when the search covers
  one hunt year), its rut line (deer areas: the dates searched when both ends are set, else each part's peak
  week), "Show these hunts", which filters the list to that public land and its sub-areas, and
  "Area page".
- The view fits the results (their outlines too) whenever they change, and once the map has loaded.
- **Both view:** clicking a card (or its "Show on map") flies the map to that area: it fits the area's outline and
  thickens its edge, or, for an area without one, zooms past clustering to its dot and rings it. No popup opens, and
  nothing goes in the URL. A click elsewhere on the map, or results without that area, clear the highlight.
  - **Hovering a card** (mouse only; a tap is a click) marks its area where it already is, without moving the map:
    its outline's edge thickens and its name lasts as when hovered on the map, and its dot gets a light ring while it
    shows (zoomed out, or an area without an outline). Leaving the card clears it. Screenshot:
    `map-card-preview-desktop.png` (Rich Mountain WMA's card under the mouse).
- Search-point marker and a radius ring.
- A note counting the hunts whose area has no map position (not linked to a mapped public land), so aren't drawn: "N hunts without a map position are in the list only".

### County map (Statewide side)

- Every Georgia county, coloured by the layer picked in the legend's **"Map shows"** select:
  - **Deer zones** (the default): each county in its zone's **booklet colour** (Yellow, Magenta, Orange, Green, Cyan, Gray).
  - **Bear zones**: Northern (blue), Central (orange), Southern (purple). The booklet gives these as county lists, not colours.
  - **County-list hunts** (Extended Archery Counties, Dog-Deer Permit Counties): the listed counties in one orange.
  - **Peak rut week** (last in the list, from `GET /api/rut`): counties by rut zone, R1 (mid–late October, cream) to
    R6 (December, dark rust); low-sample counties are **hatched**, with a hatched "Less certain (few records)" legend
    entry. Legend rows: "R3 · Nov 3–9 · 53 counties". Nothing is faded (it isn't a hunt layer). A county's popup
    gives its peak week and zone, "Less certain" where it applies, and the five stage dates for the hunt year; no
    "Show these hunts" (the rut filter is Public land only). Screenshot: `rut-map-desktop.png`.
  - **Bears taken by county** and **Gobblers by county** (after the rut, from `GET /api/county-harvest?animal=`):
    counties by DNR harvest level, the same dots as the bear and turkey lines (Rare cream to High dark rust). The legend
    names the unit ("Bears per 100 sq mi per year, five-season average"), then each level with its range and county count
    ("High · 10 or more · 5 counties"), grey "Reported only as zone totals" for bear (DNR reports bears outside north
    Georgia only by zone), and "County-wide, private land included; never a chance of success. Source ↗". A county's
    popup gives its level, "about 24 bears a year · 20.1 bears per 100 sq mi per year", each season or spring, and the
    county-wide note; no "Show these hunts". Nothing is faded and the CWD outline isn't drawn (it isn't a hunt
    layer). Screenshots: `bear-map-desktop.png`, `turkey-map-phone.png`.
  - These colours are fixed because they carry meaning, like the location-type colours.
- **CWD Management Area** (from `GET /api/county-notices`): a dashed dark-amber outline around its counties on every
  layer but bear zones (CWD rules are for deer), with a legend entry "CWD Management Area · DNR rules ↗". An outline,
  not a hatch, so it reads over every fill, the rut layer's hatch included. Each hunt and area in it also carries the
  notice, so the map isn't the only place to learn it.
- Without a choice, the map shows the layer that the Location filter points at (picking "Northern Zone (Bear)" shows bear zones), else deer zones.
- Areas with no hunt matching the other filters are faded; counties outside every area of the layer are barely tinted. Counts ignore the Location and County filters, so picking one area doesn't zero the others.
- Hovering outlines a whole zone, or one county on county-list layers. Areas picked in the Location filter, narrowed by the County filter, stay outlined.
- Clicking a county opens a popup: the area's hunt name ("Zone Cyan", "Northern Zone (Bear)"), the county, the hunt count, and "Show these hunts", which returns to the list or Both view.
  - On a zone layer it sets Location to the zone: its hunts cover every county in it.
  - On a county-list layer it sets Location and **County** ("Jefferson County" chip), because each of those hunts lists its own counties and dates. The popup counts that county's hunts.
  - A county outside every area of the layer says so ("Not in the bear zones") and offers no button.
- Legend: the "Map shows" select, then a collapsible swatch legend (collapsed by default on phones) showing each area's colour and hunt count. County names appear from zoom 7.
- **Keyboard and screen readers:** the counties themselves can't take focus (a MapLibre canvas). Every choice the map offers is also in the filters: the **Location** filter lists each zone and county-list hunt, and the "Map shows" select is a native select. Keep it that way: never add something that only the map can do. (Every county's peak rut week is also in "About the rut map", and each area's stage dates are on its area page; a
  public land's county harvest levels are in its hunts' bear and turkey details and on its area page.)
- A year with no layers shows grey counties and "No zone map for this hunt year".

### Calendar (`view=calendar`)

The season calendar answers three questions. **All hunts** (`cal` absent): what is open, what opens and what closes
("what starts this weekend, anywhere I could go?"). **My hunts** (`cal=mine`): the user's own plan and their friends'
("what am I doing, and with whom?"). **Availability** (`cal=availability`): the days the user can hunt and the hunts
open on them ("I'm free Dec 24 to Jan 3: what can I hunt?"). Screenshots: `calendar-phone.png`, `calendar-desktop.png`
(a week), `calendar-month-phone.png`, `calendar-month-desktop.png` (a month), `calendar-open-bar-phone.png` (a bar's
hunts in place), `calendar-mine-month-phone.png` (My hunts), `calendar-mine-plan-phone.png` (a My hunts bar's small
calendar), `calendar-availability-phone.png`, `calendar-availability-desktop.png` (Availability).

- **Three modes, signed in only.** A first row switches **All hunts | My hunts | Availability**, with the **Friends**
  choice beside it (👥 All friends, Off, or one friend; only when the user has friends; not on Availability). Signed
  out there is no switch and no Friends (rule 8); a `cal=mine` or `cal=availability` link shows "Sign in to plan your
  hunts".
- **Each mode has its own zoom:** All hunts opens on a **Week**, My hunts and Availability on a **Month**; **Week | Month** switches
  (`period=week|month`, absent = the mode's own; switching modes clears it). `on=YYYY-MM-DD` (absent = today) picks the
  week, or the month holding that day. Monday to Sunday on every screen size; today tinted in the accent.
- **Friends stay out of the URL:** the Friends choice lives in memory (not the URL, not storage); a reload starts with
  all friends, and signing out forgets it. Friend names are personal (rule 1).
- **Month rail:** under the first row, the hunt year's months **Aug … May** in one row (scrolling sideways on phones),
  the month shown pressed. Each month shows **•** when hunts matching the filters are open in it (All hunts), **2✓** for
  Going hunts, **★** for shortlisted ones and **👥** for friends' trips; on Availability, **8 free** for the free days
  in it (and **2✓**, but no ★ or 👥); its accessible name says it in words ("September
  2026, 1,240 hunts open, 1 going, 1 on your shortlist, 2 friends' trips"). A tap opens that month (Month), or the
  week of the first planned day in it, else its first week (Week). No season-long Gantt: the rail is the way across the
  season.
- **Toolbar:** ‹ › (44px, "Previous week" / "Next month"…), the week or month as a heading ("Sep 7 – 13, 2026",
  "September 2026"), **This week** / **This month** (disabled when there), **Week | Month**, then the mode's own
  choice: All hunts **All | Opens | Closes** (`events=open|close`), My hunts **Both | Going | Interested**
  (`mine=going|interested`).
- **Weapon colours:** fixed, see rule 2. Every bar's label names its weapon, so colour is never the only signal (rule 7);
  the plans pills (✓ ★ ⚠ 👥) always carry a symbol or words too.

#### All hunts, by week

- **Same filters and side** as the other views; only **When** steps aside. Legend under the toolbar: the weapons on
  screen as swatches with their names, and "‹ › open before or after this week".
- **A bar per group, not per hunt:** hunts of one animal and weapon covering the same days this week share a bar, from
  its first day this week to its last, under a heading per animal (its icon and name; animals with most hunts first).
  - **Ends:** a rounded end where the hunts open or close inside the week; a flat end with ‹ or › where they were
    already open or keep going. On desktop the words "Opens" / "Closes" sit inside the bar.
  - **Label:** the weapon (nothing when the booklet names none: under "Dove"), where (the area's name when there is
    one, else "138 areas"), what happens this week ("Opens Sat"), and the real ends of a bar that runs off the week
    ("since Sep 12", "until Oct 16", "until Oct 10 – Jan 15"). Desktop puts the labels in a column beside the days;
    phones and tablets put each above its bar. Bars are 28px tall in a 44px row. The day header stays
    in view under the app header while the week scrolls.
  - **Two lines:** the first names the weapon and place ("Archery · 138 areas"), the second the week's edges and the
    real ends ("Opens Sat · until Oct 16"). A chevron leads the label.
  - **A bar opens in place** (below): the whole row is a toggle with `aria-expanded` (and `aria-controls` while open).
    Its accessible name says everything it draws ("Deer · Archery at 138 areas, opens Saturday, Sep 12, until Oct 16").
- **A bar's hunts, in place:** opening a bar shows its hunts as slim rows under it, in the same list item; several bars
  can be open at once, and Deer's bar opens apart from Bear's on the same days. Which bars are open lasts for the
  browser tab (in memory), so Back from the List finds them still open.
  - **Rows:** the area's name (a link to its area page), its counties (distance first with a location), "until Oct
    16", last season's figures ("1,335 hunters · 151 deer"), then the star and **Plan** (signed in). Notices, land
    changes and a Corps permit line stay on the row. Phones put the name on one line and "until … · where" under it.
  - **The user's own first:** their Going and Interested hunts on the bar come first, once (a second search with
    `marks`, skipped when My marks hides both). Shown friends' Going trips on the bar sit above the rows, with **Join**.
  - **10 at a time** with **Show 10 more of 138**, a **Filter by area** box (over 10 hunts), else "7 hunts at 7 areas";
    and **Open all in List ↗**, remembering the calendar (below).
- **The user's plans on the bars** (signed in): a bar holding a hunt the user marked, on days the mark covers, or one
  a shown friend plans, is ringed in the accent and its label starts with **✓ Going**, **★ Shortlist** or **👥 Sam,
  Lee** (the accessible name adds "you're going; friends: Sam").
- **This week's plans** (signed in): a strip above the bars, "My hunts & friends this week": the user's Going (✓) and
  shortlisted (★) hunts on these days, **⚠** on Going hunts that share a day with another, and shown friends' Going
  trips (👥, dashed). Each opens the plan sheet: the user's own to change it, a friend's to join.
- **A busy week folds:** past 18 bars over several animals, every section but big game (the profile's first animal
  group: Deer, Bear, Turkey) starts folded to its heading, a button with `aria-expanded` and a summary ("Squirrel · 9
  bars · 27 hunts · 9 areas").
- **With a group picked** (`animal_group`), its animals share bars under the group's heading and icon ("Small game"),
  the animals named before the place ("Squirrel, Raccoon · 12 areas").
- A note counts the matching hunts without published dates, which no day can show.
- **Empty:** "Nothing open this week" (or "Nothing opens / closes this week"), plus **Next opening: Sat, Sep 12**.

#### All hunts, by month

- **A cell per day,** Monday first, the days of the month before or after dimmed; never a list of areas. The top of a
  cell holds the user's plans (✓ Going, **⚠** when two Going hunts share the day, ★ Shortlist, 👥 friends, the first
  friend's name on desktop); its foot what changes that day first, **▲ 3** opening and **▼ 2** closing, then (desktop)
  "1,240 open" muted. **Opens** or **Closes** keeps only that change, so steady days are blank. Each cell is a button
  (at least 64px, 84px from 48em) whose name says it all ("Saturday, Sep 12: 1,240 hunts open, 3 opening, you're
  going on 1 hunt").
- **Busy month:** when a day has over 30 hunts open, a bar offers ways to narrow it: **Within 50 mi** (with a
  location), **Deer** (no animal picked), **Opens only**, **Switch to My hunts** (signed in).
- **Empty:** "Nothing open this month" (or opens / closes), with **Next opening** when one comes later.

#### The drawer: a day

A tap on a month's day (or a day in My hunts' header) opens the **drawer** (right on desktop, a bottom sheet on phones,
`Escape` closes it), titled with the day ("Sat, Sep 12"). The calendar stays put. Week bars open in place (above), never
in the drawer.

- **Plans first:** the user's Going and shortlisted hunts on that day ("✓ Going · Allatoona WMA · Deer · Archery ·
  Sep 12–16", with **Plan**) and shown friends' trips ("👥 Sam · Going · Piedmont NWR …", with **Join** when the user
  isn't going).
- **A busy day** (over 15 hunts) lists its **kinds of hunt** first, big game first: "**Deer · Firearms** — 65 hunts ·
  40 areas · opens ▸". A kind opens its hunts, with **All of Sep 12** to go back.
- **A quiet day** (15 hunts or fewer) shows each kind's hunts at once.
- **Hunts** are the List's cards (star, Plan button, friends' bubbles, Details), **10 at a time** with **Load 10 more**,
  a **Filter by area** box (over 10 hunts), and **Open all in List ↗**: the List view of those hunts on those days,
  remembering the calendar (below).
- **Back to calendar:** "Open all in List" remembers the calendar's search for the browser tab (sessionStorage, never
  the URL). The List then starts with **← Back to calendar · Sep 7 – 13, 2026**; on the Map view it sits at the top
  left, under the base map switch. Opening the calendar, **Clear all**, a quick filter or the side switch forgets it.
- **My hunts' day** shows only the user's and friends' plans, and **Browse available hunts on Sep 12 ▸**, which opens
  All hunts on that day's week.

#### My hunts (`cal=mine`)

The user's own plan: only their Interested and Going hunts (never Ignored ones), and the shown friends' Going trips.

- **The search's filters step aside:** no sidebar, no filters button, no quick filters and no active chips; only the
  header's hunt year and **Both | Going | Interested** apply, so a forgotten filter can't hide a planned hunt.
- **Month** (the default): the month's weeks (4–6) stacked, each a strip with its own day header; **Week**: one strip.
  Each day in a header is a button opening that day in the drawer. A week with nothing shows one thin "Nothing
  planned" row.
- **One bar per hunt and range of days,** not grouped: a mark with days (several batches) draws each range; one
  without draws the whole hunt. Under a heading per animal; sorted by first day, then title and place.
  - **Label:** weapon, place, status, then where it really runs ("Archery · Allatoona WMA · Going · your days Sep
    12–16"), then **w/ Lee** when shown friends go on the same hunt on some of the same days, and **⚠ Overlap** first
    when a Going hunt shares a day with another.
  - **Going is solid, Interested outlined** in the weapon colour; the label always says which (rule 7).
  - **Two targets per bar:** the place's name in the label links to the hunt's area page (Seasons tab); a hunt
    without a public land links to the List for its place, animal and weapon (no weapon when the booklet names none)
    on the bar's range, remembering the calendar (**← Back to My hunts · September 2026**). The bar itself, in the day
    columns, is a button ("Change days: …", with the word Going or Interested when it fits and a calendar icon).
  - **A bar's small calendar:** the button opens a popover on desktop, a bottom sheet up to 48em: the area link,
    **Interested | Going**, a one-month day picker (Whole hunt, All weekends, or days), and **Save**. A close button
    leaves without saving; **Invite friends, more…** hands what was picked to the full plan sheet. It closes before
    saving and focus returns to the bar; a failed save puts the bar back and says "Could not save your mark".
- **Friends' trips:** under their own heading (👥 "Friends' trips"), shown friends' Going trips on hunts the user hasn't
  marked, as dashed bars: the place's name links to its area page, and the dashed bar, reading **Join Sam**, opens the
  plan sheet on that hunt, Going, with the friend's days picked: **join in one step**.
- **My season** (beside the calendar on desktop, 20rem; a **Calendar | My season** tab on phones):
  - the season in numbers: "3 going · 84 days · 1 with friends · 1 interested";
  - each clash as a yellow card, "⚠ Overlap Nov 7", naming both hunts, with **Fix** (the later hunt's plan sheet);
  - **Going**, each with **Plan** and "w/ Lee" when friends go too;
  - **Interested**, each with **Pick days** (the plan sheet set to Going);
  - names link to their area pages, and the buttons never shrink beside a long name;
  - **Friends' trips you can join**, each with **Join**.
  - at the foot, **Export .ics** ("Your Going hunts, as a file for your phone's calendar"): the account menu's **Add
    my Going hunts to my calendar** file (see Hunt marks), every hunt year's Going hunts. Disabled without any.
- **No search:** the bars come from the user's marks (`['marks']`) and friends' marks (`['friend-marks', season]`),
  so a mark changed anywhere shows at once. A note counts marked hunts without published dates.
- **Empty:** "No Going or Interested hunts in this hunt year" (or only the choice) with **Find hunts to mark**; a week
  or month with nothing offers **Next planned: Sat, Sep 19**.

#### Availability (`cal=availability`)

The days the user can hunt, less the days their Going hunts book, and the hunts open on them. Signed in only.

- **Free days are private** (rule 1): they live on the account (`free_days`), never in the URL, offline storage or a
  friend's view, and are dropped on sign-out. Days before today drop away; days go up to two years ahead.
- **Picking:** each day in a week's header is a toggle. The first tap picks the first day (outlined, "From Dec 24 · now
  pick your last day", and the hint reads "Free from Thu, Dec 24. Now pick your last free day."); the second tap, in
  any month and in either order, marks every day between. A free day tapped again comes off. Escape or **Clear**
  drops a first day waiting. Days before today and outside the hunt year can't be picked. A toggle's name starts with
  what it shows: "Thu 24 Dec: free", "Mon 28 Dec: booked, Allatoona WMA", "Tue 22 Dec: not marked".
- **Free days** in the header are bold, tinted and underlined in the accent (today is tinted only).
- **Toolbar:** as My hunts, plus **All weekends** (every Saturday and Sunday shown, from today) and **Clear** (every
  free day shown comes off).
- **Each week:** a **Free** section first, one outlined accent bar per run of free days ("Dec 24 – Jan 3 · 11 days",
  the bar reading "129 hunts"; ‹ › when it runs on beyond the week). The whole row links to the List on the run's dates
  with the search's animal and other filters (a run that has begun starts today), remembering the calendar (**← Back
  to Availability · December 2026**). Then the Going hunts, as on My hunts (no Interested, no friends). A week with
  neither says "No free days marked".
- **Going hunts book their days:** a mark's own days, else the whole hunt. Booked days come off the free runs (a run
  split in two around them); dropping the hunt gives them back, since the saved days stay whole.
- **Counts:** each run counts the hunts open on some day of it under the search's animal and filters, the same number
  the List shows on those dates (`POST /api/hunts/calendar/ranges/search`).
- **My free dates** (beside the calendar on desktop, 20rem; a **Calendar | My free dates** tab on phones):
  - "10 days free · 1 day booked" (free from today on; booked counts the hunt year's Going days);
  - the **Animal** picker (it changes the search, so All hunts, the List and the Map follow), and the search's other
    filters as the List's chips with **Clear all** (the animal stays);
  - a yellow card for each Going hunt longer than a week marked for the whole hunt that books free days ("Northern
    Zone takes 9 free days"), with **Pick days** (the plan sheet);
  - **Hunts on your free days:** a row per run, its label and **Show 129 hunts** (or "No hunts");
  - empty: "Mark your free days on the calendar to see the hunts open on them."
- **Saving:** a change shows at once and is sent in order; a failed save puts the days back and says "Could not save
  your free days. Try again." Screen readers hear "Free December 24 to January 3, 129 hunts" after the second tap.

### Harvest results (`/harvest`)

Georgia DNR's check-in results themselves, one row per statistic, season by season since 2019, as reported (rule 9).
Screenshots: `harvest-phone.png`, `harvest-desktop.png`.

- **Header:** the year picker becomes **Harvest season** (latest with results by default); no view toggle.
- **Getting there:** the switch's **Harvest** carries Animal (Deer or Bear), Weapon and the map's public land. It opens
  the season before the hunt year (2026 hunts → 2025 results), because a hunt year's results come after it. Public land
  or Statewide leads back with the same filters (Statewide drops the areas).
- **Filters** (sidebar on desktop, drawer elsewhere): **Animal** Deer | Bear (default Deer; switching clears the
  others), **Weapon**, **Area** (public lands, plus places without one by name), **Hunt type** (Youth, Bonus,
  Specialty, Hunt & Learn, Mobility-Impaired; a row must have all picked), and **Compare with** another season.
- **Source note** above the results: DNR's WMA Hunt Summaries; hunters are check-ins (one person in three hunts counts
  three times); success is harvest ÷ hunters, so it passes 100% on bonus hunts.
- **Summary line** "455 results in 2025–2026", then four **tiles** over every matching row: Hunter check-ins, Deer (or
  Bears) harvested with bucks · does, Success (all harvest ÷ all check-ins), Areas.
  - **Compare:** the changes (▲/▼ %, success in points) count only the areas both seasons report, and say so ("Changes
    compare the same N areas in 2024–25"). About one area in ten joins or leaves the data each season, so raw totals
    would partly measure coverage.
- **Sort:** best success (default), most hunters, most harvested, area A–Z, dates. Desktop table headers sort (numbers
  highest first on the first click); phones get a Sort select beside a Deer | Bear control. Rows nobody checked in sort
  last on success, "Whole season" rows last on dates.
- **Desktop table:** Area (with type badge and a place link, below), Hunt (weapon · tags, DNR's own label dimmed
  under it), Dates ("Whole season" when DNR reports the weapon's season as one), Hunters, Bucks, Does, Total, Success
  (with a small bar; "—" when nobody checked in). Bears: Hunters, Bears, Success (DNR doesn't split them by sex).
- **Card:** the same figures in one line: "38 hunters · 60 deer (21 bucks, 39 does)" and success.
- **Place link:** a public land's row links to its **Area page**, on the Harvest tab (and Bear, for bear rows). A
  place without a public land gets **"Hunts here this year"**: the search filtered to that place and animal, any
  dates.
- **"Not in our booklet"** (dimmed) marks a row that matches none of our hunts, in seasons we have a booklet for.
- **Empty states:** a season DNR hasn't published ("No results for 2026–2027 yet", with a button to the latest); a
  season without bear figures (2019 and 2020: "No bear figures for 2019–2020"); no rows matching the filters.
- Not yet: a map coloured by success, and export.

### Area page (`/area/$publicLandId`)

One public land: where it is, its seasons this hunt year, and what DNR reported there. Screenshots: `area-phone.png`,
`area-desktop.png`.

- **Getting there:** "Area page" on a hunt card, the location name in the desktop table, the map popup, and a harvest
  row. URL state: `season` (hunt year; latest by default), `tab` (`seasons` default, `harvest`, `notes`) and `animal`
  (Deer, Bear or Turkey) for the Harvest tab; absent means the first the area has figures for, in that order.
- **Header:** Back (to the previous page, or the search when the page was opened directly), the area's name, the
  **Hunt year** picker, account and ⋮ menus.
- **Layout:** desktop has the map on the left (360–520px) beside the content; phones and tablets have a 200px map on
  top. On every screen size an expand toggle fills the window with the map (a dialog; Escape or the toggle shrinks it):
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
- **Summary:** type badge (plus the violet **Archery only area** badge when the season's hunts carry it, and a grape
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
- **Summary:** renders the full untruncated area name (even when long tract names truncate in the top bar), type/feral-hog badges, counties, season count, DNR facilities, Corps info, and Directions/Search actions.
- **Seasons tab:**
  - a **timeline**: one row per animal · weapon, bars from August to May (wider when a hunt falls
    outside), today as an orange line. Each bar is a button whose dates show in a tooltip on hover, keyboard focus
    or a tap (Escape or a tap elsewhere closes it), and the same text is its accessible name. Below 48em each
    row's name sits above its bar and only the first six rows show until "Show all N rows": `area-timeline-phone.png`;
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
- **Booklet page** is text: the DNR booklet PDF isn't hosted anywhere we can link to.
- **Unknown area:** "We don't know this area", with a way back to the search.

### States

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

### Accounts and the admin area

Public search needs no account. Accounts exist for staff who correct the imported data, and for hunters who mark
hunts and have friends. They are invite-only today (staff invite people, and users invite friends);
a server setting (`SIGNUP_MODE`) opens registration later without design changes.

- **Sign-in pages** (`/login`, `/forgot-password`, `/reset-password`, `/accept-invite`, `/register`): one centred card
  under the site name, with "Back to hunt search" below it.
  - Sign in: Google/Microsoft buttons (only those configured), then email and password. Accounts with an
    authenticator app get a second step for the 6-digit code, or a backup code. There are no passkeys: a passkey let
    staff count as having MFA while their password alone still signed them in.
  - Notices at the top of the card: password saved, email verified, signed out, admin session expired.
  - Forgot password gives the same answer whether or not the account exists.
  - `/register` redirects to sign-in while accounts are invite-only.
- **Account and security** (`/account`): stacked sections for profile, friends (see Friends), search, authenticator app (QR code, then backup
  codes), password, linked Google/Microsoft accounts, signed-in devices, and delete account.
  - **Search:** a **Remember my last search** switch (turning it off also forgets the saved search) and **Forget my
    saved search** (disabled when there is none; toast "Saved search forgotten.").
  - MFA is required only for staff (anyone with admin-area access); for everyone else the authenticator app is
    optional. Staff without one see a "One more step" banner here ("Enter your password below, then set up an
    authenticator app"), with the Authenticator app section moved right under it; arriving from `/admin`
    (`?mfa=required`), its password box has the focus. The admin area stays closed until they set it up.
  - A button never waits silently for input. Buttons that need the current password (Set up an authenticator app, New
    backup codes, Turn off, Delete my account) stay enabled; pressed with the box empty they send nothing, show "Enter
    your password first" on the box and focus it. The box's label says what it is for: "Your password (to turn the app
    on)" or "(to change the app)".
  - MFA counts per sign-in, not per account: staff who signed in with Google or Microsoft (which skip the code step)
    see "Confirm it’s you" here, with a field for a 6-digit code or a backup code. Once confirmed, the admin area
    opens; `/admin` sends them here until then.
  - Code errors say what to do, never "Something went wrong". This covers a wrong code, too many tries (locked for a
    while, or sign in again), and an app the server can no longer read because its secret changed ("Ask an
    administrator to reset your app"). An administrator resets it with `user:reset-mfa`.
- **Admin area** (`/admin`): header plus a side navigation filtered by the user's permissions (a drawer on phones).
  Admin sign-ins last 12 hours, then staff sign in again. Every page has a title and a one-line description; lists are
  plain tables that scroll sideways on phones.
  - **Overview:** hunts, staff edits and staff edits with newer booklet data per hunt year (each count links to the
    filtered list), public lands without a map location, the latest import (updated and added rows).
  - **Hunts** (`/admin/hunts`): hunt year, text search, Booklet / Staff edit filter and a "Newer booklet data
    waiting" checkbox, all in the URL; 50 rows a page. Rows with waiting data get a "Newer booklet data" badge. A row
    opens the edit page.
  - **Hunt edit** (`/admin/hunts/$id`, `/admin/hunts/new`): one form (place, animal and weapon, dates, tags, notes,
    booklet page and text). Saving makes the row a "Staff edit", which booklet re-imports keep. Revert to booklet
    and Delete ask for confirmation. If someone else saved first, an alert says so and offers Reload. A history
    timeline below the form lists past changes.
    - **Booklet** panel (beside the form from 75em, under it on smaller screens; hunts with a booklet listing only):
      **Our text** is the same listing hunters see, the hunt's lines marked; **Printed page** is a picture of the
      booklet's page with each of the hunt's lines outlined in the accent colour, a page switch ("Page 30 · Page 31")
      when the listing runs over several, Zoom in / Zoom out and "Open full size" (a new tab). A staff-edited hunt
      shows the booklet's line, "Staff corrected this hunt; the booklet printed:". Without pictures on this server:
      "This server has no page pictures for the 2025–2026 booklet. Attach its PDF on Booklet imports." Hunters never
      see the pictures.
    - **Newer booklet data:** when a later import printed this staff-edited hunt differently, an alert above the form
      names the import ("Import #12 (date) has newer booklet data for this hunt") and shows a table: field, this hunt,
      the import. Changed fields come first, the import's value highlighted; "Show all fields" adds the rest. "Use the
      import's data" (asks first) makes it a booklet row again; "Keep this hunt's values" dismisses that version for
      good. Each button shows only with its permission. Only the latest import's version waits.
  - **Public lands** (`/admin/public-lands`, `/$id`, `/new`): name, type, counties, zones, map point; map shapes are
    uploaded as GeoJSON per source and previewed on a small map.
    - The list has an **Outline** column and filter: Published, Guessed (a parent WMA's or a cut outline), Worked out
      (a Corps lake's land from federal maps), Staff (an upload) or None, so staff can work through the guesses (a
      Corps lake's hunting areas read off its maps count as Published). A
      Corps outline's row on the edit page has a cyan "Worked out from federal maps" badge and suggests uploading the
      project's hunting areas.
    - On the edit page the published outline is the row "Published outline (Georgia DNR)"; a guess adds an orange
      "Guessed: please check" badge and a line saying what it really shows. **Remove** asks first ("Hide the published
      outline?") and hides it for good, data updates included; an alert then offers **Restore published outline**.
      Any upload replaces the published outline (staff shape wins), and removing the upload brings it back.
      Screenshot: `admin-land-outline-desktop.png`.
    - **Amenities** (below the shapes): DNR's values in one line ("DNR: Camping, Boat ramp · DNR page", or "DNR
      doesn't list this land"). **Set by staff…** opens a form started from DNR's values (Camping, ADA access, Boat
      ramp checkboxes; DNR page and Nearby lodging links, web links only). Saved values carry a violet "Set by staff"
      badge with who and when; a new fetch from DNR never changes them, and **Use DNR's values** (asks first) goes back.
    - **Feral hogs** (below Amenities): the rule in one line, then the whole land and each of its sections (booklet
      location names) with what it resolves to ("Has hogs (staff)", "Has hogs (from the booklet)", "Unknown: no hog
      hunts") and its hog hunt count, a **Use the evidence / Has hogs / No hogs** control and, for a mark, a Note. A
      section's mark beats the land's. **Booklet evidence** quotes up to five lines ("2026 booklet p. 112, Oaky Woods
      WMA: Feral hogs may be hunted with dogs."). A line above **Save feral hogs** says what saving does ("Adds 9 hog
      hunts in the latest season", "Removes 20 hog hunts; 2 marks on them go too"); when people's marks would go it
      asks first. Saving rebuilds the land's hog hunts for every hunt year. Screenshot:
      `admin-land-feral-hogs-desktop.png`.
    - The list has a **Hogs** column and filter: Has hogs, From the booklet, No hogs, Unknown.
    - **New and expanded** (below Feral hogs): the land's flags, as on the page below.
  - **New and expanded land** (`/admin/public-lands/changes`; nav item "New and expanded" with a sparkle, counting the
    latest hunt year's import flags nobody has kept or removed): every flag, newest hunt year first, with Land (link
    to its edit page), Change (kind and its sentence), Hunt year, Acres ("6,818 → 7,589 ac"), Found by ("Found by the
    import" / "Added by staff") and a status badge (**To review**, **Shown**, **Removed**). **Keep** marks an import
    flag looked at; **Remove** asks first ("the next booklet import keeps it removed"); **Restore** puts it back. A
    switch shows only the latest year's import flags, the yearly review after a new booklet (`?review=true`). **Add a
    flag**: land, New or Expanded, first hunt year (held years and the next), acres before and after (after must be
    more), a note hunters see, and DNR's link. Screenshot: `admin-land-changes-desktop.png`.
  - Hog hunts made by the rule show in **Hunts** with a grape "Hog rule" origin badge (and filter); their edit page
    says "Made by the feral hog rule", links to the land's hog section, and is read-only (change the season or the
    land's mark instead). Corps hunts likewise get a teal "Corps rule" badge (and filter); their edit page says "Made
    from a Corps project's rules", links to the Corps lakes source, and is read-only.
  - **Lookup lists** (`/admin/lookups?kind=`): tabs for animals, weapons, counties and zones, each entry with its use
    count; Rename, Merge into… (fixes duplicate spellings) and Delete (only when unused).
  - **Booklet imports** (`/admin/imports`): upload a PDF (the AI gap-filling switch is off by default) and the history,
    with each import's warnings, including the staff edits it kept. The table counts rows updated (same hunt, same id),
    added and merged away.
    - **Page pictures:** each hunt year's booklet with its stored pictures ("92 pages", or "None"). A year without
      them has **Attach PDF** (staff who may import): it takes only the very booklet that year's hunts came from,
      draws its pages in about a minute, and says "92 pages stored". An import draws them by itself.
  - **Data sources** (`/admin/data`): every published source the site loads besides the booklet (today WMA hunt
    summaries, turkey harvest (Game Check), the bear harvest summary, WMA amenities, land outlines and their marked areas, the Corps of Engineers lakes, the deer rut map, the acorn survey and its routes, and the CWD Management Area), with the seasons held (springs for
    turkey: "Springs 2022–26 (5)"), when it was last applied and how (Fetched by …, Seed file, Restored, Checked automatically),
    when the daily check last looked, and a **State** badge with its detail underneath (no tooltip, so phones read it
    too): "N to review" (blue: staged loads waiting), "Check failing" (red: three failures in a row, with the error and
    when it last worked), "Look at the source" (orange: the page changed in a way the check couldn't read), "Expected"
    (yellow: DNR usually has the next season out by now), "Up to date" (green) or "Not checked" (gray). The admin menu
    shows the number of sources waiting for review beside "Data sources". The booklet is listed too, linking to
    Booklet imports. Below, **Place spellings**: how a source names one of our places, each with Remove.
    - **Source page** (`/admin/data/$key`): the State badge, when it was last checked and, where this server checks
      sources, **Check now** (a toast says what it found; a load it staged opens). Then "Fetch from Georgia DNR" (a season, defaulting to the last one DNR has
      summed up; for turkey a **Spring**, defaulting to the last finished one, with its hunt year underneath; it says
      the source is asked slowly; a spring still running previews with an error and can't be applied), then every load, newest first: when, season, how, changes
      (`+3 · ~2 · −1 · 40 same`), status (Waiting for review, Applied, Replaced, Discarded), with Review/Preview,
      Restore (applied and replaced loads) and Seed file (a load that writes two files, land outlines, has one link each:
      "Seed file: Outlines", "Seed file: Marked areas"). Land outlines are fetched whole, with no season: the load page
      has a row per land (source, outline kind, what it shows, area in square miles, marked areas) and warns about
      lands left without an outline and lands where staff's shape keeps the change from showing. A source staff keep by hand (the CWD counties) has "Edit the
      list" instead of a fetch. The deer rut map has "Fix a county" and **Upload a file**: the committed JSON or a
      CSV (`county,peak_start,low_sample`, the format spelled out above the picker); a CSV also asks for the map's name,
      key ("A new key keeps the old map stored, to restore") and DNR link, filled in from the map in use. "Upload and
      preview" opens the load page (one row per county that changes, Peak week and Less certain). Screenshot of
      that preview: `admin-rut-upload-desktop.png`. The bear harvest summary has "Type a summary" and **Upload a
      file** (DNR's PDF, with its season and "DNR's link to the PDF"): the tables are read only where that is certain,
      and the rows the reader couldn't place come back blank, listed in the load page's errors ("Type these counties
      from the PDF: Dawson"), whose **Finish in the form** button opens the form on that load.
    - **Edit page** (`/admin/data/$key/edit`, CWD): starts from the list in use. DNR page and "As of" date, then each
      county with the day DNR announced it (optional) and a remove button; "Add a county" suggests Georgia's
      counties. A line says what changes ("+ Brooks · − Coffee"). "Preview changes" opens the load page, whose rows
      name each county's public lands and whose facts count the deer hunts gaining or losing the notice. Screenshot:
      `admin-cwd-preview-desktop.png`. For the rut map: "Find a county", then each county's peak week (a select of
      the map's weeks, "Nov 3") and a Less certain switch; the line says what changes ("Appling: Nov 3 → Nov 10"),
      and "Preview changes" stays off until something does. For the acorn survey ("Enter a survey"): a **Survey year**
      select (the held years, newest first, after "2027 (new)"), Surveyed on and DNR's PDF, a "Paste from a
      spreadsheet" box with Fill in ("Filled 25 rows. Not found: …"), then the grid: one row per route, then each
      region and North Georgia, a Good/Fair/Poor/— select per column; a line counts the ratings typed. A new year starts
      from the route table with nothing rated. Screenshot: `admin-mast-form-desktop.png`. Acorn survey routes ("Edit
      the routes"): each route's name, WMA, or counties (which make it a region route and disable the WMA), a remove
      button and "Add a route"; the line says what changes ("+ Burnt Mountain · 1 changed"). For the bear harvest
      summary ("Type a summary", or "Finish in the form" from a staged PDF read, which says "From load #12"): a
      **Season** select (the held seasons after "2026 (new)"; a new season starts from the latest one's counties and
      WMAs with nothing typed), DNR's PDF link, "Paste from a spreadsheet" (a name, then legal female and male), a line
      listing the rows still to type ("2 rows to type from the PDF: Dawson, Fannin", or "Every row is typed."), then
      two tables, Counties and WMAs: legal Female and Male per row (blank rows highlighted yellow), "Sum of rows", and
      the PDF's SubTotal row typed underneath, with "Rows add up" (green) or "Rows don't add up to the SubTotal row"
      (red); WMAs have a remove button and "Add a WMA". Screenshot: `admin-bear-form-desktop.png`. For the Corps of
      Engineers lakes: a line asking to type only what a project's published rules say, then one collapsed item per
      project ("Hartwell Lake · 2 hunts"); opened: project name, public land (suggests our lands), rules as of, phone,
      hunting page, a Permit box (Needed / Needed in some areas / Not needed / The rules don't say, in brief, where to
      get it), rules one per line, **Hunts the rules allow** (animal, only weapon (blank: Georgia's), during another
      animal's seasons, note; remove; "Add a hunt"), sources one per line and "Remove this project"; "Add a project"
      below. The load page has a row per project and counts the latest hunt year's Corps hunts before and after.
    - **Load page** (`/admin/data/loads/$id`): the status, count badges (added, changed, removed, unchanged), facts
      (rows from the source, statistics to store, hunts they describe), errors in red ("this load can’t be applied",
      Apply disabled) and warnings in yellow ("Check before applying"); Apply, Discard and Preview again (and, for a
      bear summary, Finish in the form / Edit in the form). A stale
      preview shows "Another load was applied since this preview" with Preview again. **Not matched** lists names that
      matched none of our places, each with a "Match to…" place picker and "Not one of ours": either saves a spelling
      and previews again. **Matched loosely** shows each name, its place and how. The changed rows table filters by
      kind and shows a changed cell's old value struck through before the new one. Then the archived source files.
      Nothing reaches the public site before Apply. Screenshot: `admin-data-load-desktop.png`.
  - **Users** (`/admin/users`): every account with role, status (Active, Invited, Awaiting approval, Disabled),
    sign-in methods and a note when MFA is missing. Invite (email, name, role) opens a dialog. Row menu: Approve,
    Send a new invitation, Change role…, Signed-in devices… (with Sign out everywhere), Disable… (optional reason) or
    Enable, Delete…. Your own row has no menu, only a link to your account page.
  - **Change history** (`/admin/audit`): every staff change, filterable by kind, with before/after details.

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
     POSTed so it stays out of request URLs and logs.
   - A shared link includes it only if the user opts in, and then rounded to about 1 km.
   - Friends see each other's names, sign-in photos and (unless turned off) marks, never an email address or phone
     number. Finding someone needs their exact email or phone, or their consent to be found by name.
   - Free days (the calendar's Availability) are the user's alone: never in the URL, offline storage or a friend's
     view.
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
   the bare address, so a link always wins.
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
8. **Accounts stay out of the hunter's way.** Public pages never need sign-in, never load the sign-in code, and show
   no sign-in entry while accounts are invite-only. Hiding a control is never the security: the API checks every
   permission.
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
10. **Rut dates are estimates, labelled with their source.** Wherever stages show (filter help, area panel, County map),
    the text says they are estimates from Georgia DNR's county rut map and offers "About the rut map". Stages are our
    two-week estimate around each county's own peak week, never an average across an area's counties; low-sample
    counties carry "Less certain" (or a hatch on the map), so colour is never the only signal.
11. **Other states stay possible.** Everything Georgia-specific lives in one profile
    (`API/src/config/profiles/georgia.ts`), and the Web takes its vocabulary from the API. Don't name Georgia in more
    places than the title.

## Where it's going

This file describes what has shipped. Planned work, its status and build order are in
[docs/plans](docs/plans/README.md), and the open design questions (brand, booklet links, season alerts, onboarding,
more states) are in [one plan there](docs/plans/2026-12-design-open-questions.md). Finished plans are in
[docs/history](docs/history/README.md).

## Where things live (for implementation)

| Area                                     | Files                                                                                                                                                                                                                                           |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page layout and views                    | `Web/src/pages/SearchPage.tsx`; the frame shared with harvest results: `Web/src/components/layout/FilteredPageShell.tsx`                                                                                                                        |
| Header, year picker and ⋮ menu           | `Web/src/components/layout/`                                                                                                                                                                                                                    |
| Filters                                  | `Web/src/components/filters/`                                                                                                                                                                                                                   |
| Cards, table, results                    | `Web/src/components/results/` (harvest labels: `harvest.ts`)                                                                                                                                                                                    |
| Map                                      | `Web/src/components/map/HuntMap.tsx`, `Web/src/map/`                                                                                                                                                                                            |
| Calendar                                 | `Web/src/components/calendar/`, `Web/src/calendar/` (week and month, spans, My hunts' bars `mine.ts`, Availability `free.ts`, weapon colours), `Web/src/state/calendarReturn.ts` (Back to calendar), `Web/src/components/icons/AnimalIcons.tsx` |
| County map (Statewide)                   | `Web/src/components/map/ZoneMap.tsx`, `Web/src/map/zones.ts`                                                                                                                                                                                    |
| Public land / Statewide / Harvest switch | `Web/src/components/layout/ScopeSwitch.tsx`                                                                                                                                                                                                     |
| Harvest results page                     | `Web/src/pages/HarvestPage.tsx`, `Web/src/components/harvest/`, `Web/src/harvest/` (URL state, rows, labels, links)                                                                                                                             |
| Area page                                | `Web/src/pages/AreaPage.tsx`, `Web/src/components/area/`, `Web/src/area/` (URL state, seasons, timeline, harvest, rut)                                                                                                                          |
| CWD notice                               | `Web/src/notices/notices.ts` (wording), `Web/src/components/notices/` (badge, area banner), `Web/src/map/notices.ts` (county map outline)                                                                                                       |
| Bear and turkey harvest around an area   | `Web/src/nearby/nearby.ts` (wording, table column), `Web/src/components/nearby/` (card line, detail, area panel)                                                                                                                                |
| Corps of Engineers lakes                 | `Web/src/corps/corps.ts` (wording), `Web/src/components/corps/CorpsProject.tsx` (card line, Details, area panel), `Web/src/admin/corps.ts`, `Web/src/pages/admin/data/CorpsForm.tsx`                                                            |
| Feral hogs                               | `Web/src/hogs/hogs.ts` (card line), `Web/src/components/area/AreaFeralHogs.tsx`, `Web/src/admin/feral-hogs.ts`, `Web/src/pages/admin/lands/FeralHogsSection.tsx`                                                                                |
| Deer rut                                 | `Web/src/rut/rut.ts`, `Web/src/components/rut/` (filter, lines, About dialog), `Web/src/map/rut.ts` (County map layer)                                                                                                                          |
| Theme                                    | `Web/src/app/themes.ts`, `Web/src/styles.css`, `Web/index.html`                                                                                                                                                                                 |
| URL state (filters)                      | `Web/src/search/schema.ts`                                                                                                                                                                                                                      |
| Animal groups, Specialty, clusters       | `Web/src/search/animals.ts`, `Web/src/search/specifics.ts`, `Web/src/search/clusters.ts`, `Web/src/components/results/ClusterCard.tsx`                                                                                                          |
| Sign-in pages                            | `Web/src/pages/auth/`, `Web/src/components/auth/`                                                                                                                                                                                               |
| Account page                             | `Web/src/pages/account/`                                                                                                                                                                                                                        |
| Admin area                               | `Web/src/pages/admin/`, `Web/src/admin/` (queries, shared admin UI)                                                                                                                                                                             |
| Account menu                             | `Web/src/components/layout/AccountMenu.tsx`                                                                                                                                                                                                     |
| Hunt marks and My marks                  | `Web/src/components/marks/`, `Web/src/marks/` (queries, writes, labels, harvest filter)                                                                                                                                                         |
| Friends                                  | `Web/src/pages/FriendsPage.tsx`, `Web/src/friends/` (queries, writes, people helpers), `Web/src/components/UserAvatar.tsx`, `Web/src/pages/account/FriendSettingsSection.tsx`                                                                   |
| Friend bubbles, mark days                | `Web/src/components/friends/FriendBubbles.tsx`, `Web/src/friends/friendMarks.ts`, `Web/src/components/marks/PlanHuntModal.tsx`, `Web/src/components/marks/DaysPicker.tsx`, `Web/src/calendar/conflicts.ts`, `Web/src/marks/days.ts`             |
| Hunt invites                             | `Web/src/components/marks/PlanHuntModal.tsx`, `Web/src/components/friends/HuntInvites.tsx`, `Web/src/friends/useInvites.ts`, `Web/src/friends/invites.ts`                                                                                       |
| Trips                                    | `Web/src/pages/trips/`, `Web/src/components/trips/` (plan, map, placer, pin sheet and card), `Web/src/trips/` (stops and words `plan.ts`, New trip `newTrip.ts`, queries `useTrips.ts`, sun, `.ics`)                                            |

Before calling a change done, run `npm run check` (unit tests) and `npm run test:e2e` (phone and desktop) from the repo root.
