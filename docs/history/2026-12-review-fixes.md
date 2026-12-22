# Plan: small fixes from the site review

<!-- plan
index: Small fixes from the site review (links, contrast, labels)
status: Todo
next: Build as `fix/review-fixes` (no migration)
mockups: no
-->

Status: **Todo** (Dec 22, 2026). Found by the [site review](../history/2026-12-site-review.md). Claims no migration and
changes no layout. Each item can be its own commit.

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
   - The [bag rule badges](../history/2026-12-antler-rule-badges.md) touch the same row. Whichever merges second keeps both.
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
