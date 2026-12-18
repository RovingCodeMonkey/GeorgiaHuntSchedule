# Plan: API auth tests sometimes reject the right password

Status: **Done** (Dec 18, 2026), as `fix/api-auth-test-flake`: closed after step 1, since the failure never showed
off the one machine. Found while building `fix/friends-e2e-timeout` and `feat/admin-dev-login`.

> Historical record, kept for what was tried. The test helpers it changed are `API/test/helpers/auth.ts`
> (`credentialReport`) and `API/vitest.config.ts` (`testTimeout`).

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

## What was found (Dec 18)

- **CI never showed it.** About 50 `check` runs on GitHub's runners since the job began, every branch and `main`: the
  only failures were a stale plans table and one e2e run, never an API sign-in.
- **Load didn't bring it back here.** Ten full API suites, two at a time (five rounds), then the four named files
  (`auth`, `recommended`, `admin-users`, `me-friends`) 20 times in a row while two more full suites ran beside them: no
  `INVALID_PASSWORD` or `INVALID_EMAIL_OR_PASSWORD`.
- **The code can't give that answer by itself.** Better Auth's hash is plain `scrypt` with a random salt stored beside
  the key, and every test gets its own in-memory database, so the right password fails only if the stored hash or the
  row read back is not what was written: the flipped bit the machine was already showing elsewhere.
- **Another flake turned up instead.** Under load, `test/http/admin-data.test.ts` "stages a fetch with its raw file…"
  ran out of vitest's 5 s default (5,065 ms): each signed-in test hashes and checks a password with scrypt (32 MB, all
  CPU) two or three times before it starts. That is the same kind of slowness, not a fault.
- **And one in Web.** `test/components/BarTip.test.tsx` (from PR #134) failed about one run in three, even alone. jsdom
  gives every element a zero-size box, so floating-ui reports the bar as detached and Mantine's Tooltip sets
  `display: none` once its position is worked out (`hideDetached`); `findByRole('tooltip')` passed only when it looked
  before that. Mantine skips the check under `MantineProvider env="test"`.

## What changed

- **`credentialReport`** in `test/helpers/auth.ts`: when `signedInUser` is refused the right password, or `enableTotp`
  gets `INVALID_PASSWORD`, the error now also says which users hold the email and, for each of the user's account rows,
  whether its stored hash verifies `PASSWORD`. If the failure ever shows again, the message alone tells a missing row
  from a hash that no longer matches (step 3 of the plan). It never retries (step 4). `test/http/auth-helper.test.ts`
  covers it.
- **`BarTip.test.tsx` renders under `MantineProvider env="test"`**: 8 runs out of 8 pass (it failed every time with a
  half-second wait added before the check). The shared `InRouter` wrapper keeps the default, since `env="test"` also
  turns off portals.
- **API tests time out at 15 s** (`testTimeout` and `hookTimeout` in `API/vitest.config.ts`), as Web's set-up already
  gives them 10 s. A test that really hangs still fails.

## Left to the owner

The memory test (Windows Memory Diagnostic) on the machine that showed the flipped bit. Nothing in the code waits on
it: if it finds a fault, the earlier failures are explained; if the sign-in failure shows again anywhere,
`credentialReport` says what the database held.
