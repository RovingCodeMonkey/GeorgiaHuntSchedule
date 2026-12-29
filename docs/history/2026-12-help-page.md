# Help and FAQ page

Status: **Done** (Dec 29, 2026), in one PR (no migration).

> Historical record, kept for the reasoning. The current rules are in [the screen's file](../design/screens/help.md) and
> [the Web's architecture](../architecture/web-features.md).

## How the build differed

- **The words are in `API/src/domain/help-page.ts`**, not in `Web/src/help/sections.tsx`: the server's HTML of a public page has to
  say what the app shows, so both draw the same words, as the About page does. Links to a part of the page are checked by a test.
- **No Trips section** until trips are announced. What it should say moved to
  [Trips on real phones](../plans/2026-12-trips-on-real-phones.md).
- **Added:** a section on the AI assistant, shown only where assistants are on, and "A date looks wrong", shown only where there is an
  address to write to.
- **The pictures** are taken with `npm run help:shots` from the root, which skips the spec in any other run without a setting of its
  own. The area's page is cut off under its tabs and a little less sharp, as its map made the file too large.
- **Opening a question puts it in the address**, so "Share this page" leads to it.

## Why

Many of the search page's features aren't obvious the first time someone uses them:

- the Public land / Statewide / Harvest switch;
- the quick filters, When and distance;
- Specialty hunts, which stay hidden unless picked;
- Hunt specifics and the rut filter;
- the four views and the calendar;
- harvest history and the other lines on a hunt card;
- the area page, marks and friends.

DESIGN.md explains these to developers, but hunters have nothing to read. Open design question 4, "Onboarding for
first-time visitors" ([2026-12-design-open-questions.md](../plans/2026-12-design-open-questions.md)), asks for the same thing.

The owner decided (Dec 21, 2026):

- **Shape:** one `/help` page of short guide sections. Each section ends in a few questions that expand. Every section
  and every question has its own link.
- **Where to find it:** a "Help and FAQ" item in the ⋮ menu on every page.
- **Account features** (marks, My hunts, friends, the remembered search) are explained to everyone, with a line that
  anyone can make an account from the header's Sign in button. Design rule 8 still holds: the page has no sign-in link or
  button of its own.
- **Pictures:** a few phone screenshots, for the hardest parts.

## Branch

`feat/help-page`, in its own worktree from `origin/main`. No migration. **Includes small API changes:** register `/help` in
`API/src/domain/addresses.ts` (`PAGE_ROUTES`, checked by `Web/test/app/page-routes.test.ts`) and add server-rendered HTML
head/body and `sitemap.xml` entry in `API/src/http/pages/` (otherwise `/help` returns 404).

## Changes

### 1. Route and page

- **Route.** In `Web/src/app/router.tsx`, add a public `helpRoute` at `/help`, loaded with
  `lazyRouteComponent(() => import('../pages/HelpPage'), 'HelpPage')` so the search page's download doesn't grow. It
  has no search params: a section is reached by the URL hash, for example `/help#when`. Register `/help` in
  `API/src/domain/addresses.ts` (`PAGE_ROUTES`) and `API/src/http/pages/`.
- **Page.** `Web/src/pages/HelpPage.tsx`:
  - The header matches the area page's: back, title, and the ⋮ menu with "Share this page".
  - Call `useCountPage` (`Web/src/stats/useCountPage.ts`, required for every public page) and align `useWholeTitle` with the
    server-rendered title in `API/src/http/pages/`.
  - Import `@mantine/core/styles/Accordion.layer.css` directly (`Accordion` is not in `Web/src/app/mantineStyles.ts`).
  - Layout: one `<h1>` "Help and FAQ", a contents list linking to each section, then one `<h2>` per section.
  - Each section ends in a Mantine `Accordion` of questions. Each question has its own id, for example
    `#faq-quota-hunts`. Opening the page at a question's hash opens that question and scrolls to it. With reduced
    motion on, the scroll is instant.
  - The page uses the area page's content width, and reads well on a 390 px phone.
- **Content.** `Web/src/help/sections.tsx` holds the content as data, so the page component stays small and the text
  is easy to review:

  ```ts
  { id, title, body: JSX, faq: { id, q, a: JSX }[] }[]
  ```

  Inline icons reuse the app's own: the quick filters' animal icons, the chip icons from `TagBadges`, and the mark
  buttons. The help then looks like what the user sees.

### 2. Content

Write in plain, outdoors language, for phones first, and keep to the current design rules in `DESIGN.md`:

- The booklet stays the authority (rule 5).
- Rule 11 was updated Dec 22 (`DESIGN.md:184`): naming Georgia in plain copy is allowed.
- Harvest wording follows rule 9 and rut wording follows rule 10.
- Also cover features shipped after Dec 21: **Trophy buck scores & sorts** (`Best buck`, `Buck success`, `~` estimates),
  **Area cards** and the **between-seasons front page**, **Season pages** (`/hunt/georgia/seasons`), **Plan with an AI
  assistant** (`/ai-assistant` and "Ask an AI"), and **About / Privacy / Terms & "Report a problem"**. Keep Trips gated
  until Trips is announced after real-phones testing.

| Section (`id`)                              | Covers                                                                                                                                                                                                                   | Example questions                                                                  |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Start here (`start`)                        | What the site is, the booklet as the authority, the hunt year picker, "Open now" as the default                                                                                                                          | Is this official? Which booklet year am I seeing?                                  |
| The three sides (`sides`)                   | Public land, Statewide (zones and counties), Harvest                                                                                                                                                                     | Why don't I see statewide seasons on the map?                                      |
| Quick filters (`quick-filters`)             | The animal buttons, Open soon, why a button is missing, tapping again to turn one off                                                                                                                                    | Why is the Turkey button gone?                                                     |
| Filters (`filters`)                         | Animal and its groups, Weapon, Location, Location type, Clear all                                                                                                                                                        | What does "Small game (all)" do?                                                   |
| When (`when`)                               | Open now, This weekend, Open soon, Any time, Pick dates, hunts without dates; between seasons, why the page shows last season's dates and when the new ones come                                                         | Why does a hunt say "Dates not published"? Why is nothing open in July?            |
| Distance (`distance`)                       | Use my location, Set on map, Within, sharing a location (opt-in and rounded)                                                                                                                                             | Does the site keep my location?                                                    |
| Specialty hunts (`specialty`)               | Quota, Youth and the others, hidden unless picked; With regular hunts or Only these                                                                                                                                      | Why don't I see quota hunts? How do I see only quota hunts?                        |
| Hunt specifics (`specifics`)                | Bonus, the antler rules, archery only, dogs, New area and Expanded area                                                                                                                                                  | What is an "Expanded area"?                                                        |
| Deer rut (`rut`)                            | The stages, that they are estimates, "Less certain", About the rut map                                                                                                                                                   | How sure are the rut dates?                                                        |
| Views (`views`)                             | List, Map, Both, sorting the desktop table                                                                                                                                                                               | How do I sort by distance?                                                         |
| Calendar (`calendar`)                       | Week and month, opening a bar's hunts in place, a day's drawer, My hunts' small calendar, Availability (marking free days, the hunts open on them), what a bar means                                                     | What does a bar's length mean? How do I find hunts for the days I'm free?          |
| Hunt cards (`cards`)                        | Dates, harvest history and success, the rut line, the bear and turkey lines, acorns, the Corps permit line, the hog rule, the CWD badge, Details and "From the booklet"                                                  | What does "success" mean? Why is there a feral hog hunt the booklet doesn't list?  |
| Area page (`area`)                          | The map and outline, the seasons timeline, harvest, Directions, Hunts in the search                                                                                                                                      | Why is an area shown as a dot, not an outline?                                     |
| Statewide and the county map (`county-map`) | Deer and bear zones, county lists                                                                                                                                                                                        | Which zone is my county in?                                                        |
| Harvest results (`harvest`)                 | DNR's check-in rows, comparing seasons                                                                                                                                                                                   | Why do some areas show "—"?                                                        |
| With an account (`account`)                 | Anyone can make an account; marks (Interested, Going, Ignored), My marks, My hunts, free days on Availability (only you see them), the calendar file, friends and invites, the remembered search                         | How do I get an account? (Sign in in the header, then Create an account; no link.) |
| Plan a trip (`trips`)                       | New trip from Going hunts and free days, the plan by stops, pins for where you stay and hunt, exact spot or general area, who a pin is for and who sees it, inviting friends who join for the days and hunts they choose | Can people see exactly where my stand is? Why does a day say "Open day"?           |
| Offline and installing (`offline`)          | Field mode, what works without signal, adding the site to the home screen                                                                                                                                                | Does it work without signal?                                                       |
| Sharing and privacy (`privacy`)             | Share this search, what goes into a link, what never does                                                                                                                                                                | What does a shared link include?                                                   |

Before writing each section, check what it says against DESIGN.md and the running app. Leave out anything that has
changed since this plan.

### 3. Pictures

- **Which:** at most four phone screenshots, 390 px wide, of the hardest parts:
  - the filters drawer;
  - a hunt card with Details open;
  - a week of the calendar;
  - the top of an area page.
- **How they are made:** a new Playwright spec, `Web/e2e/help-screenshots.spec.ts`, against the e2e servers' seeded
  data.
  - It uses `page.clock.setFixedTime`, and waits on `data-map-idle` where a map shows.
  - It runs only with `HELP_SHOTS=1` (`npm run help:shots` in `Web/`), so CI never rewrites the pictures.
- **Where they go:** PNG files in `Web/public/help/`, served as `/help/…png`. Each stays under 150 KB.
- **How they show:** with `loading="lazy"`, `width` and `height` set so the page doesn't jump, and alt text that
  says what the picture shows.
- **Not in the offline copy:** add `globIgnores: ['help/**']` to `injectManifest` in `Web/vite.config.ts`, so
  installing the app doesn't download them. Offline, the text still shows, with the alt text in place of the pictures.
- **Guard test:** like `scripts/screenshots.test.mjs`, it checks that:
  - every file in `Web/public/help/` is used in `sections.tsx`;
  - every picture used exists;
  - each file is under 150 KB.

### 4. Where to find it

In `Web/src/components/layout/SettingsMenu.tsx`, add a "Help and FAQ" item (`IconHelp`) above Appearance, on every page,
reusing the existing `Web/src/components/MenuItemLink.tsx` (already used for `Seasons`, `Plan with an AI assistant`, and
`About, privacy and terms`).

### 5. Keeping it true

- Add a rule to `AGENTS.md` and DESIGN.md: a PR that changes what a user sees or does also updates
  `Web/src/help/sections.tsx`. If a pictured screen changed, it also retakes that picture.
- A Web test fails when a section id that another screen links to is missing. Today the only such link is the ⋮
  menu's plain `/help`.

### 6. Docs

- **A new file in `docs/design/screens/`, listed in `DESIGN.md`:** a "Help and FAQ (`/help`)" screen section covering:
  - the sections and the ⋮ menu entry;
  - the pictures, with each file named;
  - account features explained, pointing at the header's Sign in button.
- **`docs/architecture/web-features.md`:** the route, the content file, the pictures and their spec, and the
  offline-copy exclusion.
- **`docs/plans/2026-12-design-open-questions.md`:** under question 4, note that the help page covers the
  explanations; a first-visit prompt is still open.

## Verification

- **Web tests:**
  - `HelpPage` renders one `<h1>`, every section's `<h2>` and the contents links.
  - A question's hash opens that question and focuses it.
  - The ⋮ menu item links to `/help`.
  - The account section has no link to `/login` or `/register`.
- **Pictures:** the guard test passes. After `npm run build`, `dist/sw.js` lists no `help/` file.
- **E2e:** a new test, on phone and desktop:
  1. opens `/help` from the ⋮ menu;
  2. follows a contents link;
  3. opens a question.

  The offline spec still passes.

- **Root checks:** `npm run check`, then `npm run test:e2e`.
- **By hand:** read the whole page on a 390 px phone and on a desktop, in light and dark mode, and check each answer
  against the app.

## Not covered

- A first-visit tip, and "?" links beside the filters. The owner was offered these and didn't choose them; open design
  question 4 keeps the first-visit part.
- A search box on the help page.
- Help for staff screens (the admin area).

## Notes from the Dec 23 review

- Before building with `Sonnet, medium` / `Helium, high`, update the prose above to: (a) reflect open registration
  (done with it), (b) drop the premature unannounced Phase 5 Trips section, (c) cover merged Trophy
  buck scores/sorts (#181, #187, #188), and (d) align with updated Rule 11 (allowing "Georgia" in page text).
- Run right before the July launch (or after Phase 2 UI copy settles) to avoid repeated screenshot churn.
