# Plan: every signed-in request names its user, not only trips

Status: **Done** (Dec 29, 2026), in PR #283 (no migration). Finding 4 (Medium) of the security review of #279.

> Historical record, kept for the reasoning. The current rules are in
> ["Whose page it is"](../architecture/api-auth-and-social.md#whose-page-it-is-apisrcdomainpage-userts-websrcapipageuserts).

## How the build differed

- **The auth library's `GET`s are checked too,** not only its `POST`s, when they carry a name: on Sam's old page the list of signed-in devices would
  otherwise be Dale's. The code step of a sign-in needs no exception, as there is no session yet to protect.
- **The name is added by the auth client's own `fetch`** (`pageFetch`, the same as the API client's), not by a plugin.
- **Signing out still names its user by hand.** The page can become Dale's while the sign-out waits for what the phone keeps, and it would then name Dale.
- **More places kept a late answer** than step 6 lists: a season plan's "Saved" with its **Undo**, a search waiting to be saved, turning notifications on, and
  the staff forms for a hunt, a land and an import.
- **The key is on the pages behind sign-in** (`SignedInPages`), not on the route: a route has no key of its own.
- **Public searches look at the name only when they show the viewer's marks.** They first didn't look at all, as they only read. The security review showed that
  Sam's page then got Dale's marks.
- **The security review of #283** (Dec 29, 2026) found one Medium and three Low, all fixed there: an assistant the account had linked before was linked again
  without asking, a save of several steps went on in the next user's name, a plan sheet open on a public page stayed for them, and the searches above.

## Why

A browser sends whoever's sign-in it has now. On a shared computer, Sam's page can be open while Dale signs in in another tab. #279
made every trip request name the user its page belongs to, so the server refuses Sam's tap once Dale is in
([how](../architecture/api-auth-and-social.md#whose-page-it-is-apisrcdomainpage-userts-websrcapipageuserts)). Everything outside `/api/trips` still goes out as Dale's.
Four of these leave something lasting on Dale's account, and Dale isn't told:

| On Sam's old page                                      | What happens to Dale                                                                                                                                                  | Where                             |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| **Home safe from your phone:** Set it up, or a new key | The key is Dale's. In Sam's phone, it marks Dale home safe when Sam's phone gets home, which also ends a real alarm about Dale. The key in Dale's phone stops working | `routes/home-shortcut.ts`         |
| **Link an AI assistant:** Continue                     | Sam's assistant reads Dale's hunts and free days until Dale unlinks it. The page doesn't say whose account it is                                                      | `LinkAssistantPage.tsx`           |
| **Save friend settings, Save nearby settings**         | Can turn on "Let others ask nearby groups", which Dale never agreed to, and puts Sam's phone number on Dale's account                                                 | `routes/me.ts`                    |
| **Sign out everywhere else**                           | Dale's own phone is signed out: its check-ins wait, and its notifications stop                                                                                        | `/api/auth/revoke-other-sessions` |

The same change covers what is less serious: a sighting or a report about someone overdue (`/api/nearby`), which counts once, so that Dale can't
answer any more; marks, free days, hunt invites, friends and notification choices, which Dale sees and can put back; and staff pages.

The page asks who is signed in only when it is looked at again and its last answer is over a minute old. So it can happen within that
minute, or for as long as two windows stand side by side.

## What to change

1. **Server, every signed-in route.** `signedIn` (`API/src/http/middleware/auth.ts`), which `requireSession` and `requireStaff` both use, calls
   `refuseOtherUser`: a wrong name gives 401. A missing name stays allowed outside trips (links in emails, downloads). `GET /api/me` never
   refuses: it is how a page finds out who is in. Requests that go by a key of their own (`/api/trips/home-shortcut`, `/api/follow`,
   `/api/answers`, `/mcp`) don't look at the session, and stay as they are.
2. **Server, the auth library.** In `API/src/app.ts` the check for signing out covers every `POST` to `/api/auth/*`, but for those that start a
   sign-in or an account, or need none: `sign-in/*`, `sign-up/*`, `two-factor/verify-*` during a sign-in, and asking for a new password or a confirmation email.
   Write down those that are let through, never those that are checked.
3. **Web, the API client** (`Web/src/api/client.ts`): `tripFetch`'s work for everything under `/api`, but `/api/me` itself. A 401 then asks who is in only when the
   request was named, so that a page nobody is signed in on doesn't ask in a circle.
4. **Web, the auth client** (`Web/src/auth/client.ts`): a fetch plugin beside `oauthQueryPlugin` adds the name, so that `AccountMenu` no longer does it by hand.
   Our refusal is `{ error: { message } }` and the library's `{ message }`: the account page must show both.
5. **The page for linking an assistant** sends the name with its own `fetch`, and says whose account it is: "This links it to Sam Carter's account
   (sam@example.org)."
6. **A late answer, or a refused one, never puts the last user back.** Some writes set the cache after an answer, or restore what stood before when a write fails:
   `SearchSettingsSection.tsx`, `useSetShowMarks` and `useSetMark` (`useMarks.ts`), `useFreeDays.ts`, `useFriends.ts`, `useInvites.ts`, `HomeShortcutSection.tsx` and
   `NotificationsSection.tsx`. The first two restore the whole of `['me']`: with step 1, a refusal would turn Dale's page back into Sam's. Give them one helper that writes only
   while the page is still the user's it was started for, as `keepTrip` does for trips.
7. **What was typed goes with its user.** The signed-in layout route (`signedInRoute`, `Web/src/app/router.tsx`) gets the user's id as its `key`, so that every form behind it starts
   afresh, a new home safe key on the screen included. `NewTripPage`'s own `key` then goes. Check that a page opened from the phone's copies doesn't start again when the
   site confirms the same user.
8. **Ask sooner.** `refetchOnWindowFocus: 'always'` for `meQuery` closes the minute. It is one small request each time a page is looked at.
9. **Names.** `X-Trip-User`, `TRIP_USER_HEADER` and `domain/trip-user.ts` become `X-Page-User`, `PAGE_USER_HEADER` and `domain/page-user.ts`. Nothing is
   deployed, so no old page sends the old name.

## Compatibility

None is needed before the first deploy. After it, step 9 would refuse the trip changes of pages loaded before: leave it out then.

## Documents

`docs/architecture/trips.md` ("Whose page it is") moves to where it covers the whole site, with `.claude/rules/api-http.md`, `security-boundaries.md`, `Web/AGENTS.md`, and the
screen files for the account page and linking an assistant. The Privacy page stays as it is: nothing more is stored, shown or sent elsewhere.

## Abuse and failure cases

| Case                                                                                | What must happen                                                   |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Sam's old page: Set it up, or Make a new key, while Dale is signed in               | 401. No key is made, and the one in Dale's phone still works       |
| Sam's old page: links an assistant                                                  | 401. Nothing is linked, and no code goes to the assistant          |
| Sam's old page: friend, nearby or notification settings, marks, friends, a sighting | 401, nothing changes                                               |
| Sam's old page: Sign out everywhere else, or end one sign-in                        | 401. Dale's other sign-ins stay                                    |
| A setting refused that way, on a page that had shown it as saved                    | The page becomes Dale's and stays so. Nothing of Sam's is put back |
| An answer to Sam that comes once the page is Dale's                                 | Nothing of Sam's shows, and nothing of it is sent                  |
| A half-filled form of Sam's, or Sam's new key on the screen                         | Gone when the page becomes Dale's                                  |
| Signing in, a code from the app, a new password or an account, with any name        | Works as before: nobody can be locked out by it                    |
| A script sends another user's id                                                    | 401. The name only ever refuses; the session decides who asks      |
| A route added later                                                                 | Covered by itself on the server and in the client, or a test fails |

## Tests

- **API:** one table over every route behind `requireSession` and `requireStaff` that isn't a `GET`, read from `apiRoutes`: another user's id gives 401 and changes nothing. The same for the
  auth library's endpoints, read from its own list, with those let through named in the test.
- **Web:** every request under `/api` but `/api/me` carries the name; each cache write of step 6 with a late answer and with a refusal; a form emptied; the linking page names the account.
- **Browser:** the case "a page left open" in `e2e/trips.spec.ts` gets a twin on the account page: a new home safe key and "Sign out everywhere else".
