# Plan: what a public site needs before strangers use it

<!-- plan
index: Public launch readiness (privacy, terms, contact, email health)
status: Todo
next: Owner answers the questions in it, then build as `feat/launch-readiness`; must merge before the July launch
mockups: no
-->

Status: **Todo** (Dec 22, 2026). Found by the [site review](../history/2026-12-site-review.md). The owner decided the
site is free and for any Georgia hunter (Dec 22). Claims no migration.

## Why

The site was built for invited people. With [open registration](2026-12-open-registration/README.md) it collects
email addresses, phone numbers, hunting plans and friendships from strangers. Today it has:

- no privacy page and no terms;
- no way to report a wrong date or reach anyone;
- one line, at the bottom of the filters, saying the booklet is the authority. On a phone it is inside a closed drawer,
  and nothing says the site isn't run by Georgia DNR;
- no way to know that sign-up emails are bouncing.

## What to build

1. **`/about`, `/privacy` and `/terms`**, lazy public pages linked from the ⋮ menu, the register page and the
   [help page](2026-12-help-page.md).
   - **About:** who runs it, that it is **not a Georgia DNR site**, where each kind of data comes from and how old it is.
   - **Privacy:** what an account stores, what friends see, that a location stays in the browser unless shared, which
     outside servers a page contacts (map tiles, sign-in photos, the breached-password check), what the
     visit counter records and what it never does, how to delete an account, and how long traces remain.
   - **Terms:** the official booklet decides; no promise that a date is right; what gets an account closed.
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
   - Litestream and the snapshots keep old copies for up to 90 days
     ([AWS deployment](2026-12-aws-deployment.md), section 3.3). The privacy page says so.
5. **Email health.**
   - SES suspends senders whose mail bounces or is reported as spam. Terraform `base` turns on SES's account
     suppression list, and alarms to the owner's email when the bounce rate passes 3% or complaints pass 0.05%.
   - `MAIL_FROM` is on the site's domain, with DKIM (already planned), SPF and a DMARC record.
6. **A launch check**, `docs/ops/launch-checklist.md`: the gate list in [the plans' build order](README.md), with who
   checked each item and when.

## Questions for the owner

1. **Which address should reports go to?** It will be public. An address on the site's domain that forwards to you is
   better than a personal one.
2. **May the About page name you?** The default is "run by a Georgia hunter", with no name.
3. **Is there a lowest age for an account?** The default is 13, stated in the terms. Below that, US law (COPPA) adds
   duties to parents. Youth hunts are on the site, so the question will come up.

## Tests

- The three pages render, have titles and one `<h1>`, and are linked from the menu and the register page.
- The mail link names the right area, hunt and year, and holds no user data.
- Deleting an account leaves no audit row with that email. A staff member's rows are unchanged.
- The timer removes a 13-month-old plain user's sign-in event and keeps a staff one.
- **Docs:** DESIGN.md (the three pages, the line under results), README (support address), the runbook.
