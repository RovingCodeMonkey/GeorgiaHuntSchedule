# Plan: Guide and prompts for using an AI assistant

<!-- plan
index: Guide and prompts for using an AI assistant
status: In progress
next: PR 1 and PR 2 (#246; polish #261) merged; run "Try the prompts for real" through a tunnel (docs/architecture/local-development.md), then move to history
mockups: yes
build: none
gemini: none
-->

Status: **In progress** (Dec 27, 2026). PR 1 and PR 2 (#246, plus polish #261) are merged; the remaining step is the owner's manual
"Try the prompts for real" check through a tunnel before moving this plan to history. Two PRs, no migration. Builds on
[Plan hunts with an AI assistant](../2026-12-ai-hunt-planning/README.md), called "the planning plan" below.

## Why

The planning plan lets an assistant search this site and build a season. Hunters still need to know that it exists, how to
connect it, and what to ask. The owner asked for instructions with a sample prompt or a series of prompts.

Not everyone can connect. ChatGPT limits it by plan, so there must be a way that needs no connection at all.

## Owner's decisions (Dec 22, 2026)

- **The prompt is built, not picked:** the hunter taps answers and the prompt writes itself (design 1B). A page of
  finished prompts with [brackets] to fill in (1A) was the other choice and isn't planned.
- **"Ask an AI about these hunts" goes on the search results**, with a spreadsheet for assistants that can't connect
  (design 2).

## Designs

Open them in a browser: the controls work and need no network. The 141 hunts are the site's own count for deer, November
7 to 15, 2026, with specialty hunts hidden.

| Screen                    | Mockup                                           |
| ------------------------- | ------------------------------------------------ |
| Guide page, phone         | [GuideBuilder.html](mockups/GuideBuilder.html)   |
| Guide page, desktop       | [GuideDesktop.html](mockups/GuideDesktop.html)   |
| Ask an AI from the search | [AskFromSearch.html](mockups/AskFromSearch.html) |
| Link from Availability    | [FreeDatesLink.html](mockups/FreeDatesLink.html) |

The mockups leave out the site's full header and quick filters. The last one was added with the
[Availability tab's plan](../../history/2026-12-calendar-availability/README.md), and the owner approved it that day.

## PR 1: `feat/ask-ai-from-search` (built Dec 24, 2026)

Build with: Opus, medium (Antigravity: Orchestrator (Neon)).

Works with any assistant that accepts a file, so it needs neither the planning plan nor a public address.

### The Export button

- In `Web/src/components/results/ResultsPane.tsx` the button reads **Export or ask AI**. On phones it is an icon today;
  the mockup gives it words, and the sort control beside it shrinks. If that doesn't fit at 360 px, keep the icon with
  the full name as its label.
- Its menu keeps CSV and Excel, and gains **Ask an AI about these hunts**, which opens the panel in the mockup.
- **Not connected:** three steps. Download the hunts, attach the file to a new chat, paste the prompt. The panel says
  plainly that a plan can't come back this way, so the hunter marks hunts themselves.
- **Connected:** the prompt alone. Until the connection is switched on (PR 2), the question "Is your assistant connected?"
  isn't shown, and the panel has only the spreadsheet steps.
- Over 500 hunts, the panel suggests narrowing the search first. Assistants read long files poorly.

### The prompt from a search

`Web/src/assistant/prompts.ts`, pure and unit-tested: `searchPrompt(search, …)` writes the search's filters in words, with
the labels `ActiveChips` already uses. An active filter that has no wording must fail a test, not vanish from the prompt.

- **A location is never written in.** The prompt says to ask where the hunter is driving from. With a location set, the
  file has the "Distance (mi)" column, which holds no coordinates.
- Relative dates ("This weekend") become dates, so the prompt still means the same tomorrow.

### Three more export columns

The file has no rut, notices or links today, so an assistant can't plan around the rut from it. Exports now run in a
worker thread (`HuntExportJob` and `ExportColumnKey` in `API/src/domain/hunt-export.ts` and
`API/src/services/hunt-export.ts`), so pre-fetch ruts, notices and land names on the main thread and pass plain data
into the job (no DB calls or closures in the worker). Add to every export:

| Column            | Holds                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| `Peak rut (est.)` | Deer only: each peak period with its counties, `2026-11-24 to 2026-12-07 (Irwin)`; "less certain" where it applies |
| `Notices`         | Rule notices such as CWD, by title                                                                                 |
| `Area page`       | The area's slugged address (`/hunt/georgia/area/<id>-<slug>` via `addresses.ts`), from `APP_URL`; empty when unset |

They go after the existing columns, so spreadsheets people already have keep their layout. The dates come from
`rutStages`, never from the Web.

## PR 2: `feat/assistant-guide`

Build with: Opus, medium (Antigravity: Orchestrator (Neon)).

Needs PR 3 of the planning plan (the `/mcp` address), and ships with or after it.

### Page

- **Address:** `/ai-assistant`, public and lazy, in `Web/src/app/router.tsx`. It belongs to the whole site, like `/help`, so
  it stays outside `/hunt/georgia` when addresses move.
- **`Web/src/pages/AssistantGuidePage.tsx`**, one `<h1>` and four numbered sections, then "If something goes wrong". On a
  desktop the prompt sits beside the connection steps, as in the mockup.
- **Switched on by the server:** `GET /api/hunts/filters` gains `assistant_url`, built from `APP_URL`, or null while
  `ASSISTANTS` is off. When it is null, nothing links to the page, and the page itself shows only the spreadsheet route.

### 1. Connect it once

The first tab opens on Claude. Nothing is remembered.

- **Claude:** **Add to Claude** opens Claude's own
  [install link](https://claude.com/docs/connectors/building/directory-vs-custom.md), which fills in our name and address:

  ```text
  https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=<name>&connectorUrl=<encoded /mcp address>
  ```

  Claude says the values came from a link, and the hunter confirms. Connections are
  [added on the web or in the desktop app, then work in the phone apps](https://claude.com/docs/connectors/faq). The
  step says "On a computer" for that reason; the ⋮ menu's Share this page gets a phone visitor there.

- **ChatGPT:** what each plan allows, from
  [OpenAI's page](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt), the address with
  Copy, and the spreadsheet for everyone else.
- **Other:** the address with Copy, and the spreadsheet.
- If the site is later listed in an assistant's directory, its tab becomes one button.

### 2. Ask for a plan

`planPrompt(answers)` in the same `prompts.ts`. The answers are the planner's own inputs, so nothing asked here is something
`plan_season` can't use:

| Question               | Choices                                                            | Planner input             |
| ---------------------- | ------------------------------------------------------------------ | ------------------------- |
| Animal                 | Deer, Turkey                                                       | `animals`                 |
| Days you can hunt      | Weekends, Any day, Set dates                                       | `days`                    |
| How far you will drive | Anywhere, 60 miles, 120 miles, and the town                        | `near`, `max_miles`       |
| What matters most      | Peak rut, Bonus hunts, Success rate, Short drives, in tapped order | `priorities`              |
| Quota hunts            | List those worth applying for, or leave them out                   | The quota list            |
| Rules                  | Explain them at each area                                          | None: `get_area` has them |

- **Start from** sets several answers at once: Peak rut and bonus (the owner's own example, and the default), Close to
  home, A week off, New to public land. Changing an answer afterwards clears the highlighted start.
- Peak rut and Success rate show for deer only: turkey hunts have no success figures.
- **Set dates starts from the hunter's free dates.** Signed in with free dates marked on the Calendar's
  [Availability tab](../../history/2026-12-calendar-availability/README.md), Set dates is already chosen and filled in with the days
  that aren't booked: "Dec 24–25, Dec 29 – Jan 3". The hunter can change them. They are read from the account and never put
  in the address. This is how free dates reach an assistant that isn't linked.
- The hunt year is the latest one loaded. After the booklet import the prompt follows by itself.
- Every prompt names the site and ends with "show me the plan before you save anything".
- **The town stays in the page:** not in the address, storage, the visit counts or a request. That is also why **Copy and
  open Claude** copies the prompt and opens an empty chat, instead of putting the text in the link.
- If copying fails, the prompt is selected so the hunter can copy it by hand.

### 3. Then make it yours

Four follow-ups, each with Copy: change a date, check the rules, improve it with quota hunts, and get the link to save. The
example date is a Saturday in the current season, worked out rather than written in.

### 4. Check it and save

What the review page does, and that nothing is saved before Save or Approve. The sentence about Approve appears once account
linking (PR 4 of the planning plan) is live.

### If something goes wrong

Three questions: the assistant isn't using the site, a hunt or date looks wrong, and what the assistant can see. The last one
links to the privacy page from [launch readiness](../2026-12-launch-readiness.md).

### Where to find it

- **Plan with an AI assistant** in the ⋮ menu (`SettingsMenu.tsx`), above Appearance and beside "Help and FAQ".
- A link at the foot of the search panel from PR 1, which now also asks whether the assistant is connected.
- **Plan these days with an AI assistant**, a link under the last set of dates in **My free dates** on the Availability tab,
  while any free day is left. This page then opens with those days filled in.
- The [help page](../../history/2026-12-help-page.md) gets one question that links here and doesn't repeat the steps.
- When the analytics plan's [server-written pages](../2026-12-analytics-and-seo/README.md) exist, give this page its title
  and description and add it to the sitemap. Its visit counts gain three fixed names: guide prompt copied, search prompt
  copied, Add to Claude pressed. The prompt's text is never sent.

## Try the prompts for real

The prompts haven't been run in an assistant yet. Before announcing, follow
[Testing AI assistants through a tunnel](../../architecture/local-development.md#testing-ai-assistants-through-a-tunnel)
to expose your local server over HTTPS (or test against a live HTTPS deployment with `ASSISTANTS=on`), then:

1. Run the four starting points in Claude, and in ChatGPT if the owner has a plan that can connect, then all four
   follow-ups in one chat.
2. Each must call `plan_season` rather than work out dates itself, keep the hunter's order of priorities, and end with a
   working review link. The first must give the seven weekends in the planning plan.
3. Try the spreadsheet prompt in Claude and ChatGPT with the 141-hunt file. Every hunt and date in the answer must be in
   the file.
4. Follow the connection steps on a new account and correct any wording that has changed.

If a prompt fails, change its wording or the tool's description, then run it again. Keep the results in the PR.

## Keeping it true

The assistants' menus are outside our control and change often.

- `prompts.ts` and `Web/src/assistant/connect.tsx` (steps and links, with the date they were last checked) are the only two
  files to edit.
- README's yearly booklet steps gain a line: follow the connection steps once and update that date.
- A change to the planner's inputs updates `planPrompt` in the same PR.

## Docs to change

- **`DESIGN.md` and `docs/design/screens/`:** the guide page and the search panel, with phone and desktop screenshots. Rule 1 gains: "A town typed on the
  guide page stays in the page."
- **`docs/architecture/web-features.md`:** the route and the `assistant/` folder. **`api-domain-features.md`:** the export
  columns and `assistant_url`.

## Verification

- **`prompts.ts`:** each starting point's exact text; the tapped order kept; turkey without rut or success; every search
  filter worded; no location or coordinates in any output.
- **Export:** the three columns in CSV and Excel; an area with two peak weeks; a turkey hunt with an empty rut; the
  formula guard (`csvSafe`) still covers them; existing columns unmoved.
- **Page:** one `<h1>`; every group labelled; "Copied" announced to screen readers; the address unchanged after typing a
  town; the state with `assistant_url` null.
- **Free dates:** filled in without the booked days; signed out or with none marked, the page is as in the mockup; the link
  from the Availability tab is hidden while `assistant_url` is null.
- **The install link** decodes back to our name and address.
- **E2e, phone and desktop:** open the page from the ⋮ menu, change answers, copy, and read the clipboard; from a search,
  open the panel and download the file.
- Root `npm run check` and `npm run test:e2e` for both PRs.

## Not in this plan

- A chat on the site, a video, or instructions for writing your own assistant tools.
- Prompts offered inside the assistant's own menus (MCP prompts). Claude's documentation lists them, but how each app shows
  them wasn't checked. The page has to exist either way.
