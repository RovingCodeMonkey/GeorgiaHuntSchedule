# Trips (signed-in users)

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

A trip puts a person's Going hunts and free days together and says where they sleep and what they do each day. Trips
are personal (they say when a home is empty), so they never enter the URL beyond their id, offline storage or search.
Friends join it for the days, hunts and place to sleep that suit them, and each sees what the others share.

- **Trips list** (`/trips`, from **Trips** in the account menu, with a red number while an invite waits): **Trip
  invites** first (who invited you; the card opens the page that answers it), then **Coming up** (on now first) and
  **Past trips**. A card shows the name, "Sat, Dec 26 – Wed, Dec 30 · 5 days", the areas, "Starts in 4 days" or "On now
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
- **The trip's page** (`/trips/$tripId`): the map (top on phones, left on desktops, as the area page) and two tabs,
  **Plan** and **People**. On phones the tabs come first and People has no map.
  - Header: the name, the dates with the year, faces and names, **Add a pin**, and ⋯ (**Add hunts or free days**, or **Add my own hunts** for someone who can't edit the trip,
    **Change name or dates**, **Add to my phone's calendar** (one all-day `.ics` event with the link, no places),
    **Leave this trip** once others are going, and for its maker **Delete trip**).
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
    sleep are dots. A pin opens its card.
- **People** (the tab): everyone with their face, "Made this trip", their own dates ("Dec 27–28, part of the trip",
  "Dec 26 – Jan 1, staying longer") and "can edit the trip"; someone who hasn't answered shows "Invited today" and **No
  answer yet**.
  - The user's own row has **Your dates**: when they are there (up to 30 days either side of the trip) and **Where are
    you staying?**: the trip's camp by name, **My own place** (the placer opens next, to pin it) or **Not staying the
    night**. It changes only their part.
  - The maker's ⋯ on the others: **Let them edit the trip**, **Take back the invite**, or **Remove from this trip**
    (asked first, saying what goes and what stays).
  - **Invite friends** (the maker and those who can edit): the friends not on it yet, to tick, and a note. At most 20
    people.
- **Answering an invite** (the trip's own address, for someone who hasn't answered; the email leads here): who invited
  them, the name and dates, the note, the map with the places for everyone, **Your part of it** (the two questions of
  Your dates), **Which hunts are you in for?** (all ticked; a hunt outside their dates can't be, and each says the days
  they'd be on it), who's going, what joining shows to whom, and that someone there isn't a friend of theirs on the
  site. **Join the trip** marks the ticked hunts Going and turns the page into the trip; **Decline** goes to Trips.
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
    **Add a note**. A place to stay starts as everyone's, anything else as just this person's.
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

| Area  | Files                                                                                                                                                                                                |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trips | `Web/src/pages/trips/`, `Web/src/components/trips/` (plan, map, placer, pin sheet and card), `Web/src/trips/` (stops and words `plan.ts`, New trip `newTrip.ts`, queries `useTrips.ts`, sun, `.ics`) |
