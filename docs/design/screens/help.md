# Help and FAQ (`/help`)

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

For someone who doesn't know what a part of the site does, or can't find a hunt they expect. One long page of short sections in plain
words. The server sends the same words as plain HTML, so they read without JavaScript too.

- **Way in:** "Help and FAQ" in the ⋮ menu, on every page.
- **Header:** Back, a home button (**Hunt search**), the page's name (its only `<h1>`), and the ⋮ menu, whose share item is "Share this page".
- **Contents list** at the top, one line for each section, in two columns where there is room. Screenshot: `help-phone.png`.
- **A section** is a heading, a few sentences or points, sometimes a picture, and its questions. A question opens in place, and several
  can be open. A word that stands on a screen is bold, with the icon it has there.
- **Every section and question has its own address** (`/help#when`, `/help#faq-quota-hunts`). A question's opens it, scrolls to it and
  focuses it. A question opened by hand puts its address in the browser, so "Share this page" leads to it. Never change one: people
  share them.
- **Account features** are explained to everyone, in one section that says how to get an account in words. It has no link or button to
  sign in (rule 8).
- **Left out** where the site hasn't got them: the assistant's section (`ASSISTANTS`) and "A date looks wrong" (`CONTACT_EMAIL`). Trips
  are left out until they are announced ([Trips on real phones](../../plans/2026-12-trips-on-real-phones.md)).

## The pictures

Four phone screenshots, 390 px wide, in light mode, for the parts that are hardest to put in words: the filters, a hunt card with
Details open, a week of the calendar, and the top of an area's page. They are `filters.png`, `hunt-card.png`, `calendar-week.png` and
`area-page.png` in `Web/public/help/`, each under 150 KB. They load as they come near, and are not in the offline copy: without a signal
their description stands there.

**Take them again when a screen they show changes:** `npm run help:shots` from the root, then look at each one.

## Where it is in the code

| What         | Files                                                                                        |
| ------------ | -------------------------------------------------------------------------------------------- |
| The words    | `API/src/domain/help-page.ts` (`@ga-hunts/api/help-page`)                                    |
| The page     | `Web/src/pages/HelpPage.tsx`, `Web/src/help/`; as HTML, `API/src/http/pages/help-content.ts` |
| The pictures | `Web/public/help/`, `Web/src/help/pictures.ts`, `Web/e2e/help-screenshots.spec.ts`           |
