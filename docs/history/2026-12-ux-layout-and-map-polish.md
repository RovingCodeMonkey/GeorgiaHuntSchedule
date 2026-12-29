# End-user UX, desktop/mobile layout, and map/bundle polish

Status: **Done** (Dec 29, 2026), in one PR (no migration).

> Historical record, kept for the reasoning. The current rules are in [the screen files](../design/screens) and
> [the Web's architecture](../architecture/web-features.md).

## How the build differed

- **The legend starts closed on the hunt map only.** The Statewide county map's holds the choice of what the map shows, so
  it stays open on wide screens.
- **An area card keeps both links** (its name and **Area page**): a name in bold doesn't look like a link.
- **Both to List still changes cards to a table.** It is meant: beside the map there is no room for the table's columns.
- **`/hunt/georgia/areas` already answered 404**, so nothing was changed.
- **Home button:** a phone's header has no room for it beside a page's own buttons, so there it is only in the ⋮ menu.
- **The consent page reads the raw address, not `useLocation()`:** the router writes a repeated `ba_param` another way, and the
  assistant's signature would no longer match. Only the signed part is read.
- **Found on the way:** on the account page the header was drawn anew once the account had loaded, which would close a menu
  just opened; the first fix for the photos' **Try again** lost the arrow keys.
- **First load:** 316.6 kB of scripts after the build, 317.8 kB before, of 319 kB.

## Why this exists

The Dec 27 frontend code audit and native Playwright walkthrough (`1280×800` desktop + `390×844` mobile) confirmed concrete
clipping/layout glitches, confusing account/Trips UI states, navigation dead-ends, map edge-label recomputation on every
filter change, and razor-thin JS bundle headroom (`317.4 / 319 kB` gz JS, `23.1 / 24 kB` gz CSS).

## 1. Desktop `1280×800` clipping & table polish (confirmed live)

- **`/hunt/georgia` (`Both` view with Filters open):** `"Export or ask AI"` clips on the right (`right: 764` vs
  `parentRight: 750`) and produces a horizontal scrollbar in the list pane. Allow wrapping or compact layout inside the
  narrow split column.
- **`/hunt/georgia/harvest?season=2025` (Filters open):** the right-most **`Success`** column clips to **`Su`**
  (`right: 1306` vs `parentRight: 1264`), and the `"Harvest season"` select truncates to `"Harvest seaso"`.
- **`/hunt/georgia/seasons/deer`:** `"ANTLERLESS ONLY"` badge truncates to `"ANTLERLESS ON..."` in the zone table, and
  multi-tract WMAs (`Altamaha WMA— Buffalo Swamp, ...`) repeat their full tract name inside every weapon sub-entry.
- **Desktop Map Legend & scale bar:** the Legend opens by default on `1280×800`, covering southeast Georgia; collapse it by
  default (or make compact) and give the `50 mi` / `2000 ft` scale bar vertical clearance above the attribution bar.
- **`Coosawattee WMA` card & mobile Area cards:** keep badges cleanly grouped without awkward 2-row wraps beside 2-line
  titles; keep `onX` from stranding alone on a second row on `390×844` Area cards.

## 2. Account, Trips & mobile UX polish (confirmed live on `390×844`)

- **Misleading `"Someone overdue"` switch on `/account` (`Notifications`):** the disabled switch renders visually **OFF**
  (left) right above _"Always on while you’re on a trip or following one, by email too."_ Render it checked+disabled or as an
  explicit `"Always on"` badge.
- **Mobile `MessagesTab` composer positioning:** pin the composer bar to the bottom of the viewport so short conversations
  don't leave the bottom half of the screen empty below the input box.
- **Touch targets & a11y (`MessagesTab.tsx`, `SeenPage.tsx`, `StopAskPage.tsx`, `AreaMap.tsx`):**
  - Raise mobile `Message options` (`⋮`, `28×28 px`), staged-photo remove (`22×22 px`), `SeenPage` controls (`useTouch()`),
    and Trip map `Expand map` / zoom buttons toward the 44 px standard.
  - Scope `aria-live="polite"` on `MessagesTab`'s `role="log"` so prepending earlier history doesn't announce old messages.
  - Add `<main>` landmark / `PageShell` to `StopAskPage.tsx` and `role="img"` to `<IconMapPinFilled>` SVGs in `AreaMap.tsx`.
- **Stage 4 settings placement (`FriendSettingsSection.tsx`, `OverdueInfo.tsx`):** move `allow_nearby_asks` and
  `receive_nearby_asks` out of the **"Friends"** card (they govern alerts with _strangers_) into their own Trips/Safety card
  or gate visibility on `NEARBY_ASKS` enabled; align `OverdueInfo.tsx:45` vs. `:202` copy.
- **Confirmations & loading/retry states:** confirm before `"Make a new key"` immediately revokes an active Home Shortcut
  (`HomeShortcutSection.tsx:83-85`); add loading/error/prev-next states to `PhotoLightbox.tsx`; add Retry buttons to
  `SavePhotosModal.tsx` and `SeenPage.tsx`.
- **Availability Month-view legend:** change `< > open before or after this week` to match Month view when `Month` is active.

## 3. Navigation, discovery & auth-flow polish

- **Persistent Home link & cross-links:** add a Home/Search link on `BackShell` pages (`/seasons`, `/about`, `/privacy`,
  `/terms`, `/area/...`, `/trips/...`); add cross-links on `/privacy` back to `/about` and `/terms`; add a
  `/hunt/georgia/seasons` link and `<OfficialNote />` (`phase === 'before'`) on off-season `SeasonFront`
  (`SeasonOverview.tsx:78-111`, `SearchPage.tsx:247-252`).
- **Route & flow bugs:**
  - `SeasonPage.tsx:115, 159-167`: "Hunts near me" drops geolocation errors when unmounting to `/hunt/georgia`.
  - `RegisterPage.tsx` / `LoginPage.tsx`: preserve `?redirect=` when navigating to `/register`, add social/email divider
    parity, and eliminate `/register` brief blank flash when auth is disabled.
  - `LinkAssistantPage.tsx:49-53, 107-117, 183-190`: don't render the interactive form when `clientId` / `oauthQuery` is
    missing or expired; use TanStack Router `useLocation()`.
  - `AssistantGuidePage.tsx:85-86, 172-175, 190-216`: show error/offline retry instead of falling back to "MCP disabled" on
    fetch failure; avoid `window.open` after `await clipboard` (popup-blocked on iOS Safari).
  - `Web/src/search/saved.ts:76-78`: exclude `notice` and `error` from `hasFilterParams` so email-confirmation redirects
    don't block saved-search restore.
  - `OfficialNote.tsx:11`: avoid rendering underlined `<a>` with `href={undefined}` while options load.
  - Review `AreaCard` duplicate area link (`heading` + `"Area page"`), `AreaHunts.tsx` missing booklet/report links compared
    to `HuntCard`, and desktop `Split` → `List` switching abruptly to `HuntsTable`.
  - Also check `/hunt/georgia/areas` returning HTTP 200 soft-404 (either redirect to `/hunt/georgia/seasons` or return 404).

## 4. Map performance & bundle headroom

- **Memoize `straightRuns()` (`HuntMap.tsx:239`, `Web/src/map/labels.ts:383-440`):** precompute per-land edge runs memoized
  only on `[outlines]` and filter by `byId`, instead of re-running trigonometry over every vertex on every filter change.
  Review opposing-edge `text-offset: [0, 0.9]` flipping and stuck touch-tap highlight after closing popups.
- **Reclaim JS bundle headroom (currently `317.4 / 319 kB` gz):**
  - Lazy-load `MessagesTab` inside `Web/src/pages/trips/TripPage.tsx:44` (86 kB / 27.6 kB gz eager chunk today).
  - Stop `Web/src/components/layout/SettingsMenu.tsx:68` from calling `useAllFilterOptions()` on `/login`, `/account`,
    `/trips`, `/admin`, and `/t#key`.
  - Remove static `../admin/*` imports (`LAND_HOG_STATUSES`, `OUTLINE_STATES`) from `Web/src/app/router.tsx:14-15`.
  - Replace remaining untyped `component={Link}` uses and synchronous `setAuthenticatorFirst(true)` render call in
    `AccountPage.tsx:66`.

## Verification

- `npm run check:ci` (confirm `scripts/bundle-budget.mjs` passes with improved headroom).
- Targeted Playwright specs:
  `npm run test:e2e -- e2e/search.spec.ts e2e/harvest.spec.ts e2e/season-pages.spec.ts e2e/map-labels.spec.ts e2e/trips.spec.ts e2e/register.spec.ts`.
