# Plan: open design questions

<!-- plan
index: Open design questions (brand, booklet links, alerts, onboarding, more states, sign-in, area-by-name, first page of results)
status: Parked
next: Owner picks one to turn into its own plan (pair #8 with `between-seasons`)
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
4. **Onboarding for first-time visitors.** Better explanations of the "When" and distance ideas.
5. **More states.** All Georgia-specific parsing is in one profile (`API/src/config/profiles/georgia.ts`), so other
   states' booklets could follow. The rule that keeps this possible stays in DESIGN.md ("Rules a design must keep"):
   don't name Georgia in more places than the title.
6. **A sign-in entry on invite-only sites.** Rule 8 shows no sign-in entry while accounts are invite-only: invited
   hunters arrive through their invite email, and staff through the `/admin` redirect to `/login`. Someone with an
   account who opens a plain bookmark has no way in short of typing `/login`. Should the settings menu offer a muted
   "Sign in" item on invite-only sites? If yes, update rule 8 first, then `SettingsMenu.tsx`. Raised by
   [the accessibility and routing work](../history/2026-12-web-a11y-routing-and-bundles.md) (Dec 17, 2026), which
   kept rule 8 as it is.
7. **Find an area by its name.** The page has no search box. Someone who types "Cedar Creek" into Google and lands here
   has to open Filters, scroll to Location and pick from a list. Many hunters arrive with a place in mind. Raised by the
   [site review](../history/2026-12-site-review.md) (Dec 22, 2026).
8. **A better first page of results.** On Dec 22 the first screen of 1,864 hunts is squirrel, raccoon and opossum at
   Alapaha River WMA, because everything opened Aug 15 and ties sort by name. The page already says small game fills it
   and points to the Calendar. Options to draw: one row per area, a different default sort, or asking for an animal
   first. [A useful front page between seasons](2026-12-between-seasons.md) changes the same screen, so design them
   together. Raised by the same review.
