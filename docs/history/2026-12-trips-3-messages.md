# Plan: Trips, stage 3: messages, live both ways, and photos

Status: **Done** (Dec 26, 2026), as four PRs: `feat/trip-messages` (#263, migration `0051_trip_messages`),
`feat/trip-live` (#264), `feat/trip-photos` (#265, migration `0052_trip_photos`), and `feat/trip-reports`
(migration `0053_trip_reports`). Read the [shared design](../plans/2026-12-trips/README.md) first: it holds the comparison of
ways to do this, with the measurements. Needs [stage 2](2026-12-trips-2-check-ins.md), whose log, `client_id`, outbox
and notifications this uses.

> Historical record, kept for the reasoning and how each PR differed from the plan. The current rules are in
> [the trips screen file](../design/screens/trips.md) and [Trips](../architecture/trips.md). The [shared design](../plans/2026-12-trips/README.md)
> and the later stage are still plans.

The owner chose this on Dec 22: "Two way and websockets. Users should be able to view messages either on the website or
eventually via a phone app."

## What the user gets

- **One conversation per trip.** Everyone on it reads and writes in one place, and check-ins and overdue notices show in
  the same list.
- **It is live, both ways:** messages appear at once, with three dots while someone is typing, who is online, and "Seen
  by Dale and Marcus" under your last message.
- **Photos** in it. They are shrunk on the phone first, and the location a phone hides in a picture is taken out.
- **A phone in a pocket** gets a notification.
- **The same on every device.** What is read on the computer is read on the phone, and later in the app.
- **Save photos** before they are deleted, 90 days after everyone is home.

## Designs

In [mockups](../plans/2026-12-trips/mockups/), pages 3 and 4 of the canvas.

| Screen                                              | Phone                                                        | Desktop                                                              |
| --------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------- |
| Messages and check-ins, with someone online, typing | [OnMessages](../plans/2026-12-trips/mockups/OnMessages.html) | [OnMessagesWide](../plans/2026-12-trips/mockups/OnMessagesWide.html) |
| Sending a photo                                     | [OnPhoto](../plans/2026-12-trips/mockups/OnPhoto.html)       |                                                                      |
| With no signal                                      | [OnOffline](../plans/2026-12-trips/mockups/OnOffline.html)   |                                                                      |
| Someone overdue, in the messages                    | [OnTold](../plans/2026-12-trips/mockups/OnTold.html)         |                                                                      |
| Saving the photos before they are deleted           | [OnSave](../plans/2026-12-trips/mockups/OnSave.html)         |                                                                      |

The look comes from the site's own parts (Mantine). No chat library.

## Branches

1. `feat/trip-messages` (Opus, high / Neon, high): sections 1 and 2 (migration).
2. `feat/trip-live` (Opus, high / Neon, extra): sections 3 to 5 (`ws`, a new package in the API).
3. `feat/trip-photos` (Opus, high / Neon, extra): section 6 (migration, and a bucket).
4. `feat/trip-reports` (Opus, medium / Orchestrator (Neon)): section 7 (reporting, moderation UI, and audit log).

Each is safe to merge alone. Messages without the second one arrive within 30 seconds, as check-ins do.

## 1. Messages (API)

Files: `domain/trip-events.ts`, `infra/db/sqlite/trip-store.ts`, `http/routes/trips.ts`, one migration (`seen_rev`,
`last_online_at` and `muted` on `trip_members`).

- `POST /api/trips/:id/messages` takes `{ client_id, text, at }`: up to 2,000 characters, 30 a minute per person. A
  message is a row in `trip_events` like a check-in, so order, `client_id`, `rev` and the 90 days already work. It goes
  through one function, `say()`, which the connection in section 3 calls too.
- `DELETE /api/trips/:id/messages/:eventId`, for its author and the trip's maker. The row stays without its text, and
  the list says "Message removed".
- `PUT /api/trips/:id/seen` takes the newest `rev` the person has had on screen. It gives the unread count and "Seen
  by". It is kept per person, not per device. **It doesn't add to the trip's `rev`,** or every reader would make every
  open page ask again.
- **Followers get none of it.** `visibleTrip` leaves messages out for them, and check-ins stay.
- **Notifications** wait 5 seconds and are dropped for someone who has seen the message by then. One per trip, replaced
  by the next: "Dale Hughes: On my way back to camp", then "3 new messages". **Mute this trip** silences messages, never
  overdue notices. Messages aren't emailed.

## 2. Messages (Web)

File: `components/trips/MessagesTab.tsx`. It takes over stage 2's Check-ins tab.

- The **Messages** tab carries the unread count. It opens at the first unread one, under a line that says "New", and
  loads the last 100. **Earlier messages** loads more.
- Messages in a row by one person within 5 minutes share one name and face. A check-in is a line of its own with its
  icon, not a bubble.
- **Someone overdue** is a plain line at 1 hour, and a red box with **What to do** at 3 hours, when the group is
  notified. The button opens the panel on the Plan tab.
- **The question comes first:** while someone is asked "Are you back at camp?", or is overdue, the same box stands above
  the messages for them. Writing "running late" doesn't answer it, and nothing on this tab ends an alarm.
- **The box:** Enter sends on a computer and starts a new line on a phone. A message shows at once as "Sending", then
  its time. Without signal it says "Waiting for signal" and joins stage 2's queue. When it fails it says so, with **Try
  again**, and the text is never lost.
- Links can be tapped. The server never fetches them, so there are no previews.
- **Screen readers:** the list is a `log`, new messages are read out politely, and a face is announced once per group.

## 3. The connection (API)

Files: new `domain/trip-live.ts` (what may be said over it), new `services/trips/live.ts`, `http/routes/trips.ts`, new
`http/middleware/own-pages.ts`, `http/web.ts`, `index.ts`, `package.json` (`ws`, and `@types/ws` for development).

`GET /api/trips/:id/live` opens a WebSocket, with `upgradeWebSocket` from the server adapter the site already uses.
`index.ts` hands `serve` a `WebSocketServer({ noServer: true, maxPayload: 16 KB })`.

**What goes over it** is small JSON, checked with Zod on the way in. The kinds and their types are exported like the
other shared types.

| From the page | Means                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------ |
| `say`         | A message: `{ client_id, text, at }`, the same as in section 1                             |
| `seen`        | The newest `rev` on screen. At most one every 2 seconds                                    |
| `typing`      | A key was pressed in the box. At most one every 3 seconds, and none while the box is empty |
| `beat`        | The answer to the server's `beat`                                                          |

| From the server | Means                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------- |
| `hello`         | First: the trip's `rev`, who is online, and how far each person has read                                         |
| `message`       | A whole message, new or removed, with its `rev`. The sender gets it too, and that is their receipt               |
| `news`          | Anything else changed (a check-in, a pin, someone overdue). Only the `rev`: the page asks `changes` for the rest |
| `seen`          | Someone has read up to a `rev`                                                                                   |
| `typing`        | Someone is writing                                                                                               |
| `online`        | Someone came or went                                                                                             |
| `no`            | That message wasn't taken, and why (too long, too fast)                                                          |
| `beat`          | Every 25 seconds                                                                                                 |

**Why only messages travel whole:** everyone on a trip may read every message, so one text fits all. Who may see a pin,
or where a check-in was, differs by person, and `visibleTrip` stays the only place that decides it.

**Letting people in**

- The request that opens it goes through the site's middleware, so `requireSession`, the limits and the log apply.
  Someone who isn't on the trip gets the usual 404.
- **`ownPages`** checks the `Origin`: the site's own addresses, or none at all (only a program that isn't a browser
  sends none). Neither CORS nor the `csrf` middleware covers a socket. Without this check any website could open one
  with a visitor's cookie and read their trip.
- **Every 5 minutes** the server checks the sign-in and the membership again, and closes what no longer holds. Being
  removed from the trip, or signed out everywhere, closes it at once.
- Every `say` checks the membership again, because `say()` does.

**Keeping it healthy**

- Open connections sit in a map in memory, by trip. Losing it loses nothing.
- No answer to two `beat`s in a row closes it.
- At most 5 per person and 2,000 in all. Above that the answer is 503, and the page asks every 30 seconds instead.
- Messages share one count of 30 a minute with section 1. More than 120 other things a minute closes the connection.
- A page that doesn't take what it is sent (256 KB waiting) is closed, and catches up when it is back.
- **At shutdown, close them first,** with code 1012, in the `stop` list of
  `API/src/index.ts` (`lib/shutdown.ts`). Measured: 19 ms. Otherwise the app ends
  them without the code, and one whose other side doesn't answer holds every deploy for 8 seconds.

**Content-Security-Policy:** `documentCsp` gains the site's own `wss://` address. `'self'` is enough for today's
browsers, but Safari up to at least 15.3 doesn't count a socket as `'self'`
([WebKit](https://bugs.webkit.org/show_bug.cgi?id=201591)).

**Caddy** needs nothing (measured).

## 4. The connection (Web)

Files: new `Web/src/trips/live.ts` (plain TypeScript, no React, so that a separate app can use it), new
`useTripLive.ts`, `Web/vite.config.ts` (`ws: true` on the `/api` proxy).

- One connection, for the trip on screen. It opens with the page and closes 30 seconds after the page goes to the back.
- After `hello` the page asks for everything after its last `rev`, and stops asking every 30 seconds. A gap in the
  numbers makes it ask again. When the connection drops, the asking starts again, so a network that blocks sockets only
  makes the page slower.
- **Nothing heard for 40 seconds** means the connection is dead, even if the browser says it is open. That happens on a
  weak signal. The page closes it and opens a new one.
- It tries again after 1 second, then 2, 4, up to 60, with some randomness. At once when the phone finds signal or the
  page comes back to the front. After a 1012, some time in the next 5 seconds, so that a restart doesn't bring everyone
  at once.
- **Sending:** over the connection when there is one. If the message's own row isn't back within 5 seconds, or there is
  no connection, it goes into stage 2's queue, which sends it as a request. The `client_id` is the same, so it is saved
  once. One at a time, so the order holds.
- "You're no longer on this trip" and "Sign in again" come from the closing code (4404, 4401), not from a guess.

## 5. Typing, online and seen

- **Typing:** the dots and that person's face, at the end of the list. They go when the message arrives, or 5 seconds
  after the last key. Never saved. They stand still for someone who asked for less motion, and a screen reader finds
  "Dale is typing" there without being interrupted by it.
- **Online** means: has this trip open on a screen right now. A green dot with the word beside it, above the messages
  and on the People tab, never the color alone. The server waits 10 seconds before it says someone left, so a reconnect
  doesn't blink.
- **"Last online"** is saved once, when someone's last connection closes, and shown to nobody. From 3 hours overdue the
  group and the followers see "Last online 3:26 PM" next to the last check-in, because the phone had signal then. It
  follows the same rule as the phone's place, and is deleted with it.
- **Seen** stands under your own newest message: up to three names, then "Seen by 5 of 8", then "Seen by everyone".
- Only people on the trip see any of this. A follower doesn't, and no AI assistant does.
- **Online is not a check-in.** It never moves a due time and never ends an alarm.

## 6. Photos

Files: new `domain/photos.ts` (a `PhotoStore` port), `infra/photos/` (S3, and a folder for development and tests),
`http/routes/trips.ts`, `config/env.ts`, new `Web/src/trips/shrink.ts`, `infra/terraform/base`, one migration
(`trip_photos`).

**Sending**

1. The phone draws each picture at up to 1600 px and up to 320 px and saves both as JPEG, about 200 to 400 KB and 20 KB.
   Drawing it again drops everything hidden in the file, the location included. Some iPhones send that along
   ([WebKit](https://bugs.webkit.org/show_bug.cgi?id=207088)), so the site doesn't rely on the phone to remove it.
2. The message goes first, with the size of each picture. The others see "Photo on its way" in the right shape, so
   nothing jumps.
3. Each picture follows with `PUT /api/trips/:id/photos/:photoId` (its own body limit of 1.5 MB; the site's is 64 KB),
   never over the connection. On a weak signal it goes on where it left off: picture by picture, tried again until it
   arrives, or until the user removes it. A picture the browser can't open (HEIC on some Android phones) is refused with
   a sentence that says how to fix it.
4. The server never opens a picture. It checks the first bytes and the size, drops the JPEG's metadata blocks once more,
   and stores the file under a random name.

Up to 10 pictures a message, 200 a trip, 60 an hour per person.

**Showing**

- `GET /api/trips/:id/photos/:photoId` checks the membership, then sends the file from the bucket with `nosniff` and
  `Cache-Control: private, max-age=86400`. This is the one trip route that isn't `no-store`: the phone may keep a
  picture for a day, because loading it again on a weak signal is worse.
- The list shows the small one. A tap opens the large one, with **Save**. A picture has the sender's name and time as
  its text for screen readers, and "Add a description" when sending.
- Offline, the small ones already seen still show.

**The bucket,** `ga-hunts-trip-photos`: private, encrypted, **without** versions, so deleted means deleted. The app gets
a key for this bucket only, which may read, write and delete. A 100-photo trip is about 40 MB, well under a cent a
month.

**Deleting:** with the message, the trip, the account, or 90 days after everyone is home. Rows go first, then the files
through the outbox, so a failure is tried again. Once a week a sweep compares the bucket with the rows and removes files
nobody refers to. A week before the 90 days are up, one email offers **Save photos**: a zip built on the phone from the
pictures, one after the other.

## 7. When something shouldn't be there

Photos from anyone are a new kind of risk, and the owner is alone.

- **Report** in each message's menu asks for a reason and emails the owner.
- A staff page, **Reported messages**, shows only the reported message and its photo, with **Remove** and **Dismiss**.
  Staff see nothing else of a trip. Opening it is written to the audit log.
- Suspending an account (it exists in Users) takes the person off their trips.
- The terms say what may not be posted, and the privacy page says that a reported message can be read by staff.
- **For the owner to know:** US law requires a site that learns of child sexual abuse material on it to report it to the
  CyberTipline ([18 U.S.C. § 2258A](https://www.law.cornell.edu/uscode/text/18/2258A)). It doesn't require looking for
  it. Add that step to the README's notes for running the site.

## Things to get right

1. **The order never jumps.** Rows sort by when they were tapped, but a late message from someone without signal shows
   "sent late" and lands with the new ones when it is older than what the reader has seen.
2. **Nobody is told twice:** not by the page and a notification, not on two devices when one is open.
3. **A message is never lost or doubled** when the connection drops in the middle of sending it.
4. **A picture is never public.** No link to the bucket ever reaches a browser.
5. **Signing out** on a shared phone closes the connection and removes the trip, the queue and the kept pictures.
6. **Data use:** the page never loads large pictures by itself.

## Not included

- Private messages between two people (owner, Dec 22).
- Editing a message, answering one in particular, reactions, search, video, voice.
- Hiding that you're online. Only the people on the trip see it, and only while the trip is open on your screen.
- Photos on pins.

## Tests

- **API:** unread and seen counts; removal by author, maker and others; followers and strangers get nothing, by route;
  mute; dropped and replaced notifications.
- **The connection** needs a real server on a free port, because `app.request()` can't open a socket: not signed in,
  another site's `Origin`, no `Origin`, a stranger, someone removed or signed out while it is open, too large, too fast,
  no answer to `beat`, the sixth one, shutdown; one message sent both ways is saved once; `seen` leaves `rev` alone;
  typing and online reach nobody outside the trip.
- **Photos:** wrong type, too large, too many, metadata gone (a picture with a location in it goes in, none comes out),
  another trip's id, deletion that fails once.
- **Web:** grouping, "New", drafts, Enter on both kinds of device, failed and waiting messages; `live.ts` with fake
  timers: retries, the 40 seconds, a gap, falling back to asking; the dots going away; shrinking a wide and a tall
  picture.
- **E2E:** two browsers side by side: one types and the other sees the dots, then the message, then "Seen by"; a photo
  appears without a reload; one goes offline and catches up. Add the tab to `e2e/a11y.spec.ts`.
- **Load:** repeat the measurement in the shared design against the built route, on the real server.

## Docs to update in the same PRs

- **`docs/design/screens/trips.md`:** the conversation, bubbles, photos, the dots, online, "Seen by". **`docs/architecture/trips.md`:** the
  connection and its kinds, photos, limits.
- **`.claude/rules/api-http.md`:** sockets need `ownPages` as well as `requireSession`; the photo routes' body limit and caching are
  deliberate exceptions.
- **[AWS deployment](../plans/2026-12-aws-deployment.md) and README:** the bucket, its key, the new variables, and closing
  connections at shutdown.
- **[Launch readiness](../plans/2026-12-launch-readiness.md):** the privacy page (messages, photos, reports, that people on a
  trip see when you're online) and the terms (what may not be posted).

## Done when

- Two people with the trip open see each other type, and each other's messages and photos at once. A third, with the
  phone locked, gets a notification.
- A message written without signal arrives once, in order, with the time it was written.
- A photo with a location in it goes in, and the file the others get has none.
- A deploy while two people are writing costs them a few seconds and no message.
- `npm run check` and `npm run test:e2e` pass.

## Notes from the Dec 23 review

- **Live sync (`feat/trip-live`):** Add 100–500 ms client jitter before fetching `/changes` on `news` fan-out to avoid
  thundering herds on 20-member trips, and ensure Stage 3 WS connections drain in Phase 0's guaranteed shutdown handler.
- **Photos (`feat/trip-photos`):** Use true streaming (not `arrayBuffer()`) through the 2 GB container; use a strict,
  bounded JPEG segment parser (preserving orientation when stripping EXIF GPS); send `Clear-Site-Data: "cache"` on
  sign-out so `private, max-age=86400` photos are cleared on shared devices; chunk client ZIP downloads (e.g. 50 photos
  per batch) to prevent Mobile Safari OOM.
- **Moderation (`feat/trip-reports`):** Clarify precedence — admin suspension overrides Stage 2's "cannot remove
  someone who is out" rule and cancels/archives overdue timers cleanly.
