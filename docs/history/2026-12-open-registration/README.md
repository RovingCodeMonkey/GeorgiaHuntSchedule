# Plan: open registration and a Sign in button in the header

Status: **Done** (Dec 24, 2026), in one PR (no migration). The owner chose the header button on Dec 22 and approved the
sign-in screens as drawn on Dec 24.

> Historical record, kept for the reasons behind the design. The current rules are in
> [Accounts and the admin area](../../design/screens/accounts-and-admin.md),
> [Header and layout](../../design/screens/header-and-layout.md) and
> [API auth and social](../../architecture/api-auth-and-social.md).

## How the build differed

- **The day-old rule covers every address.** The plan left friend requests to people who already have an account unchanged.
  A request from the search results is. "Invite them to the site" waits a day for any address: letting it through only for
  addresses with an account would have told a new account who has one.
- **People who follow a trip from home** are also emailed by address. They have no day-old rule, because following is a
  safety feature: the 5 a day limit and the name rules cover it.
- **Better Auth's "send it again" waits for the mail server** even with a background handler, so our own `send` hands
  every email over and returns at once.
- **The sweep leaves Google and Microsoft accounts alone.** Better Auth can hold those as unverified while their owner signs
  in.
- **A failed link never says "confirmed".** Better Auth adds `error` to the same address, so the search page reads that
  too and moves on to Sign in, which says why. A link opened again, or on another device, asks to sign in.
- **The button's way back leaves out the `#`**, which on a followed trip's page is the key to the trip.
- **Emails still going out at shutdown** are waited for after the last request, before the database closes.
- **Signing up again with an address that has an account sends nothing**, as before: the screen's Send it again works for
  an account not yet confirmed, and "Forgot password" for the rest.

Mockups: [phone](mockups/OpenRegistrationPhone.html), [desktop](mockups/OpenRegistrationDesktop.html). Open them in a
browser; they need no network.

## Why

Today accounts are invite-only (`SIGNUP_MODE=invite`, the default), so the site shows no way to sign in: the header
hides its Sign in button, `/register` redirects to `/login`, and design rule 8 forbids any sign-in entry. The owner
wants anyone to be able to make an account, and a visible way in.

Most of the flow already exists:

- `Web/src/components/layout/AccountMenu.tsx` already renders a "Sign in" button when `signupMode !== 'invite'`. It
  is used by `Header.tsx`, `PageShell.tsx` and `AreaPage.tsx`.
- `Web/src/pages/auth/RegisterPage.tsx` has name, email, password and confirm, the Google and Microsoft buttons when
  configured, and a "Check your email" screen. `LoginPage.tsx` shows "New here? Create an account" outside invite
  mode.
- `API/src/infra/auth/auth.ts`, in open mode:
  - signs users up as a plain `user` (the `user.create.before` hook forces the role);
  - requires email verification, then signs the user in;
  - limits `/sign-up/email` to 5 an hour per client;
  - checks passwords against known breaches.
- `API/test/http/auth.test.ts` ("open registration") covers sign-up, verify and sign-in at the API level.

What is missing: the switch itself, an approved look for the button, proof in a real browser, and the docs and rules
that still say invite-only.

Owner's decisions (Dec 22, 2026):

- **Entry point:** the header's "Sign in" button only, on every page. No prompts at the mark controls, the calendar
  or the ⋮ menu.
- **Mode:** `open`. Anyone registers, confirms their email, and is a plain user. Staff roles are still given only by
  admins.
- **Setting:** the default changes. `SIGNUP_MODE` defaults to `open` in code, `.env.example` and README; `invite` and
  `approval` stay available.
- **Designs:** HTML mockups in this plan, approved by the owner before the build starts.

## Designs to approve

The owner has chosen the header button and approves, or corrects, the auth screens. The build follows the approved
mockups; anything that has to change during the build goes back to the owner first.

- **Header, signed out** (chosen by the owner, Dec 22, 2026), in the avatar's place, left of ⋮. Plain, like the ⋮
  button:
  - **Phones** (below Mantine's `sm`, 576 px): an icon-only `ActionIcon variant="default" size="lg"` with
    `IconUser` (18), the same as the ⋮ button. Its accessible name is "Sign in"; a `Tooltip` says "Sign in or create
    an account". It is as wide as the avatar, so the 390 px header still fits without cutting the title.
  - **From `sm` up:** the plain text button `Button variant="default" size="sm"` "Sign in" (today's hidden code).
  - The switch uses `hiddenFrom="sm"` and `visibleFrom="sm"`, the same breakpoint as the header's "GA Hunts" /
    "Georgia Hunting Seasons" title.
  - Not chosen: a filled accent button.
- **Sign in:** unchanged, apart from the "New here? Create an account" line, which now shows.
- **Create an account:** today's fields, plus one line under the title: "Mark hunts, plan with friends and keep your
  search on every device." (`AuthLayout`'s `description`).
- **Check your email:** today's notice, plus "Didn't get it? Send it again" and "Wrong email? Start again". The same
  screen shows whether or not the email already had an account.
- **After the email link:** the user lands signed in on the hunt search with the toast "Email confirmed. You're
  signed in.", not on `/login`.

## Branch

`feat/open-registration`, in its own worktree from `origin/main`. No migration.

## Changes

### 1. The switch

- `API/src/config/env.ts`: `SIGNUP_MODE: z.enum(SIGNUP_MODES).default('open')`.
- `API/.env.example`: `SIGNUP_MODE=open`.
- `API/src/http/routes/auth.ts`: `DISABLED` keeps `signupMode: 'invite'`. With sign-in off there is no sign-up,
  whatever the setting.
- `docs/plans/2026-12-aws-deployment.md`: the server settings list `SIGNUP_MODE=open`. Opening sign-up waits for SES
  production access, because the SES sandbox only sends to verified addresses.

### 2. Header button

- `Web/src/components/layout/AccountMenu.tsx`: the plain icon button on phones and the plain text button from `sm`
  up. It still renders nothing when sign-in is off or
  the mode is `invite`, so an invite-only server keeps a clean header.
- The button carries the current page in the `redirect` search param, which `LoginPage` already reads through
  `safeRedirect` (`Web/src/auth/redirect.ts`), so the visitor comes back where they were.
- The public bundle still never imports `Web/src/auth/client.ts`; the button is a plain typed link.

### 3. Registration flow

- `RegisterPage.tsx`:
  - the purpose line (above);
  - on Check your email, "Send it again" (`authClient.sendVerificationEmail`, already limited to 3 in 15 minutes by
    the server) and "Start again" (back to the empty form);
  - `callbackURL` becomes `/hunt/georgia?notice=verified` (`searchPath(state)`, avoiding the PR #191 redirect from `/`).
- The search page shows the "Email confirmed. You're signed in." toast for `notice=verified`, then removes the param
  from the URL (`replace: true`), so it never reaches a saved search or a shared link. The key is added to
  `searchSchema` and classified in `SAVED_KEYS` (`Web/src/search/saved.ts`) as never saved.
- `LoginPage.tsx` keeps handling `notice=verified`, for links sent before the change.
- Checked during the build, and fixed if broken:
  - Google or Microsoft sign-up in open mode makes a plain user and lands on `/account`.
  - Signing up with an email that already has an account shows the same Check your email screen as a new one, so
    the form can't be used to find out who has an account.
  - The password hint and rules match the server's `MIN_PASSWORD_LENGTH`.

### 4. Unverified accounts

- Sign-ups that never confirm their email are deleted after 7 days. The sweep lives in
  `API/src/infra/auth/`, with a test, and is a task in `housekeepingTasks` (`API/src/services/housekeeping.ts`).
- Each deletion is audited as `user.delete` with reason `unverified`.

### 5. Closing what open sign-up opens

Found by the [site review](../2026-12-site-review.md) (Dec 22, 2026) on a local copy with
`SIGNUP_MODE=open`. These ship in the same PR as the switch.

- **The answer gives away who has an account.** Signing up a new email returns `"role": "user"`; an email that already
  has an account returns `"role": null`. The screen looks the same, but anyone reading the response can tell. Set
  `emailAndPassword.customSyntheticUser` in `API/src/infra/auth/auth.ts` so both answers have the same fields and
  values (Better Auth documents it for exactly this, when the `admin` plugin adds fields).
- **So can the time it takes.** A new sign-up waits for the email to be sent; an existing one sends none. Give Better
  Auth a background task handler (`advanced.backgroundTasks`), so the answer never waits for the mail server. Check that
  password reset gets the same.
- **Names become a way to send spam.** Any account can invite five strangers a day by email, and the sender's name is
  in the subject. A sign-up named "Free rifle at https://evil.example/win click now" is accepted today. Refuse names
  with a web address, line breaks or more than 60 characters, at sign-up and on the account page.
- **New accounts wait before emailing strangers.** Friend invites to an address without an account need a confirmed
  email and an account at least 24 hours old. Requests to people who already have accounts are unchanged.

### 6. Rules and docs

- `DESIGN.md` (rule 8) and `docs/design/screens/`:
  - Rule 8 becomes: "Accounts stay out of the hunter's way. Public pages never need sign-in and never load the
    sign-in code. The only sign-in entry is the header's Sign in button, shown while registration is open. Hiding a
    control is never the security: the API checks every permission."
  - The header section, Hunt marks ("No sign-in entry is added for this…"), the calendar's signed-out text and
    "Accounts and the admin area" ("invite-only today") describe open registration.
  - New screenshots `header-signed-out-phone.png` and `register-phone.png`.
- `README.md`: the sign-in section says registration is open by default. The first-admin steps stay. "Opening
  registration later" becomes "Closing registration" (`SIGNUP_MODE=invite`).
- `docs/architecture/api-auth-and-social.md` and `docs/architecture/web-features.md`: the default mode and the
  verify landing.
- `docs/plans/2026-12-help-page.md`: the account section no longer says accounts are by invitation; it points at the
  header's Sign in button.
- `docs/plans/2026-12-design-open-questions.md`: question 6 (a sign-in entry on invite-only sites) is answered by
  this plan and removed.

## Verification

- **API tests:**
  - the env default is `open`;
  - invite mode still refuses `/sign-up/email` (the existing test, now with an explicit `SIGNUP_MODE: 'invite'`);
  - the unverified-account sweep;
  - a second sign-up with the same email answers like a new one: same status, same fields, same values apart from the
    id and times, and neither waits for a slow mailer;
  - a name with a web address is refused, and a one-hour-old account can't invite a stranger.
- **Web tests** (`Web/test/app/auth-routes.test.tsx` and a new `AccountMenu` test):
  - the button shows in open and approval modes, and not in invite mode or with sign-in off;
  - it carries the return path;
  - Send it again and Start again on the register page;
  - `notice=verified` shows the toast and leaves the URL.
- **E2e:**
  - The staff e2e server (`Web/e2e/support/admin-env.ts`) moves to `SIGNUP_MODE: 'open'`.
  - The API's log mailer can also write each message to a file (`MAIL_OUTBOX_DIR`, set to the e2e temp dir; refused
    when `NODE_ENV=production`).
  - New `Web/e2e/register.spec.ts`, phone and desktop: press Sign in in the header, Create an account, read the link
    from the outbox, follow it, land signed in with the toast, and mark a hunt.
  - Specs that assume no header button are updated; the 390 px header fit test covers the signed-out header.
- **Root:** `npm run check`, `npm run test:e2e`.
- **By hand:** `npm start` with `BETTER_AUTH_SECRET` set and no `SIGNUP_MODE` in `API/.env`. Register a new account,
  copy the link from the API log, open it, and check the header on a 390 px phone in light and dark against the
  approved mockup.

## Not covered

- Sign-in prompts at the mark controls, the calendar's My hunts or the ⋮ menu (offered, not chosen).
- A CAPTCHA on sign-up. The hourly limit, email confirmation and the 7-day sweep are the guard for now; if sign-up
  spam shows in the audit log, it gets its own plan.

## Notes from the Dec 23 review

- Register the 7-day unverified-account sweep on the shared daily housekeeping runner (`housekeepingTasks`; Phase 0
  [server reliability](../2026-12-server-reliability-and-housekeeping.md)) rather than creating another timer.
- For `advanced.backgroundTasks`, log async mail errors loudly, drain pending mail on graceful shutdown, and poll
  `MAIL_OUTBOX_DIR` in `register.spec.ts` to avoid flakiness.
- Sanitize/truncate Google and Microsoft OAuth profile names (>60 chars or containing URLs) rather than failing sign-in,
  and verify identical status/headers/timing on both `/sign-up/email` and `/request-password-reset`.
