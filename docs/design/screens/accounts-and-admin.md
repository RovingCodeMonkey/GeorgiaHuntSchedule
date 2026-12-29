# Accounts and the admin area

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

Public search needs no account. Accounts exist for staff who correct the imported data, and for hunters who mark
hunts and have friends. Anyone can create one, from the header's Sign in button; staff are always invited. A server
setting (`SIGNUP_MODE`) can close registration, or have an admin approve each new account.

- **Sign-in pages** (`/login`, `/forgot-password`, `/reset-password`, `/accept-invite`, `/register`): one centred card
  under the site name, with "Back to hunt search" below it.
  - Sign in: Google/Microsoft buttons (only those configured), then email and password. Accounts with an
    authenticator app get a second step for the 6-digit code, or a backup code. There are no passkeys: a passkey let
    staff count as having MFA while their password alone still signed them in.
  - Notices at the top of the card: password saved, email verified, signed out, admin session expired.
  - Forgot password gives the same answer whether or not the account exists.
  - **Create an account** (`/register`, from "New here? Create an account" on Sign in): one line on what an account is
    for ("Mark hunts, plan with friends and keep your search on every device."), Google/Microsoft, then name, email and
    password twice. A name is at most 60 characters with no web address: it stands in the emails its owner sends.
    Under the button, a small line links the [Terms and Privacy pages](about-pages.md). No age is asked.
    Screenshot: `register-phone.png`.
  - **Check your email** follows, the same whether or not the address already had an account, with "Didn’t get it? **Send it
    again**" and "Wrong email? **Start again**" (an empty form).
  - **The emailed link** lands signed in on the hunt search, with the toast "**Email confirmed.** You’re signed in." at the
    bottom right. A link that ran out leads to Sign in, which says so.
  - An account whose email is never confirmed is deleted after 7 days.
  - Whoever comes from a page that needs an account gets back to it, also by way of **Create an account** and back. An address outside
    the site is never followed.
  - While accounts are invite-only, `/register` leads on to sign-in, which has no "New here?" line. Until it is known, the page shows it
    is loading, and without signal it says so.
- **Link an AI assistant** (`/link-assistant`, where an assistant sends its user to connect): the assistant is named by the host of its
  verified address, never a name it gives itself, with an orange warning for an app on one's own computer. Two choices, neither
  picked: **I review each plan on this site** (ends linking and shares nothing) or **I approve plans in the chat**, which lists what
  the assistant can and cannot do. **Continue**.
  - It is asked every time, also for an assistant that is linked already: the one asking can be someone else's on this computer.
  - It says whose account it is, as someone else may have signed in on this computer: "This links it to **Sam Carter**’s account
    (sam@example.org)."
  - A link that lacks its signed part, or a request that ran out, shows no name and no choices: "This link is incomplete, so there is
    nothing to approve here." or "This request to link has expired.", to start again from the assistant, and a link to the guide.
- **A page left open for someone who signed out since**, on a shared computer, changes nothing for whoever is signed in now, on every
  page behind sign-in. A tap says "Someone else is signed in here now. Sign in again to go on.", and the page turns into theirs: what was typed, an open form and a new
  key on the screen are gone. It also turns into theirs as soon as it is looked at again. Signing out there is in [Trips](trips.md).
- **Account and security** (`/account`): stacked sections for profile, friends (see [Friends](marks-and-friends.md#friends-signed-in-users)), notifications, home safe from your phone, asking nearby groups, search, authenticator app (QR code, then backup
  codes), password, linked Google/Microsoft accounts, linked assistants, signed-in devices, and delete account.
  - **Notifications** (about [trips](trips.md); not there on a site without its keys): this phone or computer by name ("Chrome on Android", "This phone · on since Dec 22") with
    **Turn on**, or **Send a test** and **Turn off**. Blocked or impossible, it says so and what to do. **Tell me about:** a **Check-ins** switch, and **Someone overdue**, with
    the badge "Always on" and no switch. While they are on, check-ins come there and not by email; someone overdue comes both ways. Each device is turned on by itself, and signing it out turns it off.
  - **Asking nearby groups** (about [trips](trips.md)): "Let others ask nearby groups if I’m overdue" and "Let nearby groups ask me if
    someone is overdue" (at most 3 requests a day), both off to start with. A card of its own, as these are strangers and not friends,
    with **Save nearby settings**.
  - **Home safe from your phone** (about [trips](trips.md)): the phone checks its owner in by itself when it gets home. **Set it up** makes a key and shows, this once, the address, the
    header name and the key with a **Copy** each, then numbered steps for **iPhone** (Shortcuts) or **Samsung or Android** (with the free app HTTP Shortcuts), open on the phone in hand.
    "Waiting for your phone…" turns into "Your phone last got through at 7:10 PM" by itself. Later only that line, **Make a new key** and **Turn off** are left.
    **Make a new key** asks first, as the old one stops working at once: **Keep the old key** or **Replace the key**. It says that this is a
    backup, that only the moment is sent and never where the phone is, and that it can be taken back for a day.
  - **Linked assistants** (not there while assistants are off and none is linked): each by its host (a **Local** badge for one on one's
    own computer), when it was linked and last used, **Unlink**, and its last change with **Undo**, which names any mark it left
    because the hunter changed it since.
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
    filtered list), public lands without a map location, the latest import (updated and added rows). When a new trophy list
    clashes with staff's scores, an orange alert on top ("3 areas clash with scores staff set") links to the choice.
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
    - **Trophy antlers** (below the shapes): "Imported list: 162 4/8″ non-typical, scored, firearms" with the list's
      name for the area and its date, or "No score for this area" with "Our estimate: ~118″" (or "From Rich Mountain
      WMA:") under it. **Set a score…** opens a form started from the score in effect: Score (inches), Eighths, What
      it is (Scored buck / Estimate), Taken with, Non-typical rack, and a required **Why (staff only)**. A line says
      what it does ("Effect: from 103rd to 59th of the 167 areas with a score."). Saved scores carry the violet "Set
      by staff" badge with who and when; **Use the list's score** (asks first; **Remove staff's score** when
      the list has no scored buck there) goes back. Screenshot:
      `admin-land-antlers-desktop.png`.
    - **Amenities** (below Trophy antlers): DNR's values in one line ("DNR: Camping, Boat ramp · DNR page", or "DNR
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
    - **Background work:** under the form, a card for each booklet that is being read or was in the last day, whoever sent it. While it runs:
      "Reading page 40 of 112" with a bar, "Finding the hunts", "Saving", "Drawing page 12 of 92". Then what changed ("1,088 updated", "3 staff edits kept"), with the rows to
      download (Excel, CSV); or in red why it failed, with the failed checks and missing areas. Leaving the page stops nothing. A toast says when it ends.
      A second import of the same year is refused while one runs.
    - **Page pictures:** each hunt year's booklet with its stored pictures ("92 pages", or "None"). A year without
      them has **Attach PDF** (staff who may import): it takes only the very booklet that year's hunts came from,
      draws its pages in the background in about a minute, and says "92 pages stored". An import draws them by itself.
  - **Data sources** (`/admin/data`): every published source the site loads besides the booklet (today WMA hunt
    summaries, turkey harvest (Game Check), the bear harvest summary, WMA amenities, land outlines and their marked areas, the Corps of Engineers lakes, the deer rut map, the acorn survey and its routes, the CWD Management Area, the Deer Registry and the trophy antler records), with the seasons held (springs for
    turkey: "Springs 2022–26 (5)"), when it was last applied and how (Fetched by …, Seed file, Restored, Checked automatically),
    when the daily check last looked, and a **State** badge with its detail underneath (no tooltip, so phones read it
    too): "N clashes" (orange, before all others: a trophy list waits for staff to choose scores), "N to review" (blue: staged loads waiting), "Check failing" (red: three failures in a row, with the error and
    when it last worked), "Look at the source" (orange: the page changed in a way the check couldn't read), "Expected"
    (yellow: DNR usually has the next season out by now), "Up to date" (green) or "Not checked" (gray). The admin menu
    shows the number of sources waiting for review beside "Data sources". The booklet is listed too, linking to
    Booklet imports. Below, **Place spellings**: how a source names one of our places, each with Remove.
    - **Source page** (`/admin/data/$key`): the State badge, when it was last checked and, where this server checks
      sources, **Check now** (a toast says what it found; a load it staged opens). For the land outlines, the check and the fetch go on in the background, with the same card as an import and a link "Review the outlines". Then "Fetch from Georgia DNR" (a season, defaulting to the last one DNR has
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
    - **Clashes** (load page of the trophy antler records): an orange alert ("3 areas clash with scores staff set"), then
      **Choose a score (3)**, one card per area: its name, what the list said when staff changed it, and two radios
      side by side (stacked on phones), "Keep staff's: ~134 4/8″, estimate" with staff's reason, and "Use the new
      list's: 128 2/8″, scored, archery". **Keep all staff scores** and **Use all new scores** answer every one.
      Answers save as they are made, so another admin can finish. **Apply** stays off, with "1 still to choose"
      beside it, until each has one; if staff's score changed meanwhile, an alert says so and that clash is asked
      again. Once applied, the choices stay as a record. Screenshot: `admin-antler-clashes-desktop.png`.
    - **Edit page** for the trophy list: who published it and a link, a switch between Areas and County records, then a
      row each with its score as text ("162 4/8", `*` non-typical, `~` estimate), Taken with and Remove; find and add
      boxes above. A line says what changed ("Changed: 2 areas, 1 county"). Uploading a CSV asks who published it. A staged list has **Edit in the form** (**Finish in the
      form** when it has errors), so a typo never means starting again.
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
    Send a new invitation, Change role…, Signed-in devices… (with Sign out everywhere), Disable… (optional reason;
    also removes the user from their trips, overriding the out-on-a-trip check, and cancels overdue timers) or
    Enable, Delete…. Your own row has no menu, only a link to your account page.
  - **Reported messages** (`/admin/reports`): shows only reported trip messages, their attached photo(s), the reporter,
    author, and reason — never the trip's name, dates, plans, check-ins, other messages, or members. Filter by status
    (Open, All, Removed, Dismissed). Actions: **Dismiss** and **Remove** (clears text and deletes attached photos).
    Below them, **Reported nearby requests** shows each reported "Have you seen Sam?": who reported it and why, whom it is
    about, who asked, the area and whether it is still open, with **Dismiss**. Hidden under the Removed filter.
    Opening or acting on a report is written to the change history (`report.view`, `report.remove`, `report.dismiss`).
  - **Change history** (`/admin/audit`): every staff change, filterable by kind, with before/after details.

## Where things live

| Area          | Files                                                               |
| ------------- | ------------------------------------------------------------------- |
| Sign-in pages | `Web/src/pages/auth/`, `Web/src/components/auth/`                   |
| Account page  | `Web/src/pages/account/`                                            |
| Assistants    | `Web/src/pages/LinkAssistantPage.tsx`, `LinkedAssistantsSection`    |
| Admin area    | `Web/src/pages/admin/`, `Web/src/admin/` (queries, shared admin UI) |
