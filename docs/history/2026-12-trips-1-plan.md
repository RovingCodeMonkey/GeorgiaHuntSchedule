# Plan: Trips, stage 1: trips and pins

Status: **Done** (Dec 23, 2026), as three PRs: `feat/trips-api` (#177, migration `0040_trips`), `feat/trips` (#183) and
the people on a trip (#198, sections 7 and 8). Built before the launch at the owner's request, instead of after it.

> Historical record, kept for the reasoning and how each PR differed from the plan. The current rules are in
> [the trips screen file](../design/screens/trips.md) and [Trips](../architecture/trips.md). The later stages are still
> plans, starting from the [shared design](../plans/2026-12-trips/README.md).

## What the user gets

- **Trips** in the account menu and in My season: the trip that is on, invites, what is coming up, past ones.
- **New trip:** tick planned hunts and free days, give it a name, tick friends.
- **The trip's page:** a map with area borders and pins, and the plan day by day. What everyone does comes first, then
  each person's own plans.
- **Pins** for places to stay (tent, RV, hotel, cabin) and places to be (hunt, hike, parking, meet up). Each is an exact
  spot or a general area, for some of the days, and for everyone, some of them or one person.
- **Friends:** invited people join for their own dates, at the trip's camp or their own place, and pick the hunts they
  are in for.

## Designs

In [mockups](../plans/2026-12-trips/mockups/). Page 1 of the canvas is starting a trip, page 2 is planning it.

| Screen                                     | Phone                                                                                                                                                                                                      | Desktop                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Trips                                      | [StartList](../plans/2026-12-trips/mockups/StartList.html), empty: [StartEmpty](../plans/2026-12-trips/mockups/StartEmpty.html)                                                                            | [StartListWide](../plans/2026-12-trips/mockups/StartListWide.html)     |
| New trip                                   | [StartNew](../plans/2026-12-trips/mockups/StartNew.html), just made: [StartMade](../plans/2026-12-trips/mockups/StartMade.html)                                                                            | [StartNewWide](../plans/2026-12-trips/mockups/StartNewWide.html)       |
| The plan                                   | [PlanAll](../plans/2026-12-trips/mockups/PlanAll.html), one day: [PlanDay](../plans/2026-12-trips/mockups/PlanDay.html), the map: [PlanMap](../plans/2026-12-trips/mockups/PlanMap.html)                   | [PlanAllWide](../plans/2026-12-trips/mockups/PlanAllWide.html)         |
| Adding a pin                               | [PlanPlace](../plans/2026-12-trips/mockups/PlanPlace.html), general area: [PlanArea](../plans/2026-12-trips/mockups/PlanArea.html)                                                                         |                                                                        |
| What the pin is                            | [PlanPin](../plans/2026-12-trips/mockups/PlanPin.html), your own spot: [PlanSpot](../plans/2026-12-trips/mockups/PlanSpot.html), for some of you: [PlanSome](../plans/2026-12-trips/mockups/PlanSome.html) | [PlanPinWide](../plans/2026-12-trips/mockups/PlanPinWide.html)         |
| Tapping a pin                              | [PlanCard](../plans/2026-12-trips/mockups/PlanCard.html)                                                                                                                                                   |                                                                        |
| People, and your own dates                 | [PlanPeople](../plans/2026-12-trips/mockups/PlanPeople.html), [PlanDates](../plans/2026-12-trips/mockups/PlanDates.html)                                                                                   | [PlanPeopleWide](../plans/2026-12-trips/mockups/PlanPeopleWide.html)   |
| Inviting, and what the friend sees         | [PlanInvite](../plans/2026-12-trips/mockups/PlanInvite.html), [PlanAnswer](../plans/2026-12-trips/mockups/PlanAnswer.html)                                                                                 |                                                                        |
| The same page for a hike                   | [PlanHike](../plans/2026-12-trips/mockups/PlanHike.html)                                                                                                                                                   |                                                                        |
| In the account menu, and in a hunt's sheet | [StartMenu](../plans/2026-12-trips/mockups/StartMenu.html), [StartHunt](../plans/2026-12-trips/mockups/StartHunt.html)                                                                                     | [StartSeasonWide](../plans/2026-12-trips/mockups/StartSeasonWide.html) |

The pictures show the finished feature. In this stage there is no Messages tab, no Check in button, no "Following you"
or "If you're overdue", and no "My vehicle" pin.

## Branches

Three stacked PRs, each safe to merge alone. Nothing links to `/trips` until the second one is in.

1. `feat/trips-api`: sections 1 to 3 (the migration).
2. `feat/trips` (Opus, medium): sections 4 to 6, for one person.
3. `feat/trip-people` (Opus, high): sections 7 and 8.

Build after the [Availability tab](2026-12-calendar-availability/README.md), whose free days a new trip offers.

## 1. Tables and rules (API)

Files: new `API/src/domain/trips.ts`, `domain/stores.ts` (`TripStore`), `infra/db/sqlite/schema.ts`, new
`infra/db/sqlite/trip-store.ts`, `infra/db/index.ts`, `infra/db/sqlite/hunt-store.ts` (`absorbHunts`),
`infra/auth/auth.ts`, one migration.

- **Tables** `trips`, `trip_members`, `trip_items`, `trip_item_people` and `trip_item_days`, as in the shared design.
  Every row goes with its trip.
- **`domain/trips.ts`** (pure) holds the lists of kinds and audiences, the body schemas, the limits, and:
  - `visibleTrip(trip, viewer)`: what this viewer may see. The viewer is a member, someone invited, or a follower of one
    member (stage 2).
  - `canChange(trip, viewer, item)`: the shared design's table.
  - `daysOnHunt(mark, hunt, member)`: `fitDays`, then `intersectDays` with the member's own dates.
- **Limits:** 20 people and 100 plans on a trip; a trip of at most 60 days; own dates at most 30 days before or after
  it; 50 trips a user made that haven't ended; name 80 characters, a pin's name 60, notes 300.
- **`absorbHunts`** gains `moveTripItems`, next to `moveMarks` and `moveInvites`. Two plans that become the same hunt
  merge their people.
- **Leaving, removing and deleting an account** share one function, `handOver(tx, tripId, userId)`, which follows "Who
  can change what". Account deletion calls it for every trip from `beforeDelete`, after `guardLastOwner`.

## 2. Routes (API)

New `API/src/http/routes/trips.ts`, mounted at `/api/trips` in `http/api.ts`, exported through `http/rpc.ts`.
`requireSession`, `no-store`, and the marks' write limit on all of it.

| Route                                 | Does                                                                                    |
| ------------------------------------- | --------------------------------------------------------------------------------------- |
| `GET /`                               | The user's trips: on now, invites, coming up, past. Name, dates, areas and people only  |
| `POST /`                              | Makes one: `{ name, from, to, hunts: [{ hunt_id, days? }], invite?: [user_id], note? }` |
| `GET /:id`                            | The trip as this person sees it                                                         |
| `GET /:id/changes?after=<rev>`        | What changed since                                                                      |
| `PATCH /:id`                          | Name and dates (editors), `{ rev, … }`                                                  |
| `DELETE /:id`                         | The maker, while nobody has checked in or once everyone is home                         |
| `POST /:id/items`                     | Adds a hunt or a pin                                                                    |
| `PATCH`, `DELETE /:id/items/:itemId`  | Changes or removes one, `{ rev, … }`                                                    |
| `PUT /:id/items/:itemId/me`           | Puts this person on a plan or takes them off                                            |
| `PUT /:id/me`                         | Joins, declines or leaves; own dates; where they stay; the hunts they are in for        |
| `POST /:id/invites`                   | Invites friends of the person asking (editors)                                          |
| `PATCH`, `DELETE /:id/people/:userId` | Lets someone edit or not; removes someone (the maker)                                   |

- **Not on the trip: 404**, never 403, so an id says nothing.
- **A stale `rev`: 409** with the current row. The page shows it and says "Dale changed this a moment ago".
- **Joining is one transaction.** The hunts left ticked are marked Going for the hunt's days inside the person's dates.
  A hunt already marked Going keeps its own days. A pending hunt invite for a ticked hunt counts as accepted.
- **Adding a hunt** marks it Going for the person adding it if it isn't yet. For the others it shows as "Dale added a
  hunt: are you in?" on the plan, and nothing is marked until they answer.
- **Invites** follow `invites.ts`: friends only, `rateLimit` of 30 an hour, `onceADay` per sender, trip and friend, and
  no email to someone who turned those off. New `tripInviteEmail` in `infra/mail/templates.ts` and
  `auth.sendTripInviteNotice`.
- **`GET /api/me`** adds `notices.trip_invites` (the avatar's dot) and `trip_now` (id and name of a trip that is on), so
  no page asks twice.

## 3. Which area and county a pin is in (API)

New `services/trips/place.ts`: `placeOf(lat, lon)` returns the public land and the Georgia county, or null for either.
It runs when a pin is saved and the answer is stored with it.

- `public_land_outlines` gains four columns, the outline's box. The query takes the few outlines whose box holds the
  point, and `booleanPointInPolygon` (already a dependency) decides. When two match, the smaller wins.
- Counties come from `ga-counties.geojson`, read once.
- For a general area it is the place under the circle's middle.

## How PR 1 was built

What `feat/trips-api` did differently from sections 1 to 3, and why:

- **No box columns on `public_land_outlines`.** `placeOf` asks `PublicLandStore.landsAt`, which uses the R\*Tree on
  `public_land_geometries` that distance search already keeps, then point in polygon on the cached shapes. Same
  answer, no migration of the outlines table, and an outline staff change is right at once.
- **A few more columns:** `trips.info_rev` (name and dates, so a plan change doesn't make a stale name edit),
  `trip_members.stay` and `invited_at`, and `trip_item_people.on` and `added_at` (`on` false records "not for me" on a
  plan for everyone, so a hunt can tell who hasn't answered).
- **The migration is `0040_trips`.** The Availability tab's branch also holds a `0040`; whichever merges second deletes
  its migration and generates it again as `0041`.
- **409 `STALE` carries the trip** (`{ error, trip }`), and every change answers `{ trip }`, so the page never asks
  again after a change.
- **`DELETE /:id/items/:itemId` takes `{ rev }` in a JSON body**, like the other changes.
- **Removing someone invited deletes their row**; removing someone going hands over as leaving does.
- **A ticked hunt with no day inside the person's own dates is not marked.** Their answer is kept, so they stay on it.
- **Deleting a trip is allowed at any time** in stage 1: check-ins come in stage 2, which adds the rule.
- **The owner's example** (one camp, the maker's stand, two others' spot) is covered by the store and HTTP tests; the
  pages come with PR 2.
- **The privacy page** doesn't exist yet ([Launch readiness](../plans/2026-12-launch-readiness.md)); whichever of it and the trip
  pages lands second writes the trips part. Nothing shows a trip until PR 2.

## 4. Trips, and New trip (Web)

Files: `app/router.tsx`, new `pages/trips/TripsPage.tsx`, `NewTripPage.tsx`, `TripPage.tsx`, `components/trips/`,
`trips/` (pure helpers and queries), `api/queries.ts`, `marks/useMarks.ts`.

- Routes `/trips`, `/trips/new` and `/trips/$tripId` under `signedInRoute`, lazy, `noindex`.
- **New trip** is one page. **Hunts you're going on** lists the user's Going hunts that haven't ended. **Your free
  days** lists the sets from the Availability tab, less booked days. **Somewhere else** adds a place without a hunt.
- The name and dates follow what is ticked until the user changes them: "Seminole and Silver Lake", from the first day
  to the last. `tripName(places)` is pure.
- Opened from a hunt ("New trip…"), that hunt is ticked. Otherwise nothing is.
- What is ticked here is for everyone. "Plans of your own" are added on the trip's page.
- Queries: `['trips']` and `['trip', id]`, both in `dropPersonalQueries`.

## 5. The trip's page (Web)

- **Desktop** is the area page's split: the map on the left, the rest beside it. **Phone:** the map on top, then the
  plan. Tabs **Plan** and **People**.
- **The map** (`TripMap.tsx`, lazy) draws each area's outline and marked areas from `useAreaLand`, the query the area
  page uses. An area shows when a hunt or a pin of the trip is in it. The basemap switch, fallback and full screen are
  the area map's.
- **Pins** are ink, not a color: colors on this map already mean WMA, PFA and so on. Filled is where someone sleeps,
  outlined is where they'll be. Someone's own pin is smaller, with their name under it. Far out, spots shrink to dots so
  camps stay readable.
- **A general area** is a dashed circle. Its badge sits on the rim, never in the middle, because the middle would read
  as the spot.
- **The day row** is the calendar's month rail: All, then each day. It filters the map and the plan.
- **The plan** groups days that have the same plans into one stop (`stopsOf`, pure). Inside a stop: **Everyone**, with
  the faces of who is there, the hunts with the pins in their area, open time, and where they sleep. Then **Own plans**:
  "You · Hunting spot", "Dale and Marcus · Hunting within ½ mile". One day shows its sunrise and sunset.
- With one person on the trip there are no headings: it is just the plan.
- **Gaps ask for one thing:** "No place to stay yet · 3 nights" offers **Pin where you're staying**. "Open day" offers
  **Find hunts for this day** (the List on that day) and **Add a hike or stop**.
- **⋮** has Add hunts or free days, Change name or dates, Add to my phone's calendar, and Delete trip. The `.ics` holds
  the name, the dates and the link, and no places, because phone calendars get shared.

## 6. Adding a pin (Web)

1. **Where.** The map fills the screen and moves under a fixed pin. **Exact spot | General area** is the first choice. A
   general area has four sizes, ¼, ½, 1 and 2 miles around, and says how many acres that is and to keep the spot off to
   one side. **I'm here now** uses the phone's location once.
2. **What.** Kind, name, nights (a range) or days (buttons, since a stand can be used on Saturday and Monday).
3. **Who's it for?** **Everyone**, **Some of us** (then names), or **Just me**.
   - A place to stay starts on Everyone, a spot on Just me. Someone who can't edit the trip has only the last two.
   - The people named see it in their plan at once and can take themselves off.
4. **Who can see it?** Only for the last two: everyone on the trip and followers, only followers, or only me. For "Some
   of us" the words change to "Only the ones going, and people following them" and "Only the ones going".

The sheet is the site's own pattern (a drawer from the bottom on phones, a dialog from 48em). Its buttons stay in view
while the fields scroll.

**Tapping a pin** shows its days, who is on it, the note, **Directions** (the area page's map links), **Change**, and
"Stay elsewhere" or "Not going".

## How PR 2 was built

What `feat/trips` did differently from sections 4 to 6, and why:

- **Trips is in the account menu already** (section 8 put it in PR 3), as a plain item: without it nothing leads to the
  pages. PR 3 adds the red number for invites.
- **No tabs yet.** With one person there is nothing for a People tab, so the page is the plan. PR 3 adds **Plan** and
  **People**.
- **New trip has no "Who's coming?"**: inviting is PR 3.
- **Somewhere else** is a tick box; after Create the trip opens with the pin placer (`?add=pin`, taken out of the URL
  once used), so the place is picked on the trip's own map.
- **A hunt's days are its mark's.** Change days (New trip) and Change my days (the trip) open the plan sheet, so the
  calendar and the trip never disagree; the API copies nothing (section 1).
- **The API gained two small things:** a trip's hunt carries `location_type` (the plan sheet needs it), and a change
  that answers 200 or 409 is typed as both, so the Web's RPC client keeps the trip's type. `ApiError` keeps the whole
  error body, which is how the page reads the trip a 409 `STALE` carries.
- **`BackShell`** (the header with Back) moved out of the area page; the trip's page uses it too.
- **`noindex`:** the site has no per-page setting, and every trip route needs sign-in, so a crawler only reaches the
  sign-in page.
- **A trip the user isn't on** says "You're not on this trip" (deleted, left or removed: the API can't tell them
  apart, by design) rather than "You're no longer on this trip".
- **The mockups' "Driving home"** line on the last day is left out: with one person the last day already has no night.
  It belongs with each person's own dates, so PR 3 adds it (section 7).
- **No `a11y.test.tsx`:** jsdom can't measure colour, so `e2e/a11y.spec.ts` checks New trip, a trip, the placer, the
  pin sheet and Trips, in light and dark. Names on the map are checked by e2e (`data-trip-pins`, `data-trip-areas`).
- **Not yet checked by eye:** 320 px, a trip of 14 days, and one with no hunts.

## 7. People (Web and API)

- **People tab:** everyone with their dates and "can edit the trip". The maker's ⋯ has Let Marcus edit the trip and
  Remove from this trip.
- **Your dates:** part of the trip or longer than it, and where they stay: the trip's camp, their own place (which opens
  step 1 above), or not staying the night. Days outside the trip's dates show in the day row under that person only.
  The last day of someone's dates reads "Driving home" in the plan (the mockups' line, left out of PR 2).
- **The invite page** is `/trips/$tripId` for someone who hasn't answered: the map with everyone's pins, their dates and
  place to stay, the hunts (all ticked), who is going, and what joining shows to whom. It says so when someone on the
  trip isn't a friend of theirs.
- The email's link opens the same page, after sign-in if needed.

## 8. Where trips show up elsewhere

- **Account menu:** Trips (there since PR 2), with a red number while an invite waits.
- **My season** (`MySeasonPanel.tsx`): a Trips block first, with New trip. Its block "Friends' trips you can join"
  becomes **"Friends' hunts you can join"**, because a friend's Going hunt isn't a trip any more. Rename
  `FriendTripBar.tsx` and `FriendTripLine.tsx` to match, and the words in `docs/design/screens/`.
- **The plan sheet** (`PlanHuntModal.tsx`): **Trip (optional)** when Going is picked. It lists the trips the days fall
  in, and New trip.
- **An assistant's plan** ([its page](../plans/2026-12-ai-hunt-planning/README.md), once it exists): after Save, **Make a trip**
  opens New trip with those hunts ticked.
- **A re-imported hunt that moved:** the plan shows the hunt's new dates, as marks do.

## How PR 3 was built

What the last PR did differently from sections 7 and 8, and why:

- **Joining gives the days the group is there.** Most hunts run for weeks, so marking a friend Going for the whole hunt
  inside their dates booked days nobody meant. They get the days the others are on the hunt, inside their own dates
  (`joiningDays`); "I'm in" for a hunt added later does the same.
- **Staying elsewhere is one answer.** Picking My own place or Not staying the night takes the person off every place to
  stay for everyone, without an answer per pin. Picking it again later clears the earlier answers.
- **Invites carry a note,** as hunt invites do. Only the person invited and whoever wrote it see it, and it goes once
  they join. The API's invites route gained `note`; its trip list gained who hasn't answered and which hunts are on it.
- **Days outside the trip** show in their own person's day row, dashed. The others see them on the People tab. A pin for
  one can be on those days.
- **"Driving home"** shows for the last of someone's own days when it comes before the trip's end. It is also a button
  beside "No place to stay yet", for someone who needs no place.
- **A hunt added for everyone** asks each of the others once, in the plan, and its ⋯ changes the answer. Adding hunts asks
  whether they are for everyone or just the user.
- **My season** lists the trips after the overlap warnings, which stay first.
- **"You're no longer on this trip"** shows when it happens while the page is open. A fresh visit still says "You're not on
  this trip", because the API can't tell the cases apart.
- **Checked by eye:** 320 px, dark, a trip of 14 days, and one with no hunts.
- **Moved to its own plan:** "Make a trip" after saving an assistant's plan is now in
  [that plan](../plans/2026-12-ai-hunt-planning/README.md).

## Things to get right

1. **Hidden means absent.** Test each row of "Who sees what" on the API's answer, not on the page. A plan hidden from a
   viewer sends its area's name and nothing else: no id that repeats elsewhere, no days, no kind.
2. **"I'm here now" never enters a URL or a log.** The pin's place travels in the body of a POST, as search locations
   do.
3. **Two editors at once.** Both add a pin: both stay. Both change one pin: the second sees the first's change before
   saving over it.
4. **Someone removed** gets a 404 on the next request, and the page says "You're no longer on this trip" instead of an
   error.
5. **Friends and trips are separate.** Ending a friendship doesn't take anyone off a trip. The remove dialog on the
   Friends page says so when they share one.
6. **Keyboard:** the map pans with arrow keys while a pin is placed, and "Put it here" reads out the area under the pin.

## Not included

- Finding an address or a named place while placing a pin. The map starts at the trip's area. A free address search
  would be its own small plan.
- Pasting coordinates from onX or Google Maps, and files.
- Copying last year's trip.

## Tests

- **API:** `visibleTrip` for every row and viewer; `canChange`; limits; join with hunts ticked, unticked, already Going
  and with a pending invite; own dates shorter and longer than the trip; `handOver` when the maker leaves, is deleted,
  or is the last one; `absorbHunts` with one and two plans; a stale `rev`; 404 for a stranger, a declined invite and a
  removed member; `placeOf` on a border, in a hole, in two areas, and in Florida.
- **Web:** `stopsOf` and `tripName`; Everyone and Own plans for one, two and three people; the three "Who's it for?"
  choices and what each sends; the gaps; a 409 shown and settled; names on the map; `a11y.test.tsx` for the list, the
  trip, the pin sheet and the invite page.
- **E2E, phone and desktop:** make a trip from two Going hunts, add a camp for everyone and a stand for one, invite a
  friend, join as them with one hunt unticked, and check both calendars. Add the new pages to `e2e/a11y.spec.ts`.
- **By eye:** 320 px, dark, a trip of 14 days, and one with no hunts.

## Docs to update in the same PRs

- **`docs/design/screens/trips.md`:** Trips (the page, pins, own and shared plans, general areas), "Friends' hunts", and new
  pictures.
- **`docs/architecture/`:** a new `trips.md`, linked from `CLAUDE.md`; the tables and routes in
  `api-auth-and-social.md`.
- **`CLAUDE.md`** (state and privacy): trips are personal; `visibleTrip` is the only way a trip leaves the API.
- **[Launch readiness](../plans/2026-12-launch-readiness.md):** the privacy page lists trips, pins and who sees them. If that
  page is built, change the page.
- **[Help page](../plans/2026-12-help-page.md):** "Plan a trip".

## Done when

- The owner's example works: all camping at one place, the maker hunting over by the old skinning station, and two
  others together somewhere else, each shown as what it is on the plan and the map.
- A friend joins for part of the trip with their own place to stay, and only the hunts they ticked are on their
  calendar.
- `npm run check` and `npm run test:e2e` pass.

## Notes from the Dec 23 review

The review that day left a list for the third PR (#198). In it: the count of trip invites on the account menu, also read
out, and invites on the Trips page. Not in it, and now at the start of
[stage 2](../plans/2026-12-trips-2-check-ins.md): asking for changes while a trip is open, place names in the invite
email, and a member's own dates in `tripNow()`.
