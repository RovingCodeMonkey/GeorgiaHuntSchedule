# Plan: Plan hunts with an AI assistant

<!-- plan
index: Plan hunts with an AI assistant
status: Todo
next: Owner approves the mockups and picks what counts as approval in PR 4, then build as four stacked PRs, `feat/season-planner` first (the last needs a migration)
mockups: yes
-->

Status: **Todo** (Dec 22, 2026). The owner has chosen how it works; the screens wait for their approval. Only the last
PR needs a migration (the next free number when built).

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

An assistant can't get there today. The search returns about 830 bytes a hunt, so reading every deer hunt is over
500 KB, and working out weekends inside two-week rut windows county by county is where a language model makes mistakes.

## Owner's decisions (Dec 22, 2026)

- **Where the hunter talks to the AI:** their own assistant (Claude, ChatGPT and others) first. A chat built into the
  site may come later; it isn't planned here.
- **How a plan is approved:** a review page on the site **or** a linked account. The hunter chooses, and both are ready
  when the feature is announced.
- **Which calendar:** the site's own My hunts. No Google or Outlook sync; the `.ics` export already covers phones.
- **Quota hunts:** a separate "Worth applying for" list, saved as Interested, with the deadline. They never fill a
  weekend in the plan.

Defaults the owner was told about and hasn't changed:

- Anyone can get a plan without an account. Saving needs one.
- An assistant may use a home location the hunter gives it. The site doesn't store it, log it or put it in a link.
- The site does the date arithmetic, and the assistant explains the result.
- When peak rut and Bonus conflict, the assistant asks; without an answer, peak rut wins.
- Every animal can be planned. The rut part is deer only.

## Designs to approve

Open them in a browser: the controls work and need no network. The hunts are real 2026 data; the hunter is made up.

| Screen                           | Mockup                                                 |
| -------------------------------- | ------------------------------------------------------ |
| 1. The conversation              | [Chat.html](mockups/Chat.html)                         |
| 2. Review page, phone            | [ReviewPhone.html](mockups/ReviewPhone.html)           |
| 3. Review page, desktop          | [ReviewDesktop.html](mockups/ReviewDesktop.html)       |
| 4. Choosing how plans are saved  | [LinkChoice.html](mockups/LinkChoice.html)             |
| 5. Approving in the chat         | [LinkedChat.html](mockups/LinkedChat.html)             |
| 6. Linked assistants, on Account | [LinkedAssistants.html](mockups/LinkedAssistants.html) |

The mockups leave out the site's full header. The assistants' wording is an example: the site can't control it.

## How it fits together

```text
Hunter ── asks ──▶ Assistant ── tools ──▶ /mcp (this API) ──▶ planner + search (same services as the site)
                       │
                       ├─ not linked: gives a /plan link ──▶ Review page ── normal sign-in ──▶ My hunts
                       └─ linked: hunter says yes in chat ── add_hunts ─────────────────────▶ My hunts
```

Assistants connect through the Model Context Protocol (MCP), the standard Claude and ChatGPT both use for outside tools.
It is one more door into the existing services, not a second API: tools call `services/`, never SQL.

## PR 1: `feat/season-planner` (no migration)

### The planner

`API/src/domain/season-plan.ts` (pure) and `API/src/services/season-plan.ts`.

- **Input:**
  - `season`, `animals` (Deer by default), optional `weapons`;
  - `days`: weekdays the hunter can go (Saturday and Sunday by default), extra dates, and dates to avoid;
  - `priorities`: an ordered list of `peak_rut`, `bonus`, `success`, `distance` (that order by default);
  - optional `near` with `max_miles`, `max_trips`, and `include_specialty` (youth, veteran and so on; off by default,
    because those hunts aren't open to everyone).
- **Trips:** the days asked for are grouped into runs of neighbouring days, so Saturday and Sunday are one trip. Each
  trip gets one place.
- **Choice:** for each trip, every dated hunt open on one of its days is a candidate, with the days it covers. Compare
  candidates by the priorities in order: days in peak rut, Bonus or not, average success, miles. A hunt not used yet
  beats one already in the plan. Ties end with the hunt id, so the same request always gives the same plan.
- **Limits:** with `max_trips`, keep the best trips by the same comparison, not the earliest.
- **Output:** each trip with its days, hunt, tags, rut stage per day, success, miles, up to three alternatives and a
  short reason; totals; the weekends with nothing, and why ("no deer hunt open within 60 miles"); and the quota list.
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
- **Signed out:** the button reads "Sign in to save 10 hunts" and goes to `/login` with the plan as `redirect`. The page
  itself never loads the sign-in code (design rule 8). Nothing saves by itself after sign-in; the hunter presses Save.
- **Saving:** new `PUT /api/me/marks` takes up to 60 marks and writes all or none, in one transaction, with the same
  checks as a single mark. The response has what was there before, for Undo.
- Errors, offline and an unreadable link each have their own state, with a way to the search.

## PR 3: `feat/assistant-connection` (no migration)

### The endpoint

`/mcp`, mounted in `app.ts` beside `/api`, off unless `ASSISTANTS=on`. Uses `@modelcontextprotocol/server` version 2.

- **Protocol versions:** keep the SDK's default, which serves both the 2026-07-28 protocol and older clients, each
  request on its own. Better Auth's example sets `legacy: 'reject'`; don't copy that, because OpenAI's guide still
  points at the 2025-11-25 version.
- **It sits outside `/api/*`,** so none of the app's limits apply by themselves. Add the 64 KB body limit, the 30 second
  timeout, `Cache-Control: no-store`, and a check of the `Origin` header when there is one.
- **Its own rate limits.** An assistant's servers share a few addresses, so the per-visitor limit would block
  everyone at once. Signed-out calls get a higher limit per address plus a cap on calls running at the same time; linked
  calls are limited per user. IPv6 grouping comes from the
  [security follow-ups](../2026-12-security-hygiene.md).
- **Logs** hold the tool name, time and outcome, never the arguments, because they can hold a location.

### Tools

| Tool             | Needs linking | What it does                                                            |
| ---------------- | ------------- | ----------------------------------------------------------------------- |
| `list_options`   | No            | Seasons, animals, weapons, tags and quota deadlines                     |
| `search_hunts`   | No            | The site's search, 25 short rows a page, with a link to the same search |
| `get_area`       | No            | One area: hunts, rut, notices, harvest history, directions              |
| `plan_season`    | No            | The planner, with a review link                                         |
| `make_plan_link` | No            | A review link for a plan the hunter changed in the chat                 |
| `get_my_hunts`   | Yes           | The hunter's Going and Interested hunts, with days                      |
| `add_hunts`      | Yes           | Adds hunts; reports any already marked and leaves them alone            |
| `change_hunts`   | Yes           | Changes the days or mark of hunts already in My hunts                   |

The last three come with PR 4.

- Tool names don't mention Georgia. `list_options` says which states exist (only Georgia today), and the other tools take
  an optional `state` that defaults to it. Links in results come from one helper, so a change of address is one edit.
- Every tool has a title and says whether it only reads or can change data, which Claude's directory requires.
  `add_hunts` and `change_hunts` are separate so an assistant can ask before the second one.
- Results are small typed data plus a short text, with the booklet page, the rut source, and "Confirm dates in the
  official regulations".
- **A wrong id can't slip through:** `make_plan_link`, `add_hunts` and `change_hunts` take each hunt's name beside its
  id and refuse a pair that doesn't match. The names also make the assistant's own approval prompt readable.
- Tool descriptions tell the assistant to ask about days, distance, weapons and quota hunts, and which matters more when
  priorities conflict; to use `plan_season` rather than count dates itself; and to show the plan before saving.

## PR 4: `feat/assistant-linking` (needs a migration)

### Sign-in

The hunter signs in on the site as usual, and the assistant gets its own limited pass. It never sees a password.

- Better Auth's `@better-auth/mcp` with `@better-auth/cimd` and the JWT plugin. They need Better Auth 1.7.31 or later
  (1.7.29 is installed), so update that first in its own commit.
- **Two permissions:** `hunts:read` and `hunts:write`. Nothing else is offered.
- **Public tools stay public.** `requireMcpAuth` guards the whole endpoint, so don't wrap `/mcp` in it. Read the request
  first: a call to one of the three linked tools without a valid pass gets a `401` with `WWW-Authenticate` before the
  MCP library runs. Claude then shows its Connect card and repeats the call. A normal tool error would not start sign-in.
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
- **"The assistant saves after I say yes"** lists what it can and can't do, then links.
- Neither is chosen in advance. (The mockup shows the second one picked, to show its list.)
- The page can't be shown inside another site's frame.

### Limits on a linked assistant

- Passes last 15 minutes and are renewed for up to 30 days without use. Each linked call also checks the database that
  the link still exists and the account isn't disabled, so **Unlink** works at once.
- A pass works only at `/mcp`. `requireSession` and `requireStaff` never accept one, so an admin who links an assistant
  gives it nothing beyond their own hunts.
- It can't remove hunts, read email, phone, friends or Ignored hunts, invite anyone, or change settings.
- **The site can't prove the hunter said yes in the chat,** only that the assistant said so. A web page the assistant
  read could also mislead it. That is why the permissions are narrow and every change can be undone.

### Linked assistants, on Account

Mockup 6: each assistant with when it was linked and last used, **Unlink**, and the last change with **Undo**.

- New table `assistant_changes`: user, client, time, and the marks before and after. Kept 90 days, deleted with the user.
- **Undo** puts back only marks that are still as the assistant left them, and says which it skipped.
- Personal data, so not in the audit log. Linking and unlinking are account events, so they are.
- The migration adds Better Auth's OAuth and key tables and `assistant_changes`. Expired rows are cleared by the daily
  timer from the [security follow-ups](../2026-12-security-hygiene.md).

### Open question: what counts as approval

Asked on Dec 22, 2026; the owner's answer replaces this section and may change mockups 5 and 6.

1. **An Approve button in the chat** (recommended). The site shows its own plan card inside the conversation (an
   [MCP App](https://claude.com/docs/connectors/building/mcp-apps/getting-started.md)), and the button does the save.
   `add_hunts` and `change_hunts` are then offered only to the card, not to the AI. That depends on the assistant
   keeping them apart, and
   [at least one app was reported not to](https://forum.cursor.com/t/mcp-apps-tools-with-meta-ui-visibility-app-still-exposed-to-the-agent/177395),
   so allow it only for tested assistants; the rest get the review link. Test this in Claude and ChatGPT before building.
2. **Typing yes in the chat,** as mockup 5 shows. The site takes the assistant's word for it.
3. **Always the review page.** Linking gives `hunts:read` only.

## Which assistants can use it

Read on Dec 22, 2026; check again before announcing.

| Assistant               | Plan with a review link                       | Save from the chat |
| ----------------------- | --------------------------------------------- | ------------------ |
| Claude, every plan      | Yes (Free allows one added connection)        | Yes                |
| ChatGPT Business and up | Yes, once an admin adds it                    | Yes                |
| ChatGPT Pro             | Yes, on the web                               | No, reading only   |
| Other ChatGPT plans     | Probably only once published in its directory | Unknown until then |

Sources: [Claude](https://claude.com/docs/connectors/custom/remote-mcp.md),
[Claude sign-in](https://claude.com/docs/connectors/building/lazy-authentication.md),
[ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt),
[OpenAI sign-in](https://developers.openai.com/plugins/build/auth),
[Better Auth](https://better-auth.com/docs/plugins/mcp),
[MCP library](https://ts.sdk.modelcontextprotocol.io/v2/serving/legacy-clients.md).

## What must exist first

- **To build and try:** nothing. A temporary tunnel lets a real assistant reach a developer's machine.
- **For PR 4's clean-up:** the daily timer in the [security follow-ups](../2026-12-security-hygiene.md), or this PR adds it.
- **To announce:** the [AWS deployment](../2026-12-aws-deployment.md), because assistants connect from their own servers
  to a public HTTPS address; and [open registration](../2026-12-open-registration/README.md), or new hunters can plan
  but not save.
- **To list it in the directories (optional):** the owner expects mostly friends at first, and they can add the connection
  by its address where their assistant allows it. A listing needs a privacy policy page, a support contact, a public how-to page, an icon and a test
  account. Claude's directory also needs a paid Claude plan to submit. The [help page](../2026-12-help-page.md) can hold
  the how-to.

The owner plans to launch the site by about July 2027. Announce this soon after, so hunters can use the "Worth applying
for" list before deer quota applications close on September 1.

## Rules and docs to change

- **DESIGN.md:** the review page, the linking page and Linked assistants. Rule 1 gains: "A hunter may give an assistant
  their location; it reaches the site only in the request body, and is never stored, logged or put in a link." Rule 8's
  text follows open registration.
- **`docs/architecture/`:** the planner and plan link in `api-domain-features.md`; `/mcp`, linking and the limits in
  `api-auth-and-social.md`; the page in `web-features.md`.
- **`API/CLAUDE.md` and README:** `ASSISTANTS`, how to try it through a tunnel, and the yearly deadline check.

## Verification

- **Planner:** the owner's example on the committed 2026 seed gives the seven weekends above. A test compares the choice
  with trying every combination on small made-up seasons. Cases: Sunday-only days, dates to avoid, `max_trips`, an area
  with two peak weeks, undated hunts, a deadline that has passed, and turkey's deadline in the next year.
- **Plan link:** round trip, an old version, a cut-off code, too many hunts, a hunt whose dates moved, and an id that now
  belongs to another hunt.
- **Bulk save:** one bad mark saves nothing; existing marks stay unless Replace is on; another user's marks are untouched.
- **`/mcp`:** both protocol versions; each tool against the same search in the API; a mismatched name and id refused;
  no arguments in the logs; limits and the off switch.
- **Linking:** the `401` and its header; a pass refused at `/api/me/*` and `/api/admin/*`, an admin's included; a missing
  permission; an unlinked or disabled account refused at once; Undo after the hunter changed one of the hunts.
- **E2e, phone and desktop:** open a plan link signed out, sign in, change a hunt, save, find it in My hunts, undo.
- **By hand:** the owner's exact words in Claude and in one ChatGPT plan, through a tunnel, both ways of approving.
- Root `npm run check` and `npm run test:e2e` for every PR.

## Not in this plan

- A chat on the site. The planner and tools are written so one could reuse them; it would need its own plan for cost,
  limits and abuse.
- Google or Outlook sync.
- Applying for quota hunts for the hunter. DNR's site does that.
