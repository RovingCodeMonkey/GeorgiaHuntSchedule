# Every trip request that changes something names its user

Status: **Done** (Dec 29, 2026), in PR #279 (no migration). Finding 5 (Low) of the security review of #275.

> Historical record, kept for the reasoning. The current rules are in
> ["Whose page it is"](../architecture/api-auth-and-social.md#whose-page-it-is-apisrcdomainpage-userts-websrcapipageuserts).

## How the build differed

- **Sign out asks nothing first.** The request to sign out names its user and the server refuses it for anyone else, so nobody can sign in
  between the question and the sign-out, and an ordinary sign-out costs no extra request. The page asks `/api/me` only when something
  waits on the phone, or when the sign-out failed.
- **The live connection's frames** name their user, not its `hello`. The server checks every frame but the heartbeat in one place.
- **The old user's data leaves the page together with the answer that names the new one.** Before, the page drew once with the new
  user's name over the old user's trip.
- **Server and page went out together**, as the site isn't deployed yet: a page from before would have been refused.
- **The security review of the PR** found three more ways (Low), fixed in it: an answer to the old user that came late brought their trip
  back, a sign-out stopped halfway when the site went silent, and a half-filled "New trip" stayed for the next user.
- **Left for later:** changes outside `/api/trips` (account settings, marks, friends, a sighting for another group) name nobody. The review
  found that some leave something lasting on the other's account: [their own plan](2026-12-account-requests-name-their-user.md), built since. It renamed the header to `X-Page-User`.

## Why

A browser sends whoever's sign-in it has now. On a shared computer, Sam's page can be open while Dale signs in in another tab, and
what Sam taps there goes out as Dale's. #275 closed this for what a phone keeps and sends later: check-ins, messages, photos and
the phone's place name their user in `X-Trip-User`, and `requireNamedUser` (`API/src/http/middleware/auth.ts`) answers 401 when that
isn't who is signed in. Everything tapped and sent at once still names nobody: joining, muting, "I've heard from Sam", marking others
home, Undo, pins, removing or reporting a message, "seen" and "typing". **Sign out** on the old page ends Dale's sign-in.

The page asks who is signed in when it is looked at again, so the time for this is short, and Dale must be on the same trip.

## What to change

1. **Web, in one place.** The API client (`Web/src/api/client.ts`) adds `X-Trip-User` to every request under `/api/trips`, from the user the
   page shows (`meQuery`, or the phone's copy). The senders in `sendWaiting.ts`, `photoUploads.ts` and `useMessages.ts` keep naming the
   item's own user. A list of the calls to cover would miss the next one.
2. **API.** `tripRoutes` and `tripFollowerRoutes` refuse a request that changes something (not `GET`) without the header (400). `GET`s stay as they are.
   Check the other senders first: the service worker, the e2e helpers, and the links in emails, which have routes of their own.
3. **The live connection.** `seen` and `typing` name their user as `say` does, or the `hello` says whose connection it is and the page
   closes one that isn't its own.
4. **Sign out** (`AccountMenu`): asks `/api/me` first. When someone else is signed in, it empties this page's own things and ends nobody's sign-in.
5. **What the page says** on that 401: "Someone else is signed in here now", and it asks who is signed in.

## Compatibility

A page of the release before sends no header, so step 2 refuses its taps until it is loaded again. Ship step 1 one release earlier, or
accept it while the site isn't announced.

## Abuse and failure cases

| Case                                                             | What must happen                                                                     |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Sam's old page: "I've heard from Marcus" while Dale is signed in | 401, no line in the log, no alarm ended                                              |
| Sam's old page: Undo, join, mute, remove, report, a pin          | 401, nothing changes                                                                 |
| Sam's old page: **Sign out** while Dale is signed in             | Dale stays signed in; Sam's copies and waiting things are handled as in any sign-out |
| `seen` from Sam's old page over Dale's connection                | Dale's messages stay unread                                                          |
| A request that changes something, without the header             | 400, before any work                                                                 |
| A script sends another user's id in the header                   | 401. The header only ever refuses; the session decides who it is                     |

## Tests

One table test over every route of the two routers that isn't a `GET`, so that a new route is covered by itself: another user's id gives
401, none gives 400, and the trip is unchanged. In Web, one test that every request under `/api/trips` carries the header. The e2e trips spec.
