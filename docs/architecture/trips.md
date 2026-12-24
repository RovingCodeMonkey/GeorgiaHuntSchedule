# Trips

Reference for what is built. The owner's decisions, who sees what and why, and the later stages are in the
[shared design](../plans/2026-12-trips/README.md) and the [stage 1 plan](../history/2026-12-trips-1-plan.md).

**Built so far:** stage 1, whole: the API (migration `0040_trips`), the pages, and inviting friends; and the first part of
[stage 2](../plans/2026-12-trips-2-check-ins.md): check-ins, Right now, the log and vehicles (migration `0045_trip_check_ins`).
Nobody is asked or told when someone is late yet, and the pages say so.

## Rules (`API/src/domain/trips.ts`, pure)

- **Words:** a trip has **members** (`trip_members`: role `maker`, `editor` or `member`; status `invited`, `going`,
  `declined` or `left`) and **plans** (`trip_items`): a hunt from the site, or a pin. Every plan is for `everyone`,
  `some` (named) or `one` person, and a plan for some or one is seen by the `trip`, only `followers`, or only `me`.
- **`visibleTrip(state, viewer)`** is the only way a trip leaves the API. It returns null for anyone not going or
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

**Where a phone was** (`trip_phone_places`) is the one thing no answer contains, not even the person's own:

- It comes in `PUT /:id/check-ins/:eventId/place`, once, from the same person, within 10 minutes, only for `leaving` and `arrived`.
  It adds nothing to `rev`, so nobody can tell that there is one, and no store method reads it.
- It is deleted with an undone check-in, when its person leaves, and an hour after everyone is home safe: `startPhonePlaceTimer`
  (`services/trips/clean-up.ts`), every 5 minutes and once at start. That is a timer of its own, not a daily task of
  `housekeepingTasks`, because up to a day would be too late for it.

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

- **`rev`:** every write adds one to `trips.rev` and stamps what it changed: `plan_rev` for people and plans,
  `info_rev` for the name and dates, `trip_items.rev` for a plan. A change names the `rev` it was made on; a later
  change by someone else is a `StaleChangeError`, which the routes answer 409 `STALE` with the current trip.
- **Re-imports:** `absorbHunts` calls `moveTripItems`, so a plan follows its merged hunt; a trip that already has the
  kept hunt keeps that plan and gains the other's people. Deleting a hunt deletes its plan.
- **Account deletion:** Better Auth's `beforeDelete` calls `stores.trips.leaveAll(userId)` after `guardLastOwner`, so
  each trip passes on (`handOver`) instead of going with the account.

## Routes (`API/src/http/routes/trips.ts`, `/api/trips`)

`requireSession` (404 with sign-in off, 401 signed out), `Cache-Control: no-store`, the marks' write limit (120 a
minute) on every change, and 30 invites an hour (`trip-invite-send`, kept in `limit_hits`) on `POST /` and
`POST /:id/invites`. Changes answer `{ trip }`: the trip as the user sees it then, or null once they aren't on it.

| Route                               | Does                                                                                                                                                                               |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /`                             | `{ now, invites, coming, past }` (past: the latest 50): name, dates, areas of plans for everyone, people, `waiting` (invited, no answer), `hunt_ids` (for everyone, and one's own) |
| `POST /`                            | `{ name, from, to, hunts: [{ hunt_id, days? }], invite?, note? }`: the hunts are marked Going for the maker                                                                        |
| `GET /:id`                          | `{ trip }` (`TripDto`)                                                                                                                                                             |
| `GET /:id/changes?after=<rev>`      | `{ rev, plan_changed, events, removed }`: the log's lines written since that `rev` (0: all of them), and those undone                                                              |
| `POST /:id/check-ins`               | `{ client_id, what, where?, at, sent_at?, back_by?, vehicle?, note? }`, answering `{ trip, check_in: { id } }`; the same `client_id` again changes nothing                         |
| `DELETE /:id/check-ins/:eventId`    | Undo: whoever sent it, for 10 seconds (and 5 more for a slow connection)                                                                                                           |
| `PUT /:id/check-ins/:eventId/place` | `{ lat, lon, accuracy_m?, at? }`: where the phone was                                                                                                                              |
| `POST /:id/people/:userId/heard`    | `{ client_id, how: out \| home, back_by? }`: someone else heard from them                                                                                                          |
| `PUT /:id/me/vehicle`               | `{ spot, seen_by?, note? }`: the vehicle, put on the map                                                                                                                           |
| `PATCH /:id`                        | `{ rev, name?, from?, to? }` (editors)                                                                                                                                             |
| `DELETE /:id`                       | The maker                                                                                                                                                                          |
| `POST /:id/items`                   | A hunt `{ kind: 'hunt', hunt_id, audience, people?, seen_by?, note? }` or a pin `{ kind, spot: { lat, lon, radius_m? }, name?, days?, … }`                                         |
| `PATCH /:id/items/:itemId`          | `{ rev, … }`; a hunt keeps its own place and days                                                                                                                                  |
| `DELETE /:id/items/:itemId`         | `{ rev }` in the body                                                                                                                                                              |
| `PUT /:id/items/:itemId/me`         | `{ on }`: in for a plan (a hunt is then marked Going), or off it                                                                                                                   |
| `PUT /:id/me`                       | `{ status: going \| declined \| left, from?, to?, stay?, hunts?, home_by?, note? }`                                                                                                |
| `POST /:id/invites`                 | `{ user_ids, note? }`: friends of the person asking (editors)                                                                                                                      |
| `PATCH /:id/people/:userId`         | `{ can_edit }` (the maker)                                                                                                                                                         |
| `DELETE /:id/people/:userId`        | Removes someone (the maker); they get a 404 from then on                                                                                                                           |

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
- A trip's hunt carries `location_type` (which side of the search it is on), so the Web's plan sheet can open it.
- A change that answers 200 or 409 is typed as both (`ChangeResponse`), so the Web's RPC client keeps the trip's type.

## Web (`Web/src/pages/trips/`, `Web/src/components/trips/`, `Web/src/trips/`)

The screens are described in [the trips screen file](../design/screens/trips.md).

- **Routes** (under `signedInRoute`, lazy): `/trips` (`TripsPage`), `/trips/new` (`NewTripPage`, `?hunt=` ticks the
  hunt it was opened from) and `/trips/$tripId` (`TripPage`, `?add=pin` or `?add=stay` opens the pin placer once,
  then leaves the URL; `stay` pins the user's own place). For someone invited, the same address shows `TripInvitePage`.
  **Trips** is in the account menu, with the number of invites (`notices.trip_invites`). Nothing about a trip goes in the URL but its id.
- **Queries** (`trips/useTrips.ts`): `['trips']` for the list and `['trip', id]` for one trip, neither persisted
  offline (only allowlisted public queries are) and both dropped on sign-out (`dropPersonalQueries`). `{ trip: null }`
  becomes a 404 `ApiError`, shown as "You're not on this trip". `useTripChange` runs a change and puts the answer in
  the cache; a 409 `STALE` puts the trip from its body (`ApiError.body`) in the cache and shows a yellow notice; a
  404 (removed meanwhile) asks for the trip again. Its options say what else to refresh: `marks`, and `me` for the
  invites counted there and for `trip_now`. `useCreateTrip` refreshes the marks (the hunts become Going).
- **Others' changes:** `useTripLive` asks `changes` every 30 seconds while the page is on screen, and fetches the trip again when `rev` moved.
  So a form keeps the `rev` it opened on (`TripInfoSheet`, `PinSheet`) and takes the newer one only from a 409 (`onStale`), after its
  user was told. `useTripLog` is the log, keyed by `rev`. An answer older than the trip in the cache is dropped.
- **Checking in** (`trips/core/checkIn.ts`, pure): `firstStep`, `placeChoices`, `defaultBackBy`, `vehicleChoices` and `readings` are what
  `CheckInSheet` opens on, offers and says; `personLine` and `stripLine` are Right now and the strip. `useCheckIn` sends it: tapping again after
  a failure sends the same `client_id` and the time of the first tap. `useMarkHome` marks several people at once, so that Undo still works for all.
  A sheet left open past the time it shows asks again. The phone is asked where it is only in that tap, and its place
  goes after the check-in, which never waits for it.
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
  `data-map-idle`, `data-trip-pins`, `data-trip-areas` and `data-trip-vehicles` are for e2e. **The placer** (`PinPlacer.tsx`) keeps the pin (or a circle sized with
  `metresPerPixel`) fixed in the middle; `areaAt` (`trips/core/geo.ts`, point in polygon, holes outside) names the area for
  the readout and the sheet, and the server stores its own answer.
- **Sunrise and sunset** (`trips/core/sun.ts`) use the NOAA approximation in Georgia's time zone, at the day's first pin or
  else the first area's point. **Add to my phone's calendar** (`trips/ics.ts`) is one all-day event, `uid`
  `trip-<id>@calendar.ga-hunts`, `SEQUENCE` = `rev`, its description the link: no places.
- `BackShell` (`components/layout/`) is the header with Back that the area page and the trip's page share.

## Tests

- `API/test/domain/trips.test.ts`: `visibleTrip` for each viewer (stranger, declined, left, invited, member), hidden
  plans leaving nothing behind, `peopleOn`, `unanswered`, who changes what, `handOver`, days, limits, `tripName`.
- `API/test/infra/db/trip-store.test.ts`: making a trip from Going hunts, friends-only invites, 404 for a stranger,
  joining with a hunt unticked (and its hunt invite accepted), a camp for everyone and a stand for one, stale `rev`,
  the maker leaving and someone removed, `leaveAll`, a re-import merging hunts, and `placeOf` (smaller land, a hole,
  a border, Florida).
- `API/test/http/trips.test.ts`: the same through HTTP, the invite email, the hidden stand's coordinates absent from
  the JSON, the 409 body, `trip_now`, and account deletion passing the trip on.
- `API/test/domain/trip-events.test.ts`, `API/test/infra/db/trip-check-ins.test.ts` and `API/test/services/trip-clean-up.test.ts`: order by tapped time,
  the same check-in twice, undo, someone else's word and its correction, the end of a trip and its return, who sees which place, phone
  places in no answer and gone in time, and the clock changes. The HTTP side is in `trips.test.ts`.
- `Web/test/trips/checkIn.test.ts` and `Web/test/app/trip-check-in.test.tsx`: what the sheet opens on in each situation, its sentence for each reader, the
  location refused, sending again, Undo, the strip, Right now, home safe for others, the log, and others' changes under an open form.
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
  following. `e2e/a11y.spec.ts` checks New trip, the trip, the placer, the pin sheet, People, Your dates, Invite
  friends, the invite page, Trips, the check-in sheet, Right now, Check-ins and the strip.
