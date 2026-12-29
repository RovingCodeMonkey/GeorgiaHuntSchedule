# Plan: Trips on real phones, before announcing them

<!-- plan
index: Trips on real phones: the notification keys and one evening's try, before announcing trips
status: Todo
next: Once the site is live, the owner sets the three keys (runbook, "Notifications on phones"), then tries an evening with a real iPhone and a real Android phone
mockups: no
build: none
gemini: none
-->

Status: **Todo** (Dec 27, 2026). Covers [stage 2](../history/2026-12-trips-2-check-ins.md),
[home safe shortcuts](../history/2026-12-trips-home-safe-shortcuts.md), [stage 3](../history/2026-12-trips-3-messages.md),
and [stage 4](../history/2026-12-trips-4-other-groups.md). Nothing to build, unless the evening finds something.

**Don't announce trips before this is done (and before the Priority 1 Trips hardening plans merge).** The tests stand in for
the push services and for a phone in a pocket. They can't tell what a locked phone does.

## Steps (the owner)

1. Set the keys: [Turn on notifications](../ops/runbook.md#turn-on-notifications).
2. With a real iPhone (the site on the Home Screen) and a real Android phone, make a trip with two accounts, and a third person who
   follows by a link. Turn notifications on from the trip's page on both.
3. For one evening, phones locked and in a pocket:
   - [ ] One checks in: the other's phone shows it within a minute.
   - [ ] One lets their time pass: "Are you back?" comes to the phone and by email, and again an hour later.
   - [ ] On Android, **I'm back** on the notification answers it without opening the site. On the iPhone a tap opens the trip.
   - [ ] Nobody answers: three hours after the time the other and the follower are told, by notification and by email.
   - [ ] The all-clear reaches everyone who was told.
4. Airplane mode, on both phones, in the browser and from the Home Screen:
   - [ ] The trip opens, and a check-in says "Waiting for signal".
   - [ ] With the site closed and the signal back, Android sends it by itself and says "Your check-in went out".
   - [ ] The iPhone sends it once the site is opened again. The time shown is the one it was tapped at.
5. Home safe from the phone itself (account page, **Home safe from your phone**). Apple's and Samsung's help pages are all that the steps on the page rest on, so correct
   any that read differently on the phone:
   - [ ] On the iPhone, the Shortcuts automation (**Arrive**, or **Wi-Fi**) set up from the page's steps gets through: the page says so by itself.
   - [ ] The same on the Samsung, with a routine that opens a shortcut of the app HTTP Shortcuts.
   - [ ] Checked in on a trip, come home with each phone locked in a pocket: the other reads "home safe, noticed by Sam's phone" within ten minutes.
   - [ ] **I'm not home** on the trip's page takes it back, and the other is told.
   - [ ] The same once the others were told that someone is overdue: it ends the alarm, and they are told.
6. Stage 3 — Messages, live WebSockets, and photos (added Dec 27):
   - [ ] Send a message while both phones are open: it appears live with typing dots and "Seen by ...".
   - [ ] Lock one phone for 10+ minutes, send a message from the other: the push notification arrives, and tapping it opens the
         existing trip tab directly on **Messages** (no duplicate tab).
   - [ ] Mute the trip on one phone and confirm message pushes stop while overdue alerts still arrive.
   - [ ] Upload a real iPhone HEIC photo and an Android Chrome photo: verify client shrink, EXIF/GPS stripped on the served
         file, thumbnail renders in the feed, and **Save photos** downloads a valid ZIP.
   - [ ] Airplane mode on Messages: cached history stays visible, and a failed photo+caption message retries with its photo
         intact after switching tabs and regaining signal.
7. Stage 4 — Asking other groups (added Dec 27):
   - [ ] With two opted-in test accounts on different trips in the same area, confirm the ask preview respects eligibility
         rules, sending an ask delivers the alert, `/trips/seen/$askId` loads cleanly on both phones, and answering adds a
         sighting to the trip.
   - [ ] Once cleared or stopped, confirm the ask no longer accepts answers.
8. Look a week later whether the iPhone still has the trip and the permission. iPhones clear what a site keeps when it isn't used.

## When trips are announced

The [help page](../design/screens/help.md) says nothing of trips until then. The pull request that announces them adds a "Plan a trip" section
to `API/src/domain/help-page.ts`: New trip from Going hunts and free days, the plan by stops, pins (exact spot or general area, and who sees
one), and inviting friends. Its questions: "Can people see exactly where my stand is?" and "Why does a day say 'Open day'?" The test that
keeps trips out of the page (`API/test/domain/help-page.test.ts`) goes with it.

Anything that goes wrong gets a plan of its own here.
