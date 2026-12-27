# Plan: Trips, stage 4: "Have you seen Sam?" to other groups in the area

<!-- plan
index: Trips, stage 4: asking other groups in the area about someone overdue
status: Done
next: Built in `feat/ask-other-groups` (migration `0054_nearby_asks`), including the Dec 23 review safeguards (explicit opt-in both ways, >= 2 going members, 10-mile radius cap outside public land)
mockups: yes
build: Opus, high
gemini: Neon, extra
-->

Status: **Done** (Dec 27, 2026). Read the [shared design](../plans/2026-12-trips/README.md) first. Needs [stage
2](2026-12-trips-2-check-ins.md); it is last before the app because it is the only part that writes to people who never
chose to be part of the trip, and because it needs other people using trips to be worth anything.

## What the user gets

Someone is overdue, and nobody can reach them. Other people hunting the same area get "Have you seen Sam?" with the
vehicle to look for. They can answer in two taps: saw Sam, saw the vehicle, or neither, with a spot on the map and a
time.

The owner's rule: the person's own group or family can send it from **3 hours** overdue. The site sends it at **24
hours** if nobody has.

## Designs

In [mockups](../plans/2026-12-trips/mockups/), page 4 of the canvas: [what Dale sends](../plans/2026-12-trips/mockups/AskGroups.html),
[what another group gets](../plans/2026-12-trips/mockups/AskSeen.html), [the answer on the
trip](../plans/2026-12-trips/mockups/AskAnswer.html).

## 1. Who is asked

- People on **other trips** with a plan in the same public land, and people marked **Going** on a hunt there, for any
  day from yesterday to tomorrow. When the last place isn't on public land, the same county.
- Not the people already told, not anyone who turned these off, and at most 100. The sheet says how many: "2 other
  groups and 3 hunters".
- One ask per overdue person in 24 hours. Nobody gets more than three a day.

## 2. What they are told

| They get                                                               | They never get                                      |
| ---------------------------------------------------------------------- | --------------------------------------------------- |
| First name, how long overdue, the area, when last heard from           | Last name, phone number, photo                      |
| The vehicle's color and make, and the last three characters of its tag | The whole tag, any spot on the map, the trip's name |
| The all-clear when the person turns up                                 | Who else is on the trip                             |

- By notification, and by email for those without one. The page, `/trips/seen/$askId`, needs sign-in and works only for
  those who were asked. It closes with the all-clear.
- It starts and ends with 911: "In an emergency call 911 first, and don't put yourself in danger to look."
- **The person decides beforehand:** "Let them ask other groups in the area too", on under "If you're overdue" (stage 2
  already shows it). Off means never, also not by the site.

## 3. What comes back

- An answer goes to everyone on the trip and everyone following the person: "Another group saw the vehicle at Gate 4.
  Still parked, nobody around. Today, 7:15 AM". The answerer's first name shows, and the sheet says so before they send
  it.
- It is a row in the trip's log (`sighting`), so it is kept and deleted like the rest.
- An answer never ends the alarm.

## 4. Building it

Files: new `API/src/domain/nearby.ts`, `domain/trip-due.ts` (the 24-hour step), `http/routes/trips.ts`,
`http/routes/me.ts` (the choice), new `Web/src/pages/trips/SeenPage.tsx`, `components/trips/AskSheet.tsx`, one migration
(`nearby_asks`, `nearby_answers`, the choice on `user_settings`).

- `POST /api/trips/:id/people/:userId/ask` for members, and the same through a follower's link, both only from the
  "group told" step on.
- `GET` and `POST /api/nearby/:askId` for those asked. Anyone else gets a 404.
- The list of people is worked out when it is sent and stored with the ask, so the all-clear reaches exactly them.
- An off switch, `NEARBY_ASKS=off`, that needs no release.

## Things to get right

1. **Someone could use this to find a person who doesn't want to be found:** make up a trip, enter that person's
   vehicle, and have strangers report where it is. So:
   - the overdue person must be the account that checked in, from a phone place in that area;
   - their account must be at least a week old;
   - the owner gets an email about every ask, with a link that stops it;
   - each ask has **Report**, and answers say who will see them before they are sent.
2. **False alarms wear people out.** That is why the site waits 24 hours, asks each person rarely, and always sends the
   all-clear.
3. **The number of people asked** is the only thing the group learns about others in the area. Never names, trips or
   places.

## Not included

- Contacting DNR or a sheriff. The site says whom to call and what to tell them.
- Showing people nearby at any other time.

## Tests

- Who is asked: the same area, the next county, yesterday, last week, turned off, already told, over the limits.
- What each side can read, by route, at each step. A stranger with the address of the page.
- The 24-hour step after an ask by hand, with the choice off, and with the switch off. The all-clear.
- E2E: two groups at one WMA, one ask, one answer, one all-clear.

## Docs to update in the same PR

- **`docs/design/screens/trips.md`**, **`docs/architecture/trips.md`**, the privacy page (what others may be told, and the choice), the terms
  page, the README (the off switch).

## Done when

- A second group at the same WMA is asked, answers, and the first group reads the answer on the trip and the map.
- Nothing in the notification, the email, the page or the API answer says more than the table above.
- `npm run check` and `npm run test:e2e` pass.

## Notes from the Dec 23 review

- Require **≥2 confirmed trip members** (disabling Stage 4 for unverified solo trips) so a 7-day-old account cannot
  spoof client GPS coordinates to crowdsource sightings of a victim's vehicle.
- Switch broadcast participation to **explicit opt-in** rather than on-by-default.
- Replace county-wide fallback (20–40 mi in large Georgia counties) with a tighter distance cap (e.g. **10 miles**).
