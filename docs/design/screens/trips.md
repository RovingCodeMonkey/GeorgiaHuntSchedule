# Trips (signed-in users)

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

A trip puts a person's Going hunts and free days together and says where they sleep and what they do each day. Trips
are personal (they say when a home is empty), so they never enter the URL beyond their id, offline storage or search.
This first version is for one person; inviting friends, the People tab and joining come next
([trips plan](../../plans/2026-12-trips-1-plan.md)).

- **Trips list** (`/trips`, from **Trips** in the account menu): **Coming up** (on now first) and **Past trips**. A card
  shows the name, "Sat, Dec 26 – Wed, Dec 30 · 5 days", the areas, "Starts in 4 days" or "On now · day 2 of 5", and
  who is going; the whole card opens the trip. Empty: "No trips yet" with **New trip**.
- **New trip** (`/trips/new`, `?hunt=` ticks the hunt it was opened from):
  - **Hunts you're going on**: Going hunts not yet over, soonest first, each a tick box with its days (from today for a hunt under way) and **Change
    days** (the plan sheet, so the calendar agrees).
  - **Your free days**: the saved free days from today, less the days Going hunts book, each with **Change days** (a
    small day picker; "1 of the 5 days you're free, …").
  - **Somewhere else** ("Add a place"): after Create, the trip opens with the pin placer.
  - **Name and dates** follow what is ticked ("Lake Seminole WMA and Silver Lake WMA", the first to the last day)
    until the user changes them. A trip is at most 60 days. Nothing ticked: "Tick a hunt, some free days, or a place."
- **The trip's page** (`/trips/$tripId`): the map (top on phones, left on desktops, as the area page) and the plan.
  - Header: the name, the dates with the year, faces and names, **Add a pin**, and ⋯ (**Add hunts or free days**,
    **Change name or dates**, **Add to my phone's calendar** (one all-day `.ics` event with the link, no places), and
    for its maker **Delete trip**).
  - **Day row**: "All 5 days", then a button per day ("Sat 26"). A day filters the plan and the map, and shows that
    day's sunrise and sunset.
  - **Stops**: days with the same plans form one stop ("Sat, Dec 26 – Mon, Dec 28"). Inside: the hunts (the area
    links to its page; ⋯ **Change my days**, **Take off the trip**) with the pins in their area under them, other
    pins, then where they sleep ("Tent · 3 nights", "night 2 of 3"). With more than one person going, **Everyone**
    and **Own plans** ("You · Hunting spot") are headed; alone, they aren't.
  - **Gaps** ask for one thing each, in a dashed box: "No place to stay yet · 3 nights" with **Pin where you're
    staying** (the last day has no night), and "Open day" with **Find hunts for this day** (the List for those days)
    and **Add a hike or stop**.
  - **The map**: the trip's areas in their type colours, general areas as dashed circles, pins as dark markers (a
    place to sleep filled, others outlined, one's own smaller with a name). Below zoom 12, pins other than places to
    sleep are dots. A pin opens its card.
- **Adding a pin**: first where, then what.
  - **The placer** (full screen): the pin is fixed in the middle and the map moves under it. **Exact spot** or
    **General area** (a circle of ¼, ½, 1 or 2 miles, "About 500 acres": people guess the middle, so it says to keep
    the spot off to one side). The readout says "In Lake Seminole WMA" or "Outside your hunting areas". **I'm here
    now** asks for the location once. The map takes the keys at once (arrows pan).
  - **The pin sheet** (bottom sheet on phones, dialog on desktops): the place with **Change**; **What is it?** in two
    rows (Where you're staying: Tent, RV, Hotel, Cabin; Where you'll be: Hunt, Hike, Parking, Meet up); Name; **Nights**
    for a place to stay ("From the day you arrive to the morning you leave") or **Days** buttons for anything else (none
    pressed: every day); **Who's it for?** (Everyone, Some of us, Just me), and for some or one **Who can see it?**;
    **Add a note**. A place to stay starts as everyone's, anything else as just this person's.
- **A pin's card**: what it is, its dates or nights, its area and county (else its coordinates), the note, who it's
  for, **Stay elsewhere** / **Not going** for a plan for everyone, who can change it ("You can change it.", "Only Dale
  can change it."), **Directions** and **Change**.
- **Someone else's change first**: a change made on an old copy says "Someone changed this a moment ago. Here it is as
  it is now: check it, then try again." and shows the trip as it is now; the open sheet stays, so nothing typed is lost.
- A trip the user isn't on (deleted, left, or removed): "You're not on this trip" with a link to **Your trips**.

Screenshots:

- New trip with two Going hunts ticked, the name and dates following them: `trip-new-desktop.png`;
- a trip's page, a camp for everyone and a stand of one's own, with an open day between the hunts:
  `trip-page-phone.png`, `trip-page-desktop.png`;
- putting a pin on the map, the pin fixed in the middle: `trip-pin-placer-phone.png`;
- the new pin sheet for a camp, from "Pin where you're staying": `trip-pin-sheet-phone.png`.

## Where things live

| Area  | Files                                                                                                                                                                                                |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trips | `Web/src/pages/trips/`, `Web/src/components/trips/` (plan, map, placer, pin sheet and card), `Web/src/trips/` (stops and words `plan.ts`, New trip `newTrip.ts`, queries `useTrips.ts`, sun, `.ics`) |
