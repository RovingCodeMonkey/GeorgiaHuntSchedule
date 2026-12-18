# Plan: Improve web accessibility, routing, and MapLibre splitting

Status: **Done** (Dec 17, 2026), as `fix/web-a11y-routing-and-bundles` (no database migration).

> Historical record, kept for why the timeline bars, the route fallbacks, the reduced-motion rules and the MapLibre
> chunk work the way they do. The current rules are in [DESIGN.md](../../DESIGN.md) ("States", "Area page") and
> [docs/architecture/web-features.md](../architecture/web-features.md) ("Shared page pieces & navigation"); read those,
> not this, before changing them.

## How the build differed

- **Bars are buttons with a controlled tooltip, not a Popover.** `BarTip` (`src/components/area/BarTip.tsx`) keeps
  the tooltip mouse users already had and opens it on keyboard focus and on a tap as well. Mantine's own
  `events={{ touch: true }}` was not enough: its focus handler opens only on focus-visible, so a tap never opened it.
  `useClickOutside` closes it on iOS, which doesn't move focus off a tapped button. A `::before` stretches the hit area
  to the track's height. The bars' role changed from `img` to `button`, so the tests now find them as buttons.
- **No `prefersReducedMotion()` helper for the maps.** MapLibre 5 already sets `duration` to 0 for every camera move
  not marked `essential` when the system asks for reduced motion (`browser.prefersReducedMotion`, read in
  `easeTo`/`flyTo`), and none of ours is marked essential. The change is the CSS rule in `styles.css` and Mantine's
  `respectReducedMotion` in the theme.
- **Titles come from the shared layouts.** `AuthLayout` names the tab after its `title`, so every sign-in, password and
  registration screen is covered by one call; `AdminLayout` names it after the lit section ("Hunts · Admin").
- **The not-found screen is the router's default**, not the root route's, so unknown addresses under `/admin` (which
  has its own layout) get it too. It links to the search, the season calendar and harvest results.
- **Rule 8 stays strict.** Step 6 asked whether invite-only sites may show a muted "Sign in" item in the settings menu.
  That is the owner's decision, so nothing visible changed; the question moved to
  [open design questions](../plans/2026-12-design-open-questions.md) (question 6).
- **Bundles:** MapLibre now builds as `maplibre-*.js` (1,117 kB, 306 kB gzip), and `BasemapSwitch-*.js` dropped to
  16 kB. `index.html` preloads none of it; only the lazy map components' dependency lists name it.

## The plan as written

### Problem & goals

Code review and production bundle inspection on `main` (`9eb7db6`) found:

- Timeline and rut tooltips (`AreaRut.tsx`, `SeasonTimeline.tsx`) wrapped `<span role="img" tabIndex={0}>` in
  Mantine's `<Tooltip>`, which relies on hover and focus and doesn't open on a tap.
- No `prefers-reduced-motion` handling anywhere in `Web/src`.
- `useDocumentTitle` missing on the account, sign-in, registration, password and admin pages.
- No `defaultPendingComponent` or `defaultNotFoundComponent` on the router.
- MapLibre (1.1 MB) built inside `BasemapSwitch-*.js`, so map UI edits busted its cache entry.
- Invite-only sites show no sign-in entry (DESIGN.md rule 8); should the settings menu offer a muted one?

### Changes planned

1. Touch-operable bar details.
2. A reduced-motion baseline in `styles.css` and the map camera moves.
3. Route-accurate titles on the account, auth and admin pages.
4. Router pending and not-found fallbacks.
5. A `maplibre` group in `codeSplitting.groups`, kept lazy.
6. Confirm rule 8 before changing visible chrome.
