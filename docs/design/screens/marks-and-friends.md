# Hunt marks and friends

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

## Hunt marks (signed-in users)

Any signed-in user can mark a hunt **Interested**, **Going** or **Ignored** (one at a time: a new mark replaces the
old one). Ignored is for hunts the user will never go to: they leave every search until the user asks to see them. Signed
out, the controls aren't shown and nothing asks to sign in: the header's Sign in button is the only way in (rule 8).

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
  - **Trip (optional)** (Going on one hunt): the trips the picked days fall in, and **New trip…** (New trip opens with
    this hunt ticked once the mark is saved). On a trip the user can edit the hunt is for everyone, else just for them.
    Not shown on a [trip's](trips.md) own pages.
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

## Friends (signed-in users)

Signed-in users find people they know and become friends. Like marks, this adds no sign-in entry of its own (rule 8).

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
    An account less than a day old can't send these yet, and is told so.
  - **Friend requests:** incoming ones with Accept and Decline, outgoing ones with Cancel request. A declined request
    still looks sent to its sender.
  - **Your friends:** each with a ⋯ menu, "Remove from friends". Empty: "No friends yet". Removing someone who shares a
    trip asks first: it takes neither of them off the trip.
- **Avatars** are round: the Google or Microsoft photo when the account has one, else coloured initials (the colour
  follows the name). Photo upload is not offered yet.
- **The account avatar** shows the number of waiting friend requests, hunt invites and trip invites (red), else the
  marks dot; the **Friends** and **Trips** menu items show their own numbers. Its accessible name says so: "Account
  menu (1 friend request, 1 hunt invite, 1 trip invite)".
- **Account page, Friends section:** phone number (optional, unverified), "Let people find me by name" (off), "Share my
  Interested and Going marks with friends" (on), "Email me about friend requests, invitations and trips" (on; emails about
  someone overdue on a trip always come). Two more switches, off by default, are about [trips](trips.md): "Let others ask nearby
  groups if I’m overdue" and "Let nearby groups ask me if someone is overdue" (at most 3 requests a day).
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
  about friend requests, invitations and trips".
- Signing out, or another user signing in, drops the previous user's friends from the page.

Screenshots:

- hunt marks with "My marks" on Going only, the account menu open: `marks-phone.png`, `marks-desktop.png`;
- the plan sheet on a phone after First 5 days and All weekends: `mark-days-phone.png`;
- the Friends page after a request was accepted: `friends-phone.png`, `friends-desktop.png`;
- a friend's Going bubble on a hunt, its popover open with the day she marked: `friend-bubbles-desktop.png`;
- the Friends page with a hunt invite waiting (day and note): `hunt-invites-phone.png`;

## Where things live

| Area                      | Files                                                                                                                                                                                                                               |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hunt marks and My marks   | `Web/src/components/marks/`, `Web/src/marks/` (queries, writes, labels, harvest filter)                                                                                                                                             |
| Friends                   | `Web/src/pages/FriendsPage.tsx`, `Web/src/friends/` (queries, writes, people helpers), `Web/src/components/UserAvatar.tsx`, `Web/src/pages/account/FriendSettingsSection.tsx`                                                       |
| Friend bubbles, mark days | `Web/src/components/friends/FriendBubbles.tsx`, `Web/src/friends/friendMarks.ts`, `Web/src/components/marks/PlanHuntModal.tsx`, `Web/src/components/marks/DaysPicker.tsx`, `Web/src/calendar/conflicts.ts`, `Web/src/marks/days.ts` |
| Hunt invites              | `Web/src/components/marks/PlanHuntModal.tsx`, `Web/src/components/friends/HuntInvites.tsx`, `Web/src/friends/useInvites.ts`, `Web/src/friends/invites.ts`                                                                           |
