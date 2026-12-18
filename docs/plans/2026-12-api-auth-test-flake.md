# Plan: API auth tests sometimes reject the right password

<!-- plan
index: API auth tests sometimes reject the right password
status: Todo
next: Rule out the machine (CI, memory test), then reproduce under load
mockups: no
-->

Status: **Todo** (Dec 17, 2026). Found while building `fix/friends-e2e-timeout` and `feat/admin-dev-login`. Branch:
`fix/api-auth-test-flake`.

## What happens

The full API suite (`npm run check`, or `npm test` in `API/`) sometimes fails one HTTP test that signs a user in. The
test fails on a password that is right. The failing test is different each run, and each passes when run alone:

- `test/http/auth.test.ts`, "the last administrator > cannot be demoted or delete their own account", and "staff
  endpoints > require MFA for admins": `2FA enable failed: 400 {"code":"INVALID_PASSWORD"}`;
- `test/http/recommended.test.ts`, "sort=recommended": `sign-in failed: 401 {"code":"INVALID_EMAIL_OR_PASSWORD"}`;
- `test/http/admin-users.test.ts`, "rejects malformed user ids before doing anything".

All of these go through `test/helpers/auth.ts` `signedInUser`: invite, then `/reset-password` (which answers 200),
then sign-in or `/two-factor/enable` with the same `PASSWORD`. It has been seen only on a loaded machine, for example
with e2e running at the same time. It is on `main` (`3112174`), so it was not added by the branches where it was seen.

## What is known

- Better Auth hashes with `node:crypto` `scrypt` (`@better-auth/utils/password.node.mjs`), the same way every time.
  `API/src/infra/auth/auth.ts` sets no password hash or verify function of its own.
- The 200 from `/reset-password` means the token was accepted. The password then stored doesn't match, or the sign-in
  reads another account row.

- **The machine may be at fault.** The same machine, on the same day, showed:
  - a one-bit flip in a freshly installed file (`node_modules/rollup/dist/shared/rollup.js` read `Entity@athTracker`
    for `EntityPathTracker`; `npm ci` fixed it);
  - a `tsc` access violation (`0xC0000005`);
  - a V8 fatal error inside Node while it built a source map.

  A flipped bit in a password hash would give exactly this failure.

## What to do

1. Rule out the machine first. Run the suite on CI (the `e2e` and `check` jobs) or on another machine, and run a memory
   test (Windows Memory Diagnostic) on this one. If the failure never shows elsewhere, close this plan.
2. Reproduce. Run the API suite in a loop with CPU load (for example `npm test` twice in parallel), or run
   `test/http/auth.test.ts` with `--repeat` under load.
3. When it fails, log the user's `account` rows: is there a `credential` row, and does its hash verify `PASSWORD`?
   Also log what `/reset-password` wrote and whether `revokeSessionsOnPasswordReset` or a hook ran in between.
4. Fix the cause in the helper or the auth set-up. Don't paper over it with retries in `signedInUser`.

## Testing

Run the full API suite 10 times under load with no failure, then run `npm run check`.
