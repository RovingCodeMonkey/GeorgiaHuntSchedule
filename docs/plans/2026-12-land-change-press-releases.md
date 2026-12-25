# Plan: watch DNR's press releases for new and expanded land

<!-- plan
index: New and expanded land from DNR's press releases
status: Parked
next: Owner finds a DNR news source the check can read (none answers today; see "Sources checked")
mockups: no
build: later: Opus, medium
gemini: later: Orchestrator (Neon)
-->

Status: **Parked** (Dec 18, 2026: no DNR news source the check can read; see "Sources checked"). Was **Todo** from Dec 15, 2026. Split off the new and expanded land build (`feat/new-expanded-areas`;
[history](../history/2026-12-new-expanded-areas.md)) at the owner's request.

## Why

The booklet flags New and Expanded land once a year, and only from what it prints: a tract DNR buys in the spring
waits for next year's booklet, and a land whose acres the booklet doesn't print is never Expanded. DNR announces
most purchases in its news releases. Today staff add those by hand (admin **New and expanded** → Add a flag, with
DNR's link).

## Sources checked (Dec 18, 2026)

Each was fetched once with the check's own User-Agent (`ga-hunts-data-check/1.0`), as the probe would:

| Address                                                            | Answer | What it holds                                                  |
| ------------------------------------------------------------------ | ------ | -------------------------------------------------------------- |
| `https://gadnr.org/news`, `https://gadnr.org/press-releases`       | 200    | No news: only the GovDelivery email sign-up form               |
| `https://gadnr.org/rss.xml`, `https://georgiawildlife.com/rss.xml` | 200    | Empty feeds (a channel with no items)                          |
| `https://content.govdelivery.com/accounts/GADNR/bulletins.rss`     | 406    | GovDelivery's public bulletin archive is off for DNR's account |
| `https://georgiawildlife.com/news`, `…/press-releases`             | 403    | A web firewall refuses the check (the page itself exists)      |

So the announcements live where the check can't read them: in emails, and behind the Wildlife Resources site's
firewall. The probe must not pretend to be a browser to get past it. The owner's options, any of which unparks this
plan:

- ask DNR to let `ga-hunts-data-check/1.0` through (or for a feed of its news);
- subscribe a mailbox to DNR's GovDelivery news and have a later version read those emails;
- or keep adding the flags by hand (admin **New and expanded** → Add a flag), as today.

## What to build

- A probe on the daily check (`domain/data-checks.ts`, `services/data-sources/check.ts`, `SourceProbes.page`):
  DNR's news page or feed, conditionally, weekly, at `DNR_WEB_RPM`, as the CWD and bear checks do.
- Read only items whose title or first paragraph names a WMA, PFA, VPA or "acres" with a purchase or opening word;
  match the land name with `createAreaResolver` (staff aliases count).
- Leave a **note** (never a flag): "DNR news, Mar 3: 1,200 acres added to Rum Creek WMA ↗". Staff then add the flag
  with the link. A suggestion list on the admin page (land, kind, acres read, link, "Add as a flag") can come with it.
- Nothing is applied on its own: a press release is prose, and a wrong flag lifts a land in Recommended.

## Compatibility

No schema change is needed beyond the check's stored state (`source_checks.note`); flags keep `origin = staff`.

- If the optional per-item **"Add as a flag"** workflow needs structured queue state (individual item dismiss/applied flags), storing a single `source_checks.note` string (`API/src/infra/db/sqlite/schema.ts`) will not track per-item lifecycle cleanly without structured JSON or a dedicated table.
- `HttpSourceProbes` (`API/src/infra/data-checks/http-probes.ts`) only retries `408`/`429`/`5xx` and treats HTTP `403` (for example a WAF challenge on Georgia DNR pages) as an immediate `UpstreamError` with multi-day backoff, so confirm DNR's chosen news page or feed answers HTTP `200` to `ga-hunts-data-check/1.0` before finalizing the adapter.

## How to test

- Unit: the item reader on saved DNR news pages (fixtures), matched names, ignored items (fishing, events).
- `test/services/data-checks.test.ts`: an unchanged page leaves nothing; a new purchase item leaves one note. When
  unblocked, build with `Opus, medium` / `Orchestrator (Neon)`.
