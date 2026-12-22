# Plan: Bright badges for the deer bag rules

<!-- plan
index: Bright badges for the deer bag rules (Buck only, Antlerless only, Antler restricted, Bonus)
status: Todo
next: Build as `feat/antler-rule-badges` (no migration)
mockups: no
-->

Status: **Todo** (Dec 21, 2026). Claims no migration.

## Why

Buck only, Antlerless only and Antler restricted decide which deer a hunter may take, and Bonus says an extra deer
doesn't count against the season limit. A hunter who misses one can take an illegal deer or pass up a legal one.
Today they are the plainest badges on a hunt card: small, grey and outlined (`TagBadges`,
`Web/src/components/results/TagBadges.tsx`), while specialty tags and Archery only area get colour and an icon. The
owner wants them to stand out much more.

The owner decided (Dec 21, 2026):

- **One bright colour** for all four, each still in **its own badge** with **its own icon**.
- **The text stays exactly as it is today** (the tag as the API sends it, e.g. "Buck Only").
- **Same size** as the other badges, but placed **first** in the badge row.
- **Bonus** gets the same treatment as the three antler rules.
- **Everywhere tags show:** hunt cards, cluster cards, the desktop table, the area page's season list, and the Hunt
  specifics filter chips, so a rule looks the same wherever it appears.

These four are exactly the API's deer-only specifics (`DEER_ONLY_SPECIFIC_TAGS` in `@ga-hunts/api/vocabulary`), so
the Web takes the list from there and names no tag itself (design rule 11).

## Branch

`feat/antler-rule-badges`, in its own worktree from `origin/main`. Web only; no migration and no API change.

## Changes

### 1. The style (`Web/src/search/specifics.ts`)

- New `BAG_RULE_BADGE`: the shared colour and variant, and an icon per tag:

  | Tag               | Icon (Tabler)     |
  | ----------------- | ----------------- |
  | Buck Only         | `IconDeer`        |
  | Antlerless Only   | `IconCircleMinus` |
  | Antler Restricted | `IconRuler2`      |
  | Bonus             | `IconCirclePlus`  |

  The build may swap an icon for a clearer one; the text beside it always carries the meaning (rule 7).

- **Colour:** filled (`variant="filled"`), deep red, white text. Use the darkest Mantine `red` shade that gives white
  text at least 4.5:1 in both light and dark mode (`red.9` is the likely one). Filled sets them apart from every
  other badge on the card: location type and specialty badges are `light`, other tags `outline`, the land-change
  badge an ink outline, and the only other filled badge, CWD, is yellow.
- **Colour clash to check:** Federal Land's location-type badge is light red (`#e03131`) on the same card. Filled,
  darker, with an icon and first in its own row, the rule badge should still read differently. If the screenshot
  shows they look alike, use Mantine `orange.9` instead and record why. Either way the colour must stay clear of the
  CWD yellow and the specialty colours (indigo, teal, pink, cyan, violet, lime).

### 2. Badges (`Web/src/components/results/TagBadges.tsx`)

- Sort the tags so the four bag-rule tags come first (in the API's `HUNT_SPECIFIC_TAGS` order), then the rest in
  their current order.
- A bag-rule tag renders as `Badge size="xs" variant="filled" color={BAG_RULE_BADGE.color}` with its icon as
  `leftSection` (12 px, `aria-hidden`) and the tag's text unchanged.
- One change here covers every place `TagBadges` is used: `HuntCard.tsx`, `ClusterCard.tsx`, `HuntsTable.tsx` (rows
  and cluster rows) and `Web/src/components/area/AreaSeasons.tsx`.

### 3. Filter chips (`Web/src/components/filters/HuntSpecificsFilter.tsx`)

- The four chips get the same icon (Mantine `Chip`'s `icon`) and, when picked, the same red (`color`), so a picked
  filter matches the badges it finds. Labels stay as they are ("Buck only").
- Unpicked chips keep the outline look, so the filter isn't louder than the results.

### 4. Docs

- `DESIGN.md`:
  - Hunt card, specification badges: the four bag-rule badges come first, filled deep red with their icons; specialty
    and Archery only area as before; the others plain.
  - Filters, Hunt specifics: the four chips' icons and picked colour.
  - Design system: the bag-rule red joins the list of colours with a meaning, so later work doesn't reuse it.
  - Retake `home-phone.png` or add `bag-rule-badges-phone.png` (a deer card with Buck Only and Bonus), and name it.
- `docs/architecture/web-features.md`: `BAG_RULE_BADGE` and the badge order.

## Verification

- **Web tests:**
  - `TagBadges`: with `['Quota', 'Bonus', 'Buck Only']`, the badges render in the order Bonus, Buck Only, Quota (the
    API's order for the first two); the bag-rule badges are filled, carry an icon, and their text equals the tag.
  - A contrast test, beside `Web/test/calendar/weapons.test.ts`: white on the chosen shade is at least 4.5:1 in both
    schemes.
  - `HuntSpecificsFilter`: the four chips have their icons; picking one gives it the red.
- **Root:** `npm run check`; `npm run test:e2e` (card and table snapshots in e2e, if any check badge order).
- **By hand:** `npm run build`, `npm start`; on a 390 px phone and on desktop, light and dark, search Deer and look
  at cards with Buck Only, Antlerless Only, Antler Restricted and Bonus, beside a Federal Land card and a CWD badge.

## Not covered

- Making the badges bigger or adding a data line for them (the owner chose same size).
- Other tags (Dog hunting, the specialty tags): unchanged.
