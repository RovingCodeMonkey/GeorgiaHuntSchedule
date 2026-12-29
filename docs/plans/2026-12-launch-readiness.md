# Plan: what a public site needs before strangers use it

<!-- plan
index: Public launch readiness (privacy, terms, contact, email health)
status: In progress
next: Built (Dec 25). Re-approve Dec 26–27 `site-pages.ts` additions (Trips Stages 3–4, AI assistants), set up contact mail, apply `base`, and check trophy sort order
mockups: no
build: none
gemini: none
-->

Status: **In progress** (Dec 27, 2026): everything here is built, and what is left is [the owner's](#whats-left-for-the-owner). Found by the [site review](../history/2026-12-site-review.md). The owner decided the
site is free and for any Georgia hunter (Dec 22). Claims no migration.

## What's left, for the owner

- [ ] **Re-approve the Dec 26–27 additions in `API/src/domain/site-pages.ts`** (initial version approved Dec 25, 2026;
      Trips Stages 3–4 messages/photos/moderation/nearby asks and AI assistant text were added afterwards).
- [ ] **When going live, make the contact address work** ([the steps](../ops/runbook.md#the-contact-address)), before `infra/terraform/base` is applied.
      The owner moved this from before the merge to the first deploy (Dec 25): the site isn't live, and names no address until `CONTACT_EMAIL` is set.
- [ ] Then apply `infra/terraform/base` ([how](../../infra/terraform/README.md)) and open the link in Amazon's confirmation email, or no alarm arrives.
- [ ] [Check the trophy sort's order](#owners-task-check-the-trophy-sorts-order).

Then this plan moves to `docs/history/`. The [launch checklist](../ops/launch-checklist.md) holds the rest.

## How it was built, where that differs from the text below

- **The bounce alarm is at 2%, not 3%.** Amazon now asks for less than 2%, and names that number for an alarm.
- **Alarms go to the contact address** (`alarm_email` in `infra/terraform/base/variables.tf`), which is public already.
- **Without `CONTACT_EMAIL`** the pages name no address and "Report a problem" isn't there, so nobody writes to an address that bounces.
- **Staff entries that stay** are those about people who are or ever were staff. For everyone else a deletion by the person, by staff or by
  the seven-day sweep also clears names and typed reasons, not only the email.
- **Staff deleting an account** now passes its trips on, as deleting your own does. Before, the trips went with it.
- The line "Always confirm dates with the official Georgia DNR regulations." left the filters: the new one stands where the dates are.

## Why

The site was built for invited people. With [open registration](../history/2026-12-open-registration/README.md) it collects
email addresses, phone numbers, hunting plans and friendships from strangers. Today it has:

- no privacy page and no terms;
- no way to report a wrong date or reach anyone;
- one line, at the bottom of the filters, saying the booklet is the authority. On a phone it is inside a closed drawer,
  and nothing says the site isn't run by Georgia DNR;
- no way to know that sign-up emails are bouncing.

## What to build

1. **`/about`, `/privacy` and `/terms`**, lazy public pages linked from the ⋮ menu, the register page and the
   [help page](../history/2026-12-help-page.md).
   - **About:** who runs it, that it is **not a Georgia DNR site**, where each kind of data comes from and how old it is.
   - **Privacy:** what an account stores (marks, free days on the calendar's Availability, settings), what friends see
     (never free days), that a search sends the location rounded to about 0.6 miles
     and never stores it ([caching plan](../history/2026-12-caching.md), section 4), which outside servers a page contacts (map
     tiles, sign-in photos, the breached-password check), what the visit counter records and what it never does ([the facts](../architecture/web-features.md#visit-counts)), how to
     delete an account, and how long traces remain.
   - **Terms:** the official booklet decides; no promise that a date is right; what gets an account closed.
   - **Trips** are being built now (the owner asked Dec 22), and change both pages in their own PRs
     ([plan](../history/2026-12-trips/README.md)): what a trip stores, who sees it and for how long, and that the site isn't an
     emergency service. Whichever lands second writes that part. Stage 2 is built, so these pages say:
     - someone at home follows one person by a private link or as a friend: they see that person's own plans, check-ins, phone number, vehicle and tag, and
       once the person is 3 hours overdue, where the phone was. Whoever has the link can open it. It stops when the user turns it off, or a week after everyone is home;
     - a follower's name and email address, given by the user, are kept until then. Each email to them has a way to stop them all;
     - where a phone was at a check-in is saved only when the user leaves "Save where my phone is" ticked, shown to nobody, and shown to
       the others on the trip only while the user is 3 hours overdue. It is deleted an hour after everyone is home safe;
     - the phone number, vehicle and tag under "If you're overdue" are shown the same way, and the last ones are kept on the account to fill in the next trip;
     - the user's own phone or computer keeps a copy of their trips that are on or near (people, plans, check-ins) and any check-in that waits for a signal, with where the
       phone was. It goes when they sign out, or a week after the trip; a check-in that couldn't be sent, after up to 30 days. Anyone who can use the unlocked device can read it;
     - check-ins, vehicles and times are deleted 90 days after everyone is home safe. A trip where someone never says so keeps them;
     - an email about someone overdue holds their name, last place, vehicle, phone number and county, never coordinates or the tag, and can't
       be turned off while on a trip;
     - notifications, for who turns them on: the browser gives the site an address at its maker's service (Google, Apple, Mozilla or Microsoft), kept until that device
       is signed out or turned off. Each message passes through that service, encrypted, and shows names and places on a locked screen. Those about someone overdue
       can't be turned off by themselves;
     - terms: not an emergency service. A notice can be late or never come (no signal, spam folder, site down): call 911, don't wait for the site.
   - Claude drafts the text from what the code does. **The owner reads and approves it.** It isn't legal advice, and a
     lawyer's look is worth it if the site ever takes money.
2. **"Dates can be wrong" where people read dates.** One quiet line under the results and on the area page: "Not a
   Georgia DNR site. Check the official regulations before you hunt.", with a link to DNR's regulations page.
3. **"Report a problem"** on the area page and in a hunt's details: a mail link to a support address, with the area,
   hunt and year filled in. No form and no table until the volume asks for one.
4. **What deleting an account leaves behind.**
   - `user.delete` in `audit_log` keeps the email, and older rows keep it as `actor_label`. Replace both with "deleted
     user" for plain users when they delete themselves. Staff entries stay.
   - Sign-in events of plain users are kept forever. Delete them after 12 months, in the daily timer.
   - Litestream and the snapshots keep old copies for up to 120 days: 90, then 30 as a deleted version
     ([AWS deployment](2026-12-aws-deployment.md), section 3.3). The privacy page says so.
5. **Email health.**
   - SES suspends senders whose mail bounces or is reported as spam. Terraform `base` turns on SES's account
     suppression list, and alarms to the owner's email when the bounce rate passes 3% or complaints pass 0.05%.
   - `MAIL_FROM` is on the site's domain, with DKIM, SPF and a DMARC record (done: the records are in
     `infra/terraform/base/address.tf`).
6. **A launch check**, `docs/ops/launch-checklist.md`: the gate list in [the plans' build order](README.md), with who
   checked each item and when.

## Answered by the owner (Dec 22, 2026)

- **Contact address:** `huntgeorgia@rovingcodemonkey.io`, for now. The setting is `CONTACT_EMAIL`, so it can change without a
  release. **It doesn't exist yet**; the owner sets it up with the steps below.
- **No minimum age.** The sign-up form doesn't ask for an age, and the terms state none.
  - US law (COPPA) covers children under 13. It applies to sites aimed at them, or that know they hold a child's data.
    This site is for all ages and doesn't ask, so nothing extra is needed at sign-up
    ([FTC's COPPA questions](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions),
    A.12, H.1 and H.6). The rule was amended in April 2025, so read it again when writing the page.
  - If the owner learns that an account belongs to a child under 13, the account is deleted unless a parent agrees. The
    privacy page says so, and the runbook has the step.
  - Nothing on the site may be aimed at children. Listing youth hunts is information for families; a page or sign-up made
    for kids would change the answer.

## Owner's task: make the contact address work

**Not done yet**, and part of going live (owner, Dec 25). Until it is, mail to the address bounces, so `CONTACT_EMAIL` stays blank and the
pages name no address. It is on the [launch checklist](../ops/launch-checklist.md). `rovingcodemonkey.io`'s DNS is at Namecheap,
which forwards mail for free ([Namecheap's steps](https://www.namecheap.com/support/knowledgebase/article.aspx/308/2214/how-to-set-up-free-email-forwarding/)):

- [ ] First check whether `rovingcodemonkey.io` already receives mail anywhere. Free forwarding can't run beside another
      mail service, and turning it on replaces that service's settings. If it does, add the address there instead.
- [ ] Domain List → Manage → **Advanced DNS** → Mail Settings → **Email Forwarding** → Save.
- [ ] **Domain** tab → Redirect Email → **Add Forwarder**: alias `huntgeorgia`, forward to your own inbox.
- [ ] Leave the SPF record Namecheap adds; forwarding needs it.
- [ ] After about an hour, send a test from a _different_ address than the one it forwards to, and see it arrive.

Forwarding only receives. A reply goes out from your own address and shows it. If that matters, use a real mailbox
instead, such as Namecheap's paid Private Email.

## Owner's task: check the trophy sort's order

Left from the [trophy sorts](../history/2026-12-trophy-sort/README.md) (section 9). Run
`npm run recommend -w @ga-hunts/api -- --sort=trophy --lat=… --lon=…` for a few towns and look at the top 20. The two
numbers to adjust are the 40″ step (`trophy.stepInches`) and the half weight for estimates (`antlerFactor`).

## Answered by the owner (Dec 25, 2026)

- **The About page doesn't name the owner.** It says "run by a Georgia hunter", and the owner approved the page with those words.

## Tests

- The three pages render, have titles and one `<h1>`, and are linked from the menu and the register page.
- The mail link names the right area, hunt and year, and holds no user data.
- Deleting an account leaves no audit row with that email. A staff member's rows are unchanged.
- The timer removes a 13-month-old plain user's sign-in event and keeps a staff one.
- **Docs:** `docs/design/screens/` (the three pages, the line under results), README (support address), the runbook.

## Notes from the Dec 23 review

- Wire `CONTACT_EMAIL` at runtime (never a `VITE_` build var) and add it to `deploy/compose.yaml`, `deploy/.env.example`,
  and `release.yml`.
- Scrub `audit_log` on **admin deletions** (required for COPPA under-13 requests) and the 7-day unverified sweep — not
  only user self-deletion — and audit `audit_log.details` JSON for residual emails/names.
- Register the 12-month sign-in event pruning on the shared daily housekeeping runner (`housekeepingTasks`; Phase 0
  [server reliability](../history/2026-12-server-reliability-and-housekeeping.md)).
- Include `/about`, `/privacy`, and `/terms` in `analytics-and-seo` Part 2's public route list, and note manual
  Terraform `base` apply + SNS subscription confirmation in `launch-checklist.md`.
