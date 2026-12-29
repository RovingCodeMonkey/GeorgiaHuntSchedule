# Plan: open design questions

<!-- plan
index: Open design questions (brand, booklet links, alerts, onboarding, more states, area-by-name)
status: Parked
next: Owner picks one to turn into its own plan
mockups: no
build: none
gemini: none
-->

Status: **Parked** (Dec 17, 2026). These were in DESIGN.md's "Where it's going" section until
`chore/ci-scripts-and-repo-hygiene` moved them here. DESIGN.md now describes only what has shipped and the rules a
design must keep. Each item needs its own plan, with its own questions answered, before it is built.

## Questions

1. **Brand and visual identity.** A custom logo and an illustration system. The site already has a PWA manifest, app
   icons and offline field support, but they use starter icon art.
2. **A link to the booklet PDF page** from the area page and the hunt details. This needs a stable place for the
   booklet: DNR's own site, or a copy we host.
3. **Alerts when a season opens.** Favourite hunts are covered by hunt marks (`Interested` / `Going` / `Ignored`,
   signed in). Remembering the last search is built ([its record](../history/2026-12-saved-search.md)). Still
   open: telling people when a marked hunt's season, or a saved search's, opens.
4. **Onboarding for first-time visitors.** The [help page](../design/screens/help.md) explains each part of the site, "When" and
   distance included. Still open: something that greets a first visit, or leads there from the filters.
5. **More states.** All Georgia-specific parsing is in one profile (`API/src/config/profiles/georgia.ts`), so other
   states' booklets could follow. The rule that keeps this possible stays in DESIGN.md ("Rules a design must keep"):
   don't name Georgia in more places than the title.
6. Answered: the header has a Sign in button ([open registration](../history/2026-12-open-registration/README.md)).
7. **Find an area by its name.** The page has no search box. Someone who types "Cedar Creek" into Google and lands here
   has to open Filters, scroll to Location and pick from a list. Many hunters arrive with a place in mind. Raised by the
   [site review](../history/2026-12-site-review.md) (Dec 22, 2026).
8. Answered (Dec 24, 2026): the first page of results shows one card for each area while no animal is picked
   ([its plan](../history/2026-12-between-seasons/README.md#pr-2-one-card-for-each-area-featarea-cards)).
