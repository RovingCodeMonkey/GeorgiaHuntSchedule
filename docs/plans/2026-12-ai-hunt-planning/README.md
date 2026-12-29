# Plan: Plan hunts with an AI assistant

<!-- plan
index: Plan hunts with an AI assistant
status: In progress
next: All four PRs merged (#224, #226, #242; polish #261); run the live tunnel test (docs/architecture/local-development.md) in Claude and ChatGPT before turning ASSISTANTS=on in production or enabling write hosts
mockups: yes
build: later: Opus, high
gemini: later: Neon, extra
-->

Status: **In progress** (Dec 27, 2026): PRs 1–4 merged (#224, #226, #242, plus docs/copy polish #261) and tested locally. Before turning on
`ASSISTANTS=on` in production or announcing, run the manual live-tunnel verification in Claude and ChatGPT
([Testing AI assistants through a tunnel](../../architecture/local-development.md#testing-ai-assistants-through-a-tunnel))
to verify `/mcp` linking, free-dates planning, the plan card rendering, and that `add_hunts`/`change_hunts`/`undo_change`
stay hidden from the AI.

Updated later that day, as the owner asked, to plan around the free and booked days on the Calendar's
[Availability tab](../../history/2026-12-calendar-availability/README.md). Screens 4 and 6 changed for that, and 7 and 8 are new;
the owner approved those too.

## Why

The owner wants a hunter to be able to ask an AI for a hunt plan, approve it, and have it on their calendar. Their
example, which this plan is designed against:

> Using the search tools and data on this site, build me a hunt plan that both allows me to hunt peak rut for as long as
> possible and get to as many bonus hunts as possible. I will be mostly hunting weekends.

The 2026 data can answer it. Of 645 public-land deer hunts, 120 are Bonus, and 100 of those are open to every hunter:
50 without a quota and 50 with one. On seven weekends in a row, October 24 to December 5, at least one no-quota Bonus
hunt is open in its area's peak rut:

| Weekend   | No-quota Bonus hunts in peak rut                            |
| --------- | ----------------------------------------------------------- |
| Oct 24    | Ohoopee Dunes North                                         |
| Oct 31    | Beaverdam, Yuchi                                            |
| Nov 7–8   | Paulding Forest, River Bend (Nov 7 only)                    |
| Nov 14    | Big Lazer Creek, Cedar Creek, John's Mountain               |
| Nov 21    | Dawson Forest                                               |
| Nov 28–29 | Rich Mountain, Coopers Creek and Lake Russell (Nov 28 only) |
| Dec 5     | Blue Ridge, Warwoman                                        |

The second example comes from the Availability tab. The hunter has marked December 24 to January 3 free, is already Going
to Lake Seminole on December 26 to 28, and asks:

> Plan deer hunts with a rifle for my free dates. Rut first.

The 2026 data answers this too: Mayhaw on December 24–25, then more days at Lake Seminole from December 29 to January 3,
all eight in estimated peak rut.

An assistant can't get there today. The search returns about 830 bytes a hunt, so reading every deer hunt is over
500 KB, and working out weekends inside two-week rut windows county by county is where a language model makes mistakes.

## Owner's decisions (Dec 22, 2026)

- **Where the hunter talks to the AI:** their own assistant (Claude, ChatGPT and others) first. A chat built into the
  site may come later; it isn't planned here.
- **How a plan is approved:** a review page on the site **or** a linked account. The hunter chooses, and both are ready
  when the feature is announced.
- **Approving with a linked account:** an Approve button on the site's own plan card inside the chat, not a typed "yes".
  Where an assistant can't show the card, the hunter gets the review page link.
- **Which calendar:** the site's own My hunts. No Google or Outlook sync; the `.ics` export already covers phones.
- **Quota hunts:** a separate "Worth applying for" list, saved as Interested, with the deadline. They never fill a
  weekend in the plan.
- **Free dates:** plans make use of the days the hunter marked on the Availability tab, and of the days already booked.

Defaults the owner was told about and hasn't changed:

- Anyone can get a plan without an account. Saving needs one.
- An assistant may use a home location the hunter gives it. The site doesn't store it, log it or put it in a link.
- The site does the date arithmetic, and the assistant explains the result.
- When peak rut and Bonus conflict, the assistant asks; without an answer, peak rut wins.
- Every animal can be planned. The rut part is deer only.

## Approved designs

Open them in a browser: the controls work and need no network. The hunts are real 2026 data; the hunter is made up.

| Screen                           | Mockup                                                 |
| -------------------------------- | ------------------------------------------------------ |
| 1. The conversation              | [Chat.html](mockups/Chat.html)                         |
| 2. Review page, phone            | [ReviewPhone.html](mockups/ReviewPhone.html)           |
| 3. Review page, desktop          | [ReviewDesktop.html](mockups/ReviewDesktop.html)       |
| 4. Choosing how plans are saved  | [LinkChoice.html](mockups/LinkChoice.html)             |
| 5. Approving in the chat         | [LinkedChat.html](mockups/LinkedChat.html)             |
| 6. Linked assistants, on Account | [LinkedAssistants.html](mockups/LinkedAssistants.html) |
| 7. Planning free dates, linked   | [LinkedFreeDates.html](mockups/LinkedFreeDates.html)   |
| 8. Review page with free dates   | [ReviewFreeDays.html](mockups/ReviewFreeDays.html)     |

The mockups leave out the site's full header. The assistants' wording is an example: the site can't control it.

The owner approved all eight. For the free dates, 4 and 6 name them in their lists of what an assistant can see, and 7 and
8 were added; those four are also on the owner's private
[design canvas](https://claude.ai/artifact/ErkurAjzsjEdf5GEowER3J) for the Availability tab.

## How it fits together

```text
Hunter ── asks ──▶ Assistant ── tools ──▶ /mcp (this API) ──▶ planner + search (same services as the site)
                       │
                       ├─ not linked: gives a /plan link ──▶ Review page ── normal sign-in ──▶ My hunts
                       └─ linked: plan card in the chat ── hunter presses Approve ──────────▶ My hunts
```

Assistants connect through the Model Context Protocol (MCP), the standard Claude and ChatGPT both use for outside tools.
It is one more door into the existing services, not a second API: tools call `services/`, never SQL.

### Which days a plan uses

One rule everywhere. The first that applies wins:

1. **Days named in the chat:** "weekends in November", "December 24 to January 3".
2. **Free dates**, when the assistant is linked and the hunter has marked some, from today on.
3. **Saturdays and Sundays.**

- For a linked hunter, days booked by a Going hunt are left out in all three cases, and the result names the hunts that
  hold them.
- The result always says which days it used. A hunter who forgot to mark a weekend then sees why it is missing.
- An assistant that isn't linked can't see free dates. The [guide](../2026-12-assistant-guide/README.md) writes them into
  the prompt instead, and the review page checks the plan against them after sign-in (screen 8).

## PR 1: `feat/season-planner` (no migration)

**Built** (Dec 24, 2026). How it works now is in
[Season planner](../../architecture/api-domain-features.md#season-planner). What the build settled or changed:

- **`days` is a list of sets,** each with dates, weekdays, or both: both together mean the weekdays inside the dates
  ("weekends in November"). The sets add up. Weekdays without dates stop when the last hunt closes.
- **Days before today are left out,** and the answer lists them.
- **`max_trip_days` also holds for joined stays,** so one place never fills a month. Such days stay open with the reason
  `stay_limit`, which an assistant can offer to lift. Booked days beside a stay don't count towards it.
- **A joined trip can hold two hunts** (archery, then firearms at the same place), so a trip has a list of `hunts`.
- **Longer trips are days in a row.** A hunt open Wednesdays and Saturdays takes one of them in a long run, and the days
  between are planned again. After the tie-breaks below, more days at a hunt beats fewer, before the id.
- **Priorities the hunter leaves out** follow in the default order. One put before rut or Bonus is compared before them.
- **Deadlines:** DNR's page (read again Dec 24) also gives alligator June 1 to July 15, dog-deer September 1 to 30, dog-bear
  August 1 to 15, and September 1 as the first day for quail and rabbit. Other bear and small game quota hunts have none
  there, so they say to check with DNR.
- **Free and booked days** are an argument of `buildSeasonPlan` for PR 4. The public routes never take them.
- **For PR 2:** `/api/plans/resolve` gives the hunts as they are now, and not yet the alternatives its page needs.

### The planner

`API/src/domain/season-plan.ts` (pure) and `API/src/services/season-plan.ts`.

- **Input:**
  - `season`, `animals` (Deer by default), optional `weapons`;
  - `days`: weekdays (Saturday and Sunday by default), sets of dates, or both, and dates to avoid. The service turns
    them into runs of neighbouring days first (`subtractDays` in `mark-days.ts`, which the Availability tab adds), so
    weekends, free dates and dates typed in a chat are planned the same way;
  - `max_trip_days`: the longest stay at one place, 7 by default;
  - `priorities`: an ordered list of `peak_rut`, `bonus`, `success`, `distance` (that order by default);
  - optional `near` with `max_miles`, `max_trips`, and `include_specialty` (youth, veteran and so on; off by default,
    because those hunts aren't open to everyone).
- **Trips:** a run of up to three days is one trip at one place, so Saturday and Sunday are one trip. In a longer run the
  best hunt takes the days it is open, up to `max_trip_days` (the stretch with the most peak rut, else the earliest), and
  what is left is planned again. Two trips in a row at the same place become one. A single day left over stays open; it
  isn't worth moving for.
- **Choice:** for each trip, every dated hunt open on one of its days is a candidate, with the days it covers. A hunt
  limited to certain weekdays ("Days: Wed, Sat") covers only those. Compare candidates by the priorities in order, rut and
  Bonus as yes or no: is any of its days in peak rut, is it a Bonus hunt. Hunts level on both are split by, in turn:
  - one that is neither in the plan nor already booked beats one that is;
  - more days in peak rut;
  - the other priorities, average success and miles, in the hunter's order;
  - the hunt id, so the same request always gives the same plan.
- **Why yes or no:** an earlier version of this plan counted peak days before looking at Bonus. An ordinary hunt open both
  days of a weekend then beats a Bonus hunt open only on Saturday. Tried on the 2026 data, that finds a Bonus hunt on two
  of the seven weekends above; the order here finds all seven, and both examples come out as written.
- **Limits:** with `max_trips`, keep the best trips by the same comparison, not the earliest.
- **Output:** each trip with its days, hunt, tags, rut stage per day, success, miles, up to three alternatives and a
  short reason; totals; which days were used (named, free dates or weekends) and which were left out as booked, with
  their hunts; the days with nothing, and why ("no deer hunt open within 60 miles"); and the quota list for the same days.
- **Rut:** `rutStages` from `domain/rut.ts`. An area across counties with different weeks counts when any part is at
  peak, and the result names the counties. The text always says "estimated" and carries the source (design rule 10).
- **Success** is described as deer per hunter who checked in, never as odds (design rule 9).

### Quota deadlines

The site stores none today, so the "Worth applying for" list needs them.

- Add `quotaDeadlines` to `config/profiles/georgia.ts`: for each animal, the opening day and last day as month and day,
  with the [DNR page](https://georgiawildlife.com/hunting/quota) as source. That page (read Dec 21, 2026) gives deer
  June 1 to September 1, feral hog, waterfowl, quail and rabbit to October 15, dove to August 15 and turkey to
  February 15.
- Turkey's deadline falls in the season's second calendar year; compute it as `rutPeak` does.
- After a deadline the list says "Applications closed September 1" and shows nothing to apply for.
- README's yearly booklet steps gain a line: check these dates.

### Routes

- `POST /api/plans/build`: the planner, for the tools and for tests. A POST, so a location stays out of URLs.
- `POST /api/plans/resolve`: takes plan items and returns the current hunts for the review page.

## PR 2: `feat/plan-review` (no migration)

Build with: Opus, medium (Antigravity: Orchestrator (Neon)).

### The link

`/plan?p=<code>`. The code holds the season and, for each hunt, its id, first date, days and mark. Nothing is stored on
the server, so drafting a plan writes nothing, and a plan can be shared or bookmarked like any search (design rule 4).

- `API/src/domain/plan-link.ts`, exported as `@ga-hunts/api/plan-link`, encodes and decodes on both sides. It has a
  version prefix, at most 60 hunts, and a length limit. It never holds a location, name or priority.
- The code also names the state (`ga`), and `/plan` stays outside any state's address. The owner may add other states or
  trips and move pages under something like `/hunt/georgia` (see the analytics and SEO plan), and saved links must
  survive that. An unknown state is an unreadable link, never a guess.
- One plain string, because the router reads other URL values as JSON.
- **Hunt ids are stable only within one database.** The first date is a check: when a hunt is gone, or its dates no
  longer hold the days, the page says "This hunt has changed since the plan was made" and leaves it out. It never shows
  a different hunt in silence.

### The page

`Web/src/pages/PlanPage.tsx`, lazy, following mockups 2 and 3.

- Everything about a hunt comes from `/api/plans/resolve`, never from the link or the assistant.
- For each hunt: Going or Interested, leave out and put back, swap for an alternative, and a link to its area page. The
  notices (`NoticeBadges`, `CorpsLine`, `LandChangeBadge`) stay visible.
- Alternatives are worked out by the page's request, so the link stays short.
- **Existing plans are safe:** a hunt already marked shows its current mark and days, and is left alone unless the
  hunter turns on "Replace". Overlaps with other Going hunts use today's warning.
- **More days at a hunt they are Going to** are added to the days they have ("6 more days"). That needs no Replace, and
  nothing already booked is taken away.
- **Free dates (screen 8):** signed in with free dates marked for that hunt year, a hunt on any other day says "Not one of
  your free days". It is a note, not a block. The browser compares the plan with the account's own free dates; the link
  and the assistant never get them.
- **Availability follows by itself.** Hunts saved as Going count as booked there, so the days still free are the ones left
  to plan.
- **Signed out:** the button reads "Sign in to save 10 hunts" and goes to `/login` with the plan as `redirect`. The page
  itself never loads the sign-in code (design rule 8). Nothing saves by itself after sign-in; the hunter presses Save.
- **Make a trip** (signed in, after Save): opens New trip with those hunts ticked ([Trips](../../design/screens/trips.md)).
  New trip's `?hunt=` takes one hunt today, so it needs to take several.
- **Saving:** new `PUT /api/me/marks` takes up to 60 marks and writes all or none, in one transaction, with the same
  checks as a single mark. The response has what was there before, for Undo.
- Errors, offline and an unreadable link each have their own state, with a way to the search.

## PR 3: `feat/assistant-connection` (no migration)

Build with: Opus, high (Antigravity: Neon, extra).

### The endpoint

`/mcp`, mounted in `app.ts` beside `/api`, off unless `ASSISTANTS=on`. Uses `@modelcontextprotocol/server` version 2.

- **Protocol versions:** keep the SDK's default, which serves both the 2026-07-28 protocol and older clients, each
  request on its own. Better Auth's example sets `legacy: 'reject'`; don't copy that, because OpenAI's guide still
  points at the 2025-11-25 version.
- **It sits outside `/api/*`,** so none of the app's limits apply by themselves. Add the 64 KB body limit, the 30 second
  timeout, `Cache-Control: no-store`, and a check of the `Origin` header when there is one.
- **Its own rate limits.** An assistant's servers share a few addresses, so the per-visitor limit would block
  everyone at once. Signed-out calls get a higher limit per address plus a cap on calls running at the same time; linked
  calls are limited per user. `byAddress` already counts IPv6
  by network ([security follow-ups](../../history/2026-12-security-hygiene.md)).
- **Logs** hold the tool name, time and outcome, never the arguments, because they can hold a location.

### Tools

| Tool              | Needs linking  | What it does                                                                                            |
| ----------------- | -------------- | ------------------------------------------------------------------------------------------------------- |
| `list_options`    | No             | Seasons, animals, weapons, tags and quota deadlines                                                     |
| `search_hunts`    | No             | The site's search, 25 short rows a page, with a link to the same search                                 |
| `get_area`        | No             | One area: hunts, rut, notices, harvest history, directions                                              |
| `plan_season`     | No             | The planner, with a review link; once linked, for the free dates                                        |
| `make_plan_link`  | No             | A review link for a plan the hunter changed in the chat                                                 |
| `get_my_calendar` | Yes            | The hunter's Going and Interested hunts with their days, their free dates, and the free days not booked |
| `show_plan_card`  | Yes            | Shows the plan card with its Approve button; saves nothing                                              |
| `add_hunts`       | Yes, card only | Adds hunts; reports any already marked and leaves them alone                                            |
| `change_hunts`    | Yes, card only | Changes the days or mark of hunts already in My hunts                                                   |

The last four come with PR 4. The two "card only" tools are for the card's button and are hidden from the AI.

- Tool names don't mention Georgia. `list_options` says which states exist (only Georgia today), and the other tools take
  an optional `state` that defaults to it. Links in results come from one helper, so a change of address is one edit.
- Every tool has a title and says whether it only reads or can change data, which Claude's directory requires.
  `add_hunts` and `change_hunts` are separate, so an assistant that asks before changes can treat them differently.
- Results are small typed data plus a short text, with the booklet page, the rut source, and "Confirm dates in the
  official regulations".
- **A wrong id can't slip through:** `make_plan_link`, `show_plan_card`, `add_hunts` and `change_hunts` take each hunt's name beside its
  id and refuse a pair that doesn't match. The names also make the assistant's own approval prompt readable.
- Tool descriptions tell the assistant to ask about days, distance, weapons and quota hunts, and which matters more when
  priorities conflict; to use `plan_season` rather than count dates itself; and to show the plan before saving.
- **About days, once linked:** leave `days` out and use what comes back. Ask only when the result says no free dates are
  marked. With more than a few days in a row, ask whether the hunter wants to stay at one place or move.

## PR 4: `feat/assistant-linking` (needs a migration)

Build with: Opus, high (Antigravity: Neon, extra).

### Sign-in

The hunter signs in on the site as usual, and the assistant gets its own limited pass. It never sees a password.

- Better Auth's `@better-auth/mcp` with `@better-auth/cimd` and the JWT plugin. They need Better Auth 1.7.31 or later
  (1.7.29 is installed), so update that first in its own commit.
- **Two permissions:** `hunts:read`, which covers marked hunts and free dates, and `hunts:write`. Nothing else is offered.
- **Public tools stay public.** `requireMcpAuth` guards the whole endpoint, so don't wrap `/mcp` in it. Read the request
  first: a call to one of the linked tools without a valid pass gets a `401` with `WWW-Authenticate` before the
  MCP library runs. Claude then shows its Connect card and repeats the call. A normal tool error would not start sign-in.
- **A pass that no longer works gets the `401` on every tool,** the public ones too. Otherwise `plan_season` would quietly
  plan weekends for a hunter whose free dates it should have used. The
  [MCP rules](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) require this, and
  [Claude sends its pass with every call](https://claude.com/docs/connectors/building/lazy-authentication.md).
- **Discovery pages** (`/.well-known/oauth-protected-resource`, the same with `/mcp`, and
  `/.well-known/oauth-authorization-server`) must be served at the site root, before `mountWeb`, or the Web app's
  fallback answers with HTML. Better Auth is only mounted at `/api/auth/*` today.
- **Assistants identify themselves** by the web address of a published document (CIMD). Leave open registration of
  clients (DCR) off; turn it on only if an assistant we want can't do without it, because it lets anyone create rows.

### Choosing, on `/link-assistant`

Mockup 4. It opens when a linked tool is first used.

- It names the assistant by the **host** of its address (for example `claude.ai`), because the name in its document is
  only a claim. An app on the hunter's own computer gets an extra warning.
- **"I review each plan on this site"** ends the linking and gives nothing away. The assistant is told that linking was
  declined, and its tools say to use a review link.
- **"I approve plans in the chat"** lists what it can and can't do, then links.
- Neither is chosen in advance. (The mockup shows the second one picked, to show its list.)
- The page can't be shown inside another site's frame.

### Planning around free dates

Mockup 7. Needs the Availability tab, which is ahead of this plan in the build order.

- **`plan_season` without `days`** uses the hunter's free dates, less booked days, by the rule in "Which days a plan uses".
  With none marked it plans weekends and says so.
- **`get_my_calendar`** gives free dates from today on, and the whole hunt year's marks, so an assistant can also answer
  "what am I doing in December?".
- **Asked for "my free dates" before linking,** the assistant calls `get_my_calendar`, which starts the linking; the tool's
  description says so. A hunter who would rather not link names the dates in the chat.
- **The plan card shows the booked hunts between the new ones,** without a tick box, so the days read as one trip. More days
  at a booked hunt say so ("6 more days") and go through `change_hunts`, which adds them to the days already there.
- **An assistant can read free dates but never change them.** Days named in a chat are for that plan only; the hunter marks
  free dates on the site.

### Limits on a linked assistant

- Passes last 15 minutes and are renewed for up to 30 days without use. Each linked call also checks the database that
  the link still exists and the account isn't disabled, so **Unlink** works at once.
- A pass works only at `/mcp`. `requireSession` and `requireStaff` never accept one, so an admin who links an assistant
  gives it nothing beyond their own hunts.
- It can't remove hunts, read email, phone, friends or Ignored hunts, change free dates, invite anyone, or change settings.

### Linked assistants, on Account

Mockup 6: each assistant with when it was linked and last used, **Unlink**, and the last change with **Undo**.

- New table `assistant_changes`: user, client, time, and the marks before and after. Kept 90 days, deleted with the user.
- **Undo** puts back only marks that are still as the assistant left them, and says which it skipped.
- Personal data, so not in the audit log. Linking and unlinking are account events, so they are.
- The migration adds Better Auth's OAuth and key tables and `assistant_changes`. Expired rows are cleared by the daily
  timer from the [security follow-ups](../../history/2026-12-security-hygiene.md).

### The plan card and its Approve button

Mockup 5. The card is an [MCP App](https://claude.com/docs/connectors/building/mcp-apps/getting-started.md): a small page
from this site that the assistant shows inside the conversation.

- **Test this first,** before the rest of the PR, with a throwaway card in Claude (web, desktop and phone) and ChatGPT:
  does the card show, does its button reach a card-only tool, and is that tool really kept from the AI? If Claude fails
  the test, stop and ask the owner again.
- The card loads its hunts from the server, so it shows the site's dates whatever the AI wrote around it. The hunter can
  untick hunts, approve, undo, or open the plan on the site instead.
- **The site still relies on the assistant** to keep the card-only tools from its AI.
  [At least one app was reported not to](https://forum.cursor.com/t/mcp-apps-tools-with-meta-ui-visibility-app-still-exposed-to-the-agent/177395).
  So:
  - only assistants that passed the test are on a list in the code, matched by the host they identify with; any other
    one can link only to read My hunts and free dates, and gets review links for saving;
  - each card carries a one-time code for exactly the hunts it shows, valid for 15 minutes. It goes to the card and not
    into the AI's text, where the assistant supports that, and saving without it is refused;
  - permissions stay narrow, and every change can be undone.
- The card is plain HTML and a little script, built apart from the Web app, with nothing loaded from other sites.

## Which assistants can use it

Read on Dec 22, 2026; check again before announcing.

| Assistant               | Plan with a review link                       | Approve in the chat              |
| ----------------------- | --------------------------------------------- | -------------------------------- |
| Claude, every plan      | Yes (Free allows one added connection)        | Yes, if the card passes the test |
| ChatGPT Business and up | Yes, once an admin adds it                    | Yes, if the card passes the test |
| ChatGPT Pro             | Yes, on the web                               | No, reading only                 |
| Other ChatGPT plans     | Probably only once published in its directory | Unknown until then               |

Sources: [Claude](https://claude.com/docs/connectors/custom/remote-mcp.md),
[Claude sign-in](https://claude.com/docs/connectors/building/lazy-authentication.md),
[ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt),
[OpenAI sign-in](https://developers.openai.com/plugins/build/auth),
[Better Auth](https://better-auth.com/docs/plugins/mcp),
[MCP library](https://ts.sdk.modelcontextprotocol.io/v2/serving/legacy-clients.md).

## What must exist first

- **To build and try:** nothing. A temporary tunnel lets a real assistant reach a developer's machine.
- **For free dates:** the [Availability tab](../../history/2026-12-calendar-availability/README.md). PR 2's note and PR 4 need it. PR 1
  needs only its `subtractDays`, and adds it if this plan is built first.
- **For PR 4's clean-up:** a task in `housekeepingTasks` (`API/src/services/housekeeping.ts`), which is built.
- **To announce:** the [AWS deployment](../2026-12-aws-deployment.md), because assistants connect from their own servers
  to a public HTTPS address; and [open registration](../../history/2026-12-open-registration/README.md), or new hunters can plan
  but not save.
- **A settled address:** hunters add the site's address to their assistant by hand, and a linked account is tied to it. If
  the domain changes later, everyone must add and link again, so keep the old domain serving `/mcp` and `/plan` for a
  season. The address comes from `APP_URL`, never from the code.
- **To list it in the directories (optional):** the owner expects mostly friends at first, and they can add the connection
  by its address where their assistant allows it. A listing needs a privacy page and a support
  contact (both from [launch readiness](../2026-12-launch-readiness.md)), a public how-to page, an icon and a test account. Claude's directory also needs a paid Claude plan to submit. The [help page](../../history/2026-12-help-page.md) can hold
  the how-to.

The owner plans to launch the site by about July 2027. Announce this soon after, so hunters can use the "Worth applying
for" list before deer quota applications close on September 1.

## Rules and docs to change

- **`DESIGN.md` and `docs/design/screens/`:** the review page, the linking page and Linked assistants. Rule 1 gains: "A hunter may give an assistant
  their location; it reaches the site only in the request body, and is never stored, logged or put in a link." The line
  that says only the hunter sees their free dates gains "and an assistant they link". Rule 8's text follows open
  registration.
- **`docs/architecture/`:** the planner and plan link in `api-domain-features.md`; `/mcp`, linking and the limits in
  `api-auth-and-social.md`; the page in `web-features.md`.
- **`API/AGENTS.md` and README:** `ASSISTANTS`, how to try it through a tunnel, and the yearly deadline check.
- **Privacy page** ([launch readiness](../2026-12-launch-readiness.md)): what a linked assistant can read, free dates
  included.

## Verification

- **Planner:** on the committed 2026 seed, the owner's example gives the seven weekends above, and the free-dates example
  gives Mayhaw and Lake Seminole. A test compares the choice with trying every combination on small made-up seasons of
  weekends. Cases: Sunday-only days, dates to avoid, `max_trips`, an area with two peak weeks, undated hunts, a deadline
  that has passed, and turkey's deadline in the next year.
- **Longer runs:** across the new year, longer than `max_trip_days`, a hunt that closes partway, a single day left over, a
  hunt open on certain weekdays only, and the same place winning twice in a row.
- **Plan link:** round trip, an old version, a cut-off code, too many hunts, a hunt whose dates moved, and an id that now
  belongs to another hunt.
- **Bulk save:** one bad mark saves nothing; existing marks stay unless Replace is on; more days at a Going hunt join the
  days it has, and Undo takes off only those; another user's marks are untouched.
- **Free dates on the review page:** the note shows only on days that aren't free, not when none are marked and not signed
  out; the link and its requests never hold free dates.
- **`/mcp`:** both protocol versions; each tool against the same search in the API; a mismatched name and id refused;
  no arguments in the logs; limits and the off switch.
- **Plan card:** a save without the one-time code, with a used or expired one, with other hunts than the card showed, and
  from an assistant not on the list is refused; the card works by keyboard and in dark mode.
- **Linking:** the `401` and its header; a pass refused at `/api/me/*` and `/api/admin/*`, an admin's included; a missing
  permission; an unlinked or disabled account refused at once; Undo after the hunter changed one of the hunts.
- **Free dates once linked:** no `days` uses free dates less booked days; named days win; none marked plans weekends and
  says so; a pass that has run out gets a `401` from `plan_season`, not a plan for weekends; no tool can change free
  dates; another user's never show; the logs hold none.
- **E2e, phone and desktop:** open a plan link signed out, sign in, change a hunt, save, find it in My hunts, undo.
- **By hand:** the owner's exact words in Claude and in one ChatGPT plan, through a tunnel, both ways of approving. Then
  mark free dates on the site and ask for "deer hunts for my free dates".
- Root `npm run check` and `npm run test:e2e` for every PR.

## Not in this plan

- A chat on the site. The planner and tools are written so one could reuse them; it would need its own plan for cost,
  limits and abuse.
- Google or Outlook sync.
- Marking free dates from the chat, or a button on the Availability tab that builds a plan without an assistant. PR 1 would
  make the second small, but it needs its own design.
- Turning a saved plan into a trip with friends, pins and check-ins. [Trips](../../history/2026-12-trips/README.md) come after the
  launch and add that button to the page. No assistant ever sees a trip.
- Applying for quota hunts for the hunter. DNR's site does that.

## Notes from the Dec 23 review

- **Build tiers:** PR 1 `Opus, medium` / `Orchestrator (Neon)`; PR 2 `Opus, medium` / `Orchestrator (Neon)`; PR 3 & PR 4
  `Opus, high` / `Neon, extra`.
- **PR 4 (`feat/assistant-linking`):** Verify `@better-auth/cimd` blocks SSRF (HTTPS-only, post-DNS private/link-local
  IP blocks including `169.254.169.254` and `172.30.0.0/24`, timeouts, size caps); give the MCP App plan card route a
  frame-compatible CSP (don't apply `frame-ancestors 'none'`); bind the 15-min approval token to `(userId, clientId,
payloadHash)` and consume atomically; classify new OAuth/JWKS/`assistant_changes` tables as non-public in
  `API/src/infra/db/sqlite/data-version.ts`; register cleanup on the shared daily housekeeping runner (Phase 0).
- **PR 3 (`feat/assistant-connection`):** Reuse the extracted `/api/*` security/body/timeout/rate-limit middleware
  factories on `/mcp`, explicitly reject mismatched `Origin` headers (allowing absent `Origin` for non-browser MCP
  clients), and add `ASSISTANTS` to `deploy/compose.yaml` and `deploy/.env.example`.
- **PR 2 (`feat/plan-review`):** Reject duplicate `hunt_id`s in `PUT /api/me/marks` and add `/plan` to
  `X-Robots-Tag: noindex`.
- **PR 1 (`feat/season-planner`):** Bound `days`/range counts on public `POST /api/plans/build` and `/resolve`, and
  avoid dropping an intentionally marked 1-day free window.
