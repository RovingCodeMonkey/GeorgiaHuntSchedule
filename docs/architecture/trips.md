# Trips

Reference for what is built. The owner's decisions, who sees what and why, and the later stages are in the
[shared design](../history/2026-12-trips/README.md) and the [stage 1 plan](../history/2026-12-trips-1-plan.md).

**Built so far:** stage 1, whole: the API (migration `0040_trips`), the pages, and inviting friends; and [stage 2](../history/2026-12-trips-2-check-ins.md),
whole: check-ins, Right now, the log and vehicles (migration `0045_trip_check_ins`), asking someone who misses their time and telling the others
(migration `0046_trip_overdue`), following from home (migration `0047_trip_followers`), trips and check-ins without signal, and notifications on
phones (migration `0049_push_notifications`). After it, [home safe from a phone by itself](../history/2026-12-trips-home-safe-shortcuts.md)
(migration `0050_home_shortcuts`). Stage 3, part 1: trip conversation messages, read receipts, mute, and the **Messages** tab (migration `0051_trip_messages`).
Stage 3, part 2: live WebSocket sync (`/api/trips/:tripId/live`), typing indicators, online presence, `"Last online"` at 3 hours overdue, and live `"Seen by"`.
Stage 3, part 3: trip photos (migration `0052_trip_photos`), streaming JPEG sanitization preserving orientation, private unversioned S3 bucket (`ga-hunts-trip-photos`), durable deletion queue + weekly orphan sweep, 7-day save-photos email, `Clear-Site-Data: "cache"` on sign-out, and chunked client-side ZIP download.
Stage 3, part 4: reporting and moderation (migration `0053_trip_reports`), staff **Reported messages** page isolated to reported messages/photos, audit entries on view/resolve, and admin suspension overriding Stage 2's "cannot remove someone who is out" check.
Stage 4: [asking other opted-in groups nearby](#asking-other-groups-nearby-apisrcdomainnearbyts) about someone overdue (migration `0054_nearby_asks`).

## Rules (`API/src/domain/trips.ts`, pure)

- **Words:** a trip has **members** (`trip_members`: role `maker`, `editor` or `member`; status `invited`, `going`,
  `declined` or `left`) and **plans** (`trip_items`): a hunt from the site, or a pin. Every plan is for `everyone`,
  `some` (named) or `one` person, and a plan for some or one is seen by the `trip`, only `followers`, or only `me`.
- **`visibleTrip(state, viewer)`** is the only way a trip leaves the API, and `followedTrip` (below) the only way a part of one reaches
  someone following from home. It returns null for anyone not going or
  invited (the routes answer 404, as for a trip that doesn't exist). Someone invited sees the name, dates, people and
  the plans for everyone. A member also sees the plans they added or are on, and others' plans seen by the trip; others' plans seen by
  followers or only their people come as `private_spots`: the area's name and nothing else. An invite's note, and who
  sent it, shows while it waits; the note only to the person invited and whoever wrote it.
- **Who changes what:** `canEditTrip` (maker, editors), `canAddItem` (plans for everyone: editors; some or one: any
  member), `canChangeItem` (a plan for everyone: editors; any other: its owner only), `isMaker` (letting others edit,
  removing someone, deleting the trip). The store calls these inside its transaction, so no route can skip them.
- **Who is on a plan (`peopleOn`):** for everyone, every member going except those who took themselves off; on a hunt,
  only those whose own mark is Going; at a place to stay, not a member who stays elsewhere (`stay` is `own` or `none`)
  unless they said they are in for it. For some or one, the people named. `unanswered` lists members who haven't said
  whether they are in for a hunt for everyone.
- **A hunt's days are never copied:** `daysOnHunt` is the member's mark days (the whole hunt when none) inside their own
  dates. Own dates may run up to 30 days past the trip's (`ownDatesFit`).
- **The days someone gets on joining (`joiningDays`):** the days the others are on the hunt (`othersDaysOnHunt`) inside
  their own dates; with nobody on it, the whole hunt inside them. So a season-long hunt isn't marked Going for a week.
- **Leaving (`handOver`):** their own plans go; a plan for some passes to the next person on it (or goes with nobody
  left); a plan for everyone passes to the maker. When the maker leaves, the member who joined first becomes maker; a
  trip with nobody else going is deleted. Leaving, being removed and account deletion all use it.
- **Limits:** 20 people, 100 plans, 60 days, 50 open trips a maker, own dates 30 days either side, name 80 characters,
  pin name 60, notes 300. General areas: ¼, ½, 1 or 2 miles (`TRIP_AREA_RADII_M`).
- `tripName(places)` names a new trip after its places: "Seminole", "Seminole and Silver Lake", "A, B and C", then
  "Seminole and 3 more" ("New trip" with none).

## Check-ins (`API/src/domain/trip-events.ts`, pure, shared with the Web as `@ga-hunts/api/trip-events`)

- **The log** (`trip_events`) has a line for each thing said: `leaving`, `arrived` and `home` by the person, and `home` or
  `out` ("Dale says Sam is OK") by someone else on the trip. A line copies the place's name, its area, who may see it
  and who it was for, so renaming or removing a pin doesn't rewrite the past. Leaving the trip keeps its lines.
- **Where someone is (`statusOf`)** is their latest line by when it was **tapped** (`at`), not by when it arrived, so a late
  "Leaving camp" never undoes "Home safe". `out` keeps where they were and moves only the time.
  The server puts a phone's wrong clock right (`tappedAt`: `at` moved by `sent_at` against its own time), and a time in the future becomes now.
  Lines from before someone last joined don't count for where they are.
- **A word that came late (`heardLateAt`):** one tapped at least `NO_SIGNAL_MS` before it arrived says when it came, as `received_at` on the
  status, the log's line and a follower's. The pages then say "Sam's phone had no signal until 8:40 PM", so an alarm that ended is explained.
- **Who sees a place (`canSeePlace`, `visiblePlace`):** as the plan was then **and** as it is now, so hiding a pin also hides it in
  what was said before. It stays hidden when the pin goes, whatever deletes it: the trigger `trip_items_stay_hidden` narrows the copies first. Anyone else gets "a private spot in Lake Seminole WMA": the area's name, and no id, name or spot.
  A check-in's note is for everyone on the trip, and the sheet says so.
- **The words (`tripSentence`)** are written on the server for each viewer (`TripEventDto.text`). The Web shows the same
  function's sentence before it is sent.
- **Georgia's clock:** `easternTime`, `easternMoment` and `tripClock` work out days and times in `America/New_York`, also on the
  two days the clock changes and on a phone that says Central.
- **When a trip is on (`tripIsOn`):** for each person from noon the day before their own first day, or their first check-in, until
  they are home safe. For someone who never checked in it is over after their last day. `trip_now` reads the same rule.
- **Ending:** `settleEnd` runs in every write that changes who is going or where they are. The last member home safe sets
  `trips.ended_at`; anyone out again clears it.
- **While someone is out** they can't leave or be removed (409), and a trip with any check-in can't be deleted until everyone is home
  safe. Deleting an account still works: the lines about its user go, and what they said about others stays as "Someone on the trip says".
- **Limits:** a time at most 14 days ahead, a note of 300 characters, a place of 80, 1,000 lines a person and trip (never for home safe).

**Where a phone was** (`trip_phone_places`) is in no answer, not even the person's own, with one exception: the others on the trip get
the latest one in `now[].late.search` while its person is 3 hours overdue (`loadSearches` in `infra/db/sqlite/trip-due-state.ts` reads it for nobody else):

- It comes in `PUT /:id/check-ins/:eventId/place`, once, from the same person, within 10 minutes, only for `leaving` and `arrived`; or, for a
  check-in that waited for a signal, in its own body (`phone`, refused with `home`), at whatever time that arrives. It adds nothing to `rev`, so nobody can tell that there is one. Its Georgia county is worked out as it arrives.
- It is deleted with an undone check-in, when its person leaves, and an hour after everyone is home safe. The due timer does that
  every 5 minutes: a daily task of `housekeepingTasks` could be up to a day late.

## Someone misses their time (`API/src/domain/trip-due.ts` and `trip-notices.ts`, pure)

- **What is watched (`dueOf`):** the earlier of the time in someone's latest word and their home-by time, as the one row they have in
  `trip_due`. Nothing once they are home safe. `settleDue` (`infra/db/sqlite/trip-due.ts`) works it out again in every write that changes either.
- **The steps (`nextStep`):** asked at the time; an hour later overdue and asked again; two hours after that the others are told.
  The next step counts from **now**, so after an outage the person is still asked first. When the others should have known by then, they
  hear at once that the site was down (`outage`).
- **Only a person's word ends an alarm, or [their own phone getting home](#home-safe-from-a-phone-apisrcdomainhome-shortcutts-pure).** A check-in tapped before the time that arrives after it leaves it as it is (`keepsDue`), unless it says that
  they were safe (home, or arrived where they stay) or gives a time still to come. Any other new word or time starts from the top. Undoing the tap that ended one puts it back where it was (`before`).
- **Where they were due (`duePlace`)** is home, or where they stay: "back by" on the way to a stand is back from it.
- **When the trip or someone's own part moves**, a home-by time moves with its last day (`movedHomeBy`), for people who haven't checked in, and only to days still to
  come. On a trip under way nothing puts a time off but a tap about it.
- **While someone is asked or overdue** they aren't in "home safe" for several: they answer, or someone says they heard from them.
- **Who sees what (`visibleTrip`):** `question` is only the person's own. The others see `late` from an hour on, and `late.search` (the
  phone's place, the counties for 911, the phone number, vehicle and tag) only once they are told and until it ends. The line "asked" in the log is only the person's.
- **The timer** (`services/trips/due-timer.ts`) looks every 30 seconds and once at start. `takeStep` reads the row again and writes
  the step, its log line and its notices in one transaction, so a restart neither skips a step nor takes one twice. A row that fails is
  put off (`retryAt`) and holds up nobody else. `/health` answers 503 when no pass finished for 5 minutes.

**Notices** (`outbox`, `services/notices/outbox.ts`):

- Every email and every notification on a phone is a row written in the transaction that caused it, with a key that is unique per event, person and channel. It goes out with
  the timer's next look, within 30 seconds. A tap's notices wait until it can't be undone (`NOTICE_HOLD_MS`).
- **The words are written as it goes out** (`infra/mail/trip-notices.ts`), and one that is no longer true is dropped (`noticeStands`).
- A failure is tried again after 1, 5 and 15 minutes, then hourly for a day, then logged without the address. A try is put down before
  it is made: a crash can send an email twice, never lose it.
- To the person: asked, asked again, "the others were told", and "Dale says you're home safe". To the others: 3 hours overdue, the all-clear (only
  to whoever was told, also when the person has left the trip since or is being asked about a new time), and reaching or leaving where someone stays and home safe. Those last ones and the reminders follow the account's email switch; the rest always come.
- **No email holds coordinates or the tag:** emails get forwarded. They hold the place's name as its reader may see it, the phone number, the
  vehicle, the county and the link.

**The email's buttons work without signing in.** `domain/link-keys.ts` signs `<id>.<signature>` over the purpose, the row and its `nonce`, with a
key made from the sign-in secret (any configured one checks). It comes after the `#` of `/t/answer#<key>`, so no server log has it, and
goes in the body of `POST /api/answers/look` and `POST /api/answers`. Looking changes nothing, because mail scanners open links. A new question has a
new nonce, which ends the old key; wrong, old and over all answer the same 404.

**How long it is kept** (`housekeepingTasks`, daily): 90 days after a trip ended its log, vehicles, times, notices, phone numbers and tags go
(`finished-trips`); the trip and its pins stay. A trip nobody ended is never cleared, so `not-home-reminders` asks its maker, and those
home already, on the first 3 days after the last day and then weekly for 8 weeks, and only about people who checked in or gave a home-by time.

## Home safe from a phone (`API/src/domain/home-shortcut.ts`, pure)

A website can't notice that someone got home, but the phone's own automation can call it: an iPhone's Shortcuts by itself, a Samsung routine through the
app HTTP Shortcuts (routines can't call a web address). It is a backup to checking in, never instead of it.

- **The key** (`gahome_…`, 256 random bits) is one a user, shown once. `home_shortcuts` holds its SHA-256 only. Making a new one ends the old. It can do nothing
  but say "this phone got home".
- **`POST /api/trips/home-shortcut`** takes it as `Authorization: Bearer`, never in the address, and always answers `{ received: true }`: whoever finds a key must not learn from it
  whether its owner is out. A wrong, replaced or turned-off key, or a disabled account, all answer the same 401. No session and no `Origin`, so it is an exception to the CSRF check
  (`app.ts`), and it is mounted before `/trips`. At most 20 calls in 10 minutes a key and 60 an address. The server's log says only what became of it. The trip's open pages hear of a "home safe" at once (`broadcastNews`).
- **What it means (`phoneHomeMove`),** for each trip its owner is on. The owner decided (Dec 25, 2026) that a phone reaching home means its person is safe:
  - `home`: home safe, as if tapped. When they said they were heading home, arrived anywhere, have been out for 2 hours (`PHONE_SURE_AFTER_MS`), or a time they gave has passed.
    It ends an alarm too, and the all-clear goes to whoever was told, saying that the phone noticed it.
  - `ask`: they only said "Leaving", less than 2 hours ago (back for the shells, or still on the Wi-Fi while loading the truck). They are asked "Are you home?", and nothing changes.
  - Nothing for someone who is home already or never checked in.
- **"We told everyone you're home. Not home?"** (`TripDto.phone_said_home`): undoing works for 24 hours (`PHONE_HOME_UNDO_MS`) while it is their latest word, not only for 10 seconds.
  After the first seconds it leaves a line `phone_wrong` in the log, whoever heard "home safe" hears that it was wrong (`correctNotices`), and what was
  watched before is watched again from the top.
- **Everyone can tell it from a tap:** `trip_events.by_phone` gives "noticed by Sam's phone" on the page, in the notices and to followers. The person gets a notice of it themselves (`marked`).

## Notifications on phones (`API/src/domain/push.ts`, `infra/push/`, `Web/src/notify/`)

Off until the site has its three `VAPID_*` settings (`AppConfig.push`, checked as a pair at start-up): then the routes answer 404 and `MeUser.push` is null.

- **A device is a browser of one sign-in** (`devices`, `stores.devices`): its address at the push service and two keys, which never come back out. It goes with the session, however
  that ends, and when the service answers 404 or 410. At most 10 a user (the oldest goes). `kind` leaves room for the phone app; `Pusher` has a sender for each.
- **The address must be a known service's** (`isPushAddress`: Google, Apple, Mozilla, Microsoft), or anyone signed in could make the server call any address.
- **Which notices** (`noticeChannels`): `push` is a channel beside `email`, with an outbox row for each device. Reminders that someone isn't marked home and "Sam asked you to
  follow" are emails only. Every check-in goes to phones (`worthANotification`); its email, to fewer (`worthAnEmail`), is left out for someone who has a phone turned on.
  Everything about someone overdue goes both ways, because a notification can fail without the site knowing.
- **A follower's row** has `follower_id`, and its `to_id` is the member followed: the devices are the friend's, never the member's.
- **The words** (`infra/push/notice-texts.ts`) show on a locked screen: first names, never coordinates, a phone number or a tag. The tag `trip-<id>-<who>` lets a newer one take the
  place of the last, on the phone and (hashed) at the service.
- **Routes** (`http/routes/push.ts`, `/api/me/notifications`): `GET`, `PUT` and `DELETE /device`, `PUT /choices` (`user_settings.push_check_ins`), `POST /test`.
- **In the page** (`notify/browserPush.ts`, no React): `turnOn` asks the browser, only from a tap. `pushFor` in `state/ui.ts` remembers who turned them on here, so that
  `PushKeeper` (lazy, from `Root.tsx`) registers again after a new sign-in or a new key, and tells the site when the permission was taken back. Signing out ends them
  (`forgetHere`), and so does someone else signing in. `usePush` is the switch that `NotifyCard` and `NotificationsSection` share.
- **In the service worker** (`sw/notices.ts`): it shows what arrives, always something, or an iPhone takes the permission back. A path that isn't this site's is ignored. The buttons on
  "Are you back?" post the email's one-question key to `/api/answers`, so they need no session. `tellOutcomes` says what became of a check-in that Background Sync sent.

## Following from home (`API/src/domain/trip-followers.ts`, pure)

Someone who isn't going follows **one** member: by a private link, or as a friend on the site. Up to 10 each, 5 new email addresses a day.

- **`followedTrip`** is all that reaches them: that member's own dates, the plans they are on and may show, their status, vehicle, home-by time and
  log, and until they are home the phone, vehicle, tag and counties. No id, no other member's name, not the trip's name, no note. What is seen
  by `me` comes as the area's name (`privateAreas`). Where the phone was, only once its person is 3 hours overdue.
- **How long (`maySeeNow`):** until the member turns it off, leaves the trip, or a week after everyone is home (`followersUntil`; a week
  after the last day when nobody ever checked in or gave a time). A friend also stops when they are unfriended, and while they are on the trip
  themselves. `finished-trips` then deletes the row with its address.
- **The link** is `/t#<key>`, a `follow` key over the row's `nonce`; "stop these emails" is a `stop` key, which opens nothing else. The
  database holds no working link, and the member can copy theirs again. Wrong, turned off and over all answer the same 404.
- **The first email** says who asked for it. Every follower email has `List-Unsubscribe` for one tap in the mail program (RFC 8058); `GET`
  on that address only leads to `/t/stop`, whose button does it. It is the one key in a query, and works for nothing but the emails.
- **Which emails:** 3 hours overdue, the all-clear (to those who were told), and reaching or leaving where the member stays and home safe. They are
  written by `infra/mail/follower-notices.ts` from `followedTrip`, so they can't hold more than the page.
- **"I've heard from Sam"** from 3 hours on, as members can. The log line has `from_follower`, and the others read the name the member
  gave ("Mom says Sam is home safe"). Undo works for them too.
- **Only the member** sees who follows them (`TripDto.followers`), and whether each has opened the page (once an hour at most; their own look doesn't count).

## Asking other groups nearby (`API/src/domain/nearby.ts`)

Stage 4: "Have you seen Sam?", to opted-in hunters in the same area.

- **Tables** (migration `0054_nearby_asks`): `allow_nearby_asks` and `receive_nearby_asks` (both default `0`) on `user_settings`,
  plus `nearby_asks`, `nearby_recipients` and `nearby_answers` (all in `PRIVATE_TABLES`). The pure rules are exported as
  `@ga-hunts/api/nearby`; storage is `infra/db/sqlite/nearby-store.ts`.
- **Who can be asked about (Dec 23 safeguards):** explicit opt-in on both sides, at least 2 confirmed going members (no solo trips),
  account at least 7 days old, own check-in phone place in the area, 1 ask per person per 24 h.
- **Who is asked:** a 10-mile radius cap when outside public land (no county-wide fallback), at most 3 alerts a day per recipient and
  100 recipients per ask. `NEARBY_ASKS=off` is the kill switch: no new ask, by hand or by itself.
- **When:** members and followers can ask from 3 h overdue (`DUE_STEP.told`); `due-timer.ts` asks by itself at 24 h (`told_at + 21 h`).
- **Stopping:** every ask emails the overdue person a signed `/t/stop-ask#<key>` link (`stop_ask` purpose).
- **Answers:** a sighting appends `kind = 'sighting'` to `trip_events`, tells members and told followers, and never ends an overdue
  alarm. All-clears go to the exact `nearby_recipients` list (`nearby_clear`), once the tap can't be undone.
- **Undo:** taking back the "home safe" that ended the alarm opens its ask again (`reopenForPersonTx`). A stopped ask stays stopped.

## Tables (migration `0040_trips`)

Personal data: never audited, never in a search or an export, `no-store` on every route.

| Table              | Holds                                                                                                                                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `trips`            | `owner_id` (the maker), `name`, `from_date`, `to_date`, `ended_at` (everyone is home safe), `rev`, `plan_rev`, `info_rev`                                                                                               |
| `trip_members`     | Primary key `(trip_id, user_id)`: `role`, `status`, `invited_by`, `note`, own `from_date`/`to_date` (null = the trip's), `stay` (`camp`, `own`, `none`), `invited_at`, `joined_at`                                      |
| `trip_items`       | `added_by`, `audience`, `kind` (`hunt` or a pin kind), `hunt_id` or `lat`/`lon`/`radius_m` (a `CHECK` keeps one or the other), `name`, `note`, `public_land_id`, `county`, `seen_by`, `rev`; one plan per hunt per trip |
| `trip_item_people` | `(item_id, user_id, on)`: for some or one, who is on it; for everyone, a member's answer (`on` false took themselves off)                                                                                               |
| `trip_item_days`   | A pin's days as merged ranges (`normalizeDays`); none = all of them                                                                                                                                                     |

Migration `0045_trip_check_ins` adds three tables, `trip_members.home_by`, and two partial unique indexes in place of
`trip_items_hunt_idx`: a hunt is on a trip once for everyone, and once per person who added it for some or one.

| Table               | Holds                                                                                                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `trip_events`       | The log: who it is about, who said it, `kind`, the place's copy, `note`, `back_by`, `at` (tapped), `created_at`, `client_id` (once per sender), `rev`, `removed_at` (undone: the row stays without content) |
| `trip_phone_places` | Where the phone was at one of those lines                                                                                                                                                                   |
| `trip_vehicles`     | Where each person's vehicle is: a pin's copy, words, or a spot of its own with who may see it. The latest row counts; the one before it stays, for Undo                                                     |

Migration `0046_trip_overdue` adds two tables, `trip_members.phone`, `vehicle` and `tag`, `trip_phone_places.county`, and
`user_settings.trip_contact` (what someone last said, to fill in the next trip).

| Table      | Holds                                                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `trip_due` | One row a person and trip: `what` (`back` or `home`), `due_at`, `set_at`, `step`, `next_at`, `nonce`, when each step came, `failures`, `before` (the alarm the last tap ended) |
| `outbox`   | Notices: `key` (unique), `channel`, `kind`, who it is about and to, `nonce`, `deliver_after` (null once done), `attempts`, `outcome`. No address and no words                  |

Migration `0047_trip_followers` adds `trip_followers` (who is followed, a friend's id or a `label`, `email`, `nonce`, `emails_stopped_at`,
`last_opened_at`), `trip_events.from_follower` and its `follower_id`, and `outbox.follower_id`.

Migration `0049_push_notifications` adds `devices` (one a session and one an address), `user_settings.push_check_ins` and `outbox.device_id`.

Migration `0050_home_shortcuts` adds `home_shortcuts` (one row a user: the key's hash, `created_at`, `last_used_at`) and `trip_events.by_phone`.
The log's kind `phone_wrong` is "I'm not home".

Migration `0051_trip_messages` adds `seen_rev` (default 0), `last_online_at` (nullable), and `muted` (default false) on `trip_members`.
Messages are rows in `trip_events` with `kind = 'message'`, sent through `sayTx` (`infra/db/sqlite/trip-messages.ts`), idempotent on `client_id`,
up to 2,000 characters and 30 a minute per person. Removing clears `note` and sets `removed_at`, keeping the row as `"Message removed"`.
`markSeenTx` updates `seen_rev` without bumping `trips.rev`, and mute-only `PUT /:id/me` does the same. Check-in helpers (`settleEnd`,
`hasBegun`, `phoneTrips`, `tripNow`) and `followedTrip` (`linesFor`) ignore `kind = 'message'`. Message notifications are push-only
(never emailed), wait 5 seconds (`MESSAGE_NOTICE_HOLD_MS`), replace one tag per trip (`trip-<id>-msg`), and are silenced by `muted`
(never overdue notices, and never by `wantsCheckIns`).

**Live WebSocket sync (`API/src/domain/trip-live.ts`, `services/trips/live.ts`, `http/middleware/own-pages.ts`, `Web/src/trips/live.ts`, `useTripLive.ts`):**
`GET /api/trips/:tripId/live` upgrades through `@hono/node-server` with `ws` (`WebSocketServer({ noServer: true, maxPayload: 16 KB })`),
guarded by `requireSession`, `ownPages` (`Origin` check), and `going` membership (404 non-member, 403 invited, 503 when full).
Caps: 5 connections per user and 2,000 total (counted again when a connection opens), 30 messages/min shared with HTTP (`services/trips/message-limit.ts`),
120 frames/min a connection (every frame, before it is read), 256 KB waiting for a page that doesn't read (then dropped without a goodbye), 2 s to answer a goodbye before the socket is cut (`WS_GOODBYE_MS`), 25 s heartbeat (2 missed closes), 5 min session/membership recheck, 10 s offline grace before saving `last_online_at`
(exposed only in `late.search` at 3 hours overdue and cleared 1 hour after `ended_at` with phone places).
A connection ends with the sign-in it was opened with, through `AuthService.onSessionEnded`: the auth library's own event for a deleted session, so signing out,
ending a session, a new password and a disabled or deleted account all count, whatever endpoint they come from. Once ended, nothing it still sends is read.
A message goes out as it is stored (`messageDto`), the same as in the log. One sent again under the same `client_id` changes nothing and reaches nobody:
only its author's page hears that it arrived. Removing a message twice says so once.
Only messages travel whole; everything else emits `{ type: 'news', rev }` with 100–500 ms client jitter before fetching `/changes`.
Shutdown closes all sockets first with code `1012`. `documentCsp` includes same-origin `wss:`/`ws:` for Safari ≤ 15.3.
Client (`live.ts`, pure TypeScript) reconnects with 1–60 s backoff (0–5 s after `1012`), 40 s silence timeout, 30 s background close,
5 s `say` fallback to stage 2's offline queue using the same `client_id`, and a stop on `4401`/`4404`.
The author's own sockets get their message with its `client_id`, which settles the send; the others' frames leave it out.
`say`, `seen` and `typing` each carry the page's user (`user_id`): on a connection opened with someone else's sign-in the server does
nothing with them and closes with `4401`.
After `4401` the page asks `/api/me`: nobody signed in shows "You're signed out" (`TripPage`), and the same user still signed in
(with a new session, as after changing the password) connects again.
`MessagesTab` and `PeopleTab` show green dots paired with text (`"Online"`), and typing dots stand still under reduced motion.

Migration `0054_nearby_asks` adds [the tables of stage 4](#asking-other-groups-nearby-apisrcdomainnearbyts).

- **`rev`:** every write adds one to `trips.rev` and stamps what it changed: `plan_rev` for people and plans,
  `info_rev` for the name and dates, `trip_items.rev` for a plan. A change names the `rev` it was made on; a later
  change by someone else is a `StaleChangeError`, which the routes answer 409 `STALE` with the current trip.
- **Re-imports:** `absorbHunts` calls `moveTripItems`, so a plan follows its merged hunt; a trip that already has the
  kept hunt keeps that plan and gains the other's people. Deleting a hunt deletes its plan.
- **Account deletion:** Better Auth's `databaseHooks.user.delete.before` calls `stores.trips.leaveAll(userId)`, whether the person or
  staff delete the account, so each trip passes on (`handOver`) instead of going with it.

## Routes (`API/src/http/routes/trips.ts`, `/api/trips`)

`requireSession` (404 with sign-in off, 401 signed out), `Cache-Control: no-store`, the marks' write limit (120 a
minute) on every change, and 30 invites an hour (`trip-invite-send`, kept in `limit_hits`) on `POST /` and
`POST /:id/invites`. Changes answer `{ trip }`: the trip as the user sees it then, or null once they aren't on it.

| Route                               | Does                                                                                                                                                                               |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /`                             | `{ now, invites, coming, past }` (past: the latest 50): name, dates, areas of plans for everyone, people, `waiting` (invited, no answer), `hunt_ids` (for everyone, and one's own) |
| `POST /`                            | `{ name, from, to, hunts: [{ hunt_id, days? }], invite?, note? }`: the hunts are marked Going for the maker                                                                        |
| `GET /:id`                          | `{ trip }` (`TripDto`)                                                                                                                                                             |
| `GET /:id/live`                     | WebSocket (`ownPages` + `requireSession`): live `hello`, `message`, `news`, `seen`, `typing`, `online`, `no`, `beat`                                                               |
| `GET /:id/changes?after=<rev>`      | `{ rev, plan_changed, events, removed, has_more }`: the log's lines written since that `rev` (0: all), paged with `limit`/`before`                                                 |
| `POST /:id/messages`                | `{ client_id, text, at, sent_at? }`: adds a conversation message (up to 2,000 chars, 30/min, idempotent on `client_id`)                                                            |
| `DELETE /:id/messages/:eventId`     | Removes a message in place (author or trip maker), leaving `"Message removed"`                                                                                                     |
| `PUT /:id/seen`                     | `{ rev }`: advances the user's `seen_rev` without bumping `trips.rev`                                                                                                              |
| `POST /:id/check-ins`               | `{ client_id, what, where?, at, sent_at?, back_by?, vehicle?, note? }`, answering `{ trip, check_in: { id } }`; the same `client_id` again changes nothing                         |
| `DELETE /:id/check-ins/:eventId`    | Undo: whoever sent it, for 10 seconds (and 5 more for a slow connection); one's own phone's "home safe" for 24 hours                                                               |
| `PUT /:id/check-ins/:eventId/place` | `{ lat, lon, accuracy_m?, at? }`: where the phone was                                                                                                                              |
| `POST /:id/people/:userId/heard`    | `{ client_id, how: out \| home, back_by? }`: someone else heard from them                                                                                                          |
| `POST /:id/due`                     | `{ client_id, answer: back \| later \| not_going, at, sent_at? }`: the user's answer to "Are you back?"; `later` is an hour from the tap                                           |
| `PUT /:id/me/vehicle`               | `{ spot, seen_by?, note? }`: the vehicle, put on the map                                                                                                                           |
| `PATCH /:id`                        | `{ rev, name?, from?, to? }` (editors)                                                                                                                                             |
| `DELETE /:id`                       | The maker                                                                                                                                                                          |
| `POST /:id/items`                   | A hunt `{ kind: 'hunt', hunt_id, audience, people?, seen_by?, note? }` or a pin `{ kind, spot: { lat, lon, radius_m? }, name?, days?, … }`                                         |
| `PATCH /:id/items/:itemId`          | `{ rev, … }`; a hunt keeps its own place and days                                                                                                                                  |
| `DELETE /:id/items/:itemId`         | `{ rev }` in the body                                                                                                                                                              |
| `PUT /:id/items/:itemId/me`         | `{ on }`: in for a plan (a hunt is then marked Going), or off it                                                                                                                   |
| `PUT /:id/me`                       | `{ status: going \| declined \| left, from?, to?, stay?, hunts?, home_by?, phone?, vehicle?, tag?, note? }`                                                                        |
| `POST /:id/invites`                 | `{ user_ids, note? }`: friends of the person asking (editors)                                                                                                                      |
| `PATCH /:id/people/:userId`         | `{ can_edit }` (the maker)                                                                                                                                                         |
| `DELETE /:id/people/:userId`        | Removes someone (the maker); they get a 404 from then on                                                                                                                           |

Followers (`routes/trip-followers.ts`, `/api/trips`): `POST /:id/followers` (`{ name, email? }` or `{ user_id }`) and `DELETE /:id/followers/:followerId`
for the member; `GET /:id/following`, `POST …/following/:followerId/heard`, `DELETE …/heard/:eventId` and `DELETE …/following/:followerId` for the
friend who follows. The list (`GET /`) has them under `following`.

Asking other groups: `GET` (who would hear) and `POST` (send) on `/:id/people/:userId/ask` for a member, the same on
`/:id/following/:followerId/ask` for a friend who follows, and `POST /api/follow/ask-preview` and `/ask` for a follower's link.
`routes/nearby.ts` (`/api/nearby`) has the rest: `GET` and `POST /:askId` and `POST /:askId/report` for a signed-in recipient, and
`POST /stop` `{ key }` for the owner's email link, without a session.

Outside `/api/trips`, without a session, the key never in the address (but for one-tap unsubscribe):

- `POST /api/trips/home-shortcut`: [a phone got home](#home-safe-from-a-phone-apisrcdomainhome-shortcutts-pure), its key in a header. The key itself is made and
  ended under `/api/me/home-shortcut` (`GET`, `POST`, `DELETE`; signed in).
- `POST /api/answers/look` `{ key }` and `POST /api/answers` `{ key, … }`: the email's buttons (30 in 10 minutes an address).
- `POST /api/follow` `{ key }` (`FollowDto`, `follow-dto.ts`), `/heard`, `/undo`, `/stop`, and `GET` and `POST /unsubscribe?key=` (`routes/follow.ts`;
  300 in 10 minutes an address, because an open page asks every minute).

- **Joining** (`PUT /:id/me` with `going`) is one transaction: own dates, where they stay, and the hunts for everyone
  they are in for (all of them when `hunts` is left out on joining). A ticked hunt is marked Going for `joiningDays`,
  unless it already is (it keeps its own days), and a pending hunt invite to them for it counts as
  accepted. The invite's note goes. "I'm in" for a hunt added later (`PUT …/items/:itemId/me`) gives the same days,
  or, with none of the others' days in one's dates, the hunt's own days there; a hunt wholly outside them is a 400.
- **A hunt stands on a trip once, as far as each person can see.** Adding one that some or one of them have there joins it
  (`joinHuntItem`): for everyone it becomes the trip's, else the plan is for some, the user among them. One kept from the
  user (`seen_by` not `trip`) is left alone and says nothing: the user gets a plan of their own (the site never makes such a hunt).
- **Changing where one stays** clears one's own answers on every place to stay for everyone, so the new choice counts.
- **Adding a hunt** marks it Going for the person adding it; the others are asked ("are you in?", `unanswered`).
- **A pin's place** travels only in the request body. `placeOf` (`services/trips/place.ts`) stores the land under it
  (`PublicLandStore.landsAt`: the R\*Tree on `public_land_geometries`, then point in polygon; the smaller land wins, a
  hole is outside) and its Georgia county (`ga-counties.geojson`, read once by `cachedCountyShapes`). A general area
  uses its middle. Outside every land and county both are null.
- **Invites** follow hunt invites: usable friends only (400 otherwise), at most once a day per sender, trip and friend,
  and no email to someone who turned emails off. `tripInviteEmail` gives the trip's name and dates and links to `/trips/<id>`, never its
  places: a name that holds one of them (`nameTellsPlace`; the suggested names do) is left out.
- **`GET /api/me`** adds `notices.trip_invites` (invites on trips not yet past their last day) and `trip_now` (the trip that
  is on for the user, by their own dates: its name, those dates, their state, place in words and time), so the strip costs no request.
  `phone_trips` (`{ id, rev }`) names the trips the phone keeps: from `PHONE_TRIP_DAYS` (7) before the user's own days until as long after them, and while they are out.
- A trip's hunt carries `location_type` (which side of the search it is on), so the Web's plan sheet can open it.
- A change that answers 200 or 409 is typed as both (`ChangeResponse`), so the Web's RPC client keeps the trip's type.

## Web (`Web/src/pages/trips/`, `Web/src/components/trips/`, `Web/src/trips/`)

The screens are described in [the trips screen file](../design/screens/trips.md).

- **Routes** (under `signedInRoute`, lazy): `/trips` (`TripsPage`), `/trips/new` (`NewTripPage`, `?hunt=` ticks the
  hunt it was opened from) and `/trips/$tripId` (`TripPage`, `?add=pin` or `?add=stay` opens the pin placer once,
  then leaves the URL; `stay` pins the user's own place). For someone invited, the same address shows `TripInvitePage`.
  **Trips** is in the account menu, with the number of invites (`notices.trip_invites`). Nothing about a trip goes in the URL but its id.
- **Queries** (`trips/useTrips.ts`): `['trips']` for the list and `['trip', id]` for one trip, neither in the saved copy of
  public answers (a trip's own copy is [below](#without-signal-websrctripscopiests-sendwaitingts-websrcswswts)) and both dropped on sign-out (`dropPersonalQueries`). `{ trip: null }`
  becomes a 404 `ApiError`, shown as "You're not on this trip". `useTripChange` runs a change and puts the answer in
  the cache; a 409 `STALE` puts the trip from its body (`ApiError.body`) in the cache and shows a yellow notice; a
  404 (removed meanwhile) asks for the trip again. Its options say what else to refresh: `marks`, and `me` for the
  invites counted there and for `trip_now`. `useCreateTrip` refreshes the marks (the hunts become Going).
- **Others' changes:** `useTripLiveConnection` (`trips/useTripLive.ts`) hears of them over the live WebSocket (above). While that is closed or
  unavailable it asks `changes` every 30 seconds instead, and fetches the trip again when `rev` moved.
  So a form keeps the `rev` it opened on (`TripInfoSheet`, `PinSheet`) and takes the newer one only from a 409 (`onStale`), after its
  user was told. An answer older than the trip in the cache is dropped.
- **Messages** (`useMessages.ts`): `tripMessagesQuery` is the log's newest page, keyed by `rev`, and the phone's copy fills the same key.
  - **Seen** is what was on the screen: `useOnScreen` watches the end of the list, above the composer and with the page in front. The site is told then (over the socket,
    else `PUT /seen`), again every so often until it has it, and only its answer changes the trip here. The site sends no notification for what counts as seen.
    One's own message moves one's `seen_rev` only when nothing before it was unseen (`sayTx`).
  - **Not sent yet** (`drafts.ts`, in the page's memory by user and trip): the words, the photos picked, and messages the site refused, whole. It outlives a look
    at another tab; signing out empties it. `photoCache.ts` has the thumbnails the worker keeps.
  - **The tab** follows `?tab=` when the address changes; a tap on a tab stays off the address. `?save=photos` opens Save photos once and leaves it.
- **Checking in** (`trips/core/checkIn.ts`, pure): `firstStep`, `placeChoices`, `defaultBackBy`, `vehicleChoices` and `readings` are what
  `CheckInSheet` opens on, offers and says; `personLine` and `stripLine` are Right now and the strip. `useCheckIn` keeps it on the
  phone and sends it from there, so one that gets no answer within 6 seconds waits (below). `useMarkHome` marks several people at once, so that Undo still works for all.
  A sheet left open past the time it shows asks again. The phone is asked where it is only in that tap, and its place
  goes after the check-in, which never waits for it.
- **Someone late** (`trips/core/late.ts`, pure, has the words): `LatePanels.tsx` is the question on the Plan tab (`QuestionPanel`, yellow, red once the
  others were told) and what the others need to find someone (`MissingPanel`, red). `HeardSheet` is "You've heard from Sam", `OverdueInfoSheet` is
  "If you're overdue" on the People tab. `role="alert"` says each step once.
- **Home safe from the phone:** `HomeShortcutSection.tsx` on the account page makes the key, shows it once with the steps for each kind of phone, and asks every 4 seconds
  whether the phone got through. `PhoneSaidHome.tsx` is "Not home?" on the Plan tab; `phoneSaidHome` (`checkIn.ts`) says when it shows.
- **The answer page** (`AnswerPage.tsx`, `/t/answer`, outside the signed-in part, private in `PAGE_ROUTES`) reads the key after the `#`. It is in
  `ON_DEMAND_ADDRESSES`, so the installed app never answers it from its offline copy.
- **Following** (`trips/core/follow.ts`, pure, has the words; `trips/useFollow.ts` the requests, asked again every minute): `FollowView` is the one page
  for both ways in, and draws the member's part as a trip of theirs alone (`followAsTrip`), so the map and the stops need nothing new.
  - `FollowPage` (`/t`) and `StopEmailsPage` (`/t/stop`) are outside the signed-in part, private in `PAGE_ROUTES` and in `ON_DEMAND_ADDRESSES`. The
    link's answer is dropped as soon as the page closes (`gcTime: 0`), and nothing of it is kept offline.
  - `FollowedTrip` stands at `/trips/$tripId` when the trip itself answers 404: whom this user follows there, else "You're not on this trip".
  - `Followers.tsx` has the Share sheet, the link's sheet and "Following you from home" on the People tab.
- **Asking other groups:** `AskSheet` (from `LatePanels` and `FollowView`) shows who would hear and what is shared. `SeenPage`
  (`/trips/seen/$askId`, signed in) is a recipient's answer and **Report**; `StopAskPage` (`/t/stop-ask#<key>`, no sign-in) stops one.
  Both addresses are private in `PAGE_ROUTES`.
- **The strip** (`TripStripSlot` in `PageShell` and `FilteredPageShell`, lazy) reads `me.user.trip_now`, and fetches the trip only when Check in is
  tapped.
- **The plan** (`trips/core/plan.ts`, pure): `stopsOf(trip, me, day?)` groups the days that have the same plans into stops;
  in each, the hunts with the shared pins in their area, other shared pins, places to stay, own plans, nights without
  a place to stay (never the last day) and whether the day is open. `planDays` is a hunt's days (anyone's on it), a
  stay's nights (the day each night starts) or a pin's days (all when none). Words: `namesOf`, `stopLabel`,
  `tripDatesLabel`, `whenLabel`, `pinWhat`, `stayNights`, `whoChanges`.
- **Each person's part** (`plan.ts`): `pageDays` is the trip's days and this user's own outside them (`isExtraDay`,
  dashed); others' extra days show only on the People tab (`personDatesLabel`). A stop's `there` is who is on the trip
  those days and `leaving` whose last day it is ("Driving home"). `MyPart` (`myPart`, `partBody`) is what
  `YourPart.tsx` edits for both Your dates and the invite page; a one-day visit sends `stay: 'none'`. `huntInDates` and
  `huntChoiceLabel` work out the invite page's hunts with the API's own `joiningDays`.
- **People** (`PeopleTab.tsx`): the list, `YourDatesSheet`, `InviteFriendsSheet`, `FriendTicks` (New trip uses it too)
  and `LeaveTripModal`.
- **Elsewhere:** `MySeasonPanel` lists the hunt year's trips; `PlanHuntModal`'s Trip field offers `tripsForHunt` (`trips={false}`
  on a trip's own pages); `FriendsPage` asks first when `sharedTrips` finds one (`trips/core/newTrip.ts`).
- **New trip** (`trips/core/newTrip.ts`): `goingHunts` (Going hunts not yet over, their days from today on), `freeSets` (saved free days from today
  less the days Going hunts book), `pickedRanges` and `datesFrom` (the dates follow what is ticked), `datesProblem`
  (60 days at most). A hunt's Change days opens the plan sheet, so its days stay its mark's.
- **The map** (`TripMap.tsx`) draws the trip's areas from `useAreaLands` (the area page's `['public-land', id]`
  queries), general areas as `@turf/circle` polygons and pins as markers. While the trip is on, the faces of
  those who said they are at a pin sit on it (not once their time has passed), and vehicles are square badges (`parkedVehicles`).
  A red dot is where the phone of someone 3 hours overdue was. `data-map-idle`, `data-trip-pins`, `data-trip-areas`, `data-trip-vehicles` and
  `data-trip-phones` are for e2e. **The placer** (`PinPlacer.tsx`) keeps the pin (or a circle sized with
  `metresPerPixel`) fixed in the middle; `areaAt` (`trips/core/geo.ts`, point in polygon, holes outside) names the area for
  the readout and the sheet, and the server stores its own answer.
- **Sunrise and sunset** (`trips/core/sun.ts`) use the NOAA approximation in Georgia's time zone, at the day's first pin or
  else the first area's point. **Add to my phone's calendar** (`trips/ics.ts`) is one all-day event, `uid`
  `trip-<id>@calendar.ga-hunts`, `SEQUENCE` = `rev`, its description the link: no places.
- `BackShell` (`components/layout/`) is the header with Back that the area page and the trip's page share.

## Without signal (`Web/src/trips/copies.ts`, `sendWaiting.ts`, `Web/src/sw/sw.ts`)

The one place personal data is kept offline: `trips/phoneStore.ts`, three IndexedDB databases of their own (`ga-hunts-check-ins`, which has waiting messages too,
`ga-hunts-trips` and `ga-hunts-photo-uploads`), so a release never takes a check-in with it. A browser that refuses a database gets the page's memory instead.

- **`TripKeeper`** (lazy, from `app/Root.tsx`) runs on every page for someone whose `phone_trips` isn't empty, or whose phone still has something
  (`tripsOnPhone` in `state/ui.ts`, so nobody else downloads any of this). It keeps the copies, sends what waits, and has the worker keep the pages.
- **The copies** (`keepCopies`): each trip `/api/me` names, with its log and its areas' borders, saved under its user's id again when `rev` moves.
  The others go, and so does anyone else's. Signing out empties the phone (`emptyPhone`), whatever `tripsOnPhone` says; a copy also goes a week after its user's last day.
  When neither the sign-out's answer nor `/api/me` says that the sign-in ended, nothing is emptied and the page says "You're still signed in" (`AccountMenu`).
  A check-in tapped in those seconds stays for the next sign-in, and the page says that too.
- **Opening from a copy** (`openWithoutSession`, asked by `signedInRoute` for `/trips` and `/trips/$tripId` only): when the site hasn't said who is
  signed in within 2.5 seconds, or the browser is offline. The copy's user is an id and a name in `['trip', 'phone']`, never a session: the route's
  `user` is null then. The keeper asks on, and the site's answer wins: another user, or nobody, and the trips leave the screen.
- **A check-in that waits** (`trips/core/waitingItem.ts`): kept at the tap with its time and, when known, the phone's place. `sendWaiting` sends the oldest first and
  stops at the first that gets no answer, a 401, 408, 429 or a 5xx, so none overtakes another. One sender at a time (Web Locks), pages and worker together.
  - **Messages wait in the same queue, after every check-in:** the messages' own limit never holds back "home safe". A message is never called a check-in, in the strip
    or in "Your check-in went out".
  - It goes every 30 seconds, when the connection returns and when the page is looked at; with the site closed only by Background Sync (Chrome, on Android
    and PCs). Safari has none, so an iPhone's page says that it must be opened again (`by_itself`).
  - Refused, it stays with the reason until its user has read it. But that someone is OK must get through: when its pin is gone (404) or the question was
    closed by someone else (409), it goes once more in words (`secondTry`).
  - The user can't sign out while a check-in, message or photo waits (`stillWaiting`): that would lose it. A message or photo that can't go has **Remove**. If the session
    ends by itself it stays, and goes once the same user signs in.
  - **Whose it is** goes with what is sent, never whoever is signed in by then ([Whose page it is](#whose-page-it-is-apisrcdomaintrip-userts-websrcapipageuserts)). The server refuses it for anyone else, and the phone
    keeps the item.
  - **How long** (`waitedTooLong`): a check-in waits up to 30 days. A message or photo goes with its trip's copy, a week after the trip (`messageKeptUntil`, kept with it as
    `until`); one written later has a day, or a week while its user is still out. Never more than 30 days, however far off the trip is. The Privacy page says so.
- **What the page shows** (`trips/core/waiting.ts`): `withWaiting` puts the user where they last said, on their own page only. `WaitingPanel` says what the
  others still go by (`stillExpected`), and never "sent". What changes the plan is marked "(needs signal)" or answers a tap with why.
- **The service worker is ours** (`Web/src/sw/sw.ts`, built with its own `tsconfig.json`): the page's message `keep-trip-pages` fills the cache
  `ga-hunts-trip-pages` with the files that `vite.precache.ts` marks (`tripFiles`), about what the trips' pages import; `drop-trip-pages` empties it. A new version
  installs only once it has them all. `/trips` then opens from the phone, also on a weak signal.
- **The map** draws its borders and pins without a picture of the ground: `useBasemapFallback({ drawAnyway: true })` takes the topo style, which is part of the
  site, when the street style doesn't come.

## Whose page it is (`API/src/domain/trip-user.ts`, `Web/src/api/pageUser.ts`)

A page left open can belong to someone who signed out since, on a shared computer. The browser sends whoever's sign-in it has now, so a tap would go out as theirs.

- **Every trip request that changes something names its user** in `X-Trip-User`. `requireNamedUser` (on `tripRoutes` and `tripFollowerRoutes`) answers 401 for another
  user's id ("Someone else is signed in here now. Sign in again to go on.") and 400 for none, before any work. A `GET` may leave it out, as a picture or a download can't send
  one; with another's id it is refused too. The name only ever refuses: the session decides who asks.
- **In the Web** `tripFetch` (`api/client.ts`) adds it to whatever goes to `/api/trips`: the user `/api/me` said, else the one whose copies the phone opened from (`pageUserId`).
  What was kept names its own user, and that stays. The live connection's frames carry `user_id`.
- **On a 401** the page asks `/api/me` (`askWhoIsIn`). When that names someone else, `useMarksOwner` drops the old user's personal queries in the same step, before
  React draws, so nothing of theirs shows under the new user's name.
- **Signing out** (`endSession` in `AccountMenu`) names its user as well, and the server (`app.ts`, before the auth library) refuses it with 401 when someone else is
  signed in. The page then takes its own user's things off the phone, says that the other stays signed in, and opens the search.
- **An answer that comes late**, once the page is someone else's, is not kept (`keepTrip` in `useTrips.ts`): the trip as the last user saw it would send what is tapped on it
  in the new user's name. New trip starts afresh for another user.
- **Once signed out** the page is nobody's at once (`user: null` in `['me']`), whether or not the site answers again, which drops all that was the user's.
- Outside `/api/trips` nothing names its user yet: a sighting for another group (`/api/nearby`), marks, friends and account settings
  ([plan](../plans/2026-12-account-requests-name-their-user.md)).

## Photos (`API/src/domain/photos.ts`, `API/src/infra/photos/`, `Web/src/trips/shrink.ts`, `photoZip.ts`)

- **Two-step send:** `POST /api/trips/:tripId/messages` accepts optional `photos: [{ width, height, alt? }]` (up to 10/message, 200/trip), creating pending `trip_photos` rows with random `photos/<32-hex>` keys (never exposed to clients). Each photo then uploads via `PUT /api/trips/:tripId/photos/:photoId` (`?size=thumb`, then full) with a dedicated 1.5 MiB body limit and 60/hour per-user rate limit.
- **Streaming & sanitization:** uploads stream through `createJpegSanitizer` directly to a temp file (computing SHA-256 and byte length on the fly), stripping APP1–APP15 and COM metadata while rebuilding a minimal 36-byte APP1 block only for EXIF Orientation `2..8`, checking SOI/SOF/SOS/EOI, and rejecting polyglot trailing data or oversized streams. Downloads stream directly from `PhotoStore.getStream` with `X-Content-Type-Options: nosniff` and `Cache-Control: no-store` (the browser's own cache would go on showing them after the sign-in was ended elsewhere); `POST /api/auth/sign-out` emits `Clear-Site-Data: "cache"` and `emptyPhone` clears cached thumbnails from the service worker (`ga-hunts-trip-photos`).
- **What the sanitizer refuses or drops:** metadata between scans too (a progressive picture has several), a JFIF header's thumbnail, a second frame, more than 16 million pixels (`MAX_PHOTO_PIXELS`), and pictures with endless markers or scans. Fill bytes inside a scan stay as they came, and what comes in is collected into blocks of 64 KB before it is cleaned and written, however small the pieces it was sent in, so a crafted file costs about what a photo does.
- **Stored once:** a second `PUT` of the same size answers 409 `ALREADY_UPLOADED` and changes nothing, so what people saw or reported can't be swapped. While the message has an open report, a picture still missing is refused too (409 `CONFLICT`), also when the report comes while it is on its way. The words don't say why, but nothing else gives that answer there: a sender who holds a photo back and tries it later can work out that the message was reported. The same picture sent twice at once gets 429 with `Retry-After` (`onePhotoAtATime`). Files that interrupted uploads left in `.tmp` go in the daily housekeeping after an hour (`photo-left-uploads`).
- **Storage & retention:** production uses private, encrypted, **unversioned** S3 bucket `ga-hunts-trip-photos` via `aws4fetch` with its own IAM user (`TRIP_PHOTOS_BUCKET`, `TRIP_PHOTOS_ACCESS_KEY_ID`, `TRIP_PHOTOS_SECRET_ACCESS_KEY`); development/tests use `TRIP_PHOTOS_DIR`. Deletions (message, trip, account, or 90 days after `ended_at`) remove DB rows first and record keys in `photo_deletes` (no FK to `trips`, plus an `AFTER DELETE` trigger) for retry with backoff; a weekly Sunday housekeeping sweep deletes unreferenced objects older than 1 hour. Seven days before the 90-day cutoff, `remindSavePhotos` sends one email per going member linking to `?tab=messages&save=photos`, which builds uncompressed ZIP downloads in chunks of 50 photos on the client.

- **Sending from any page** (`photoUploads.ts`, run by `TripKeeper`): the shrunk pictures wait in `ga-hunts-photo-uploads` and go one at a time, one page at a time (Web Locks). No answer, a 401, 408, 429 or a 5xx keeps them; `ALREADY_UPLOADED` counts as sent (only the answer was lost); a message whose photos the site refused keeps its words and pictures together for **Try again**, under the same `client_id`.
- **Thumbnails kept by the worker** (`ga-hunts-trip-photos`) go when the user signs out, when another user signs in, also since the last visit (`signedInAs` in `state/ui.ts`), and when the site says that nobody is signed in any more.

## Reported messages and moderation (`trip_message_reports`, `API/src/infra/db/sqlite/trip-report-store.ts`, `API/src/http/routes/admin/reports.ts`)

- **User reporting:** any going member may report another member's non-removed message via `POST /api/trips/:tripId/messages/:eventId/report` (`reason` up to 500 chars, 10 reports/hour per user, unique open report per `(event_id, reporter_id)`). Reporting emails `CONTACT_EMAIL` (or active admins when unset) with a link to `/admin/reports` and never includes the trip name, location, coordinates, or message text.
- **Strict isolation:** staff routes under `/api/admin/reports` require `requireStaff` plus `allow({ report: ['read'] })` or `allow({ report: ['resolve'] })`. Queries join only `trip_message_reports`, `trip_events`, `trip_photos`, and `user` — never `trips`, `trip_items`, `trip_members`, or other messages. Photos stream only via `GET /api/admin/reports/:id/photos/:photoId` with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- **Audit trail:** `GET /api/admin/reports` and `GET /api/admin/reports/:id` record `report.view`; `POST /:id/remove` records `report.remove` (clearing message text, enqueueing attached photos for deletion, resolving all open reports on that message, and broadcasting removal over WS); `POST /:id/dismiss` records `report.dismiss`. `GET /api/admin/reports/count` is unaudited so the sidebar badge stays quiet.
- **Reported nearby requests** ("Have you seen Sam?", table `nearby_ask_reports`, migration `0055_trips_hardening`): one per person and request. The first emails the person asked about their stop link, and staff; repeats do neither. `GET /api/admin/reports/nearby` shows who reported it and why, whom it is about, who asked, the area its recipients saw, and whether it is still open: never the trip or a coordinate. `POST …/nearby/:id/dismiss` closes it. Both are audited, and `/count` adds them to the badge. They go with the request, 90 days after everyone is home safe.
- **Admin suspension precedence:** `POST /api/admin/users/:id/disable` calls `stores.trips.suspendUser(id)`, which intentionally overrides Stage 2's "cannot remove someone who is out" check. It removes the user via `leaveTx` (handing over maker role or deleting solo trips), deletes their `trip_due` timers, drops pending non-`clear` `outbox` notices for them on that trip, deletes their `trip_followers` links as a friend, kicks their WebSockets, and broadcasts `news` to remaining members.

## Tests

- `API/test/domain/trips.test.ts`: `visibleTrip` for each viewer (stranger, declined, left, invited, member), hidden
  plans leaving nothing behind, `peopleOn`, `unanswered`, who changes what, `handOver`, days, limits, `tripName`.
- `API/test/infra/db/trip-store.test.ts`: making a trip from Going hunts, friends-only invites, 404 for a stranger,
  joining with a hunt unticked (and its hunt invite accepted), a camp for everyone and a stand for one, stale `rev`,
  the maker leaving and someone removed, `leaveAll`, a re-import merging hunts, and `placeOf` (smaller land, a hole,
  a border, Florida).
- `API/test/http/trips.test.ts`: the same through HTTP, the invite email, the hidden stand's coordinates absent from
  the JSON, the 409 body, `trip_now`, and account deletion passing the trip on.
- `API/test/domain/trip-events.test.ts` and `API/test/infra/db/trip-check-ins.test.ts`: order by tapped time,
  the same check-in twice, undo, someone else's word and its correction, the end of a trip and its return, who sees which place, phone
  places in no answer and gone in time, and the clock changes. The HTTP side is in `trips.test.ts`.
- `API/test/domain/trip-due.test.ts`, `API/test/http/trip-overdue.test.ts` and `API/test/services/due-timer.test.ts`: every step and outage, every
  route for every viewer at every step, the emails (kept in memory by a test mailer) and what they leave out, retries, the link's key, the 90 days,
  the reminders, and a timer that stopped.
- `API/test/domain/home-shortcut.test.ts` and `API/test/http/home-shortcut.test.ts`: when the phone is believed or asked about, an alarm it ends, the same answer whatever it did, keys that are
  wrong, replaced or off, the limits, "Not home?" and who hears it. `Web/test/app/phone-home.test.tsx` has the account section and the panel, and `Web/e2e/trips.spec.ts` the phone's own
  request, without cookies.
- `API/test/http/push.test.ts` and `API/test/infra/push/pusher.test.ts`: turning on and off, whose devices, which notices go which way, a service that says gone or fails, the
  words, and what is sent. `Web/test/notify/`: the card, the account section, what keeps them on, and the service worker's part with a worker made of plain objects. `Web/e2e/notifications.spec.ts`
  goes from a tap to an answer from the notification: `e2e/support/push.ts` stands in for the push service, and the server writes to `PUSH_OUTBOX_DIR`.
- `API/test/domain/trip-followers.test.ts` and `API/test/http/trip-followers.test.ts`: what a follower sees and never sees, how long, limits, each
  key only for its purpose, turned off, stopped, unfriended or on the trip after all, the emails and one-tap unsubscribe, and "I've heard from Sam".
- `Web/test/trips/follow.test.ts` and `Web/test/app/trip-followers.test.tsx`: the words for each step and for 911, Share, the People list, the link's
  page, stopping the emails, and a friend's page.
- `Web/test/trips/late.test.ts` and `Web/test/app/trip-overdue.test.tsx`: the words, the question, the panel for the others, "You've heard from
  Sam", "If you're overdue" and the answer page.
- `Web/test/trips/checkIn.test.ts` and `Web/test/app/trip-check-in.test.tsx`: what the sheet opens on in each situation, its sentence for each reader, the
  location refused, sending again, Undo, the strip, Right now, home safe for others, the log, and others' changes under an open form.
- `Web/test/trips/waiting.test.ts`, `sendWaiting.test.ts` and `Web/test/app/trip-offline.test.tsx`: the words, the order, what stops the sending and
  what is refused, whose they are, opening from the phone, the copies kept and dropped, and signing out. jsdom has no IndexedDB: the e2e test uses the real one.
- `Web/test/app/trip-messages.test.tsx`, `trip-live.test.tsx`, `trip-photo-sending.test.tsx` and `Web/test/trips/photoUploads.test.ts`: what counts as seen and unread, what is
  kept until it is sent, a connection closed as signed out, and photos sent from any page. `Web/test/serviceWorker.ts` stands in for the worker.
- `API/test/http/trip-named-user.test.ts` goes over every route of the two trip routers that isn't a `GET`, so a new one is covered by itself, and signing out.
  `Web/test/app/trip-page-user.test.tsx`: the page's side. The fake API (`test/msw/trips.ts`) refuses a change without a name in every other test too.
- `Web/test/trips/plan.test.ts` and `helpers.test.ts`: stops, gaps, own plans, words, New trip's picks and dates, point
  in polygon, sunrise, the `.ics` (no places), own dates and extra days, who is there and who is leaving.
- `Web/test/app/trips.test.tsx` (MSW: `test/msw/trips.ts`; the map and placer are stand-ins): the list, the account
  menu item, New trip (name and dates following, Create, Somewhere else), the plan, a day picked, a tent for everyone,
  a spot for one, a pin for some, Everyone and Own plans, a stale change, Take off the trip, and a trip the user isn't on.
- `Web/test/app/trip-people.test.tsx`: the People tab and its menus, inviting, Your dates, answering an invite (a hunt
  unticked, a hunt outside the dates, a stranger named, decline), "are you in?", leaving, and the menu's number.
- `Web/e2e/trips.spec.ts` (phone and desktop, the sign-in server): two Going hunts made a trip, a camp from the gap and
  a stand for one, its card, and a reload; then a friend invited, who joins with a hunt unticked and stays longer, and
  both calendars; then two people on a trip that is on, one checking in from the strip and the page, the other's open page
  following; then the same with the browser offline, a trip never opened before on that phone and a check-in that waits; then one who misses their time, asked, overdue, the other told, and the email's link answered signed out (`support/late.ts` takes
  the server's next step at once and makes that link); then one followed from home, by a link signed out and by a friend, until it is turned off. `e2e/a11y.spec.ts` checks New trip, the trip, the placer, the pin sheet, People, Your dates, Invite
  friends, the invite page, Trips, the check-in sheet, Right now, Messages, the strip, someone late, Share and the page behind its link.
- Messages: `API/test/http/trip-messages.test.ts`, `Web/test/trips/messages.test.ts`, and `Web/test/app/trip-messages.test.tsx` (`Web/src/components/trips/MessagesTab.tsx`, `Web/src/trips/core/messages.ts`, `Web/src/trips/useMessages.ts`).
- Asking other groups: `API/test/domain/nearby.test.ts`, `API/test/http/trip-nearby.test.ts`, `Web/test/app/trip-nearby.test.tsx`, and the
  Stage 4 case in `Web/e2e/trips.spec.ts` (the opt-ins persist, and both pages render safely).
- Live sync: `API/test/http/trip-live.test.ts` (real HTTP + `WebSocketServer` on port `0`), `API/test/services/trip-live-hub.test.ts` (what the hub refuses), `API/test/http/session-ended.test.ts` (every way a sign-in ends) and `Web/test/trips/live.test.ts` (fake timers).
- Photos: `API/test/domain/photos.test.ts` (streaming JPEG EXIF-GPS stripping preserving orientation), `API/test/http/trip-photos.test.ts` (two-step send > 64 KB, headers, `Clear-Site-Data: "cache"`, limits, isolation, deletion retries, weekly orphan sweep, day-83 email), `Web/test/trips/shrink.test.ts`, `Web/test/trips/photoZip.test.ts`, and `Web/test/trips/trip-photos.test.tsx`.
- Reporting & moderation: `API/test/http/trip-reports.test.ts` (report limits/alerts, isolation, audit log, photo streaming, remove/dismiss, suspension overriding out/overdue check and dropping pending notices).
