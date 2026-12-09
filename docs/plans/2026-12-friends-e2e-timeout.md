# Plan: the friends e2e test runs out of time

<!-- plan
index: Friends e2e test runs out of time
status: Todo
next: Read a failed run's trace, then build as `fix/friends-e2e-timeout`
mockups: no
-->

Status: **todo** (Dec 9, 2026). Found while testing `feat/location-alphabetical` (PR #90); it fails on `origin/main`
too. Branch: `fix/friends-e2e-timeout`.

## Why

`e2e/friends.spec.ts` ("a hunter finds another by email, they become friends, and each sees the other's marks") is one
long test: two invited accounts signed in, a search, a request accepted, a Going mark with days, a hunt invite sent and
accepted. Everything shares the default 60 s test timeout (`Web/playwright.config.ts`). On a loaded machine it fails
on desktop (and once on phone), at a different step each run, after 60 s:

- `page.reload` "Target page, context or browser has been closed" (line 64, the timeout closing the page);
- `getByRole('button', { name: /^Going · Aug 15: / })` not found;
- `getByRole('region', { name: 'Friend requests' }).getByText('friends-ann-desktop')` not found.

Inviting the two accounts alone took 26 s in one run. Nothing points at a product bug: each step passes in other runs.

## What

1. Check the trace (`npx playwright show-trace` on a failed run's `trace.zip`) for where the time goes: account
   set-up (`acceptInviteAndSignIn`, `invite` runs the API's `user:invite` command, a process start each) or page steps.
2. Fix by what it shows, in this order of preference:
   - make set-up cheaper (for example invite both accounts in one command run, or create the second hunter while the
     first signs in);
   - split the test into two (friends; marks and invites), each starting from accounts made in `beforeAll`;
   - only if neither is enough, `test.slow()` on this test (triples its timeout). Don't raise the global timeout.
3. If a step really fails (not slow), that is a product bug: write it up before changing the test.

## Testing

`npx playwright test e2e/friends.spec.ts --repeat-each=5` on both projects (through `npm run test:e2e -- …` or with
the slot's `E2E_PUBLIC_PORT`/`E2E_ADMIN_PORT`), then the full `npm run test:e2e`.
