# Plan: Trips, stage 5: the phone app

<!-- plan
index: Trips, stage 5: a phone app that notices leaving, stopping and getting home
status: Todo
next: After stages 1 to 4 and a season of real trips, try the home circle on two real phones, then build `feat/app-sign-in`
mockups: no
build: none
gemini: none
-->

Status: **Todo** (Dec 22, 2026), with no date. Read the [shared design](2026-12-trips/README.md) first. Its section
"Ready for a separate app" is what stages 1 to 4 do so that this stays possible.

The owner asked for it as a later step: "Ideally we have a way of knowing roughly where home is and once the user
reaches that point marking them home safe automatically, either via detecting their location as home safe, their home
wifi connecting etc, whatever makes the most sense or combination of things". On which kind of app: this site wrapped as
an app at first, "but with it being kept in mind that eventually it will go in the direction of" a separate app.

## What the user gets

What a website can't do, because a web page gets no location, no Wi-Fi name and no wake-up while it is closed:

- **"Home safe" by itself** when the phone gets home.
- **"Left camp" and "At Food plot stand?"** when the phone notices it, without following the phone in between.
- **A check-in without signal goes out by itself,** on an iPhone too.
- **Notifications on an iPhone** without the Home Screen step.
- The same trips, messages and account as on the website.

## The two steps

|                          | First: this site in an app                                                                                   | Later: a separate app                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Made with                | [Capacitor](https://capacitorjs.com/docs): the site's own pages, inside the app                              | React Native, because it shares the API's types and the plain TypeScript from `Web/src/trips/` |
| New work                 | Signing in, notifications, and two small pieces for each kind of phone (home, and sending in the background) | Every screen, drawn again                                                                      |
| Why                      | One person builds and fixes one set of screens                                                               | Smoother map, and more at home on each phone                                                   |
| Carries over to step two | The sign-in, the notifications, and both small pieces                                                        |                                                                                                |

**When to start the second step:** when the map in the first one is too slow on real phones, when Apple refuses the
first one as a website in a wrapper, or when more people use trips in the app than on the site.

**It needn't be all at once.** Trips come first, drawn for the phone. Search, the calendar and harvest stay the site's
own pages inside the app until someone misses something there. The website keeps every feature either way.

## 1. What tells us someone is home

| Sign                                | How sure                                      | iPhone                                                                                                                                                                                                                                            | Android                                                                                                                                                                                                                                                                                                 |
| ----------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A circle around home** (geofence) | Good to about 150 m. A few minutes late       | The phone wakes the app when it enters, even when the app isn't running ([Apple](https://developer.apple.com/tutorials/data/documentation/corelocation/monitoring-the-user-s-proximity-to-geographic-regions.md)). Needs location set to "Always" | The phone watches it, [2 to 3 minutes late on average](https://developer.android.com/develop/sensors-and-location/location/geofencing), 100 to 150 m or more. Needs background location, which Google Play [must approve](https://support.google.com/googleplay/android-developer/answer/9799150?hl=en) |
| **The home Wi-Fi**                  | Very sure. Says nothing when the Wi-Fi is off | An app can read the network's name only while it runs, so not a wake-up. The Shortcuts app can start something when the phone joins it                                                                                                            | The same for apps. Samsung and others have routines that can                                                                                                                                                                                                                                            |
| Plugged in                          | Home or in the truck, so no answer by itself  | Yes, while running                                                                                                                                                                                                                                | Yes                                                                                                                                                                                                                                                                                                     |
| No longer in a vehicle              | Parked, not home                              | [Visits](https://developer.apple.com/documentation/corelocation/clvisit.md) tell when someone stays somewhere or leaves                                                                                                                           | [Activity changes](https://developer.android.com/develop/sensors-and-location/location/transitions) tell driving from walking                                                                                                                                                                           |

**The pick: the circle wakes the app, and the Wi-Fi makes it sure.**

1. When the phone enters the circle and stays 5 minutes, the app looks at the Wi-Fi. On the home network, or with a
   location within 100 m, it sends "home safe".
2. If it isn't sure, it asks: "Are you home?" with one tap.
3. The log says so: "Sam is home safe, noticed by Sam's phone". Sam gets "We told everyone you're home. Not home?" with
   a way back.
4. **If the group has already been told that Sam is overdue, the phone doesn't end the alarm.** It says "Sam's phone
   reached home at 9:12 PM", and a person still confirms it. A phone can come home without its owner.

**Where home is never leaves the phone.** The user sets it with "I'm home now", the phone keeps the circle, and the site
is told only "home safe".

## 2. Left, and where they stopped

What the owner wants, and no more: that they left, and where they stopped to hunt or hike. No following in between.

- The phone's own "arrived and left" signs do this without a running location, so the battery hardly notices. They work
  only while a trip is on, and only for someone who turned them on.
- The first question is whether the phone **asks** ("At Food plot stand?" with one tap) or checks in by itself. Start
  with asking.
- Where it stopped is saved like any phone place: hidden, shown to the group from 3 hours overdue, deleted when everyone
  is home.

## 3. Building the first step

A new workspace `App/` next to `API/` and `Web/`. Four PRs:

1. **`feat/app-sign-in`** (API and Web, nothing to install yet).
   - **The site's files sit inside the app,** so it opens without signal. Pointing it at the website instead is what
     Capacitor's docs call "[not intended for use in production](https://capacitorjs.com/docs/v6/config)".
   - So its pages come from an address of their own (`capacitor://localhost`, on Android `https://localhost`), where the
     site's cookie doesn't count. Better Auth's [bearer plugin](https://better-auth.com/docs/plugins/bearer) gives the
     app a token, kept in the phone's key store.
   - CORS allows those two addresses **without cookies**. Anyone's own computer can also be `https://localhost`.
   - A page can't send a token when it opens a socket. It asks for a ticket first (`POST /api/trips/:id/live-ticket`),
     which works once, for 30 seconds. `ownPages` lets the two addresses in only with one.
   - `createApiClient` already takes the API's address. The build sets it.
   - **Versions:** the app says which one it is. Below the oldest the API still supports, it shows "Please update" and
     still sends check-ins.
2. **`feat/app-shell`**: the Capacitor project, icons, the links `/trips/…` and `/t` opening in the app, and test
   builds. **Building for an iPhone needs a Mac**
   ([Capacitor](https://capacitorjs.com/docs/getting-started/environment-setup)). The owner's computer runs Windows, so
   GitHub's Mac machines build and sign it, at [$0.062 a
   minute](https://docs.github.com/en/billing/reference/actions-runner-pricing).
3. **`feat/app-notifications`**: two more kinds in `devices` and two more senders behind the `Pusher` port, for Apple's
   service and Google's. Web push doesn't work inside an app.
4. **`feat/app-home`**: sections 1 and 2, and sending a waiting check-in in the background. An iPhone finishes such a
   request [even when the app isn't
   running](<https://developer.apple.com/documentation/foundation/urlsessionconfiguration/background(withidentifier:).md>),
   but not after the user swiped the app away. The pieces for each phone are small Swift and Kotlin files that know
   nothing of Capacitor, so step two can take them as they are.

**Changes to the site** reach the app with a store release. A service can bring them sooner ([$0 to $19 a
month](https://capawesome.io/blog/best-ota-update-tools-for-capacitor/), some can run on our own server). Decide once
releases become a nuisance.

## 4. What the stores ask

- **Cost:** [Apple $99 a year, Google $25
  once](https://capgo.app/blog/how-to-create-apple-developer-and-google-play-developer-accounts/). A new personal Google
  account also needs 12 testers for 14 days first.
- **Apple's [review rules](https://developer.apple.com/app-store/review/guidelines/):**
  - More than "a repackaged website" (4.2). So the first version has the home check, notifications and trips without
    signal.
  - An app where people post things needs a way to report them, **to block someone**, and to reach us (1.2). Stage 3 has
    the first and the third. Blocking is new: someone you blocked can't invite you, and you are told before you join a
    trip they are on.
  - The site has Google sign-in, so the iPhone app must also offer one that can hide the email address, such as Sign in
    with Apple (4.8). Better Auth has it.
  - Deleting the account from inside the app (5.1.1). The site has it.
- **Location in the background:** a video for Google, a clear sentence for Apple, and a privacy label for both.

## 5. Try first, without an app

A phone's own automations can do some of it today, and show whether noticing by itself is worth an app.

- The account page gives a personal address that checks this person in as home safe, for the trip that is on. It does
  nothing else, can be turned off, and changes when it leaks.
- An iPhone's Shortcuts can call it on arriving home or joining the Wi-Fi, [without
  asking](https://support.apple.com/guide/shortcuts/apdfbdbd7123/). Samsung's routines can too. Each person sets it up
  by hand.
- A few lines on top of stage 2, any time after it.

## To find out before building

- Whether the home circle still works on an iPhone after the app was swiped away. Someone reported that iOS 26.4.2 no
  longer starts it again ([Apple forum](https://developer.apple.com/forums/thread/826964)). Try it on a real phone
  first.
- How often the circle is missed over two weeks, on both kinds of phone.
- How the map does inside the app on an older phone.
- The site's final address. It is built into the app, and today's is "for now".
- What the add-ons cost by then. The one for circles was
  [paid](https://capawesome.io/blog/announcing-the-capacitor-geofences-plugin/) in December 2026, and writing it is a
  small job.

## Things to get right

1. **The phone never ends an alarm** once the group has been told.
2. **A wrong "home safe" is worse than none.** When unsure, ask.
3. **Turned off means off:** no circle and no location outside a trip, and none for someone who didn't turn it on.
4. **Losing the phone:** signing it out on the website's account page ("Where you're signed in" exists) ends its token
   and its notifications.

## Not included

- Following a phone on a map.
- Crash detection or a satellite messenger. iPhones 14 and later have their own Emergency SOS by satellite, and the
  overdue text could mention it.
- An app for tablets or computers. The website is that.

## Done when

- Someone drives home from a trip without touching the phone, and the group reads "home safe" within ten minutes.
- The same with the phone off for the last hour: nobody is told they are home, and the overdue steps run as before.
- A check-in tapped without signal arrives with the phone locked in a pocket, on both kinds of phone.
- Both stores accept it.

## Notes from the Dec 23 review

- **Section 5 promoted:** iOS Shortcuts / Samsung Routines automatic "home safe" is now its own plan right after
  Stage 2: [2026-12-trips-home-safe-shortcuts.md](2026-12-trips-home-safe-shortcuts.md) (`Opus, medium` /
  `Gemini Pro, medium`).
- **Per-PR tiers when unblocked:** `feat/app-sign-in`, `feat/app-shell`, and `feat/app-home` → `Opus, high` /
  `Gemini Pro, high`; `feat/app-notifications` → `Opus, medium`–`high` / `Gemini Pro, medium`–`high`.
