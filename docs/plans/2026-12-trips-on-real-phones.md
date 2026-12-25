# Plan: Trips on real phones, before announcing them

<!-- plan
index: Trips on real phones: the notification keys and one evening's try, before announcing trips
status: Todo
next: Once the site is live, the owner sets the three keys (runbook, "Notifications on phones"), then tries an evening with a real iPhone and a real Android phone
mockups: no
build: none
gemini: none
-->

Status: **Todo** (Dec 25, 2026). Left from [stage 2 of trips](../history/2026-12-trips-2-check-ins.md), whose five PRs are built. Nothing to build,
unless the evening finds something.

**Don't announce trips before this is done.** The tests stand in for the push services and for a phone in a pocket. They can't tell what a
locked phone does.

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
   - [ ] **The owner's decision:** once the others were told that someone is overdue, their phone getting home does not end the alarm. It only tells them, and a person confirms. Keep it so?
6. Look a week later whether the iPhone still has the trip and the permission. iPhones clear what a site keeps when it isn't used.

Anything that goes wrong gets a plan of its own here.
