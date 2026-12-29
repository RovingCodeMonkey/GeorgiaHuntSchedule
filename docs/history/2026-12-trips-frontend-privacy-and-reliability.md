# Plan: Trips frontend privacy, offline Messages, and live-sync reliability

Status: **Done** (Dec 28, 2026), in one PR (no migration), with three problems in the messages of
[stage 3](2026-12-trips-3-messages.md) that were found after the plan was written.

> Historical record, kept for the reasoning. The current rules are in [the trips screen file](../design/screens/trips.md)
> and [Trips](../architecture/trips.md) (Web, Without signal, Photos).

## Three problems added to the plan

Each was confirmed with a failing test before it was fixed.

1. **A check-in waited behind messages.** Both wait in one queue on the phone, sent oldest first, and a refusal for "too many
   messages" stopped it. Someone could write a few messages on a weak signal, tap **I'm home safe**, and the others would be told they
   are overdue. Now every check-in goes before any message. A waiting message also stood in the strip as a check-in, hid the question
   "Are you back?", and was reported as "Your check-in went out".
2. **Messages counted as seen when nobody saw them.** The tab marked everything as seen as soon as it opened, also further down than
   the screen, on a locked phone, and without the site's answer. The site sends no notification for what is seen, so a message could go
   unnoticed. On the server, a user's own message marked all earlier ones as seen. Now the end of the list has to be on the screen.
3. **A half-written message and its photos were lost** by a look at the plan, as the tab's memory went with it. They are kept
   beside the page now, until sent or signed out.

## How the build differed

- **`['following']` and `['phone-user']` were dropped at sign-out already:** both keys start with `['trip']`, which
  `dropPersonalQueries` removes. Only a test was added.
- **A session that ends by itself** (another device, an admin) drops the kept thumbnails too. The photos not sent yet stay on the phone
  for the same user, as check-ins do.
- **After `4401` the page asks who is signed in** before it says so: signing out on one device closes the sockets of all of a
  user's devices, and the others are still signed in, so they connect again.
- **`client_id` in the live frame goes only to the author's own sockets**, for the others have no use for it.
- **A tapped notification** focuses the open window of that trip, and the worker tells the page which tab to show (`postMessage`).
  Navigating the window would have loaded it again and lost what was half-written.
- **A tap on a tab stays off the address**, which only follows a link: changing the address asks who is signed in, slow on a weak signal.
- **A refused waiting message got a Dismiss button:** nothing could take it off the page before.
- **The API test "kicks removed member (4404)"** failed now and then because its helper asked for the close code after the
  connection had closed. The site did send 4404.

## Why this exists

The Dec 27 frontend code audit uncovered High- and Medium-severity privacy leaks and field-reliability bugs introduced across
Trips Stages 3–4 (PRs #263–#267) — including private trip photo thumbnails surviving sign-out, broken offline Messages
hydration, broken failed photo-send retry, stalled background photo uploads, broken message push deep links, and an
`AskSheet` preview request loop.

## High-severity fixes

### 1. Sign-out privacy leaks (photo cache, pending uploads, followed trips)

- **Files:** `Web/src/components/layout/AccountMenu.tsx:96-108`, `Web/src/trips/copies.ts:163-188`,
  `Web/src/sw/sw.ts:31, 80-111`, `Web/src/marks/useMarks.ts:176-189`, `Web/src/trips/useFollow.ts:48`.
- `sw.ts` caches up to 200 private `/api/trips/:id/photos/:photoId?size=thumb` responses cache-first in
  `ga-hunts-trip-photos` without re-checking auth. Because `noteOnPhone()` ignores photo cache and pending uploads,
  `AccountMenu.tsx` skips `emptyPhone()` on sign-out whenever `tripsOnPhone === false`.
  - **Fix:** unconditionally post `drop-trip-photos` to the Service Worker and clear `ga-hunts-photo-uploads` on sign-out
    regardless of `tripsOnPhone`, and include pending uploads in `noteOnPhone()`.
- `dropPersonalQueries()` omits `['following']` (`friendKey(tripId)`) and `['phone-user']`.
  - **Fix:** remove both query keys on sign-out / user switch.

### 2. Offline trip Messages hydration (`copies.ts` vs. `useMessages.ts`)

- **Files:** `Web/src/trips/copies.ts:53, 144`, `Web/src/trips/useTrips.ts:122-132`, `Web/src/trips/useMessages.ts:54-65`.
- Offline copies save/hydrate under `['trip', trip.id, 'log', trip.rev]` (`TripEventDto[]`), while `useTripMessages()`
  queries `['trip', trip.id, 'messages', trip.rev, pageSize]` expecting `{ events, has_more }`. Opening a trip without signal
  fails to display cached messages & check-ins.
- **Fix:** align the cache key/shape so `useTripMessages()` reads hydrated offline logs seamlessly when offline.

### 3. Failed photo-send retry & global pending photo uploader

- **Files:** `Web/src/components/trips/MessagesTab.tsx:217-231`, `Web/src/trips/useMessages.ts:156-194, 231`,
  `Web/src/trips/photoUploads.ts:43, 100-155`, `Web/src/pages/trips/TripPage.tsx:629, 644`.
- If sending a message with photos fails, `useSendMessage` queues a text-only failed item (`send(item.text, [], ...)`) while
  `MessagesTab` restores `photosToSend` to an empty composer. **Fix:** keep caption + photos paired in the failed item so
  "Try again" resends both cleanly without orphaned attachments.
- `usePendingPhotoUploads()` only runs while `MessagesTab` is mounted (`<Tabs keepMounted={false}>`), so switching tabs or
  leaving the trip halts retries; HTTP `401` also returns `'stop'` and permanently deletes queued photos from IndexedDB.
  - **Fix:** hoist pending photo upload retries to `TripKeeper` / app level (matching check-in retries), and retain queued
    photos on `401` until the user signs back in.

### 4. Push deep links, `?tab=messages&save=photos`, `AskSheet` request loop, & WS `4401`

- **Push window matching (`Web/src/sw/notices.ts:86-91`):** compares `new URL(w.url).pathname === path`, which never matches
  `/trips/:id?tab=messages` and always spawns a duplicate tab. **Fix:** compare pathname + query or focus the trip window and
  navigate/postMessage it to the target tab.
- **Tab & `save=photos` URL state (`Web/src/pages/trips/TripPage.tsx:216`, `Web/src/app/router.tsx:308-311`,
  `Web/src/components/trips/MessagesTab.tsx:109-112`):** `TripPage` initializes `tab` once and ignores `?tab=` changes;
  `save` is undeclared in `validateSearch` and never cleared after closing `SavePhotosModal` (re-opening on tab return).
  - **Fix:** sync active tab with `?tab=`, declare `save` in `validateSearch`, and strip `save=photos` when dismissed.
- **`AskSheet` refetch storm (`Web/src/components/trips/AskSheet.tsx:33-46`, `LatePanels.tsx:261-267`,
  `FollowPage.tsx:70`):** unmemoized inline `loadPreview` arrows cause an HTTP preview request on every parent render (minute
  clock + WS typing/presence). **Fix:** stabilize with `useCallback` or pass identifiers directly into `AskSheet`.
- **WS `4401` silent poll loop (`Web/src/trips/useTripLive.ts:71, 158-164`, `live.ts:337-341`):** after `4401`, WS stops
  permanently and falls back to polling `401` every 30 s with no prompt. **Fix:** stop polling on auth failure and show a
  clear re-sign-in banner/redirect.

## Medium-severity fixes

- **WS ack matching & `unread` double-count:** match `pendingSends` in `Web/src/trips/live.ts:283-296` by `client_id`
  instead of message text; deduplicate by `event.id` in `Web/src/trips/useTripLive.ts:106-134` so photo-completion updates or
  reconnect replays do not increment `unread` twice.
- **Object URL cleanup:** revoke staged-photo `URL.createObjectURL` blobs on `MessagesTab` unmount
  (`Web/src/components/trips/MessagesTab.tsx:176-215`).
- **Remove dead Stage 2 code:** delete unused `Web/src/components/trips/CheckInsTab.tsx`, `useTripLive()`, and `useTripLog()`
  (`Web/src/trips/useTrips.ts:92-136`).

## Verification

- `npm run check:ci` (unit tests covering sign-out cleanup, offline `useTripMessages`, `AskSheet` single fetch, WS
  `client_id` acks and `unread` dedup, and `4401` handling).
- Targeted Playwright specs: `npm run test:e2e -- e2e/trips.spec.ts e2e/offline.spec.ts e2e/notifications.spec.ts`.
