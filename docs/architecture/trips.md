# Trips

Reference for what is built. The owner's decisions, who sees what and why, and the later stages are in the
[shared design](../plans/2026-12-trips/README.md) and the [stage 1 plan](../plans/2026-12-trips-1-plan.md).

**Built so far:** stage 1's API (`feat/trips-api`, migration `0040_trips`). Nothing in the Web links to `/trips` yet.

## Rules (`API/src/domain/trips.ts`, pure)

- **Words:** a trip has **members** (`trip_members`: role `maker`, `editor` or `member`; status `invited`, `going`,
  `declined` or `left`) and **plans** (`trip_items`): a hunt from the site, or a pin. Every plan is for `everyone`,
  `some` (named) or `one` person, and a plan for some or one is seen by the `trip`, only `followers`, or only `me`.
- **`visibleTrip(state, viewer)`** is the only way a trip leaves the API. It returns null for anyone not going or
  invited (the routes answer 404, as for a trip that doesn't exist). Someone invited sees the name, dates, people and
  the plans for everyone. A member also sees the plans they added or are on, and others' plans seen by the trip; others' plans seen by
  followers or only their people come as `private_spots`: the area's name and nothing else.
- **Who changes what:** `canEditTrip` (maker, editors), `canAddItem` (plans for everyone: editors; some or one: any
  member), `canChangeItem` (a plan for everyone: editors; any other: its owner only), `isMaker` (letting others edit,
  removing someone, deleting the trip). The store calls these inside its transaction, so no route can skip them.
- **Who is on a plan (`peopleOn`):** for everyone, every member going except those who took themselves off; on a hunt,
  only those whose own mark is Going. For some or one, the people named. `unanswered` lists members who haven't said
  whether they are in for a hunt for everyone.
- **A hunt's days are never copied:** `daysOnHunt` is the member's mark days (the whole hunt when none) inside their own
  dates. Own dates may run up to 30 days past the trip's (`ownDatesFit`).
- **Leaving (`handOver`):** their own plans go; a plan for some passes to the next person on it (or goes with nobody
  left); a plan for everyone passes to the maker. When the maker leaves, the member who joined first becomes maker; a
  trip with nobody else going is deleted. Leaving, being removed and account deletion all use it.
- **Limits:** 20 people, 100 plans, 60 days, 50 open trips a maker, own dates 30 days either side, name 80 characters,
  pin name 60, notes 300. General areas: ¼, ½, 1 or 2 miles (`TRIP_AREA_RADII_M`).
- `tripName(places)` names a new trip after its places: "Seminole", "Seminole and Silver Lake", "A, B and C", then
  "Seminole and 3 more" ("New trip" with none).

## Tables (migration `0040_trips`)

Personal data: never audited, never in a search or an export, `no-store` on every route.

| Table              | Holds                                                                                                                                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `trips`            | `owner_id` (the maker), `name`, `from_date`, `to_date`, `ended_at` (stage 2), `rev`, `plan_rev`, `info_rev`                                                                                                             |
| `trip_members`     | Primary key `(trip_id, user_id)`: `role`, `status`, `invited_by`, `note`, own `from_date`/`to_date` (null = the trip's), `stay` (`camp`, `own`, `none`), `invited_at`, `joined_at`                                      |
| `trip_items`       | `added_by`, `audience`, `kind` (`hunt` or a pin kind), `hunt_id` or `lat`/`lon`/`radius_m` (a `CHECK` keeps one or the other), `name`, `note`, `public_land_id`, `county`, `seen_by`, `rev`; one plan per hunt per trip |
| `trip_item_people` | `(item_id, user_id, on)`: for some or one, who is on it; for everyone, a member's answer (`on` false took themselves off)                                                                                               |
| `trip_item_days`   | A pin's days as merged ranges (`normalizeDays`); none = all of them                                                                                                                                                     |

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

| Route                          | Does                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /`                        | `{ now, invites, coming, past }` (past: the latest 50): name, dates, areas of plans for everyone, people                                   |
| `POST /`                       | `{ name, from, to, hunts: [{ hunt_id, days? }], invite?, note? }`: the hunts are marked Going for the maker                                |
| `GET /:id`                     | `{ trip }` (`TripDto`)                                                                                                                     |
| `GET /:id/changes?after=<rev>` | `{ rev, plan_changed }`                                                                                                                    |
| `PATCH /:id`                   | `{ rev, name?, from?, to? }` (editors)                                                                                                     |
| `DELETE /:id`                  | The maker                                                                                                                                  |
| `POST /:id/items`              | A hunt `{ kind: 'hunt', hunt_id, audience, people?, seen_by?, note? }` or a pin `{ kind, spot: { lat, lon, radius_m? }, name?, days?, … }` |
| `PATCH /:id/items/:itemId`     | `{ rev, … }`; a hunt keeps its own place and days                                                                                          |
| `DELETE /:id/items/:itemId`    | `{ rev }` in the body                                                                                                                      |
| `PUT /:id/items/:itemId/me`    | `{ on }`: in for a plan (a hunt is then marked Going), or off it                                                                           |
| `PUT /:id/me`                  | `{ status: going \| declined \| left, from?, to?, stay?, hunts?, note? }`                                                                  |
| `POST /:id/invites`            | `{ user_ids }`: friends of the person asking (editors)                                                                                     |
| `PATCH /:id/people/:userId`    | `{ can_edit }` (the maker)                                                                                                                 |
| `DELETE /:id/people/:userId`   | Removes someone (the maker); they get a 404 from then on                                                                                   |

- **Joining** (`PUT /:id/me` with `going`) is one transaction: own dates, where they stay, and the hunts for everyone
  they are in for (all of them when `hunts` is left out on joining). A ticked hunt is marked Going for its days inside
  their dates, unless it already is (it keeps its own days), and a pending hunt invite to them for it counts as
  accepted.
- **Adding a hunt** marks it Going for the person adding it; the others are asked ("are you in?", `unanswered`).
- **A pin's place** travels only in the request body. `placeOf` (`services/trips/place.ts`) stores the land under it
  (`PublicLandStore.landsAt`: the R\*Tree on `public_land_geometries`, then point in polygon; the smaller land wins, a
  hole is outside) and its Georgia county (`ga-counties.geojson`, read once by `cachedCountyShapes`). A general area
  uses its middle. Outside every land and county both are null.
- **Invites** follow hunt invites: usable friends only (400 otherwise), at most once a day per sender, trip and friend,
  and no email to someone who turned emails off. `tripInviteEmail` names the trip and its dates, never its places, and
  links to `/trips/<id>`.
- **`GET /api/me`** adds `notices.trip_invites` (invites on trips not yet past their last day) and `trip_now` (a trip the user is
  going on that is on today).

## Tests

- `API/test/domain/trips.test.ts`: `visibleTrip` for each viewer (stranger, declined, left, invited, member), hidden
  plans leaving nothing behind, `peopleOn`, `unanswered`, who changes what, `handOver`, days, limits, `tripName`.
- `API/test/infra/db/trip-store.test.ts`: making a trip from Going hunts, friends-only invites, 404 for a stranger,
  joining with a hunt unticked (and its hunt invite accepted), a camp for everyone and a stand for one, stale `rev`,
  the maker leaving and someone removed, `leaveAll`, a re-import merging hunts, and `placeOf` (smaller land, a hole,
  a border, Florida).
- `API/test/http/trips.test.ts`: the same through HTTP, the invite email, the hidden stand's coordinates absent from
  the JSON, the 409 body, `trip_now`, and account deletion passing the trip on.
