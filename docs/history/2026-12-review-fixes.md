# Plan: small fixes from the site review

Status: **Done** (Dec 22, 2026), as `fix/review-fixes`, PR #174 (no migration). Found by the
[site review](2026-12-site-review.md).

> Historical record, kept for why these fixes were made. The current rules are in [DESIGN.md](../../DESIGN.md)
> (rule 7, accent themes, location-type badges) and [docs/architecture/web-features.md](../architecture/web-features.md)
> (URL forms accepted, location type badges, theme accessibility, calendar bar names).

## How the build differed from the plan

- **Item 1:** one helper, `oneOrMany` (`Web/src/search/oneOrMany.ts`), for `list`, `tags` and `public_land` in
  both schemas. A repeated key (`?animal=Deer&animal=Bear`) already reached the schema as a list.
- **Item 2:** every location type failed somewhere, not only WMA: light-mode text was 2.1:1 (VPA) to 4.0:1 (State
  Park), and dark-mode text 1.7:1 (other) to 5.0:1 (VPA). Each type got a light and a dark text shade, served as theme
  variables (`--type-badge-*`). The map popup's filled badge, white text on the map colour (3.3:1 for WMA), now uses
  the light-mode shade.
- **The axe spec found more than the plan listed,** all fixed here:
  - Dark mode's filled primary buttons and checked chips had white text on the lighter green (2.8:1): Mantine picks
    the text colour from the light-mode shade only. A theme `variantColorResolver` and a `Chip` default now use
    Mantine's per-scheme `--mantine-primary-color-contrast`, and `luminanceThreshold` is WCAG's 0.179.
  - The filter lines' visible text ran "Deer rutAny stage" with no space, outside their spoken name: a space now
    sits between the two parts.
  - Week bars were named "Deer · Archery at 138 areas, opens Saturday, …" while showing "Archery · 138 areas · Opens
    Sat · until Oct 16". Their names now start with the label (and a highlighted bar's with its pills), then the
    animal and the days. Desktop bars draw "Opens"/"Closes" with CSS so the row's text stays the label.
  - The area page's tables that scroll sideways on a phone couldn't be reached by keyboard: they now use a native
    scroll box with `tabIndex={0}`. A theme default doing the same for every `Table.ScrollContainer` (through
    ScrollArea's `viewportProps`) broke five staff e2e tests on phones, so the admin pages' tables are left to
    the follow-up plan below.
  - Two more links inside sentences (the rut panel's "About these dates" and the acorn survey's PDF link) are
    underlined.
- **Item 4:** the sign-in frame's `<main>` uses the shared `MAIN_CONTENT_ID`; those pages have no skip link of their
  own, since the card is the whole page.
- **Not covered by the spec:** signed-in pages. At the time, My hunts and friends' trip bars named themselves
  "Deer · Archery at Allatoona WMA, Going, …" while showing "Archery · Allatoona WMA · Going · …"; PR #173 then
  reworked those rows. Checking them, and the admin pages' wide tables, is
  [Accessibility checks for signed-in pages](../plans/2026-12-a11y-signed-in.md).

## The plan as written

## Items

1. **A plain filter link loses its filter.**
   - `/?animal=Deer&when=any` opens all 4,338 hunts. `/?animal=["Deer"]&when=any` opens the right 493. The router reads
     a single plain value as a string, `searchSchema`'s `list` accepts only arrays (`Web/src/search/schema.ts`), and
     `.catch(undefined)` drops it without a word.
   - The app's own links are fine. Links typed by a person, a landing page or an AI assistant are not, and they fail by
     showing the wrong hunts.
   - Fix: `list`, `tags` and `public_land` accept one value as a list of one. Keep `.catch(undefined)` for the rest. The
     harvest page's schema (`Web/src/harvest/schema.ts`) gets the same helper.
   - A single number in a text list (`?county=5`) arrives as a number: leave it dropped.
2. **Location type badges are too faint.**
   - The "WMA" badge is `#2f9e44` on `#eaf5ec` at 10 px, a contrast of 3.07:1. WCAG AA asks for 4.5:1. It is on every
     hunt card, the harvest page and the area page.
   - Fix: a darker text shade per type for the badge only. The map's colours (`LOCATION_TYPE_COLORS` in
     `Web/src/map/layers.ts`) stay, so the legend still matches. Check VPA orange and PFA blue too, and dark mode.
   - The [bag rule badges](2026-12-antler-rule-badges.md) touch the same row. Whichever merges second keeps both.
3. **The page arrows have no name.** The Previous and Next buttons under the results are read out as just "button".
   Give Mantine's `Pagination` names through `getControlProps`, in `PagerRow.tsx` and the two admin pages that use
   `Pagination` directly.
4. **Sign-in pages have no main landmark.** `/login`, `/register` and the other pages in the same frame put everything
   outside `<main>`, so the skip link and screen readers have nowhere to land. Wrap the card in
   `<main id="main-content">`.
5. **Links inside sentences stand out by colour alone** ("Already have an account? Sign in", the map's credits).
   Underline links that sit in running text.
6. **The month buttons' spoken name doesn't match their label.** A month reads "Aug" but is named "August 2026, 366
   hunts open", so voice control can't find "Aug". Start the name with the visible text.

## Keep it fixed

Add `@axe-core/playwright` as a dev dependency and one e2e spec that runs it on the search, statewide, calendar,
harvest, area, sign-in and register pages, phone and desktop, in light and dark. It fails on "serious" and "critical".
The unit tests run in jsdom, which can't measure colour, so they missed item 2.

## Tests

- **Item 1:** unit tests for `?animal=Deer`, `?animal=Deer&animal=Bear` and the JSON form; each gives the same search.
  An unknown tag is still dropped alone.
- **Items 2 to 6:** the new axe spec.
- **Docs:** `docs/architecture/web-features.md` (URL forms accepted), CLAUDE.md's Playwright notes (the axe spec).
