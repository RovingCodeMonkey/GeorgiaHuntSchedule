# Plan: get into the admin area again (MFA)

Status: **Todo** (Dec 9, 2026). Branch: `fix/admin-mfa-recovery`.

Signing in to the admin area needs an authenticator app (TOTP) code, and on the owner's machine the code step fails
every time, so nothing in the admin area can be tested. This plan explains the likely cause, how to confirm it in two
minutes, how to get back in today, and the code changes that stop it from locking anyone out again. It also adds a
safe way to sign in as an admin for local development and testing.

## 1. Short answer

**The MFA flow itself works.** On a fresh database, the full path passes: invite, choose a password, sign in, set up
the app, sign out, sign in with a code, open the admin area. That was checked on Dec 9, 2026 against `main` (`f97dbca`,
Better Auth 1.7.29): `API/test/http/auth.test.ts` (22 tests) and the Playwright staff flow
(`Web/e2e/admin.spec.ts`, "staff hide a guessed published outline") both pass.

**The most likely cause is a changed `BETTER_AUTH_SECRET`.** Better Auth encrypts each authenticator app's secret
(and the backup codes) with `BETTER_AUTH_SECRET` before saving it in `two_factor`. If the value in `API/.env` is not
the one it was when you set up the app, the server can't decrypt it:

- every code, right or wrong, gets **500** from `/api/auth/two-factor/verify-totp` (the API log shows
  `SERVER_ERROR: Error: invalid tag` from `decryptTOTPSecret`);
- backup codes fail the same way (they are encrypted with the same key);
- the sign-in page shows only "Something went wrong. Try again.";
- the password step still works, because password hashes don't use the secret, so it looks like "MFA is broken"
  rather than "the key changed".

This was reproduced: enrol an admin under one secret, restart on the same database with another, sign in, enter a
correct code: 500 with `invalid tag`, and `/api/admin/overview` stays 401.

Ways the secret can change without anyone meaning to: a new `API/.env` (a fresh clone, or a worktree given its own
`.env`), regenerating it with `openssl rand`, or two checkouts pointing `DATABASE_URL` at the same database with
different `.env` files.

**Passkeys (migration `0013`) are not the cause.** That migration only dropped the unused `passkey` table. Since then
TOTP is the only MFA the admin area accepts (`mfaEnrolled` in `API/src/infra/auth/auth.ts`), so an admin who had only
a passkey is sent to `/account?mfa=required` to set up an app, which works.

**The real gap is that there is no way back in.** Nothing can reset an admin's MFA: no command, and the only admin
can't do it for themself without a working code. Losing the phone, or the secret changing, locks the site's owner out
for good, in development and in production alike.

## 2. Confirm it on your machine (2 minutes)

1. Start the API (`npm run dev` or `npm start` from the root) and sign in with your password.
2. Enter a fresh code from the app.
3. Read the message and the API's log:

| What you see                                                      | API log at that moment         | Cause                                                                                                                                                                                     | Fix               |
| ----------------------------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| "Something went wrong. Try again."                                | `SERVER_ERROR` … `invalid tag` | `BETTER_AUTH_SECRET` changed since you set up the app                                                                                                                                     | Section 3         |
| "That code is not right. Check the time on your phone…"           | nothing                        | The app's entry is for another set-up: "Set up an authenticator app" was pressed twice (each press makes a new secret), or the database was re-created since. Or the phone's clock is off | Section 3 (reset) |
| A long English message about the account being temporarily locked | nothing                        | 10 wrong codes in a row: Better Auth locks the account for 15 minutes                                                                                                                     | Wait 15 minutes   |
| "Too many attempts. Wait a minute and try again."                 | nothing                        | Rate limit (3 tries per 10 s on `/two-factor/*`, 5 a minute per address)                                                                                                                  | Wait a minute     |
| "Your sign-in took too long. Start again."                        | nothing                        | More than 10 minutes between the password and the code                                                                                                                                    | Sign in again     |

## 3. Get back in today (no code change)

Either of these, on your own machine's database:

- **If you know the old secret**, put it back in `API/.env` and restart. Codes work again.
- **Otherwise, reset your MFA in the database** (development database only; the command in section 4.1 replaces
  this). With the API stopped, in `API/`:

  ```sh
  sqlite3 data/hunts.db "
    DELETE FROM two_factor WHERE user_id = (SELECT id FROM user WHERE email = 'you@example.org');
    UPDATE user SET two_factor_enabled = 0 WHERE email = 'you@example.org';
    DELETE FROM session WHERE user_id = (SELECT id FROM user WHERE email = 'you@example.org');"
  ```

  Then start the API, sign in with your password (no code is asked), go to **Account**, set up the app again
  (delete the old Georgia Hunts entry on the phone first), and tick "Trust this device for 30 days" at the next code
  step so local sign-ins stop asking for a while.

## 4. Changes (one PR, `fix/admin-mfa-recovery`)

### 4.1 `npm run user:reset-mfa -- --email <e>` (API)

A command line reset, the same trust level as `user:invite` (whoever can run commands on the server already holds
the database and the secret).

- New `API/src/cli/reset-mfa.ts`, script `user:reset-mfa` in `API/package.json`.
- New `AuthService.resetMfa(email, actor)` in `API/src/infra/auth/index.ts`, in one go: delete the user's
  `two_factor` row, set `twoFactorEnabled` false, revoke every session (`internalAdapter.deleteSessions`), delete
  their trusted-device verification rows (`trust-device-*` whose value is the user id), and write `user.reset-mfa` to
  the audit log (actor `command line`, no secrets).
- Prints what it did and the next step ("Sign in with your password, then set up the app on your Account page").
- Unknown email: exit 1 with a plain message. Works in production too (that is when it matters most).

### 4.2 Say so at start-up when the secret can't read the MFA data (API)

- After the auth service starts (`API/src/bootstrap.ts`), try to decrypt every `two_factor.secret` with the current
  secret config (Better Auth's `symmetricDecrypt` with `auth.$context.secretConfig`; there are only a handful of
  staff rows). For each that fails, log one error naming the account's email, the likely cause and the fix:
  "BETTER_AUTH_SECRET changed: this account's authenticator app can't be checked. Put the old secret back, add it to
  BETTER_AUTH_SECRETS, or run npm run user:reset-mfa -- --email …".
- It never stops the server (public search must keep working) and never logs a secret.

### 4.3 Allow rotating the secret (API)

Better Auth 1.7 accepts a versioned list, newest first, and still decrypts with the older ones
(`BETTER_AUTH_SECRETS="2:new-secret,1:old-secret"`; `options.secrets` in `create-context`).

- `API/src/config/env.ts`: read optional `BETTER_AUTH_SECRETS` (each entry `version:secret`, 32+ characters) into
  `AuthConfig.secrets`; `createBetterAuth` passes `secrets` when set. `BETTER_AUTH_SECRET` alone keeps working.
- `API/.env.example` and `API/CLAUDE.md`: how to rotate (add the new one first, keep the old one until every
  account has re-enrolled or the old sessions expired).
- The AWS deployment plan's secret handling (`docs/plans/2026-12-aws-deployment.md`) names it too.

### 4.4 A plain error instead of a 500 (API and Web)

- `API/src/app.ts`, around the `/api/auth/*` handler: a 500 from `/two-factor/verify-totp` or
  `/two-factor/verify-backup-code` becomes 409 `{ code: 'MFA_UNREADABLE' }` (the decrypt failure is the only 500
  those paths produce in practice; the original error is still logged).
- `Web/src/auth/messages.ts`: add `MFA_UNREADABLE` ("This site can't check your authenticator app right now. Ask an
  administrator to reset it."), `ACCOUNT_TEMPORARILY_LOCKED` ("Too many wrong codes. Wait 15 minutes and try
  again."), `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE` ("Too many wrong codes. Sign in again."), `TOTP_NOT_ENABLED`
  ("Your authenticator app isn't set up. Sign in again and set it up from your Account page.") and
  `TOTP_ALREADY_ENABLED`.

### 4.5 Sign in as an admin for local development and testing

`npm run user:dev-admin` (API), **refused in production** (`NODE_ENV=production` or an `https` `APP_URL`), so it can
never make a working admin on a real site:

- Creates `admin@localhost.test` (or `--email`) with role `admin`, a verified email, the password
  `dev-admin-password-only` (or `--password`), and an authenticator app already turned on, all through Better Auth
  (`auth.api` with a server-side session, as the tests' `enableTotp` does) so the rows are exactly what the real flow
  makes. Run again, it resets that account's password and MFA.
- Prints the email, password, the `otpauth://` link (to add to a phone if wanted) and the base32 key.
- Companion `npm run user:totp -- --email <e>` prints the current 6-digit code for any local account by decrypting its
  secret with the local `.env` (also refused in production). With it, a dev sign-in is: email, password, then paste
  the code; no phone needed.
- The account page and `/admin` keep every real check: there is no "skip MFA" switch. A switch like
  `DEV_SKIP_STAFF_MFA` was considered and rejected: one copied `.env` line would open a production admin area, and
  tests would stop covering the real path.
- E2e keeps its own way (`Web/e2e/support/accounts.ts` invites and computes codes itself); `user:dev-admin` is for
  people.

### 4.6 Docs

- `API/CLAUDE.md` (Auth and permissions): the reset command, the start-up check, `BETTER_AUTH_SECRETS`,
  `user:dev-admin` and `user:totp` in the command list.
- `README.md`: "First admin" gets the dev-admin shortcut and "Locked out of the admin area" (reset command).

## 5. Tests

- `API/test/http/auth.test.ts`:
  - reset: an enrolled admin, `resetMfa`, then a password sign-in returns a session (no `twoFactorRedirect`), the
    old sessions are gone, `/api/admin/*` answers `MFA_REQUIRED`, and the audit log has `user.reset-mfa`;
  - rotation: enrol under secret A, restart with `BETTER_AUTH_SECRETS="2:B,1:A"`, sign in, the code works;
  - wrong secret: enrol under A, restart with B, the code step answers 409 `MFA_UNREADABLE`, and the start-up check
    reports that account.
- `API/test/cli/`: `user:dev-admin` and `user:totp` refuse with `NODE_ENV=production`; the dev admin can sign in with
  the printed code and open `/api/admin/overview`.
- `Web/test/auth/messages.test.ts`: the new codes.

## 6. Order

1. Section 3 now, on your machine, if section 2 points there (no PR).
2. The PR with sections 4.1 to 4.6 and their tests. `npm run check`, and `npm run test:e2e` (the staff flows).

## 7. Open questions

1. Did `BETTER_AUTH_SECRET` in your `API/.env` change since you set up the app (a fresh `.env`, a worktree's own
   copy, or a regenerated value)? And which message from section 2's table do you see?
2. Do you still have the backup codes from the set-up? (They fail too if the secret changed, but they'd work for a
   wrong-app-entry problem.)
3. Should `user:reset-mfa` also work in production? The plan says yes, since only someone with shell access to the
   server can run it.
4. Is `admin@localhost.test` with a fixed dev password fine for `user:dev-admin`, or do you want it to make up a
   random password each time and print it?
