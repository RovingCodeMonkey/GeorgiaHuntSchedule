# Launch checklist

Everything here is true, or the site doesn't open to the public. The target is July 2027 ([build order](../plans/README.md#build-order-across-plans)).
Write who checked an item and when in the last column, as "Owner, Jul 3". An item that is checked by hand is checked on the **live** site.
How to do most of them is in the [runbook](runbook.md).

## Built and merged

| What                                                                                                            | Checked        |
| --------------------------------------------------------------------------------------------------------------- | -------------- |
| Exports off the request thread                                                                                  | Claude, Dec 22 |
| Phase 0 of the [build order](../plans/README.md#phase-0-immediate-efficiency-security-and-reliability-do-first) |                |
| Open registration, with what open sign-up opens                                                                 |                |
| About, privacy and terms pages, contact address, alarms for bouncing email                                      |                |
| [The front page between seasons](../history/2026-12-between-seasons/README.md)                                  | Claude, Dec 25 |
| Caching, hunt-seed drift and the security follow-ups                                                            |                |

## The words

| What                                                                                                                                                                                         | Checked       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| The owner has read and approved `/about`, `/privacy` and `/terms`                                                                                                                            | Owner, Dec 25 |
| The live site shows the three pages as approved, with the contact address, and any later change to their words was approved in its pull request                                              |               |
| The privacy page names everything the site now stores, shows to others or sends elsewhere (`API/src/domain/site-pages.ts`), trips, phone notifications and home safe from the phone included |               |

## Email

The contact address was moved here from before the merge (owner, Dec 25): the site must not go live before mail to it arrives. Set it up as the first
step of the [first deploy](runbook.md#first-deploy), because Amazon's confirmation goes to it.

| What                                                                                                                               | Checked |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------- |
| [The contact address](runbook.md#the-contact-address) works: a message from another address reaches the owner's inbox              |         |
| The variable `CONTACT_EMAIL` is set, and the About page shows the address                                                          |         |
| `infra/terraform/base` has been applied by hand since the alarms were added ([how](../../infra/terraform/README.md#later-changes)) |         |
| The link in Amazon's "Subscription Confirmation" email was opened, and the SNS console shows the subscription as confirmed         |         |
| A sign-up email reaches a Gmail and an Outlook inbox from the site's own domain, outside the SES sandbox                           |         |

## The server

| What                                                                                             | Checked |
| ------------------------------------------------------------------------------------------------ | ------- |
| [Back to an earlier moment](runbook.md#back-to-an-earlier-moment) has been done once, and `undo` |         |
| [A rebuild](runbook.md#rebuild-the-server) has been done once                                    |         |
| [Back to an earlier release](runbook.md#back-to-an-earlier-release) has been done once           |         |
| The [uptime check](runbook.md#uptime-check) alerts the owner                                     |         |
| The [load test](../plans/2026-12-load-test.md) has been run once                                 |         |

## The owner's account, and real phones

| What                                                                                                                                                          | Checked |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| The owner can sign in to the admin area with the authenticator app, and the backup codes are somewhere other than the phone. Nobody else can let them back in |         |
| The site has been used on a real iPhone and a real Android phone, on mobile data                                                                              |         |
