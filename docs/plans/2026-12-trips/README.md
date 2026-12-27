# Plan: Trips

<!-- plan
index: Trips: the shared design (who sees what, the overdue steps, data, messaging)
status: In progress
next: Stages 1 and 2 and home safe from the phone are built; next is stage 3, `feat/trip-messages`. Before announcing trips, the owner tries an evening on real phones (its own plan)
mockups: yes
build: none
gemini: none
-->

Status: **In progress** (Dec 22, 2026). The owner asked for trips that day and answered the questions below. This page holds
what every stage shares. Each stage has its own plan:

| Stage | Plan                                                                        | What it adds                                                                                                                                                                                              |
| ----- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | [Trips and pins](../../history/2026-12-trips-1-plan.md) (done)              | The page, dates, hunts, area borders, pins, each person's own part, inviting friends                                                                                                                      |
| 2     | [Check-ins and overdue](../../history/2026-12-trips-2-check-ins.md) (done)  | Check-ins, home safe, following from home, the overdue steps, emails, notifications, no signal. After it, [home safe from the phone by itself](../../history/2026-12-trips-home-safe-shortcuts.md) (done) |
| 3     | [Messages and photos](../../history/2026-12-trips-3-messages.md)            | The trip's conversation, live both ways: photos, typing dots, who's online, who has seen it                                                                                                               |
| 4     | [Asking other groups](../../history/2026-12-trips-4-other-groups.md) (done) | "Have you seen Sam?" to other opted-in groups in the area                                                                                                                                                 |
| 5     | [The phone app](../2026-12-trips-5-phone-app.md)                            | This site as an app first, a separate app later. It notices that someone left, stopped or got home without anyone tapping                                                                                 |
| Later | [Text messages](../2026-12-trips-texts.md)                                  | Late notices by text, for phones without data                                                                                                                                                             |

## Why

The owner wants to plan a hunting trip in one place, share it with friends, and have somebody notice when a person
doesn't come back. Today the site knows which hunts someone is Going to and, soon, which days they are free. It doesn't
know where they sleep, where they park, who is with them, or whether they got home.

A trip can have no hunts at all, so a hiker can use the same page.

## Owner's decisions (Dec 22, 2026)

From the request: a page of its own, for signed-in users. One place or several. The user picks which planned hunts and
free days go in. Area borders show when a hunt there is in the trip. Pins for a tent, RV, hotel or cabin, and for hunts
and hikes, each with dates. Check-ins with a log. "Home safe". Messages between the people on it. A link for people
outside that shows only the sharer's own things.

From the questions:

1. **Missing the time you gave.** Ask the person first. An hour later, mark them overdue and ask again. Two hours after
   that, tell the group.
2. **Following without an account.** A private link the user sends. If they add that person's email too, the site emails
   them when the user arrives, leaves, gets home or is overdue.
3. **Exact spots.** People on the trip and people following see them, unless the user hides a pin. A **general area** (a
   circle) can take the place of an exact pin.
4. **The phone's location** is saved at a check-in and shown to nobody. It starts a search if the person doesn't turn
   up. No following of the phone. Later, in an app, only that they left and where they stopped.
5. **Two vehicle pins:** where the vehicle is now, and parking spots.
6. **Asking other groups in the area.** The user's group or family can send it from 3 hours overdue. The site sends it
   at 24 hours if nobody has.
7. **How long it is kept.** Nothing is deleted until everyone on the trip is home safe. Then saved phone locations go at
   once, outside links stop after a week, and messages and check-ins go after 90 days. The trip and its pins stay.
8. **Members can mark each other home safe.**
9. **Who changes the trip.** The person who made it, and anyone they let edit it. Everyone else sets their own dates
   (part of the trip, or longer than it) and either joins the trip's camp or adds their own place to stay.
10. **What the group does is kept apart from what one person does**, the maker included. "We are all camping here, but I
    am going to hunt over by the old skinning station", or "some of us are going to hike over here".
11. **People who aren't friends** can be on one trip, and see each other only there.
12. **Joining lists the trip's hunts, all ticked.** The ones the friend keeps are marked Going on their own calendar.
13. **One conversation per trip, with photos.** No private messages. It is two-way over WebSockets, and people read it
    on the website or, eventually, in a phone app.
14. **Check-ins and late notices** go out as phone notifications and in the trip's messages, with email as the backup.
    Potentially by text message too, in the future.
15. **The phone app** is this site wrapped as an app at first. It will eventually become a separate app, and the earlier
    stages keep that in mind.
16. **When:** right after the July 2027 launch, not before it. **Changed the same day:** the owner asked to start
    building stage 1 now. It stays unannounced and unlinked until it is ready. **Dec 23:** the owner asked for the trips
    stages to be built now, side by side with the work for the launch. Not announcing trips before check-ins are
    complete still holds.

## Words

| Word             | Means                                                                                |
| ---------------- | ------------------------------------------------------------------------------------ |
| **Member**       | On the trip, with an account. Has their own dates, place to stay and plans           |
| **Maker**        | The member who made the trip                                                         |
| **Editor**       | A member the maker lets change the trip                                              |
| **Follower**     | Not going. Follows **one** member, through a private link or as a friend on the site |
| **The group**    | The other members, and the followers of the person it is about                       |
| **Plan**         | One thing in the trip: a hunt from the site, or a pin. In the code, a **trip item**  |
| **Who it's for** | **Everyone**, **some of us** (named), or **just me**. Every plan has one             |
| **General area** | A circle instead of a pin: ¼, ½, 1 or 2 miles from its middle to its edge            |
| **Due**          | The next time a member said they'd be somewhere: back at camp, or home               |

## Designs

**Approved by the owner on Dec 22, 2026:** 66 screens on the owner's private [design
canvas](https://claude.ai/artifact/WoNug3n6bkXMB8TC3jwAS3), and in [mockups](mockups/). Each stage's plan lists its own.

- They are captures of a working copy of the site with trips added, so sizes, colors and wording are the site's own.
  The trip, the people, their messages and their photo are made up. The areas, hunts and dates are real.
- The base map in them is a stand-in with the same roads and colors, because the site's map server couldn't be reached
  from where they were made.

## Who can change what

| What                                               | Maker     | Editor    | Member                                          |
| -------------------------------------------------- | --------- | --------- | ----------------------------------------------- |
| The trip's name and dates                          | yes       | yes       | no                                              |
| Plans for **everyone**                             | yes       | yes       | can take themselves off                         |
| Plans for **some of us** or **just me**            | their own | their own | their own. Anyone named can take themselves off |
| Inviting their own friends                         | yes       | yes       | no                                              |
| Who may edit, removing a person, deleting the trip | yes       | no        | no                                              |
| Their own dates, place to stay and home-by time    | yes       | yes       | yes, only their own                             |
| Marking someone else home safe                     | yes       | yes       | yes                                             |

- **When the maker leaves** or deletes their account, the trip passes to the member who joined first. A trip with nobody
  else on it is deleted.
- **When anyone leaves:** their own plans go. A plan for some of them passes to the next person on it. A plan for
  everyone passes to the maker.
- **A trip that has begun can't be deleted** until everyone is home safe (decision 7).
- **A follower** changes nothing in the trip. From 3 hours overdue they can say "I've heard from Sam", as members can,
  because the person at home is often the first to know. It shows who said it, and Sam is told.

## Who sees what

One function decides this (`visibleTrip(trip, viewer)`, stage 1), and every route uses it. **A hidden thing is left out
of the answer.** It is never sent with a flag for the page to hide.

| What                                                    | The person | Other members        | Their followers        | Other groups (stage 4)      | Staff |
| ------------------------------------------------------- | ---------- | -------------------- | ---------------------- | --------------------------- | ----- |
| Trip name and dates                                     | yes        | yes                  | yes                    | no                          | no    |
| Plans for everyone                                      | yes        | yes                  | those the person is on | no                          | no    |
| Other plans, seen by "everyone and followers"           | yes        | yes                  | those the person is on | no                          | no    |
| Other plans, seen by "followers only"                   | yes        | the area's name      | those the person is on | no                          | no    |
| Other plans, seen by "only me"                          | yes        | the area's name      | the area's name        | no                          | no    |
| Check-ins, and where the vehicle is                     | yes        | yes                  | the person's own       | no                          | no    |
| Messages and photos                                     | yes        | yes                  | no                     | no                          | no    |
| Who is online, typing, or has seen a message            | yes        | yes                  | no                     | no                          | no    |
| Other members' names                                    | yes        | yes                  | no                     | no                          | no    |
| Phone number, vehicle and its tag                       | yes        | from 3 hours overdue | yes                    | color, make, end of the tag | no    |
| **Where the phone was**, and when they were last online | no         | from 3 hours overdue | from 3 hours overdue   | no                          | no    |

- A check-in at a plan the viewer can't see says "at a private spot in Lake Seminole WMA".
- When the person turns up, "where the phone was" and the phone number are hidden again.
- **Someone invited** sees the trip's name, dates, people and the plans for everyone. Members' own plans show once they
  join.
- **Someone who isn't on a trip** gets a 404 for it, the same answer as for a trip that doesn't exist.
- Trips are never visible to a connected [AI assistant](../2026-12-ai-hunt-planning/README.md), whatever it may read
  elsewhere.
- Nobody on staff has a trip screen. The owner can still read the database, and the privacy page says so.

## The overdue steps

"T" is the time the person gave: "back at camp by 6:30 PM", or "home by Wed 8 PM".

| When         | What happens                                                                                                                                                                              |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T            | **Asked:** "Are you back at camp?", by notification and email and on every page they open. Buttons: **I'm back at camp**, **1 more hour**, and **I didn't go** when they never checked in |
| T + 1 hour   | **Overdue:** the trip, its messages and the followers' page say so, and nobody else is notified yet. The person is asked again                                                            |
| T + 3 hours  | **The group is told**, by notification, by email and in the trip's messages. The page shows where the phone and the vehicle were last, the phone number, and what to do                   |
| T + 24 hours | **Other groups in the area are asked**, unless a member or follower already did (possible from T + 3) or the person said no to it (stage 4)                                               |
| Any time     | A check-in, or a member or follower saying "I've heard from them", ends it. Everyone who was told gets the all-clear                                                                      |

- Each step counts from when the one before it was really **sent**, not from the clock. After an outage the person is
  still asked first.
- "1 more hour" moves T, so it starts again from the top.
- **The text never suggests waiting to call for help.** Georgia law bars a minimum waiting period for a missing person
  report ([O.C.G.A. §
  35-1-18](https://codes.findlaw.com/ga/title-35-law-enforcement-officers-and-agencies/ga-code-sect-35-1-18/)), so from
  T + 3 the page says to call 911, and which county to name.
- **The site isn't an emergency service.** The first check-in, the followers' page and the terms page say so. A phone
  without signal is the usual reason for silence, and the notices say that too.

## How long it is kept

A trip **ends** when every member is home safe. People who declined, left or "didn't go" don't count.

| What                                              | Goes                                                                       |
| ------------------------------------------------- | -------------------------------------------------------------------------- |
| Where phones were, and when they were last online | An hour after the trip ends, so that a wrong tap can still be put right    |
| Outside links, followers' names and emails        | A week after the trip ends, or when the user turns one off                 |
| Messages, photos, check-ins, sightings            | 90 days after the trip ends. An email a week before offers the photos      |
| The trip, its people and plans                    | When its maker deletes it. A member who leaves takes their own plans along |
| Everything of one user                            | With their account                                                         |

- **Someone who never says they're home** would keep all of it forever. So the trip page asks the group "Is everyone
  home?" with one button per person and one for all. Reminders go to the maker and the members already home: daily for
  three days after the last day, then weekly for two months. After that only the page asks.
- Who is typing or online right now is never saved.
- A deleted row can stay in the server's backups for up to 90 days ([AWS deployment](../2026-12-aws-deployment.md)). The
  privacy page says so.
- A daily job does the deleting, next to the one in [security follow-ups](../../history/2026-12-security-hygiene.md) item 4.

## Data

New tables, all personal: never audited, never in search or an export, `no-store` on their routes.

| Table                                | Holds                                                                                                                                                                                                                             | Stage |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `trips`                              | `owner_id`, `name`, `from_date`, `to_date`, `ended_at`, `rev`, `plan_rev`                                                                                                                                                         | 1     |
| `trip_members`                       | One row per person: `role` (maker, editor, member), `status` (invited, going, declined, left), `invited_by`, `note`, own `from_date` and `to_date`, `joined_at`                                                                   | 1     |
| `trip_items`                         | One row per plan: `added_by`, `audience` (everyone, some, one), `kind`, `hunt_id` or (`lat`, `lon`, `radius_m`), `name`, `note`, `public_land_id`, `county`, `seen_by` (trip, followers, me), `rev`                               | 1     |
| `trip_item_people`, `trip_item_days` | Who is on a plan, and a pin's days as ranges (written with `normalizeDays`, as marks are)                                                                                                                                         | 1     |
| `trip_events`                        | The log: check-ins, messages, joins, overdue steps. `about_id` (who it is about), `by_id` (who said so, null for the site), `kind`, the plan and a copy of its name, `text`, `at` (when tapped), `created_at`, `client_id`, `rev` | 2     |
| `trip_phone_places`                  | Where the phone was at a check-in: `event_id`, `lat`, `lon`, `accuracy_m`, `at`. A table of its own, so no query for the log can pick it up by mistake                                                                            | 2     |
| `trip_vehicles`                      | One row per member: the plan or the spot where the vehicle is now, and since when                                                                                                                                                 | 2     |
| `trip_due`                           | One row per member who is due somewhere: `due_at`, `what`, `step`, `next_at` (indexed)                                                                                                                                            | 2     |
| `trip_followers`                     | `user_id` (who is followed), `label`, a friend's id or a link's `nonce`, `email` and its state, `last_opened_at`, `turned_off_at`                                                                                                 | 2     |
| `outbox`                             | Emails and notifications waiting to go out, with attempts, so a failed one is tried again                                                                                                                                         | 2     |
| `devices`                            | Where a person can be notified: a browser now, the app later (`kind`)                                                                                                                                                             | 2     |
| `trip_photos`                        | One row per photo: its message, size, and whether its file has arrived. The files are in a bucket of their own                                                                                                                    | 3     |
| `nearby_asks`, `nearby_answers`      | What other groups were asked, who, and what they said                                                                                                                                                                             | 4     |

Stage 3 adds three columns to `trip_members`: `seen_rev` (how far they have read), `last_online_at` and `muted`.

And on `user_settings`: the trip phone number, vehicle and tag to fill in next time, and the notification choices.

- **A hunt and a pin are the same kind of row.** Both are for everyone, some or one, both can be checked in to, and one
  function decides who sees them. A hunt has a `hunt_id` and no spot; a pin has a spot and no `hunt_id` (a `CHECK` keeps
  it so).
- **A hunt's days are never copied.** A member is in for a hunt when they are on the plan and their own mark on it is
  Going, and their days are the mark's days inside their own dates. Changing the days on the calendar changes the trip,
  and the other way round.
- **`absorbHunts`** moves `trip_items.hunt_id` when a re-import merges two hunts, as it does marks and invites. Deleting
  a hunt deletes its plan; the trip and its pins stay.
- **Times** are stored in UTC and always shown in Eastern time. Along the Chattahoochee and Lake Seminole a phone can
  pick up a tower in Central time, so the page never uses the phone's own zone. When that zone isn't Eastern, times say
  "Eastern".
- **Days** are Georgia's (`georgiaToday()`), as everywhere on the site.
- **Not tied to Georgia.** A pin can be anywhere, such as a hotel across the river in Florida. Only `county` needs a
  Georgia outline (`ga-counties.geojson`). Without one the page gives coordinates instead of a county.

## How a page stays up to date

One number per trip does it. Every write to a trip adds one to `trips.rev` in the same transaction and stamps the rows
it changed.

- `GET /api/trips/:id/changes?after=812` answers with the new `rev`, the log rows stamped later than 812 (new, edited or
  removed), and whether the plan itself changed, in which case the page fetches the trip again.
- The same number settles two people editing one plan: a change names the `rev` it was made on, and a later one gets a
  409 with the current version. It also counts unread messages.
- Stage 1 asks when the page is opened or comes back to the front. Stage 2 also asks every 30 seconds while it is on
  screen. Stage 3 is told the moment something changes, and goes back to asking when it has no connection.

## Messaging: what was compared

Measured on Dec 22, 2026 with throwaway routes on a copy of the server at `main`, signed in, with the app held to one
core. The planned server gives about 0.4 of a core all day ([AWS deployment](../2026-12-aws-deployment.md)).

### How a message reaches an open page

| Way                                                                 | Cost on the server                                                                           | Verdict                                                                                                                                     |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **WebSocket, both ways,** with typing dots, "seen" and who's online | 500 open in groups of five: 0.1% while quiet, 3% at 10 messages a second, 4.6% at 50         | **Picked by the owner.** Everything a chat does goes over one connection, and an app can use the same one                                   |
| Server-sent events, one way                                         | 500 open: 0% while quiet, 4.4% at 10 messages a second                                       | Simpler to run. But typing dots and "seen" would each be a request of their own, about 2 ms                                                 |
| Ask every 5 seconds                                                 | 1.78 ms each. 500 people with a trip open: 15.7% of a core, about 39% of what the server has | Too dear for something that is quiet most of the time. Fine at every 30 seconds, which stage 2 uses, and stage 3 while it has no connection |

Also checked that day, with a trial route in the copy, behind the site's real middleware:

- **The server adapter the site already uses** (`@hono/node-server` 2.1.11) opens sockets, so the only new package is
  `ws`. The request that opens one passes the same sign-in check and limits as every route: not signed in got a 401. The
  30-second limit on requests leaves an open socket alone.
- **Another site's page** isn't stopped by that middleware, because opening a socket is a GET. One check of the `Origin`
  header did it (403).
- **Through Caddy,** set up as planned, half of the messages arrived within 0.15 ms and 95% within 0.31 ms, with nothing
  to change.
- **The site's Content-Security-Policy** lets its own page open the socket (Chromium).
- **At shutdown,** with the sockets closed first, the app stopped in 19 ms. Left open, they held every deploy for the
  full 10 seconds.
- One phone notification costs 0.4 ms (`web-push` 4.0.0). For comparison, one hunt search costs 21 to 44 ms.

### Who runs the chat

Prices read on Dec 22, 2026.

| Option                                             | Cost                                                                                                                                                            | Verdict                                                                                                                                    |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Our own**, from the site's own parts             | Nothing extra. The chat screen is about 2 KB on top of what the page has loaded                                                                                 | **Picked.** Check-ins and overdue notices are in the same list, and we delete it when we said we would                                     |
| Our own, with a UI kit (chatscope)                 | Free, about 50 KB more to download                                                                                                                              | Only draws bubbles. No release since May 2025, and it would need restyling for light, dark and every accent color                          |
| Stream                                             | [Free for small makers](https://getstream.io/maker-account) to 2,000 people a month and 100 at once, then [$399 to $499 a month](https://getstream.io/pricing/) | Has everything. But where people are would sit with another company, and its kit (about 480 KB) is bigger than the site's whole first load |
| CometChat                                          | Free for testing with 100 people, then [$239 a month or more](https://www.cometchat.com/pricing)                                                                | The same                                                                                                                                   |
| Ably                                               | Free to 500 people a month, then [$29 a month](https://ably.com/pricing)                                                                                        | Replaces only the connection, the part that costs our server almost nothing                                                                |
| A chat server of our own (Mattermost, Rocket.Chat) | A second server with [2 to 8 GB of memory](https://www.ssdnodes.com/learn/self-hosted-slack-alternatives)                                                       | Its own look, sign-in and upkeep, for one conversation per trip                                                                            |
| The group text people already have                 | Nothing                                                                                                                                                         | Works, and needs no code. But the check-ins aren't in it                                                                                   |

### How it works

**Rows in SQLite are the truth. The connection only makes them arrive at once.**

1. A message or check-in is a row in `trip_events`, written before anyone is told.
2. An open page has one connection. **Messages travel over it whole, both ways.** For everything else it only says
   "something is new", and the page asks, because who may see a pin or a check-in differs by person and one function
   decides it.
3. A message carries an id from the page that wrote it. Without a connection it goes as a plain request instead, and it
   can't arrive twice.
4. A phone in a pocket has no connection, whichever way is picked. It gets a notification, and an email for the things
   that matter.
5. After a lost signal, a restart or a missed notification the page asks for everything after its last `rev`. Nothing
   depends on a connection having stayed open.

So stage 2 works without it, and stage 3 makes it instant.

## Ready for a separate app

Decision 15 means that the website is only the first of several things that use these routes. So, from stage 1 on:

- **The rules live in the API:** who sees and changes what, the limits, the overdue steps, the words of every notice. A
  page may hide a button, but the API refuses.
- **Answers only grow.** An app on someone's phone can be a year old. Once there is one, a field, a route or a kind of
  message is never renamed or taken away, only added to. A client skips a kind it doesn't know, and every line of the
  log comes with a plain sentence to show instead.
- **Signing in doesn't need a cookie.** Every route, the connection included, asks one function who is signed in
  (`getSession(headers)`). Better Auth's [bearer plugin](https://better-auth.com/docs/plugins/bearer) lets it take a
  token there too. That is switched on in stage 5, not before.
- **A notification goes to a device** of some kind: a browser now, an iPhone or Android app later. One table, one sender
  per kind.
- **What isn't drawing is plain TypeScript:** the connection, the queue, `stopsOf`, `tripName`. Those files in
  `Web/src/trips/core/` import neither React, Mantine, TanStack Query, nor browser globals (enforced by ESLint), and get
  the clock, the network and the storage handed to them. A separate app in React Native can use them, and the API's
  types, as they are.
- **Links are real addresses** (`/trips/12`, `/t`), which an app can take over later. If the site moves to another
  address, a redirect keeps a family's link working, because browsers carry the part after the `#` along. Notifications
  don't move with it: each person allows them again.

## How it fits the other plans

- **[Availability tab](../../history/2026-12-calendar-availability/README.md):** a new trip offers its free days next to the
  planned hunts. They only set the trip's dates. A day with nothing on it is an **open day**, stays free, and nobody
  else is told that it came from someone's free dates.
- **[AI assistant](../2026-12-ai-hunt-planning/README.md):** its plan is a link with suggested hunts, and nothing is
  saved until the user marks them. A trip is saved, shared, and has places and people. After marking a plan's hunts as
  Going, that page offers **Make a trip**.
- **[Launch readiness](../2026-12-launch-readiness.md):** the privacy page gains a trips section in stages 1, 2, 3 and 4. The terms gain "not an emergency service" (stage 2) and what may not be posted (stage 3).
- **[Analytics and SEO](../2026-12-analytics-and-seo/README.md):** `/trips` and `/t` stay at the site's root, are
  `noindex`, and are never counted.
- **[Caching](../../history/2026-12-caching.md):** none of these tables is public, so they never clear or fill its caches.
- **[AWS deployment](../2026-12-aws-deployment.md):** one app process, which holds the open connections in memory. A
  second one would need "something is new" shared between them. Stage 3 adds a bucket for photos.

## For the owner to know

- **Trips are the most sensitive thing the site will store.** They say where a person is, where they sleep and when
  their home is empty. That is why so much here is about hiding and deleting.
- **The site doesn't ask anyone's age** (owner, Dec 22), and a trip can hold a minor's location. Worth a question to
  whoever checks the terms page.
- **The overdue notice runs on one small server.** The uptime check tells the owner when it is down, and nobody else.
  The followers' page tells families to agree on a time to call as well.

## Not included

- Marking everyone in a truck at once with one check-in.
- Private messages between two people.
- Map tiles saved for use without signal. Pins and borders are saved (stage 2), the map behind them only where the
  browser still has it.
- Weather, packing lists, shared costs.
- Bringing in waypoints from onX or a GPX file, and sending them back.
- A public page of trips, or finding trips to join.

## Notes from the Dec 23 review

- **Done:** Pure TS modules moved into `Web/src/trips/core/` with an ESLint boundary keeping React, Mantine, TanStack
  Query, and browser APIs out ([modularize core stores](../../history/2026-12-modularize-core-stores-and-schema.md)).
- Resolve **age policy / COPPA** (Terms + age attestation) before Stage 2 stores precise GPS, chat, and photos on a
  site that features Youth hunts.
- Stage 1's `useTrips.ts` relies on TanStack Query refetches rather than calling `/changes`. The polling is on
  [stage 2's list](../../history/2026-12-trips-2-check-ins.md#left-from-stage-1-done-in-the-first-pr).
