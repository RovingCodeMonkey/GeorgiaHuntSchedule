# Plan: Help and FAQ page

<!-- plan
index: Help and FAQ page
status: Todo
next: Once Phase 2 copy settles, fix stale prose below and build as `feat/help-page` (no migration)
mockups: no
build: Sonnet, medium
gemini: Helium, high
-->

Status: **Todo** (Dec 21, 2026). Claims no migration.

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
first-time visitors" ([2026-12-design-open-questions.md](2026-12-design-open-questions.md)), asks for the same thing.

The owner decided (Dec 21, 2026):

- **Shape:** one `/help` page of short guide sections. Each section ends in a few questions that expand. Every section
  and every question has its own link.
- **Where to find it:** a "Help and FAQ" item in the ⋮ menu on every page.
- **Account features** (marks, My hunts, friends, the remembered search) are explained to everyone, with a line that
  anyone can make an account from the header's Sign in button. Design rule 8 still holds: the page has no sign-in link or
  button of its own.
- **Pictures:** a few phone screenshots, for the hardest parts.

## Branch

`feat/help-page`, in its own worktree from `origin/main`. No migration and no API change.

## Changes

### 1. Route and page

- **Route.** In `Web/src/app/router.tsx`, add a public `helpRoute` at `/help`, loaded with
  `lazyRouteComponent(() => import('../pages/HelpPage'), 'HelpPage')` so the search page's download doesn't grow. It
  has no search params: a section is reached by the URL hash, for example `/help#when`.
- **Page.** `Web/src/pages/HelpPage.tsx`:
  - The header matches the area page's: back, title, and the ⋮ menu with "Share this page".
  - `useDocumentTitle` (`Web/src/hooks/useDocumentTitle.ts`) sets the tab title to "Help and FAQ".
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

Write in plain, outdoors language, for phones first, and keep to the design rules:

- The booklet stays the authority (rule 5).
- Don't name Georgia beyond the title (rule 11): say "the state's booklet" and "DNR".
- Harvest wording follows rule 9 and rut wording follows rule 10.

| Section (`id`)                              | Covers                                                                                                                                                                                                                   | Example questions                                                                  |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Start here (`start`)                        | What the site is, the booklet as the authority, the hunt year picker, "Open now" as the default                                                                                                                          | Is this official? Which booklet year am I seeing?                                  |
| The three sides (`sides`)                   | Public land, Statewide (zones and counties), Harvest                                                                                                                                                                     | Why don't I see statewide seasons on the map?                                      |
| Quick filters (`quick-filters`)             | The animal buttons, Open soon, why a button is missing, tapping again to turn one off                                                                                                                                    | Why is the Turkey button gone?                                                     |
| Filters (`filters`)                         | Animal and its groups, Weapon, Location, Location type, Clear all                                                                                                                                                        | What does "Small game (all)" do?                                                   |
| When (`when`)                               | Open now, This weekend, Open soon, Any time, Pick dates, hunts without dates                                                                                                                                             | Why does a hunt say "Dates not published"?                                         |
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
- **Not in the offline copy:** add `globIgnores: ['help/**']` to the PWA settings in `Web/vite.config.ts`, so
  installing the app doesn't download them. Offline, the text still shows, with the alt text in place of the pictures.
- **Guard test:** like `scripts/screenshots.test.mjs`, it checks that:
  - every file in `Web/public/help/` is used in `sections.tsx`;
  - every picture used exists;
  - each file is under 150 KB.

### 4. Where to find it

In `Web/src/components/layout/SettingsMenu.tsx`, add a "Help and FAQ" item (`IconHelp`) above Appearance, on every
page. It is a typed link made with `createLink`, like `AnchorLink` and `ButtonLink`, and it closes the menu when
tapped.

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
