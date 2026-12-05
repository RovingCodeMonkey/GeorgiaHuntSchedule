# Plan: Friends, friends' marks and hunt invites

Status: **done** (Dec 4, 2026), as PR #21 (`feat/friends`), PR #22 (`feat/friend-marks`) and PR #23
(`feat/hunt-invites`). Builds on [Interested / Going marks](2026-12-hunt-marks.md) (merged in PR #20).

> Historical record, kept for why friends, friends' marks and hunt invites work as they do. The current rules are in
> [DESIGN.md](../../DESIGN.md) ("Friends"), the root [CLAUDE.md](../../CLAUDE.md) ("Friends") and
> [API/CLAUDE.md](../../API/CLAUDE.md) ("Friends", "Hunt invites", "Account data"); read those, not this, before
> changing them.
>
> **How the build differed from this plan:**
>
> - The friend settings went into the existing `user_settings` table (beside `hunt_filter`), not a new
>   `user_profiles` table.
> - Mark days are clamped when read (`markDay()`): days a re-import or staff edit puts outside the hunt read as the
>   whole hunt, so nothing rewrites marks or invites when dates move. Merged hunts keep days only if they fit.
> - "Set my days…" is its own lazy dialog (`MarkDaysModal`, a range calendar), not `DateRangePickers`; the badge
>   shows the days ("Going · Oct 3–6").
> - The CSP allows `https://*.googleusercontent.com` (Google photos); Microsoft's photo is a data: URL.
> - The invite body is `{ hunt_id, user_ids, from?, to?, note? }`, not `{ to: [ids], from, to_date }`. Sending again
>   to a friend who hasn't answered updates that invite. At most 200 waiting per sender; 30 sends an hour.
> - Changing a Going mark to Interested withdraws its waiting invites too, not only clearing it; unfriending deletes
>   the waiting invites between the two. Narrowing one's Going days narrows the waiting invites to the days they
>   still share (or withdraws them), which the plan didn't cover.
> - Review follow-ups in PR #23: invites to an ended hunt are refused (409); a disabled sender's invites can't be
>   answered; notice emails go out side by side; a declined invite stays visible to its sender, on purpose.
> - Invites on hunts that have ended (by Georgia's date) drop off the lists and the avatar count; answered ones stay
>   in the sender's list for 30 days.
> - The invite limits reach the Web through a new package export, `@ga-hunts/api/invites`.

Hunters find people they know and become friends. They see which friends are **Interested** or **Going** on a hunt,
as two separate sets of small avatar bubbles. From a hunt they are going on, they invite friends for **part of its
dates**, because hunts run for weeks.

Nothing social exists yet: there is no phone column, `user.image` is unused, and there is no inbox or upload storage.
Sign-up is invite-only by default.

The owner's choices:

- **Finding people:** an exact email or phone match always finds someone. A name search finds only users who opted
  in. Results show name and avatar only, never email or phone.
- **Phone:** optional and unverified, US numbers normalised to E.164. No SMS provider.
- **Bubbles:** initials (`Avatar.Group`, "+N" overflow), or the Google/Microsoft sign-in photo when Better Auth stored
  one. Photo upload waits for storage (see the [AWS plan](../plans/2026-12-aws-deployment.md)).
- **Partial invites:** marks gain optional `from`/`to` dates. Accepting an invite marks the invitee Going for those
  days.
- **Non-members:** an email search that finds no one offers **"Invite them to the site"**.
- **Alerts:** in the app (a dot on the avatar, the Friends page) **and** by email, which the user can turn off.
- **Sharing:** friends see all of a user's marks. One setting, "Share my marks with friends" (on by default), hides
  them all.

## Phase 1: `feat/friends` (profiles, search, requests, site invites)

### API

1. **Migration `0010_friends`** (`schema.ts`, then `npm run db:generate`):
   - Friend settings as new columns of the marks' `user_settings` table (built that way instead of a separate
     `user_profiles` table): `phone` (E.164, nullable, indexed, **not unique**, so an unverified number can't be
     squatted), `findable_by_name` (default false), `share_marks` (default true), `email_notices` (default true).
     Better Auth's `user` table keeps only Better Auth's field names.
   - `friendships`: `user_a` < `user_b` (both FK cascade), `requested_by`, `status` (`pending` | `accepted` |
     `declined`), `created_at`, `updated_at`; primary key (`user_a`, `user_b`), index on `user_b`.
   - Personal data, so **not audited**, except account creation by a site invite (below).
2. **Domain:**
   - A `FriendStore` port in `domain/stores.ts` and `Stores`.
   - The SQLite implementation `infra/db/sqlite/friend-store.ts`, registered in `infra/db/index.ts` (same shape as the
     marks store).
   - Pure helpers in `domain/friends.ts`:
     - `normalizePhone`: strip non-digits; 10 digits → `+1…`, 11 starting with 1 → `+1…`; anything else is invalid.
     - `classifyQuery`: email, phone or name.
3. **Search:** `POST /api/me/friends/search` with `{ query }`.
   - Email: exact, lower-cased. Phone: normalised, exact, at most 5 hits. Name: at least 3 characters, word-prefix
     match, `findable_by_name` users only, at most 10.
   - Never the user themself, and never banned or pending-approval users.
   - Returns `FriendCandidateDto { id, name, image, relation }`, where `relation` is `none` | `friend` | `outgoing` |
     `incoming`.
   - Limit: 20 a minute and 200 a day per user.
4. **Requests** (all behind `requireSession`; writes limited to 60 a minute per user):
   - `GET /api/me/friends` (`no-store`) returns `{ friends, incoming, outgoing }`, each `{ user: FriendDto, since }`.
   - `POST /api/me/friends/requests` with `{ user_id }`.
     - If the other user already asked, the friendship is accepted at once.
     - If that user declined the requester in the last 30 days, the reply is the same "sent", but nothing is stored or
       emailed.
     - At most 50 pending outgoing requests.
   - `POST /api/me/friends/requests/:userId/accept` and `…/decline`; `DELETE /api/me/friends/requests/:userId`
     cancels an outgoing request; `DELETE /api/me/friends/:userId` unfriends (deletes the row).
5. **Site invite:** `POST /api/me/friends/invite` with `{ email, name? }`.
   - A new permission statement `friendInvite: ['send']`, granted to `user` and the staff roles in
     `domain/permissions.ts`, so the owner can withdraw it per role. The route starts with the permission check.
   - An address that has an account becomes a friend request, with the same reply.
   - Otherwise a new `AuthService.inviteFriend` does what `invite` does (`infra/auth/index.ts`: create the user with
     role `user` and the email verified, then `issuePasswordLink`), adds a pending friendship from the inviter, and
     sends a new `friendInviteEmail` ("<name> invited you to Georgia Hunt Schedule").
     - It works in every `SIGNUP_MODE`. The inviter vouches, so approval mode doesn't hold the account.
     - Audited as `user.invite`, with the inviting user as actor.
   - Caps: 5 a day and 20 a month per user. Inviting the same address again re-sends the link at most once a day
     (reuse the re-send in `infra/auth/users.ts`).
6. **Profile:** `GET /api/me/profile` and `PUT /api/me/profile` with
   `{ phone, findable_by_name, share_marks, email_notices }`.
7. **Alerts:**
   - `MeUser` (`routes/auth.ts`) gains `notices: { friend_requests, hunt_invites }` (counts) for the avatar dot.
   - `friendRequestEmail` (and in phase 3 `huntInviteEmail`) in `infra/mail/templates.ts`.
     - Sent only when the recipient's `email_notices` is on, at most one per sender and recipient a day.
     - Delivery failures are swallowed, as Better Auth's emails are.
8. DTOs are exported from `rpc.ts`. Routes are chained in a new `routes/friends.ts`, mounted beside the marks'
   `routes/me.ts`.

### Web

1. **`/friends` page** (lazy, under the `signed-in` layout in `app/router.tsx`):
   - A search box, "Email, phone or name". Result rows show avatar, name and Add / Pending / Accept.
   - When the query is an email and nothing matched: "Invite them to the site".
   - Sections: Requests (incoming and outgoing), Friends (with Remove), and from phase 3 Hunt invites.
2. **`src/friends/`:** queries (`['friends']`, `['friend-profile']`) and writes with toasts. Writes that change
   `notices` call `refreshMe`.
3. **`AccountMenu`:**
   - A "Friends" item.
   - An `Indicator` on the avatar while `notices` counts anything (as the filter button in `Header.tsx`).
   - Its local `initials()` moves to a shared `src/components/UserAvatar.tsx`, which shows `image` when there is one,
     else initials.
4. **Account page `ProfileSection`:** a phone field and three switches: "Let people find me by name", "Share my marks
   with friends", "Email me about friend requests and invites".

## Phase 2: `feat/friend-marks` (mark dates and bubbles)

### API

1. **Migration `0011_mark_dates`:** `hunt_marks.from_date` and `to_date`.
   - Both or neither, ISO, inside the hunt's `start_date..end_date`. Undated hunts take none.
   - `PUT /api/me/marks/:huntId` takes optional `from`/`to`.
   - `absorbHunts` keeps dates still inside the kept hunt's range and clears the rest.
2. **`GET /api/me/friends/marks?season=`** (`no-store`) returns `[{ hunt_id, user_id, status, from, to }]` plus the
   `FriendDto`s.
   - Only accepted friends whose `share_marks` is on; never banned users.
   - Search responses stay user-agnostic, as in the marks plan: the Web merges.

### Web

1. `useFriendMarks(season)` (key `['friend-marks', season]`, only when signed in), indexed by hunt id.
2. **`FriendBubbles`** (`src/components/friends/`):
   - Two small groups, **Going** and **Interested**, each up to 3 `UserAvatar`s plus "+N", each with a text label
     (colour is never the only signal, rule 7).
   - A tap opens a popover with names and dates ("Sam · Oct 3–6").
   - Accessible name: "2 friends going: Sam, Lee. 1 interested: Jo".
3. Placed in `HuntCard` (the links row), the `HuntsTable` location cell and the area page's `SeasonRow`. Nothing
   renders signed out.
4. `MarkButton` gains "Set my dates…": a lazy modal with `DateRangePickers`, bounded by the hunt's dates.
5. `refreshAfterWrite` and `useMarksOwner` also clear `['friends']` and `['friend-marks']`.
6. **CSP:** if Better Auth stores remote photo URLs (Google: `lh3.googleusercontent.com`), add the host to
   `documentCsp`'s img-src (`http/web.ts`). Check what Microsoft sign-in stores first.

## Phase 3: `feat/hunt-invites` (invite friends to part of a hunt)

### API

1. **Migration `0012_hunt_invites`:** `hunt_invites` with `id`, `hunt_id` (FK cascade), `from_user_id`,
   `to_user_id` (FK cascade), `from_date`, `to_date`, `note` (at most 200 characters), `status` (`pending` |
   `accepted` | `declined`), `created_at`, `responded_at`.
   - At most one pending invite per hunt, sender and recipient.
   - `absorbHunts` moves them, with the same date rule as marks.
2. **Rules:**
   - The sender has the hunt marked Going.
   - The dates lie inside the sender's Going dates (the whole hunt when they set none).
   - Recipients are accepted friends, at most 20 per call.
   - Un-marking Going deletes the sender's pending invites for that hunt.
3. **Routes:**
   - `GET /api/me/invites` returns `{ incoming, outgoing }`, with a hunt summary.
   - `POST /api/me/invites` with `{ hunt_id, to, from, to_date, note }` (`to` is a list of user ids).
   - `POST /api/me/invites/:id/accept` sets the invitee's mark to Going with the invite's dates, replacing any mark.
   - `POST /api/me/invites/:id/decline`; `DELETE /api/me/invites/:id` (the sender cancels).
   - `huntInviteEmail` names the hunt and dates and links to its area page.

### Web

1. `MarkButton`, when Going: "Invite friends…" opens a lazy modal with a friend checklist (avatars), a date range
   (defaulting to the sender's dates, bounded by them) and an optional note.
2. The Friends page's "Hunt invites": cards with hunt, dates, sender, note and Accept / Decline; outgoing invites with
   their status.
3. Accepting refreshes `['marks']`, `['friend-marks']` and `['me']`.

## Tests

- **API:**
  - `domain/friends.ts` helpers.
  - `FriendStore`: pairs, auto-accept, the decline cool-down, cascades on user delete.
  - Routes: 404 with auth off, 401 signed out, no email or phone in any response, name search honours the opt-in,
    banned users hidden, limits give 429.
  - Site invite: creates a user and a pending friendship and sends mail (`memoryMailer`); an existing address becomes
    a request.
  - Friend marks only for accepted friends with sharing on.
  - Invites: Going required, dates inside the sender's range, accept sets the mark, `absorbHunts` moves invites.
- **Web:** the `/friends` search states, `FriendBubbles` labels and overflow, the `ProfileSection` switches, the invite
  modal's date bounds (msw, `meHandler()`).
- **e2e** `e2e/friends.spec.ts` on :3100 with two invited accounts:
  1. A finds B by email; B accepts.
  2. A marks a hunt Going for part of its dates; B sees A's Going bubble.
  3. A invites B for those days; B accepts; A sees B's bubble.

## Docs (in each phase's PR)

- **DESIGN.md:**
  - The premise that accounts exist for staff now includes hunters.
  - A Friends section: the page, bubbles, invite modal; screenshots `friends-phone.png` and
    `friend-bubbles-desktop.png`.
  - Rule 1 notes that friends see marks and names, never email or phone. Rule 8 is unchanged: friend code loads only
    when signed in.
- **Root CLAUDE.md:** `src/friends/`, the query keys, `UserAvatar`, `FriendBubbles`.
- **API/CLAUDE.md:** `/api/me/friends*`, `/api/me/invites*`, `/api/me/profile`; the search and invite limits;
  `absorbHunts` moving `hunt_invites`; the `friendInvite` permission; `notices` on `MeUser`.
