# Plan: the friends e2e test runs out of time

Status: **Done** (Dec 17, 2026), as `fix/friends-e2e-timeout`. Found while testing `feat/location-alphabetical` (PR
#90).

> Historical record, kept for why the friends e2e test sets up its accounts the way it does. The current rules are in
> [CLAUDE.md](../../CLAUDE.md) and [docs/architecture/web-features.md](../architecture/web-features.md) (e2e); read
> those, not this, before changing them.

## What the trace showed, and how the build differed

The test had already been given `test.setTimeout(120_000)` in the meantime. It still ran close to the default 60 s on
desktop (58.6 s in the traced run). Where the time went:

- **Inviting the two accounts: about 11 s.** Each `invite` started a process that opened the database and ran the
  start-up seeding checks, about 5–6 s each.
- **Bob's two avatar checks: 5 s and 10 s.** He opened `/`, the search page, which loads the map before the header
  settles. Clicking his avatar waited for that.
- **Every other step took under 3.5 s.** No step failed on its own, so there was no product bug.

The fix took the first preference, cheaper set-up, plus one page change. No `test.slow()` was needed:

- `user:invite` takes several `--email`s in one run (`--name` is now optional and defaults to the part before the
  `@`). `inviteAll` in `Web/e2e/support/accounts.ts` uses it, and `invite` calls it for one email.
- The test invites Ann and Bob in one run.
- Bob checks his avatar from `/account`, a light page, rather than the search page. The avatar and its count are the
  same on every page.
- The plan's `--repeat-each=5` failed on every repeat after the first. The e2e database keeps earlier accounts, so the
  second invite of the same email was refused. The accounts now take names unique per `repeatEachIndex` and retry.
  This also makes a retry on CI start clean.
- `test.setTimeout(120_000)` is gone: the test now runs in about 35 s on desktop and 26 s on phone. That is with
  `--repeat-each=5` on both projects, 10 of 10 passed.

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
