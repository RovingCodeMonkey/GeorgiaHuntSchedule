---
paths:
  - 'API/src/app.ts'
  - 'API/src/http/mcp/**'
  - 'API/src/http/middleware/**'
  - 'API/src/infra/auth/**'
  - 'API/src/services/trips/**'
  - 'API/src/http/routes/trips.ts'
  - 'API/src/http/routes/trip-followers.ts'
  - 'API/src/http/routes/follow.ts'
  - 'API/src/http/routes/nearby.ts'
  - 'API/src/http/routes/home-shortcut.ts'
  - 'API/src/domain/photos.ts'
  - 'API/src/infra/db/sqlite/nearby-store.ts'
  - 'API/src/infra/db/sqlite/trip-photos.ts'
  - 'API/src/infra/db/sqlite/trip-messages.ts'
  - 'API/src/infra/db/sqlite/trip-report-store.ts'
  - 'Web/src/sw/**'
  - 'Web/src/trips/**'
  - 'Web/src/components/layout/AccountMenu.tsx'
  - 'Web/src/marks/useMarks.ts'
  - 'Web/src/api/client.ts'
  - 'Web/src/api/pageUser.ts'
---

# Security boundary rules

These files decide who gets in and what they see, take what strangers send, or keep private things on a device. **Deny by
default**, in one place every request or user action passes through. A list of the cases to protect (URL paths, query key
prefixes, a flag on the screen, a header to skip on) misses the next case that is added.

- **Previews and dry runs:** for someone ineligible, switched off or not a member, return zeroed or empty fields without
  running any location or recipient lookup. A count, an area's name or part of a licence plate is already a leak.
- **Rate limits:** the per-IP limit runs _before_ sign-in is checked, and an `Authorization` header never skips it: anyone can
  send one. A per-user limit comes on top. Every map that counts or tracks callers is bounded or pruned (the server has 2 GB).
- **Ending a session** (sign-out, revocation, password change, deleted or suspended account) closes what it opened, through
  the auth library's own events (`AuthService.onSessionEnded`), never a hardcoded list of URL paths.
- **Sign-out** on a device clears every Cache Storage bucket but the precache, every IndexedDB store of the user's, their saved
  location and every query cache holding their data, **always**. Never only when a screen's flag (`tripsOnPhone`) says there is something, and only
  once the site has ended the sign-in. The one thing that stays is a check-in tapped meanwhile: "home safe" is never lost. The browser's own HTTP cache can't be cleared from another device: personal answers are `no-store`.
- **A page left open, and sending later:** the browser attaches whoever's sign-in it has by then, so every request, live frame
  and sign-out names the user it is for, and the server refuses it for anyone else (`refuseOtherUser`, in the one place every
  signed-in route passes), with an answer on which the phone keeps what waited. The name never says who is asking: the session does.
  In the Web, send through `api` or `pageFetch`, never a bare `fetch`, and write an answer to the page only while it is still the
  same user's (`samePageUser`).
- **Moderated and uploaded records** are written once: overwriting one, or changing a closed, stopped, removed or reported one,
  answers `409`. A retry or a replayed `client_id` changes and sends nothing.
- **Untrusted files:** don't hand-roll a binary parser without adversarial fixtures (several scans, trailing bytes, huge
  dimensions), or use a proven decoder with a pixel limit (for example `sharp` with `limitInputPixels`). Test what the worst
  file costs too (pieces, writes, steps), not only what is refused: 1.5 MB of fill bytes once took 20 s of CPU.
- **Tests:** a change here has a test for what must be **refused**, not only for what works. It fails without the change.
- **Two tests list everything by themselves:** `API/test/http/rate-limit-inventory.test.ts` (every address has a limit before
  sign-in) and `Web/test/app/sign-out-storage.test.tsx` (every database, cache and entry of `localStorage` and `sessionStorage`
  is empty after signing out, the user's location included). When a new one
  fails there, fix it. An exception needs its reason beside it, and the owner hears of it in the PR.

Before merging a change to these files, run the `security-review` skill in a fresh session (`ship-pr` says how).
