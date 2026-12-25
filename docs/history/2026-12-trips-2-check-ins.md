# Plan: Trips, stage 2: check-ins, following from home, and overdue notices

Status: **Done** (Dec 25, 2026), as five PRs: `feat/trip-checkins` (#212, migration `0045_trip_check_ins`), `feat/trip-overdue` (#220,
`0046_trip_overdue`), `feat/trip-followers` (#230, `0047_trip_followers`), `feat/trip-offline` (#243) and phone notifications (the last,
`0049_push_notifications`). What is left is the owner's: [the keys and an evening on real phones](../plans/2026-12-trips-on-real-phones.md).

> Historical record, kept for the reasoning and how each PR differed from the plan. The current rules are in
> [the trips screen file](../design/screens/trips.md) and [Trips](../architecture/trips.md). The [shared design](../plans/2026-12-trips/README.md)
> and the later stages are still plans.

## What the user gets

- **Check in** in two taps from any page while a trip is on: leaving, arrived, or home safe. The others read "Sam has
  arrived at Food plot stand".
- **Right now:** where everyone on the trip is, when they expect to be back, and where their vehicle is.
- **Someone notices.** The user says when they'll be back. If they aren't, the site asks them, asks again an hour later,
  and two hours after that tells their group and the people following them from home.
- **Following from home:** a private link for someone without an account, with emails if the user adds an address, or a
  friend on the site.
- **Phone notifications,** on Android and on iPhones that have the site on the Home Screen.
- **It works without signal.** A check-in waits on the phone and goes out with the time it was tapped.

## Designs

In [mockups](../plans/2026-12-trips/mockups/). Pages 3 to 6 of the canvas.

| Screen                       | Pictures                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any page, while a trip is on | [OnStrip](../plans/2026-12-trips/mockups/OnStrip.html)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| The trip today               | [OnPlan](../plans/2026-12-trips/mockups/OnPlan.html), [dark](../plans/2026-12-trips/mockups/OnDark.html), [desktop](../plans/2026-12-trips/mockups/OnPlanWide.html)                                                                                                                                                                                                                                                                                                                                                                            |
| Checking in                  | [leaving](../plans/2026-12-trips/mockups/OnCheckin.html), [arrived](../plans/2026-12-trips/mockups/OnArrived.html), [home safe](../plans/2026-12-trips/mockups/OnHomeSheet.html), [afterwards](../plans/2026-12-trips/mockups/OnHome.html), [your vehicle](../plans/2026-12-trips/mockups/PlanVehicle.html)                                                                                                                                                                                                                                    |
| Overdue                      | [asked](../plans/2026-12-trips/mockups/OnLate.html), [by email](../plans/2026-12-trips/mockups/MailAsk.html), [the page its button opens](../plans/2026-12-trips/mockups/OnAnswer.html), [an hour later](../plans/2026-12-trips/mockups/OnOverdue.html), [the group is told](../plans/2026-12-trips/mockups/OnMissing.html), [on a desktop](../plans/2026-12-trips/mockups/OnMissingWide.html), [in the messages](../plans/2026-12-trips/mockups/OnTold.html) (stage 3), [answering for a friend](../plans/2026-12-trips/mockups/OnHeard.html) |
| Letting someone follow       | [the sheet](../plans/2026-12-trips/mockups/FollowShare.html), [the link](../plans/2026-12-trips/mockups/FollowLink.html)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| What the link shows          | [out](../plans/2026-12-trips/mockups/FollowOn.html), [overdue](../plans/2026-12-trips/mockups/FollowOverdue.html), [3 hours overdue](../plans/2026-12-trips/mockups/FollowLate.html), [home](../plans/2026-12-trips/mockups/FollowHome.html), [stopped](../plans/2026-12-trips/mockups/FollowStopped.html), [desktop](../plans/2026-12-trips/mockups/FollowOnWide.html)                                                                                                                                                                        |
| Emails                       | [arrived](../plans/2026-12-trips/mockups/MailArrived.html), [3 hours overdue](../plans/2026-12-trips/mockups/MailLate.html), [home safe](../plans/2026-12-trips/mockups/MailHome.html)                                                                                                                                                                                                                                                                                                                                                         |
| Phone notifications          | [the question](../plans/2026-12-trips/mockups/NotifyAsk.html), [the extra step on an iPhone](../plans/2026-12-trips/mockups/NotifyIphone.html), [what they say](../plans/2026-12-trips/mockups/NotifyTexts.html), [choosing them](../plans/2026-12-trips/mockups/NotifyAccount.html)                                                                                                                                                                                                                                                           |

## Branches

Five PRs in this order. Each is safe to merge alone.

1. **Built:** `feat/trip-checkins` (Opus, high / Neon, extra): sections 1 to 3 (migration `0045_trip_check_ins`), and what was
   left from stage 1. How it works: [Trips](../architecture/trips.md). What it left: "Left from the first PR" below.
2. **Built:** `feat/trip-overdue` (Opus, high / Neon, extra): sections 4, 5 and 9 (migration `0046_trip_overdue`), by email and on the
   page. How it works: [Someone misses their time](../architecture/trips.md#someone-misses-their-time-apisrcdomaintrip-duets-and-trip-noticests-pure).
   What it left: "Left from the second PR" below.
3. **Built:** `feat/trip-followers` (Opus, high / Neon, extra): section 6 (migration `0047_trip_followers`). How it works:
   [Following from home](../architecture/trips.md#following-from-home-apisrcdomaintrip-followersts-pure). What it left: "Left from the third PR" below.
4. **Built:** phone notifications (Opus, high / Neon, extra): section 7 (migration `0049_push_notifications`). How it works:
   [Notifications on phones](../architecture/trips.md#notifications-on-phones-apisrcdomainpushts-infrapush-websrcnotify). How it differed: "The fourth PR" below.
5. **Built** (before the fourth, which it doesn't need): `feat/trip-offline` (Opus, high / Neon, extra): section 8. How it works:
   [Without signal](../architecture/trips.md#without-signal-websrctripscopiests-sendwaitingts-websrcswswts). What it left: "Left from the fifth PR" below.

**Don't announce trips until all five are in.** A check-in button that looks like a safety net and tells nobody is worse
than none. The sheet says "Only people on the trip see this" until someone can follow from home.

## 1. Check-ins (API)

Files: new `API/src/domain/trip-events.ts`, `infra/db/sqlite/trip-store.ts`, `http/routes/trips.ts`, one migration
(`trip_events`, `trip_phone_places`, `trip_vehicles`, and `home_by` on `trip_members`).

`POST /api/trips/:id/check-ins` takes
`{ client_id, what: 'leaving' | 'arrived' | 'home', where, at, back_by?, vehicle?, note? }` and writes the log row, the
vehicle, the new due time and the notices in one transaction.

The same migration also lets a hunt be on a trip once per person when it is for some or one of them (from the review of the
people on a trip): `trip_items_hunt_idx` allows it once per trip, so adding a hunt that someone keeps to themselves
answers 409, which tells the person adding it that it is there. The site can't make such a hunt yet; the API can.

- **`client_id`** makes sending twice harmless: the second answer is the first row again.
- **`at` is when it was tapped,** which can be hours before it arrives. A time in the future becomes now. Someone's
  status is their latest check-in by `at`, so a late "Leaving camp" never undoes "Home safe".
- **The log keeps the place's name** as it was, plus who may see it and its area, so renaming or removing a pin doesn't
  rewrite the past.
- **Where the phone was** comes in a second request, `PUT /api/trips/:id/check-ins/:eventId/place`, once the phone has a
  fix. The check-in itself never waits for it. It is taken once, from the same person, within 10 minutes.
- **Taking it back:** the author can delete a check-in for 10 seconds (**Undo** in the green message), and notices wait
  those 10 seconds. After that, a new check-in corrects it.

**Marking someone else.** `POST /api/trips/:id/people/:userId/heard` takes
`{ client_id, how: 'out' | 'home', back_by? }`. The log reads "Dale says Sam is home safe". Sam is told, by email too,
with "Not home? Check in", and Sam's next check-in wins.

**When a trip ends.** When the last member is home safe, `ended_at` is set. A new check-in clears it again. Phone places
are deleted an hour after it, not at that second, so one wrong tap can still be put right.

**Leaving a trip while out** isn't possible: "Check in as home safe first". Removing someone who is out isn't either.

## 2. The trip while it is on (Web)

- **A trip is on** for someone from noon the day before their first day, or their first check-in, until they are home
  safe.
- **The strip** (`TripStrip.tsx`, in `PageShell` and `FilteredPageShell`) sits under the header on every page: the
  trip's name, "Day 2 of 5 · at Food plot stand", and **Check in**. It reads `trip_now` from `/api/me`, so it costs no
  request.
- **Right now** is the first thing on the trip's page: one line per person with their last check-in, when they expect to
  be back, and their vehicle. On the map, faces sit at the pins where people are, and a vehicle is a square badge, so it
  can't be taken for a pin.
- **Is everyone home?** From the evening of the last day the page lists who isn't, with **Mark home safe** on each and
  one button for all.
- **The Check-ins tab** is the trip's log: one line per check-in and overdue step, with its time, newest at the bottom.
  Stage 3 puts the messages into the same list and names the tab Messages, which is how the pictures show it.
- The page asks for changes every 30 seconds while it is on screen (`GET /:id/changes`). With stage 3 it does so only
  while it has no connection.

## 3. The check-in sheet (Web)

- It opens on the likely next step. At a place: Leaving. On the way: Arrived, at the place they said. Last day, leaving
  where they stayed: Leaving, to home.
- **Where:** their next plan first, then where they are staying, home, and "Another pin, or somewhere else" (a pin of
  the trip, or words).
- **Expect me by** starts at an hour after sunset for coming back to camp, and at their home-by time for going home. It
  can be cleared, and then the sheet says "We won't check on you".
- **Where's your vehicle?** when arriving: the parking pins nearby, right here, or elsewhere. It becomes "My vehicle" on
  the map. Parking pins are places someone might park, and never move.
- **Save where my phone is** is ticked, with "Nobody sees it unless you're 3 hours overdue". The browser asks for the
  location only when Check in is tapped. If the user said no before, the box is off and says how to allow it.
- **The sentence the others will read** is at the bottom of the sheet, before the button, and names how many people will
  see it.
- The first time, one more line: "This site can't call for help. In an emergency call 911."

## 4. The overdue steps (API)

Files: new `domain/trip-due.ts` (pure), new `services/trips/due-timer.ts`, `index.ts` (start and stop it), migration
(`trip_due`, `outbox`).

- **One row per person** in `trip_due`: the earlier of their last check-in's time and their home-by time. So nobody is
  in two countdowns at once. A check-in that settles the first puts the home-by time in its place.
- **`nextStep(due, now)`** returns what to send and when to look again: asked, then an hour, overdue and asked again,
  then two hours, the group is told, then 21 hours for stage 4. The next time counts from **now**, not from the row's
  old time, so after an outage the person is still asked first.
- **The timer** runs every 30 seconds and once at start. It takes the rows whose `next_at` has passed and handles each
  in a transaction that also checks the row hasn't changed, so a restart half way neither skips a step nor sends one
  twice. Nothing is kept in memory.
- **`/health` fails** when the timer hasn't finished a pass for 5 minutes. The uptime check then tells the owner, and
  the container restarts.
- **Answering:** `POST /api/trips/:id/due` with `back` (a check-in at the place they were due), `later` (an hour from
  the tap, starting from the top) or `not_going` (never left; counts as home).
- **"If you're overdue"** on the People tab holds the home-by time, phone, vehicle and tag, filled in from last time.
  New trips suggest 8 PM on the last day.

**What the group sees at 3 hours** (`Missing` in the pictures): the last check-in, the phone's place as a red dot, the
vehicle with its tag, the phone number, and "Call 911 and say it's for Seminole County, Georgia. Don't wait for
morning." The county is that of the last place, or coordinates when it isn't in Georgia.

## 5. Sending (API)

Files: new `services/notices/outbox.ts`, `infra/mail/templates.ts`, `domain/mail.ts` (optional `headers`).

- **Every email and notification is a row in `outbox`,** written in the same transaction as what caused it, with a key
  that is unique per event, person and channel. Rows go out right after the request, and the timer picks up what is
  left.
- **The text is written when it is sent.** A notice that is no longer true is dropped, so nobody reads "overdue" after
  "home safe".
- A failure is tried again after 1, 5 and 15 minutes, then hourly for a day, then logged as an error without the
  address.

| What happened            | The person             | Others on the trip            | Followers                                                                                 |
| ------------------------ | ---------------------- | ----------------------------- | ----------------------------------------------------------------------------------------- |
| A check-in               | nothing                | notification, if they want it | friends: notification. Emails only for reaching or leaving where they stay, and home safe |
| Asked, and an hour later | notification and email | the page only                 | the page only                                                                             |
| 3 hours overdue          | notification and email | notification and email        | notification and email                                                                    |
| They turned up           | nothing                | everyone who was told         | everyone who was told                                                                     |
| Someone marked them safe | notification and email | as a check-in                 | as a check-in                                                                             |

- **All of it is also in the trip's log,** which becomes its messages in stage 3, except the question to the person,
  which only they see. The line at 1 hour is there without a notification: the group is told at 3.
- **Email is the backup.** Overdue notices always go both ways, because a notification can fail without the site
  knowing. Someone on the trip with no phone set up gets the emails a follower gets, and can turn them off.
- **A channel is one word in the row** (`email`, `push`), so [texts](../plans/2026-12-trips-texts.md) can become a third without
  touching what decides who hears what.
- **Emails never hold coordinates,** because emails get forwarded. They hold the place's name, the phone number, the
  county and the link.
- **Buttons in the "Are you back?" email work without signing in.** The link holds a key for that one question (section 6) and opens a page with the buttons. Nothing happens until one is tapped, because mail scanners open links.

## 6. Following from home

Files: new `http/routes/follow.ts`, new `domain/link-keys.ts`, `pages/trips/FollowPage.tsx`, migration
(`trip_followers`).

**The link** is `/t#<id>.<signature>`.

- After the `#`, so it never reaches a server log, a proxy or another site. The page sends it in the body of
  `POST /api/follow`.
- The signature is an HMAC of the id, what the key is for (follow, stop emails, answer one question) and a random value
  in the row, with a key derived from the sign-in secret. The database holds no working link, so a stolen backup opens
  none, and **Copy link** still works later. Checking tries every configured secret, so changing the secret doesn't cut
  families off.
- Wrong, turned off and over all give the same answer: "This link has stopped working".
- It stops a week after everyone on the trip is home, or when the user turns it off.
- The preview a phone shows for it says only "Follow a trip · Georgia Hunts".

**The page** (`/t`, outside the signed-in part, `noindex`, no referrer, never cached or counted) shows one person: where
they are, when they are due, their own plan and check-ins, their vehicle, and what to do if they can't be reached. It
asks for news every minute. It says that others may be along who aren't listed.

**With an email address:** the first email says who asked for it and stops the emails in one tap (also as
`List-Unsubscribe`). At most 10 followers per person and trip, and 5 new addresses a day. People shows "not opened yet",
so a mistyped address is noticed.

**A friend on the site** sees the same page at `/trips/:id`, under "Following" in Trips, and gets notifications.

**From 3 hours overdue a follower can say "I've heard from Sam"** as members can, because the person at home is often
the first to know. The log says which link it came from, and Sam is told.

## 7. Phone notifications

Files: new `infra/push/` (a `Pusher` port, `web-push` 4.0.0, MPL-2.0), new `http/routes/push.ts`, `config/env.ts`,
`Web/src/sw/sw.ts`, `pages/account/NotificationsSection.tsx`, migration (`devices`, the
choices on `user_settings`).

- **`devices` has a `kind`,** and the port one sender per kind. Browsers are the only kind for now. The phone app adds
  its own ([stage 5](../plans/2026-12-trips-5-phone-app.md)).
- **Set-up:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` in `.env`. Without them the site doesn't offer
  notifications.
- **The service worker** is our own since `feat/trip-offline`: `Web/src/sw/sw.ts` gets the two handlers, show a notification and
  open the trip when it is tapped. There is no `push-sw.js`.
- **Asking:** once, on the trip, when someone else is on it or it starts tomorrow. Never on page load. "Not now" holds
  for that trip.
- **iPhones** allow it only for a site on the Home Screen (iOS 16.4 or later), so the sheet shows how to put it there,
  and says that emails about someone overdue come anyway.
- **On Android** the "Are you back?" notification has **I'm back** and **1 more hour** on it. They carry the same
  one-question key as the email.
- **Choices** on the account page: check-ins, messages (stage 3). Overdue notices can't be turned off while on a trip or
  following one, except by removing the phone.
- A browser's push address must be one of the known services (Google, Apple, Mozilla, Microsoft), or the server could be
  made to call any address. A 404 or 410 deletes the row, and so does signing out.

## 8. No signal

Built. The [architecture](../architecture/trips.md#without-signal-websrctripscopiests-sendwaitingts-websrcswswts) has how it works; this is what was asked for.

- **The trip pages' own files must be on the phone too.** They are left out of the offline copy every visitor downloads
  (`ON_DEMAND_PAGES` and `ON_DEMAND_ADDRESSES` in `vite.precache.ts`), and `/trips` always opens from the network. Keep
  them offline for people who have a trip, not for everyone.
- **Saved on the phone:** each trip that is on or starts within a week, with its people, log and area borders, in a
  store of its own keyed by user. `queryPersist.ts` stays public-only. Signing out empties it, and so does the end of
  the trip plus a week.
- **The trip opens from that copy.** `signedInRoute` can't ask who is signed in without a connection, so the trip's
  route uses the copy's user (id and name, never a session).
- **A check-in without signal is kept** with its time and the phone's place, and says **Waiting for signal**, never
  "sent". It goes when the phone is back online: at once if the page is open, on Android also when it isn't (Background
  Sync). On an iPhone the page must be opened, and it says so.
- **A check-in that arrives late can end an alarm:** "Sam was back at camp at 6:10 PM. Sam's phone had no signal until
  now."
- Changing pins and plans needs signal, and those buttons say so.
- The map behind the pins shows only where the browser still has it. Borders and pins always show.

## 9. Deleting

New `services/trips/clean-up.ts`, once a day and after a trip ends: the table under "How long it is kept". Reminders
about people who aren't marked home follow the same section, and go only for people who checked in or gave a home-by
time.

## Things to get right

1. **Nothing automatic ends an alarm.** Only a tap by the person, a member or a follower.
2. **The phone's place** appears in no answer before the group is told, and in none after the all-clear. Test every
   route for every viewer at every step.
3. **Say what isn't known.** "Last heard from at 2:48 PM", never "Sam is at Food plot stand", once someone is overdue.
4. **Eastern time** everywhere, also on the two days the clock changes and on a phone set to Central.
5. **Two people answer at once.** Sam checks in while Dale marks him safe: both stay in the log, one all-clear goes out.
6. **A screen reader** hears a new overdue notice once (`role="alert"`), and other updates politely.
7. **Load:** 500 people with a trip open, each asking every 30 seconds, cost about 3% of a core (1.78 ms a request,
   measured).

## Not included

- Checking in for everyone in the truck at once.
- Text messages. The owner may want them later: [their own plan](../plans/2026-12-trips-texts.md).
- Noticing by itself that someone left, stopped or got home: [stage 5](../plans/2026-12-trips-5-phone-app.md).

## Tests

- **`trip-due.ts`:** every step; "1 more hour" at each; two times at once; an outage of 10 minutes and of 5 hours; the
  clock change; a late check-in before, between and after steps.
- **API:** `client_id` twice; order by tapped time; undo; marking someone else and being corrected; the end of a trip
  and its return; `visibleTrip` for followers; the link's three purposes can't stand in for each other; a changed
  secret; turned off and over; limits; push hosts; the outbox's retries, dropped notices and unique keys.
- **Web:** the sheet's first choice in each situation; the sentence it shows; location refused; the strip; the panel at
  every step; the follower page signed out; offline: open, queue, send, order.
- **E2E, phone and desktop:** two people and a follower. Check in, miss the time with the server's clock moved, see each
  page at each step, answer, and read the emails the test mailer kept. Once more with the browser offline for the
  check-in.
- **By hand before announcing it:** a real iPhone and a real Android phone, locked, in a pocket, for one evening.

## Docs to update in the same PRs

- **`docs/design/screens/trips.md`:** the strip, Right now, the overdue colors (yellow for a question, red once the group is told), the
  follower page, notifications.
- **`docs/architecture/trips.md`:** the steps, the outbox, link keys, what is saved offline. `Web/AGENTS.md`: the trip store
  on the phone is the one place personal data is kept offline.
- **README and [AWS deployment](../plans/2026-12-aws-deployment.md):** the VAPID variables, and that `/health` now covers the
  timer.
- **[Launch readiness](../plans/2026-12-launch-readiness.md):** the privacy page (check-ins, phone places, followers' emails,
  push services) and the terms page (not an emergency service).

## Done when

- Someone who misses their time is asked, asked again, and three hours after it their group and family know, with nobody
  touching the server.
- The same evening with the phone in airplane mode and back shows the right times.
- Someone at home, without an account, can say where the person was last, what they drive, and which county to give 911.
- `npm run check` and `npm run test:e2e` pass.

## Notes from the Dec 23 review

- **Rural no-signal camp UX:** Warn when setting a short back-by time at a dead-zone camp (suggest choosing when back on
  the highway / in signal), and show a persistent amber/red warning on **iOS** while a check-in is queued offline
  (since iOS Safari has no Background Sync).
- **Flaky "lie-fi" signal & inline GPS:** Add a 2–3 s fallback timeout in `signedInRoute` for `/trips/$tripId` (don't
  wait 30 s for `/api/me` or trust `navigator.onLine`). Capture GPS at tap time and allow sending `place` inline on
  offline `POST /check-ins` rather than a separate 10-minute `PUT` hours later.
- **Separate offline queue store:** Store queued offline check-ins in a dedicated IndexedDB store **separate from
  `ga-hunts-query-cache`** so a deploy (`PERSIST_BUSTER`) never wipes queued safety check-ins.
- **10 s Undo & overdue safety:** Add an explicit `deliver_after` timestamp column on `outbox` for the 10 s Undo;
  disallow bulk "Mark all home safe" for anyone currently overdue (require explicit per-person confirmation).
- **Timer resilience & outage recovery:** Isolate per-row failures with try/catch + dead-lettering so a bad row cannot
  turn `/health` into a site-wide crash loop, and send an explicit "server was unavailable" notice when `now - due_at`
  already exceeds T+3h.
- **COPPA / age gate:** Resolve Terms + age attestation before shipping Stage 2.

The first three points (a camp without signal, weak signal, a store of its own) were built with `feat/trip-offline`.

## The fourth PR (phone notifications), and how it differed

- **A device belongs to a sign-in,** not only to a user: signing out, a changed password or "sign out everywhere" ends it without any step of its
  own. `PushKeeper` turns it on again after the next sign-in, without asking.
- **Someone with a phone turned on gets no emails about check-ins,** or each would come twice. Late notices always go both ways.
- **The buttons are on every phone that shows them,** not only Android's. They read "I'm back" and "1 more hour", and the notification then says what became
  of the answer.
- **The account page has one switch,** Check-ins. Messages get theirs with stage 3. Other devices aren't listed: "Where you're signed in" has them.
- **A phone whose push service says "gone" leaves the email to go:** `push` rows go before `email` rows.
- **The words are the API's** (`infra/push/notice-texts.ts`), so the service worker only shows them.

## Left from the fifth PR

- **For `feat/push-notifications`** (done in it): when Background Sync sends a waiting check-in with the site closed, the user hears of it only when they next open the
  site. Once notifications are allowed, `sendOrTryLater` in `Web/src/sw/sw.ts` can show "Your check-in went out", or that the site refused it.
- **By hand before announcing trips** ([its own plan](../plans/2026-12-trips-on-real-phones.md), with the evening on real phones under "Tests"): airplane mode on a real iPhone and a real Android phone, with the site on the
  Home Screen and in the browser. The tests can't tell what a phone does with Background Sync, or when an iPhone clears a site's storage.

## Left from the third PR

- **For `feat/push-notifications`** (done in it): a friend who follows gets emails only, for the same events as someone with a link. Section 5 gives them
  notifications too, every check-in included. An outbox row for a follower has `follower_id`, and its `to_id` is the member who is
  followed: `push` must look up the friend's devices, never the member's.
- **For [stage 4](../plans/2026-12-trips-4-other-groups.md):** followers may ask other groups from 3 hours overdue on. `FollowView`'s steps are the place for it.

## Left from the second PR

- **For `feat/trip-followers`** (done in it):
  - Followers get the notices of section 5, the all-clear too, and can say "I've heard from Sam". `domain/link-keys.ts` has one purpose
    (`answer`): add following and stopping emails to `LINK_PURPOSES`. `trip-notices.ts` sends only to members (`toId` is a user).
  - The link's page (`/t`) and `/t/answer` are neighbours: both read what is after the `#`, and both are private in `PAGE_ROUTES`.
  - Outside links and followers' addresses go a week after the trip ends: a step of `finished-trips` (`clearOldTrips`).
- **For `feat/push-notifications`** (done in it): `push` is a second word in `NOTICE_CHANNELS`, and part of the outbox's key already. The table in section 5 says
  who gets which. Until then "Are you back?" goes only by email and on the site's pages.
- **For `feat/trip-offline`** (done in it): the words "Sam's phone had no signal until …", and the warning about a short time at a camp without signal.
- **For [stage 4](../plans/2026-12-trips-4-other-groups.md):** the step 24 hours after the time. `nextStep` stops once the others are told.
- **For [stage 3](../plans/2026-12-trips-3-messages.md):** the email a week before the 90 days are over, which offers the photos. There are none before it.
- **[Launch readiness](../plans/2026-12-launch-readiness.md)** has the list of what the privacy and terms pages must say about trips.

## Left from the first PR (done in the second)

- **Tell someone who was marked home safe** ("Not home? Check in"), by email too. It needs the outbox. Send it only after the time
  to undo is over: `deliver_after` at least `CHECK_IN_UNDO_MS + CHECK_IN_UNDO_GRACE_MS` later (`API/src/domain/trip-events.ts`).
- **The sheet's words:** "We ask you then, and tell the others 3 hours later" in place of the line above, and "We won't check on
  you" when the time is cleared.
- **"If you're overdue" on the People tab.** The API already takes `home_by` on `PUT /:id/me`, and the sheet starts from it. Nothing in the Web
  sets it yet, nor the phone number, the vehicle and its tag.
- **"You've heard from Sam"** with "OK, still out" and a new time ([OnHeard](../plans/2026-12-trips/mockups/OnHeard.html)). The API takes
  `how: 'out'`; the Web only marks people home safe.
- **One timer:** `startPhonePlaceTimer` (`API/src/services/trips/clean-up.ts`) becomes a step of the due timer.
- **Deleting after 90 days** and the reminders before it (section 9).
- **The privacy and terms pages** don't exist yet. Whichever lands second writes the part about check-ins and phone places
  ([launch readiness](../plans/2026-12-launch-readiness.md)).

## Left from stage 1 (done in the first PR)

From the same review, for `feat/trip-checkins`:

- Ask `GET /api/trips/:tripId/changes?after=<rev>` while a trip is open, so that someone else's change appears before a
  save is refused with `409 STALE`.
- `tripInviteEmail` (`API/src/infra/mail/templates.ts`) names the trip, and the suggested name is made of its places
  (`tripName(places)`). The email promises never to say the places, because it can be forwarded: leave such a name out.
- `tripOn()` (`API/src/infra/db/sqlite/trip-store.ts`) reads the trip's dates. It should read the member's own
  `from_date` and `to_date`, also when two trips overlap.
