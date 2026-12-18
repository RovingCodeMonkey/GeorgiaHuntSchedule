# Plan: get into the admin area (MFA set-up)

Status: **Done** (Dec 17, 2026), as PR #130 (`fix/admin-mfa-setup`, section 3) and PR #131 (`feat/admin-dev-login`,
sections 4 and 5, stacked on it). Section 2 was for the owner to do on their machine.

> Historical record, kept for why getting into the admin area works the way it does. The current rules are in
> [DESIGN.md](../../DESIGN.md) ("Account and security"), [README.md](../../README.md) ("A local admin for development
> and testing", "Locked out of the admin area") and
> [docs/architecture/api-auth-and-social.md](../architecture/api-auth-and-social.md); read those, not this, before
> changing them.

## How the build differed

- **The section stays first for the visit.** The first admin e2e run caught a bug in section 3 as planned: once the
  code was confirmed, the account no longer needed MFA, so the section moved back below Friends. React remounted it
  there and the backup codes were lost. `AccountPage` now keeps it first until the visit ends, and a unit test confirms
  the codes still show.
- **Open questions took the plan's defaults:** `admin@localhost.test` with a printed password (24 random letters and
  digits), and `user:reset-mfa` works in production.
- **`makeDevAdmin` lives in `API/src/infra/auth/dev-admin.ts`,** not in the command, so the tests run it against the
  same app as the HTTP tests. It refuses before touching anything. An existing account gets `resetMfa`, a new password
  (`AuthService.setPassword`, which also signs it out) and a fresh app. If that account isn't an admin, it is refused
  after the reset, since there is no lookup without one. That is acceptable for local accounts.
- **`AuthService` gained four methods** where the plan named one: `resetMfa` (returns the user id or null),
  `unreadableMfa` (the start-up check), `totpKey` (for `user:totp`) and `setPassword`.
- **TOTP code moved to `API/src/lib/totp.ts`** (`totp`, `base32Encode`/`Decode`, `keyFromTotpUri`,
  `keyFromStoredSecret`), shared by the commands and `test/helpers/auth.ts`, which used to keep its own copy.
- **`ACCOUNT_TEMPORARILY_LOCKED` comes as a 429,** so `authErrorMessage` checks it before the generic "wait a minute"
  text, as it already did for `TOO_MANY_CODES`.
- **Tests share one database across two servers:** `authApp` takes an optional `Database`. With it, a server with a
  changed secret, or with `BETTER_AUTH_SECRETS`, can read what the first one wrote.

A new admin signs in with their password, is sent to the account page to set up an authenticator app, and finds the
**Set up an authenticator app** button greyed out. Nothing on the page says why, so the admin area can't be reached
and nothing in it can be tested. This plan explains why, how to get in today, and the fix. It also adds a safe way to
sign in as an admin for local development, and a way back in for an admin who loses their app.

## 1. Short answer: a small, obvious UI bug

**The button waits for your password, and the box for it is easy to miss.** In the account page's "Authenticator
app" section (`Web/src/pages/account/AuthenticatorSection.tsx`), the button is
`disabled={hasPassword && password === ''}`: it stays grey until you type your current password into the **Your
password** box just above it. Better Auth asks for the password to turn MFA on, which is right, but:

- the box sits halfway down a long page, below Profile and Friends, under a small "Enter it to use the buttons
  below." hint;
- the orange "One more step" banner at the top says only "Set up an authenticator app below", not "enter your
  password";
- a greyed-out button gives no reason when pressed.

Reproduced on Dec 9, 2026 with `npm run dev` on `main` (`f97dbca`): invite an admin, choose a password, sign in, open
`/admin`. You land on `/account?mfa=required` with the button disabled. Typing the password into **Your password**
enables it, and pressing it shows the QR code. The rest of the flow (scan, enter a code, sign in again with a code,
open the admin area) already works: `API/test/http/auth.test.ts` and the Playwright staff flow (`Web/e2e/admin.spec.ts`)
pass. They fill the password box before pressing the button, which is why they never caught this.

Not the cause: migration `0013` only dropped the unused `passkey` table; the server, sign-in, cookies and Better Auth
1.7.29 behave correctly.

## 2. Get in today (no code change)

1. Sign in with your email and password. You land on **Account and security** with the orange "One more step"
   banner.
2. Scroll to the **Authenticator app** section (below Friends).
3. Type your current password into **Your password** in that section. **Set up an authenticator app** turns green.
4. Press it, scan the QR code with your app (or type the key shown under it), enter the 6-digit code it shows and
   press **Turn on**. Save the backup codes.
5. Sign out and sign in again: after your password the site asks for a code. Tick **Trust this device for 30 days**
   so local sign-ins stop asking for a while. Then open the admin area from the account menu.

If a code is refused after that, see section 5.

## 3. The fix (one PR, `fix/admin-mfa-setup`)

### 3.1 Never a silent grey button (Web)

`AuthenticatorSection.tsx`:

- **Set up an authenticator app**, **New backup codes** and **Turn off** are always enabled. Pressed with the password
  box empty (when the account has a password), they don't call the server: the box shows the error "Enter your
  password first" and takes the focus.
- The password box's label says what it is for: "Your password (to turn the app on)" while MFA is off, "Your password
  (to change the app)" while it is on.

`AccountPage.tsx`, `DeleteAccountSection`: the same rule for **Delete my account** (it uses the same
grey-until-typed pattern).

### 3.2 Put the step where the admin lands (Web)

`AccountPage.tsx`, while `needsMfa` (staff without an app):

- render `AuthenticatorSection` **first**, right under the banner, instead of below Profile and Friends;
- the banner reads: "The admin area needs a second way to prove it's you. Enter your password below, then set up an
  authenticator app."
- with `?mfa=required`, scroll to and focus the section's password box on arrival.

Order for everyone else is unchanged. `DESIGN.md` (account page) gets the rule: a button never waits silently for
input; it explains what's missing when pressed.

### 3.3 Tests

- `Web/test/app/` (account page): a staff user without MFA sees the Authenticator section first; pressing **Set up an
  authenticator app** with the box empty shows "Enter your password first", focuses the box and sends nothing (msw
  sees no `/two-factor/enable`); with the password typed it shows the QR code. The same for **Delete my account**.
- `Web/e2e/admin.spec.ts` (`staffSignIn`): press the button first, expect the message, then fill the password and go
  on as today, so the real path a person takes is the one tested.

## 4. Sign in as an admin for local development and testing (API)

`npm run user:dev-admin`, **refused in production** (`NODE_ENV=production` or an `https` `APP_URL`), so it can never
make a working admin on a real site:

- Creates `admin@localhost.test` (or `--email`) with role `admin`, a verified email, a password (printed), and an
  authenticator app already turned on, all through Better Auth's own endpoints (as the tests' `enableTotp` in
  `API/test/helpers/auth.ts` does), so the rows are exactly what the real flow makes. Run again, it resets that
  account's password and MFA.
- Prints the email, password, the `otpauth://` link (to add to a phone if wanted) and the key.
- Companion `npm run user:totp -- --email <e>` prints the current 6-digit code for a local account, read with the
  local `.env`'s secret (also refused in production). A dev sign-in is then: email, password, paste the code; no phone
  needed.
- There is no "skip MFA" setting. One was considered (`DEV_SKIP_STAFF_MFA`) and rejected: one copied `.env` line would
  open a production admin area, and tests would stop covering the real path.
- E2e keeps its own way (`Web/e2e/support/accounts.ts`); these commands are for people.

## 5. A way back in after set-up (API)

Today nothing can reset an admin's MFA: lose the phone and the only admin is locked out for good. And if
`BETTER_AUTH_SECRET` changes after set-up, every code gets a 500 (the stored app key is encrypted with it; reproduced:
the log shows `invalid tag`) and the page says only "Something went wrong".

- `npm run user:reset-mfa -- --email <e>`: deletes the user's `two_factor` row, turns `twoFactorEnabled` off, signs
  out every session, forgets trusted devices, and writes `user.reset-mfa` to the audit log (`AuthService.resetMfa` in
  `API/src/infra/auth/index.ts`, `API/src/cli/reset-mfa.ts`). Same trust level as `user:invite`: whoever can run
  commands on the server already holds the database and the secret. Works in production too.
- Start-up check (`API/src/bootstrap.ts`): try to decrypt each `two_factor` secret; for each that fails, log the
  account's email and the fix (old secret back, `BETTER_AUTH_SECRETS`, or `user:reset-mfa`). Never stops the server.
- `BETTER_AUTH_SECRETS` (`version:secret`, newest first) read in `API/src/config/env.ts` and passed to Better Auth's
  `secrets`, so the secret can be changed without breaking set-ups; documented in `API/.env.example`.
- A 500 from `/two-factor/verify-totp` or `/verify-backup-code` becomes 409 `MFA_UNREADABLE` (`API/src/app.ts`), and
  `Web/src/auth/messages.ts` gets plain text for it and for Better Auth's `ACCOUNT_TEMPORARILY_LOCKED`,
  `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE`, `TOTP_NOT_ENABLED` and `TOTP_ALREADY_ENABLED`.
- Tests in `API/test/http/auth.test.ts`: reset, rotation, wrong secret.

## 6. Order

1. Section 2 now, on your machine (no PR).
2. PR 1, `fix/admin-mfa-setup`: section 3. Small; Web only.
3. PR 2, `feat/admin-dev-login`: sections 4 and 5, with `API/CLAUDE.md` and `README.md` ("First admin", "Locked out
   of the admin area").

## 7. Open questions

1. Did section 2 get you in? If the button stays grey even with your password typed, tell me what the **Ways to sign
   in** section lists (an account made through Google or Microsoft has no password, and then the box isn't shown).
2. Is `admin@localhost.test` with a printed password fine for `user:dev-admin`?
3. Should `user:reset-mfa` work in production? The plan says yes, since only someone with shell access to the server
   can run it.
