# Plan: West Point Lake (USACE) hunts, and zone bag rules on Corps hunts

Status: **Done** (Dec 21, 2026), as `feat/west-point-corps-hunts` (PR #150). Claims no migration. "How the build
differed" comes first.

> Historical record, kept for why West Point Lake's hunts and the Corps hunts' bag notes work the way they do. The
> current rules are in [docs/architecture/api-domain-features.md](../architecture/api-domain-features.md) (Corps of
> Engineers lakes and hunting areas) and the project's entry in `API/seed/corps-lands.json`.

## How the build differed

- `corpsNotes` gives each rule-made row the project's note, then the distinct bag rules of the seasons it follows.
  Each part ends a sentence, so "…bridges" no longer runs into "6 per day". `CORPS_RULE_VERSION` is `'2'`.
- West Point has the 14 hunts below, and its first rules line now gives the owner's rule.
- **The source pages could not be re-read.** The project's hunting page refuses automated fetches (HTTP 403).
  The federal-area page on eRegulations names West Point only in a combined USACE entry, with no unit rules. So the
  notes come from the rules stored on Dec 15 (read from the hunting page then), and `as_of` stays `2026-12-15`.
  The owner should check the notes against the page.
- Some statewide notes the Corps rows now copy are wrong in the seeds: doubled limits ("12 per day 12 per day") and
  the youth turkey note on the adult seasons. That is a parser fault, left to
  [Statewide bag notes read wrong](../plans/2026-12-statewide-bag-notes.md).

## Why

West Point Lake (USACE) doesn't show on the map. Its import worked: the land (id 194), its outline (`corps-approx`)
and its four hunting units are all in the database, and its area page loads. But the map only draws lands that are
in the search results, and the lake has no hunts.

- **Why it has none:** its entry in `API/seed/corps-lands.json` has `"hunts": []`. Its rules limit weapons per unit
  without naming animals. A project whose rules don't name animals gets no rule-made hunts (`API/src/domain/corps.ts`).
- **The owner's rule:** West Point follows the seasons and regulations of its zone and county (Zone Green; Heard and
  Troup counties). Each unit's weapon limits take precedence.
- **Animals:** deer, turkey, small game and waterfowl (owner's choice).
- **Bag rules:** rule-made Corps hunts at every lake should carry their zone's bag rules (owner's choice).
  - Today `corpsRows` drops them whenever the project's hunt has a note or is cut to one weapon.
  - Zone Green's note says that in Troup and six other counties only bucks with at least 4 points on one side may be
    taken. These are the "buck only" counties at West Point.

Once built, West Point Lake shows in search results, on the map (outline and label) and in the land filter. Its deer
rows carry the Troup quality-buck rule.

## Branch

`feat/west-point-corps-hunts`, in its own worktree from `origin/main`, following the usual steps.

## Changes

### 1. Zone bag rules on Corps hunts (`API/src/domain/corps.ts`, `corpsRows`)

- **Today:**
  `bagLimitNotes: wanted.note ?? (ownSeasons && run.sources.length === 1 && only ? only.bagLimitNotes : '')`.
- **New:** for a hunt that follows its own animal's seasons (`wanted.during === null`):
  - `bagLimitNotes` is the project's note, followed by the distinct non-empty `bagLimitNotes` of the run's source
    seasons, in source order, joined with a space.
  - A lake spanning two zones gets both zones' notes, since it lies in both.
- **Hunts that follow another animal's seasons** (`during`: hogs and coyotes during deer season) keep only the
  project's note. Deer bag rules don't apply to them.
- **Rebuild:** bump `CORPS_RULE_VERSION` to `'2'`, so start-up rebuilds every season's Corps rows (the `stale` check
  in `API/src/services/corps.ts`).
- **Tests** (`API/test/domain/corps.test.ts`):
  - Update the expectations in "copies each season with its weapon and tags…" and in the weapon-cut test.
  - Add cases for:
    - a note plus a zone note;
    - a weapon-cut run whose seasons share one note (kept once);
    - two zones with different notes (both kept);
    - a `during` hunt (no deer note).

### 2. West Point's hunts (`API/seed/corps-lands.json`, project `west-point`)

- **Check the wording first:**
  - Before writing, re-read the project's hunting page and the federal-area regulations (the project's `sources`).
  - Confirm each unit's weapons, the deer rules (no buckshot, no centerfire) and the waterfowl and small-game limits.
  - Set `as_of` to the date they were read.
- **Hunt entries:** 14 in all, within the limit of 20. Each uses `weapon: null` (each season keeps its own weapon, as
  at Russell) and `during: null`. The notes below are drafts; take the final wording from the source pages, at most
  300 characters each.

  | Animal                                                                     | Note (draft)                                                                                                                                                                                                             |
  | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | Deer                                                                       | Unit weapons: bows in every unit; muzzleloaders in the shotgun-and-rimfire and bow-and-small-shot units; shotguns with slugs only in the shotgun-and-rimfire units; no buckshot, no centerfire rifles or pistols         |
  | Turkey                                                                     | Shotguns in the shotgun-and-rimfire and bow-and-small-shot units, and in the bow units outside deer season; bows in every unit                                                                                           |
  | Squirrel, Rabbit, Raccoon, Opossum, Quail                                  | Shotguns where the unit allows them; rimfire rifles only in the shotgun-and-rimfire units above the 635-foot contour; dogs allowed                                                                                       |
  | Duck, Teal, Merganser, Coot, Canada Goose, Snow Goose, White-Fronted Goose | Shotguns with steel shot size T or smaller, only where the unit allows shotguns at the time; not next to open recreation areas or the dam, nor within 1,000 feet of other recreation, buildings, docks, roads or bridges |

- **Rules line:** rewrite "Most of the Corps land here is West Point WMA…". The new line says the lake's hunts follow
  Zone Green's and Georgia's seasons, and that each unit's weapon limits come first. Keep the pointer to the WMA.
- **Loading:** start-up loads the changed file through the `corps-lands` data source (`syncSeedLoads`).
  - Check that a database holding the old file picks up the new one.
  - Where staff have edited the source, the seed doesn't replace their version. That's intended.

### 3. Docs

- `docs/architecture/api-domain-features.md`, Corps section: say that rule-made rows now carry the zone's bag notes,
  except `during` hunts. Add West Point to the lakes with hunts.
- `API/CLAUDE.md`: change only if it states the old bag-note rule.
- `DESIGN.md`: no screen change is expected; check what it says about Corps cards.

## Verification

- **Domain tests:** `npm test -- test/domain/corps.test.ts` in `API/`, then `npm run check` at the root.
- **Local API:** `npm run build`, then `npm start`, then check:
  - `POST /api/hunts/search` with `public_land: ["194"]` returns:
    - deer rows for Archery (Sep 12 – Oct 9), Primitive Weapons and Firearms;
    - turkey, small game and waterfowl rows.
  - The deer rows' notes include "Troup Counties, only antlered bucks with at least 4 points".
  - `/api/hunts/filters` lists "West Point Lake (USACE)".
  - Allatoona's archery deer row gains its zone note; its hog and coyote rows don't.
- **E2e:** `npm run test:e2e`.
  - The "Corps lakes join the Sep 12 archery deer bar" test may need West Point added to its expected lakes.
  - Check that the map draws the lake's outline when searching near West Point.
- **Bootstrap:** `test/bootstrap.test.ts` still finds that a second start changes nothing.

## PR

- **Commits:**
  - `feat(corps): zone bag rules on rule-made Corps hunts`
  - `feat(corps): West Point Lake hunts follow Zone Green, cut to its units' weapons`
- **Steps:** `npm run sync`, push, `gh pr create`, then `npm run sync` again.
- **PR body:** why the lake was missing, the owner's rule, the new rows, and the bag-note change at the other lakes.
- **After merge:** move this plan to `docs/history/`.

## Not covered

- **The other lakes without hunts** stay as they are: Carters, George W. Andrews, Thurmond, Seminole and Lanier.
  Carters already has its own open decision in
  [Places still without a map of their own](2026-12-places-without-maps.md).
- **Feral hogs and coyotes at West Point** are left to the existing feral hog rule and to staff.
