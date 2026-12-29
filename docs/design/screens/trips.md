# Trips (signed-in users)

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

A trip puts a person's Going hunts and free days together and says where they sleep and what they do each day. Trips
are personal (they say when a home is empty), so they never enter the URL beyond their id, or search. The phone of someone on a trip keeps a copy of
it for when there is no signal, until they sign out or a week after it.
Friends join it for the days, hunts and place to sleep that suit them, and each sees what the others share.

- **Trips list** (`/trips`, from **Trips** in the account menu, with a red number while an invite waits): **Trip
  invites** first (who invited you; the card opens the page that answers it), then **Coming up** (on now first), **Following** (friends who let
  the user follow them) and **Past trips**. A card shows the name, "Sat, Dec 26 – Wed, Dec 30 · 5 days", the areas, "Starts in 4 days" or "On now
  · day 2 of 5", who is going, and "Kayla hasn't answered"; the whole card opens the trip. Empty: "No trips yet" with
  **New trip**.
- **New trip** (`/trips/new`, `?hunt=` ticks the hunt it was opened from):
  - **Hunts you're going on**: Going hunts not yet over, soonest first, each a tick box with its days (from today for a hunt under way) and **Change
    days** (the plan sheet, so the calendar agrees).
  - **Your free days**: the saved free days from today, less the days Going hunts book, each with **Change days** (a
    small day picker; "1 of the 5 days you're free, …").
  - **Somewhere else** ("Add a place"): after Create, the trip opens with the pin placer.
  - **Who's coming?** Friends to tick, each saying which of the ticked hunts they are going on ("going on both hunts").
    Creating the trip sends the invites. Not shown without friends on the site.
  - **Name and dates** follow what is ticked ("Lake Seminole WMA and Silver Lake WMA", the first to the last day)
    until the user changes them. A trip is at most 60 days. Nothing ticked: "Tick a hunt, some free days, or a place."
- **The trip's page** (`/trips/$tripId`): the map (top on phones, left on desktops, as the area page) and three tabs,
  **Plan**, **Messages** (with a red unread count while messages wait) and **People**. On phones the tabs come first and only Plan has the map.
  - Header: the name, the dates with the year, faces and names, **Add a pin**, and ⋯ (**Add hunts or free days**, or **Add my own hunts** for someone who can't edit the trip,
    **Change name or dates**, **Add to my phone's calendar** (one all-day `.ics` event with the link, no places),
    **Leave this trip** once others are going, and for its maker **Delete trip**).
  - **While the trip is on** (from noon the day before the user's first day until they are home safe), **Check in** is the main button (at the bottom of
    the screen on phones), the page opens on today, whose button and stop say **Today**, and **Right now** comes first.
  - **Day row**: "All 5 days", then a button per day ("Sat 26"). A day filters the plan and the map, and shows that
    day's sunrise and sunset. A person's own days outside the trip (they come early or stay longer) stand in the row
    dashed ("only you"), on their page alone.
  - **Stops**: days with the same plans form one stop ("Sat, Dec 26 – Mon, Dec 28"). Inside: the hunts (the area
    links to its page; ⋯ **Change my days**, **Take off the trip**) with the pins in their area under them, other
    pins, then where they sleep ("Tent · 3 nights", "night 2 of 3"). With more than one person going, **Everyone**
    and **Own plans** ("You · Hunting spot") are headed; alone, they aren't. **Everyone** shows the faces of those there on those days, not of everyone on the
    trip. The last of someone's own days, before the trip ends, reads "Marcus · Driving home Mon, Dec 28".
  - **A hunt someone added for everyone** asks the others once: "Sam added this hunt: are you in?" with **I'm in**
    (marked Going on their calendar, for the days the others are there) and **Not for me**. The hunt's ⋯ changes the
    answer later. A hunt can also be added as **Just me**; someone else adding
    the same one then joins it, and an editor can make it everyone's.
  - **Gaps** ask for one thing each, in a dashed box: "No place to stay yet · 3 nights" with **Pin where you're
    staying** (the last day has no night) and, for someone with no place to stay at all, **Driving home** (they need
    none, so it stops asking); and "Open day" with **Find hunts for this day** (the List for those days)
    and **Add a hike or stop**.
  - **The map**: the trip's areas in their type colours, general areas as dashed circles, pins as dark markers (a
    place to sleep filled, others outlined, one's own smaller with a name). Below zoom 12, pins other than places to
    sleep are dots. A pin opens its card. While the trip is on, the faces of the people there sit on a pin's corner, and a vehicle is a
    dark **square** with a car, so it can't be taken for a pin; at a parking pin it takes the pin's place.
- **Right now**: a line per person, the user first: "You · At Food plot stand", "Since 2:48 PM · back by 6:30 PM", "Vehicle at Gate 4". Before a
  first check-in: "Hasn't checked in yet".
  - Once someone's time has passed it says only what is known: "Last at Food plot stand", "Last heard from 2:48 PM · was due back by 6:30
    PM". Never that they are there.
  - From the evening of a person's last day: **Mark home safe** on each one who isn't home, one button for several, and **I'm home safe** on the
    user's own line. Marking always asks first ("Only say so if you know"). Someone past their time isn't in the button for several.
  - Someone overdue has **I've heard from Sam** in place of Mark home safe, for the others.
  - Once the user is home: a green card, "You're home safe", who said so when it was someone else, and **Not home? Check in**.
- **Someone misses their time.** Yellow is a question, red means that the others were told. A tap ends it, or the user's own phone getting home (below).
  - **Asked** (at the time): the user alone gets a yellow panel above Right now, "Are you back?", with **I'm back**, **1 more hour**, and "I didn't
    go" for someone who never checked in. It says when the others will be told. An hour later: "You're overdue. Are you OK?", and the
    others' Right now says "Overdue · due back by 6:30 PM", without a notice of its own.
  - **3 hours overdue** the user's panel is red and says that the others were told. The others get a red one: "Sam is 3 hours overdue", when and
    where they were last heard from, their vehicle and tag, **Last online** next to the last check-in when known, their phone (**Call Sam**), "Call 911 and say it's for Seminole County, Georgia.
    Don't wait for morning." (coordinates when it's in no Georgia county) and **I've heard from Sam**. The map shows where the phone was as a red dot.
  - **You've heard from Sam** (sheet): **Home safe**, or **OK, still out** with a new time. It says what the others will read, and that Sam is told.
  - **The email's page** (`/t/answer`, no signing in): the question with the same buttons, then "Thanks for answering". An old link: "This link
    has stopped working".
- **The phone got home by itself** (set up on the [account page](accounts-and-admin.md)):
  - The user's own page has a panel above Right now, "We told everyone you're home. Not home?" ("We marked you home safe" when there is nobody to tell), when the phone got home, and **I'm not
    home**, for a day. That puts back where they were, and whoever heard it is told that the phone was wrong.
  - Everyone else reads "noticed by Sam's phone" with it.
  - It ends the red panel too, when the others were told that Sam is overdue: they hear "Sam is home safe", noticed by the phone.
  - Someone who said "Leaving" a short while ago is asked "Are you home?" instead.
- **Following from home:** someone who isn't going sees one person's part of a trip.
  - **Share** (a button in the trip's header until everyone is home, also **Let someone follow you** on the People tab) opens a sheet: **Private link** (who it's for, their
    email if the user wants us to write to them) or **Friend on this site**. A link then shows with **Send it** (the phone's own way), **Copy** and
    **See what Mom sees**.
  - **Following you from home** (People, only the user's own): each follower with "Private link · not opened yet", and ⋯ to copy the link, see the
    page, or turn it off (asked first).
  - **The page** (`/t`, no signing in; a friend gets the same at the trip's own address, from **Following** in Trips, with **Stop following Sam**): how Sam is now, the map,
    where Sam plans to be with **Directions**, the check-ins newest first, and **If you can't reach Sam**: call or text, then 911 with the
    county in bold, then what to tell them (where Sam was last, with coordinates, and the vehicle). It says that others may be along who aren't listed.
  - **Sam is late:** the card at the top turns yellow ("If there's still no answer at 9:30 PM, we'll tell you"), then red once the others are told, and
    **What to do** moves up right under it, with **I've heard from Sam**. **Home:** a green card, and the steps go.
  - **A link that is wrong, over or turned off:** "This link has stopped working". **Stop these emails** (`/t/stop`) asks first.
- **Messages** (the tab): everyone's conversation with check-ins and overdue notices in the same list, newest at the
  bottom, opening at the first unread message under a line saying **New** (loads the last 100; **Earlier messages** loads
  more). Messages in a row by one person within 5 minutes share one name and face; a removed message says **Message
  removed** in place. A check-in is a line of its own with its icon; a 3-hour overdue notice is a red box with **What to
  do**, which opens the panel on the Plan tab. While the user is asked "Are you back?" or is overdue, the same box
  stands above the messages for them (writing a message never answers it or ends an alarm). **Mute this trip** silences
  message notifications, never overdue notices. The composer stands at the foot of the screen, also under a short
  conversation. A screen reader reads new lines, not the ones **Earlier messages** adds at the top. The composer sends with Enter on a computer and starts a new line on a
  phone; offline messages say "Waiting for signal" and join the queue, and refused ones keep their text and photos with
  **Try again** and **Dismiss**. What is half-written, and the photos picked, are still there after a look at another tab. Links can be tapped (no previews). "Seen by Dale and Marcus" shows under the user's last message and updates
  live. A message is seen once the end of the list was on the screen: not on another tab, further down, or on a phone that is locked. While others have the trip open, a green dot and **Online: …** show above the messages (and **Online** beside
  their name on People); typing shows their face and three dots with "Dale is typing" (still under reduced motion).
  Followers never see messages, typing, online status, or photos.
- **Photos in Messages:** tap the photo button beside the box to pick up to 10 pictures (200 per trip). The phone shrinks
  each to up to 1600 px and a 320 px thumbnail and redraws it to drop hidden metadata/location; unsupported formats (such
  as HEIC on some Android browsers) show a sentence explaining how to switch to JPEG. An optional **Add a description**
  field sets alt text. Others see a **Photo on its way** placeholder in the right aspect ratio until the picture arrives,
  then the small thumbnail (cached offline). Tapping opens the full photo with **Save**, a spinner
  while it loads, **Try again** when it doesn't, and the photos before and after it by button or arrow key. Once a trip has ended and still
  has photos, a banner offers **Save photos** (with **Try again** when the list can't load; also linked by email 7 days before the 90-day deletion) to download a
  client-side ZIP in batches of 50 photos.
- **The strip** (under the header of the search, harvest and signed-in pages while a trip is on): a light green row with the trip's name (a
  link), "Day 2 of 5 · at Food plot stand" and **Check in**. "Starts tomorrow" before (or "Starts Sat 26"); "You said back by 6:30 PM" once that has passed,
  and "Are you back?" with **Answer** while the user is asked;
  "Are you home safe?" after the last day.
- **Check in** (bottom sheet on phones, dialog on desktops): two taps when the first guess is right.
  - "You're at Food plot stand since 2:48 PM.", then **Leaving / Arrived / Home safe**, open on the likely next step.
  - **Where to?** or **Where are you?**: cards, the likely one ticked (the day's plan, where they sleep, Home), then **Another pin, or somewhere
    else** (a pin of the trip, or words).
  - Arriving: **Where's your vehicle?** (the parking nearby, Right here, Elsewhere). Nothing is picked when it isn't clear.
  - **Back at camp by** (or Back by, Home by): an hour after sunset to start with. The hint: "We ask you then, and tell the others 3 hours later." It
    can be cleared: "No time: we won't check on you."
  - **Save where my phone is**, ticked, "Nobody sees it unless you're 3 hours overdue." When the browser refuses the location the box is off
    and says how to allow it.
  - **Add a note** (everyone on the trip reads it), then a grey box with the note and the sentence the others will read, by who reads it when some may not see the place, and "Only people on
    the trip see this.", or who follows from home and reads it too. On the first check-in of a trip: "This site can't call for help. In an emergency call 911."
  - **Home safe** has only "This ends the trip for you", the note and **I'm home safe**.
  - Afterwards a green message with **Undo** for ten seconds.
  - Times are always Georgia's. A phone on another time is told so.
- **Without signal** the trips that are on, or start within a week, open from the phone, on a weak signal after 2 to 3 seconds. A grey bar says so:
  "No signal. This is your trip as it was at 12:00 PM. You can check in; changing the trip needs signal."
  - **A check-in waits on the phone.** The sheet closes and a yellow panel, **Waiting for signal**, stands above Right now: "At Camp, site 14, tapped 6:10 PM"
    with **Take back**, "It's on this phone, not sent yet.", and what the others still go by: "Until then, the site still expects you by 6:30 PM, and
    tells the others at 9:30 PM." Android sends it by itself; an iPhone says in bold to open the site again when there is signal. It is never called sent.
    The strip says "Waiting for signal: …" too.
  - Once it went: "Your check-in went out", on whatever page is open. One the site refused stays as a red panel with the reason and **Got it**.
  - **What needs signal says so:** "Add a pin (needs signal)", "Share (needs signal)" and the ⋯ menu are off; other taps that change the trip answer with why.
  - The map has its borders and pins on a plain ground, where the phone has no pictures of it.
  - In the check-in sheet, where signal is weak: a warning beside the time that it is better to pick one when they can answer.
  - The others read "Sam's phone had no signal until 8:40 PM" under a check-in that came late (Right now, Check-ins, and the page of someone following).
  - **Sign out** is refused while a check-in, message or photo waits: "A photo is still waiting for signal. Signing out would lose it." A
    message or photo that can't go has **Remove**.
  - When the site doesn't answer a sign-out: "You're still signed in", and nothing on the phone changes.
  - A check-in tapped while signing out: "A check-in is still on this phone. Sign in again to send it."
  - **Someone else signed in here meanwhile**, in another tab: a tap on the page left open changes nothing and says "Someone else is signed in here now. Sign in
    again to go on.", and the page turns into theirs. **Sign out** there takes the first user's things off the phone, says "You're signed out" and "Someone else is
    signed in here now. They stay signed in.", and opens the search. A message or photo lost that way is said: "A message didn't go".
  - A trip that isn't on the phone: "This trip isn't on your phone", with a link to **Your trips**, which lists those that are.
  - Messages of a trip on the phone show too. Where they aren't there: "This trip's messages aren't on your phone. They show once there is signal."
- **The sign-in ended** (here or on another device) while a trip is open: "You're signed out" in place of the trip, with **Sign in**, which leads back to it.
- **Notifications on a phone or computer:**
  - **Asking:** a card on the Plan tab, under Right now, and on the page of someone followed: "Hear about it on this phone" ("computer" on one), "When someone on this trip
    checks in or is overdue.", **Turn on** and **Not now** (for that trip). It shows once someone else is going, or from the day before one's own first day. The browser's own
    question comes only after **Turn on**. No card without signal, once the trip is over, and where they are on, blocked or impossible.
  - **On an iPhone or iPad** in a browser, **Turn on** opens "One more step on an iPhone": Share, Add to Home Screen, open it from there. "Not worth it? You'll still get an
    email when someone on the trip is overdue."
  - **What they say:** short, first names, the place as its reader may see it. "Dale has arrived at Food plot stand". One per person and trip: a newer one takes the place of the
    one before. A tap opens the trip.
  - **"Are you back?"** has **I'm back** and **1 more hour** on it (not on iPhones, which show no buttons). A tap answers without opening the site, and the notification then says
    "You're checked in", "We ask you again at 7:10 PM", or that the answer didn't go out.
  - With the site closed, a check-in that waited for signal says "Your check-in went out", or why the site refused it.
  - The choices are on the [account page](accounts-and-admin.md).
- **People** (the tab): everyone with their face, "Made this trip", their own dates ("Dec 27–28, part of the trip",
  "Dec 26 – Jan 1, staying longer") and "can edit the trip"; someone who hasn't answered shows "Invited today" and **No
  answer yet**.
  - The user's own row has **Your dates**: when they are there (up to 30 days either side of the trip) and **Where are
    you staying?**: the trip's camp by name, **My own place** (the placer opens next, to pin it) or **Not staying the
    night**. It changes only their part.
  - **If you're overdue** (the user's own card): when they'll be home (8 PM on their last day to start with), phone, vehicle and tag, filled in from the last trip.
    The others see the phone, vehicle and tag only once the user is 3 hours overdue; those who follow from home see them until the user is home, and
    the card names them.
  - The maker's ⋯ on the others: **Let them edit the trip**, **Take back the invite**, or **Remove from this trip**
    (asked first, saying what goes and what stays).
  - **Invite friends** (the maker and those who can edit): the friends not on it yet, to tick, and a note. At most 20
    people.
- **Answering an invite** (the trip's own address, for someone who hasn't answered; the email leads here): who invited
  them, the name and dates, the note, the map with the places for everyone, **Your part of it** (the two questions of
  Your dates), **Which hunts are you in for?** (all ticked; a hunt outside their dates can't be, and each says the days
  they'd be on it), who's going, what joining shows to whom, and that someone there isn't a friend of theirs on the
  site. **Join the trip** marks the ticked hunts Going and turns the page into the trip; **Decline** goes to Trips.
- **While someone is out** (checked in and not home safe) they can't leave the trip, be removed from it or have it deleted; each says why, and
  Leave offers **I'm home safe**.
- **Reporting a message:** every other member's non-removed message has a ⋯ menu with **Report** (and **Remove message**
  for the trip maker). Report opens a dialog asking for a reason and notes that staff see only that message, its photo,
  and the reason — nothing else from the trip.
- **Asking other groups nearby (stage 4):** opt-in switches sit on Account → **Asking nearby groups** (`allow_nearby_asks`,
  `receive_nearby_asks`, both off by default) and inside **If you’re overdue**. From 3 hours overdue on a trip with 2+
  confirmed members, `MissingPanel` and `FollowView` show **Ask other groups**, opening `AskSheet` with the exact
  recipient count and what is (and isn't) shared. Recipients open `/trips/seen/$askId` (`SeenPage`) to answer or
  **Report** (once: then it says "You reported this request."); when it can't load, it offers **Try again**; owners stop an active request from `/t/stop-ask#<key>` (`StopAskPage`). Sightings appear on the panel
  and map (`data-trip-sightings`) without ending the alarm.
- **Leaving** asks first: one's own pins go, one's hunts stay Going on one's calendar, and when the maker leaves it says who has the
  trip next.
- **Elsewhere:** My season on the [calendar](calendar.md#my-hunts-calmine) lists the trips, a hunt's plan sheet can put it
  on one, and the Friends page asks before removing a friend who shares a trip ([Friends](marks-and-friends.md)).
- **Adding a pin**: first where, then what.
  - **The placer** (full screen): the pin is fixed in the middle and the map moves under it. **Exact spot** or
    **General area** (a circle of ¼, ½, 1 or 2 miles, "About 500 acres": people guess the middle, so it says to keep
    the spot off to one side). The readout says "In Lake Seminole WMA" or "Outside your hunting areas". **I'm here
    now** asks for the location once. The map takes the keys at once (arrows pan).
  - **The pin sheet** (bottom sheet on phones, dialog on desktops): the place with **Change**; **What is it?** in two
    rows (Where you're staying: Tent, RV, Hotel, Cabin; Where you'll be: Hunt, Hike, Parking, Meet up); Name; **Nights**
    for a place to stay ("From the day you arrive to the morning you leave") or **Days** buttons for anything else (none
    pressed: every day; one's own pin can also be on one's own days outside the trip); **Who's it for?** (Everyone, Some of us, Just me), and for some or one **Who can see it?**;
    **Add a note**. A place to stay starts as everyone's, anything else as just this person's. While the trip is on, a third row, **Where it is
    now**, has **My vehicle** (exact spots only): just who can see it and a note.
- **A pin's card**: what it is, its dates or nights, its area and county (else its coordinates), the note, who it's
  for, **Stay elsewhere** / **Not going** for a plan for everyone, who can change it ("You can change it.", "Only Dale
  can change it."), **Directions** and **Change**.
- **Someone else's change first**: a change made on an old copy says "Someone changed this a moment ago. Here it is as
  it is now: check it, then try again." and shows the trip as it is now; the open sheet stays, so nothing typed is lost.
- A trip the user isn't on (deleted, left, or removed): "You're not on this trip" with a link to **Your trips**; when it
  happens while the page is open, "You're no longer on this trip".

Screenshots:

- New trip with two Going hunts ticked, the name and dates following them, and a friend to invite:
  `trip-new-desktop.png`;
- a trip's page, a camp for everyone, a stand of one's own, a friend there for part of it, and an open day between the
  hunts: `trip-page-phone.png`, `trip-page-desktop.png`;
- the People tab, one friend there for part of the trip and one who hasn't answered: `trip-people-desktop.png`;
- Your dates, for part of the trip: `trip-dates-phone.png`;
- answering an invite, with a note and someone who isn't a friend: `trip-invite-phone.png`;
- putting a pin on the map, the pin fixed in the middle: `trip-pin-placer-phone.png`;
- the new pin sheet for a camp, from "Pin where you're staying": `trip-pin-sheet-phone.png`.

## Where things live

| Area  | Files                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trips | `Web/src/pages/trips/`, `Web/src/components/trips/` (plan, map, placer, pin sheet and card, check-in sheet, Right now, late panels, strip, messages, photos, ask sheet), `Web/src/trips/` (`core/`: stops and words `plan.ts`, checking in `checkIn.ts`, someone late `late.ts`, New trip `newTrip.ts`, sun; queries `useTrips.ts`, live sync `live.ts`, photos `photoUploads.ts` and `photoZip.ts`, offline copies `copies.ts`, `.ics`) |
