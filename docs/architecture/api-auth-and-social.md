# API Auth, Permissions, Account Data, and Social Features

Detailed reference for Better Auth configuration, `/api/admin` RBAC & MFA, booklet upload verification/audit, rate limits, personal hunt marks & day ranges, friends, and hunt invites. See [API/CLAUDE.md](../../API/CLAUDE.md) for core layering and platform invariants.

## Auth and permissions

Better Auth (`src/infra/auth`), mounted at `/api/auth/*`:

- Off unless `BETTER_AUTH_SECRET` is set. When off, every `/api/admin/*` and `/api/me/*` endpoint returns 404.
- **Staff endpoints live under `/api/admin`** (`src/http/routes/admin/`). The router applies `requireStaff` (signed in, admin-area access, authenticator-app TOTP MFA, sign-in under 12 hours old) and sets **`Cache-Control: no-store`** on every `/api/admin/*` response (matching `/api/auth/*` and `/api/me/*`). Only TOTP makes Better Auth prompt password sign-ins for a second step, so passkeys were removed (migration `0013`). Non-staff users never need MFA.
  - **MFA is per session, not per account.** Google and Microsoft OAuth sign-ins skip Better Auth's code step, so `session.mfa_verified_at` (Better Auth `additionalFields`, migration `0015`) is stamped when a session is created via `/two-factor/verify-*` or password sign-in, and when a signed-in user enters a code (`hooks.after` step-up). `requireStaff` and `hooks.before` on admin paths refuse sessions without it (`403 MFA_STEP_UP`). `MeUser.mfaVerified` tells the Web. Step-up codes are limited to `MFA_STEP_UP_LIMIT` (10/hour per user in `limit_hits`, `429 TOO_MANY_CODES`) on top of Better Auth's 5/minute.
  - **Every admin route starts with `allow({ resource: ['action'] })` before any validator.**
  - `test/http/admin-routes.test.ts` walks every admin route (404 with auth off, 401, 403, `MFA_REQUIRED`, `no-store`); `admin-permissions.test.ts` proves every route declares a permission. Any new admin route is covered automatically.
  - `requirePermission` combines auth + permission for standalone staff routes outside `/api/admin`. `requireSession` guards `/api/me/*` user features.
- **Staff writes go through store methods taking an `AuditActor` and writing `audit_log` in the same transaction.** Hunts and public lands carry `version`; stale writes return `409 CONFLICT`.
- Editable lookup lists: `animal`, `weapon`, `county`, `zone`. Specification tags are fixed in code and never editable.
- Uploaded GeoJSON shapes are validated by `src/domain/geojson.ts` (closed rings, WGS84 bounds, size caps); audit log records summary only, never coordinates.
- **Booklet uploads (`POST /api/admin/imports`, multipart):** runs `verifyExtraction(result)` before `persistExtraction()`. If `report.passed` is `false` and `force` is not set, returns `422` with failed `checks` and `areas` summary; with `force` enabled, persists anyway. Writes an `audit_log` entry (`action: 'import.booklet'`, `entity: 'import'`, `entityId`, actor, season, row counts, SHA-256, `force`).
- **Permissions, never role names:** roles and permission statements live in `src/domain/permissions.ts`.
- **`SIGNUP_MODE`** (`invite | open | approval`): in `invite` mode `/sign-up/email` is disabled, OAuth sign-up is off, and `validateUserInfo` blocks self-made accounts. Self-registered users always get role `user`. The last admin cannot be demoted, banned, or deleted.
- **Client IP:** Better Auth's sign-in rate limits key on `CLIENT_IP_HEADER`. `app.ts` replaces it with the socket address unless connected via `TRUSTED_PROXIES` (`http/client-address.ts`).
- **Rate limits & storage:**
  - `rateLimit` (`http/middleware/rate-limit.ts`, per user): 120 staff writes/minute (reads and `/search` POSTs excluded); booklet uploads capped at 10/hour (`429 RATE_LIMITED` + `Retry-After`).
  - Windows under 1 hour live in memory per process. Windows ≥ 1 hour (`PERSISTENT_WINDOW_MS`) live in `limit_hits` (`LimitStore` = `stores.limits`) so deploys/restarts never reset daily/monthly limits; requires a unique `name`. `onceADay` (notice emails) shares `limit_hits`.
- **User management (`/api/admin/users`):** routes call Better Auth's admin API with acting admin headers (`AuthService.users`, `infra/auth/users.ts`), mapping `APIError` to typed errors. Cannot demote/disable/sign-out/delete own account (409). Invitation links go by email only (72-hour `reset-password:<token>` format; re-sending deletes prior tokens). Disable = Better Auth ban + revoke sessions; enable also approves `pending-approval` accounts (`user.approve` in audit log). Session listings omit tokens/ids.
- **Getting in and back in (`MFA` recovery):**
  - `BETTER_AUTH_SECRET` also encrypts each `two_factor.secret`. `BETTER_AUTH_SECRETS` (`version:secret`, newest first; `env.ts` → Better Auth `secrets`) lets the secret change: new set-ups use the newest version, and older bare payloads still decrypt with `BETTER_AUTH_SECRET`.
  - On start-up `warnUnreadableMfa` (`bootstrap.ts`) tries `AuthService.unreadableMfa()` and logs each account whose key no secret decrypts, with the fix. It never stops the server.
  - `app.ts` turns a `500` from `/two-factor/verify-totp` or `/verify-backup-code` (an undecryptable key) into `409 MFA_UNREADABLE`.
  - `AuthService.resetMfa` (`npm run user:reset-mfa`, allowed in production): deletes the `twoFactor` row, sets `twoFactorEnabled` false, deletes every session and `trust-device-*` verification row, and audits `user.reset-mfa`.
  - `infra/auth/dev-admin.ts` (`npm run user:dev-admin`, `npm run user:totp`): `assertLocalSite` refuses `NODE_ENV=production` or an `https` `APP_URL`. `makeDevAdmin` creates or resets `admin@localhost.test` and turns the app on through Better Auth's own `/sign-in/email`, `/two-factor/enable` and `/verify-totp`. `AuthService.totpKey` decrypts the stored key for `user:totp`. RFC 6238 codes come from `lib/totp.ts`, shared with the tests. There is deliberately no skip-MFA setting.
- **Audit log & secrets:** account events and staff writes append to `audit_log` (never log secrets; logger redacts secret-looking keys).
- **Auth schema & tests:** `src/infra/db/sqlite/auth-schema.ts` property names must match Better Auth's field names. `test/helpers/auth.ts` exercises the real invite → password → TOTP flow.

## Account data (marks and user settings)

`http/routes/me.ts`, port `HuntMarkStore` = `stores.marks`, `infra/db/sqlite/hunt-mark-store.ts`; tables `hunt_marks`, `hunt_mark_days`, `user_settings`.

- **Hunt marks:** one per user and hunt: `interested`, `going`, or `ignored` (`HUNT_MARKS`, `domain/marks.ts`, exported as `@ga-hunts/api/marks`; writing replaces prior status). `ignored` always covers the whole hunt (passing `days` returns 400; `writeMark` clears stored days), stays private (never shared with friends), gives no Recommended boost, and does not count as a user plan for feral hog `user_marks`. Cap `MAX_MARKS_PER_USER` = 5,000 (updating an existing mark stays allowed). Unknown hunt = 404.
- **Day ranges:** `PUT /api/me/marks/:huntId` accepts optional `days: [{ from, to }]` (`DayRangesSchema`: 1 to `MAX_DAY_RANGES` = 60 ranges, `from ≤ to`, all inside the hunt's dates or 400; undated hunts take none). Omitting `days` preserves stored days; `null` clears to whole hunt. Ranges merge (`normalizeDays`), and full-hunt coverage stores as whole hunt (`daysOrWhole`). Stored in `hunt_mark_days` (migration `0030`, cascading on delete). Clamped at read time via `fitDays` (`domain/mark-days.ts`, exported as `@ga-hunts/api/days`, batch read `markDayRows`), so re-imports or staff date moves never destructively rewrite user marks. `HuntMarkDto` carries `days`, `start_date`/`end_date`, `location_type`, and animal `icon` so My hunts draws marks without an extra search.
- **`show_marks`:** JSON array of `MARK_VIEWS` on `user_settings` (`null = DEFAULT_SHOW_MARKS`; migration `0031`, `hunt_filter` dropped in `0032`), returned as `MeUser.show_marks` on `GET /api/me` and updated via `PUT /api/me/settings` (`{ show_marks? }`, 1–4 distinct values kept in `MARK_VIEWS` order).
- All `/api/me/*` routes require `requireSession` (`404` when auth off, `401` when signed out), return `Cache-Control: no-store`, and rate-limit writes to 120/minute per user. Marks are personal data and **not audited**.
- Deleting a hunt or user cascades marks; re-imports keep hunt ids; `absorbHunts` merges marks via `moveMarks` (`going > interested > ignored`, then newest; only fitting day ranges move).
- `GET`/`PUT /api/me/profile`: friend settings on `user_settings`: `phone` (US E.164, unverified, indexed but **not unique**), `findable_by_name` (`false` default), `share_marks` (`true`), `email_notices` (`true`). Only the owner ever sees `phone`.
- `GET /api/me` also returns `MeUser.image` and `MeUser.notices` (`{ friend_requests, hunt_invites }`).

## Friends

`http/routes/friends.ts` at `/api/me/friends`, port `FriendStore` = `stores.friends`, `infra/db/sqlite/friend-store.ts`, helpers `domain/friends.ts`; table `friendships` (one row per pair with `user_a < user_b`).

- Every route uses `requireSession` and `no-store`. Never returns another user's email or phone (`FriendDto { id, name, image }`). Disabled and pending-approval accounts are invisible everywhere.
- `POST /search { query }` (`classifyQuery`): exact lower-cased email, exact US phone (max 5), or name prefix ≥ 3 chars for `findable_by_name` users (max 10); returns `relation` (`none | friend | outgoing | incoming`) and `query_kind`. Limited to 20/min and 200/day per user.
- `POST /requests { user_id }` returns `sent`, `accepted` (mutual request), or `unchanged`. Declined requests enforce `DECLINE_COOLDOWN_DAYS` (30): new requests reply `sent` silently without storing/emailing. Max `MAX_PENDING_OUTGOING` = 50. `…/requests/:userId/accept|decline`, `DELETE …/requests/:userId` (cancel), `DELETE /:userId` (unfriend; also removes pending hunt invites between the pair). Writes limited to 60/min.
- `POST /invite { email, name? }` requires `friendInvite:send` (roles `user` and staff): creates an invited `user` account if absent (`AuthService.inviteFriend`, verified email, never held for approval, audited `user.invite`) + pending friendship **before/independently of SMTP delivery** (SMTP errors are caught and logged so `/invite` always returns `{ status: "sent" }` and never leaks account existence via 500). Unused invited accounts get at most 1 fresh link/day; active accounts get a request; disabled accounts get nothing. Limited to 5/day and 20/30 days in `limit_hits`.
- `friendRequestEmail` sends only if `email_notices` is on, at most once/day per sender+recipient (`onceADay`), logging failures.
- `GET /marks?season=`: `{ friends: FriendDto[], marks: FriendMarkDto[] }`. Each mark has `hunt_id`, `user_id`, `status` and `days` (clamped like the user's own). It also carries the hunt fields `HuntMarkDto` has: `public_land_id`, `location_type`, `location_name`, `animal`, `icon`, `weapon_type`, `start_date`, `end_date`, so the calendar can draw a friend's trip without a search. It lists only accepted friends with `share_marks` on, active accounts, and `PLAN_MARKS` (`interested` | `going`; `ignored` is never shared). Personal data: **not audited**.

## Hunt invites

`http/routes/invites.ts` at `/api/me/invites`, port `HuntInviteStore` = `stores.invites`, `infra/db/sqlite/hunt-invite-store.ts`, rules `domain/invites.ts` (exported as `@ga-hunts/api/invites`); tables `hunt_invites`, `hunt_invite_days`.

- `POST / { hunt_id, user_ids (1–20), days?, note? (≤ 200) }`: sender must mark hunt Going (409 otherwise); recipients must be accepted usable friends (400); each day range must sit inside sender's Going ranges or hunt dates (`daysWithin`, 400); ended hunts return 409 (`"This hunt has ended"`). Re-inviting updates pending invite. Max `MAX_PENDING_INVITES` = 200 per sender; 30 sends/hour.
- `GET / { incoming, outgoing }`: incoming pending + sender's pending or recently answered (30 days) on non-ended hunts (`georgiaToday()` in `lib/georgia-today.ts`, America/New_York), newest first, max 100 each. Disabled senders are hidden, uncounted, and cannot be answered (404). Declined invites stay visible to the sender.
- `POST /:inviteId/accept`: sets invitee's mark to Going for the invite's days (`writeMark`, clamping stale ranges or falling back to whole hunt); `…/decline`; `DELETE /:inviteId` (withdraw).
- Leaving Going or clearing a mark deletes pending invites (`writeMark`, `clear`); narrowing Going days intersects (`intersectDays`) and withdraws empty invites (`fitInvites`); widening changes nothing; `moveInvites` follows merged hunts.
- `huntInviteEmail` notifies new recipients with `email_notices` on, at most once/day per sender+hunt+recipient (`Promise.all` across recipients). Personal data: **not audited**.
