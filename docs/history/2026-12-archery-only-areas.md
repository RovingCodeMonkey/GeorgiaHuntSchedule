# Plan: Archery-only areas give their deer hunts the Archery weapon

Status: **done** (Dec 8, 2026), as `fix/archery-only-areas` (PR #85). Written Dec 7, 2026; the owner asked for the build on
Dec 8, and the open question (section 6) took its recommended answer, deer only. "Review before the build" and "How
the build differed" are at the end.

> Historical record, kept for why archery-only areas' hunts read as they do. The current rules are in
> [API/CLAUDE.md](../../API/CLAUDE.md) ("One row per animal and per date range", "Re-import rule") and the profile's
> `listings.archeryOnlyAnimals`.

Bartram Forest WMA, Camp Thunder VPA and Rum Creek WMA — Berry Creek Area are archery-only areas, but their deer hunts
are stored with the weapon **Not Specified** and without the **Archery Only Area** specification. A hunter who picks
Archery in the Weapon filter doesn't see them, and their cards don't say "archery only". Other areas have the same
fault (section 3).

## 1. What the booklet prints

Every archery-only area has the `a` icon and the words "Archery Only Area" on the line under its name, followed by
the acres and phone line. The deer box then lists only dates, without a weapon:

```
BARTRAM FOREST WMA
a Archery Only Area
1,343 acres • 706.595.4222
DEER
» Sept. 12-Jan. 10
```

The booklet's key (2026 booklet p. 24) defines it: "Archery-Only Area: Only archery gear is allowed, no matter what
the statewide season allows." Some areas narrow it in the same line ("Archery Only Area, except small game", "…,
except waterfowl") or in their notes ("Archery only areas applies only to deer").

## 2. Why the import misses it

Two gaps in `API/src/parser/listings.ts`:

1. **The tag line isn't recognised.** The icon glyph `a` (an icon font) and the text "Archery Only Area" (the label
   font) sit on one line. `classify` calls the line `body`, so the header loop in `handleNameHeader` (which only reads
   `icons` and `info` lines) stops before it. `processLine` then tests `isAreaTagText(line.text)`, but the text is
   "a Archery Only Area", and the pattern `^archery only area…$` needs the words at the start. The line falls through
   to the area's prose, and the area gets no tag. Areas where the glyph prints on a line of its own (Clayhole Swamp,
   McGraw Ford, Montezuma Bluffs in 2025) are tagged correctly today.
2. **The tag never sets a weapon.** Even when an area is tagged, `emit` only copies the tag into `specifications`. A
   deer hunt in the area whose box names no weapon keeps "Not Specified".

There is a third effect in the 2023 booklet, which printed "DEER: State seasons." for these areas:
`resolveStateSeasons` (`API/src/services/state-seasons.ts`) clones the zone's Archery, Primitive Weapons and Firearms
rows for a draft whose weapon is generic. Bartram Forest 2023 therefore holds a Firearms deer hunt, which is wrong.

## 3. Areas with the same pattern

Found by running the listing parser over the committed page fixtures (2023, 2024, 2025 booklets, and the 2026 pages)
with gap 1 fixed. Each area below gains the **Archery Only Area** tag; "deer weapon" is what the deer hunts hold
today.

| Area                                                      | 2023                     | 2024          | 2025                     | 2026          |
| --------------------------------------------------------- | ------------------------ | ------------- | ------------------------ | ------------- |
| Bartram Forest WMA                                        | state seasons, all three | Not Specified | Not Specified            | Not Specified |
| Rum Creek WMA — Berry Creek Area                          | state seasons, all three | Not Specified | Not Specified            | Not Specified |
| Camp Thunder VPA                                          | state seasons, all three | Not Specified | Not Specified            | Not Specified |
| Echeconnee Creek WMA                                      | state seasons, all three | Not Specified | Archery                  | Archery       |
| Morgan Lake WMA                                           | state seasons, all three | Not Specified | state seasons, all three | Archery       |
| Tugaloo State Park                                        | Not Specified            | Not Specified | Archery                  | Archery       |
| Chattahoochee Fall Line WMA — Blackjack Crossing Area     | state seasons, all three | state seasons | (not listed)             | (not listed)  |
| Rocky Mountain Recreation Area & PFA ("except waterfowl") | (not tagged)             | Not Specified | Not Specified            | Archery       |
| Spirit Creek Forest WMA ("except small game")             | no deer hunt parsed      | no deer hunt  | no deer hunt             | Archery       |
| Montezuma Bluffs WMA                                      | —                        | —             | tagged today             | Archery       |

"State seasons, all three" means the Archery, Primitive Weapons and Firearms rows cloned from the zone (gap 3).
Areas whose deer hunts already read Archery only gain the tag. The final list comes from the re-import report
(step 5), since the fixtures for 2026 are a selection of pages.

## 4. The fix

All in the import; no API contract or Web change.

1. **Read the tag line** (`listings.ts`). Test area-tag text on the line's text without icon and quota glyphs
   (`isGlyph`), and resolve the glyphs through `resolveIcon` as `applyHeaderIcons` does. Let the header loop in
   `handleNameHeader` consume such a line, so it is never read as area prose.
2. **Keep the exception** (`AREA_TAG_TEXT`). Capture ", except small game" / ", except waterfowl" on the area
   (`archeryExcept: string[]`, matched to animals with `speciesOf`), instead of only accepting it in the pattern.
3. **Set the weapon** (`emit`). In an area tagged Archery Only Area, a hunt whose animals are all Deer, whose weapon
   would be Not Specified, and whose animal isn't excepted gets `weapon_type: 'Archery'`. An explicit weapon in the
   booklet (a "FIREARMS" label, a Q-hunt with its own weapon) always wins: the tag never overrides a printed weapon.
4. **State seasons in an archery-only area** (`state-seasons.ts`). When the draft's weapon is Archery because of the
   area (mark it on the draft, e.g. `weapon_from_area: true`), clone only the zone's dates, not its weapons: one
   Archery row from the zone's first deer opening to its last closing (one range per zone for a split area), tagged
   State Season. A Primitive Weapons or Firearms row is never produced there.
5. **Tests** (`API/test/parser/older-booklets.test.ts` and `listings.test.ts`), one per booklet feature:
   - 2026 pages 35, 48, 56: Bartram Forest, Rum Creek — Berry Creek, Camp Thunder deer hunts are Archery with the tag.
   - 2025 p. 42: Rocky Mountain's deer and bear hunts are Archery; its waterfowl keeps its own weapon.
   - Clayhole Swamp (glyph on its own line): its Firearms deer hunts stay Firearms.
   - A `state-seasons` test: an archery-only "State seasons" deer draft yields one Archery row per zone.

## 5. Updating the data

The PDFs aren't in the repository, so this runs on the owner's workstation, where they are:

1. `npm run verify-booklets -- --no-llm` (then without `--no-llm` if gaps need the LLM). Diff the four booklets'
   output before and after (the durable rule); the only changes should be the areas in section 3.
2. `npm run db:seed -- --export` for each year, and commit `API/seed/hunts-2023.json` … `hunts-2026.json`.

**Hunt ids and user marks.** The re-import rule matches earlier rows only with the same weapon type, so a hunt that
moves from Not Specified to Archery would be inserted as a new row while the old Not Specified row stays (the rule
keeps unmatched rows). Marks and invites would stay on the stale row. So, in `importSeasonTx`
(`API/src/infra/db/sqlite/hunt-store.ts`), let a record with a specific weapon also match an earlier booklet row with
**Not Specified** at the same place, animal and overlapping dates ("the booklet now names the weapon"). It then updates
that row in place (id kept, `version` +1), and other matched rows are absorbed as today (marks moved). The 2023
Firearms and Primitive Weapons rows at these areas are absorbed into the one Archery row, the same way. Add a
`hunt-store` test for it, and note the rule in `API/CLAUDE.md` ("Re-import rule").

A database that already holds these years (the deployed one) picks up the change only by re-importing the booklets
there, or by deleting `API/data/hunts.db*` and restarting (README: a corrected seed doesn't replace a year a database
already has). Staff-edited rows (`origin='manual'`) are left alone, as always; the change waits on them as pending
import data.

## 6. Open question

- **Turkey and small game in archery-only areas.** The key says archery gear only "no matter what the statewide
  season allows", which covers every species, but several areas' notes allow firearms for turkey and small game, and
  some say the rule "applies only to deer". Recommended: deer only for now (what was reported), and leave other
  animals' weapon as printed. Applying it to every animal except those an area's line or notes exempt is possible
  later, but notes are free text and easy to misread.

## 7. Docs to update in the build PR

- `API/CLAUDE.md`: the re-import rule's weapon refinement; "Archery Only Area sets Archery on deer hunts with no
  printed weapon" under the parser rules.
- `docs/plans/README.md`: move this plan to history once merged.

**Answer (Dec 8):** deer only, as recommended (`listings.archeryOnlyAnimals: ['Deer']` in the profile).

## Review before the build (Dec 8)

Checked against what changed since the plan was written:

- **Feral hogs** (PR #81) make hog rows from each land's seasons with those seasons' weapons. They follow this fix
  with no change of their own: once the deer rows read Archery, the hog rows made from them do too, at the next
  rebuild (every booklet import, and start-up for seeded years). `HOG_RULE_VERSION` stays, since the rule didn't
  change.
- **Hunt specifics** (PR #75) offer "Archery only" as a filter chip, so the missing tag on these areas also hid them
  from that chip, not only from the Weapon filter.
- **2026 needs the LLM.** `verify-booklets --no-llm` fails 2026 on two lines the LLM fills (Altamaha's waterfowl
  "Opens after last saturday…", Redlands' "May 16-3"), so step 5 couldn't re-import 2026 as written. 2023–2025 had no
  LLM rows.

## How the build differed

- **Shared boxes split.** Some archery-only areas print deer with another animal in one box ("DEER & SMALL GAME" at
  Rum Creek — Berry Creek in 2023 and 2024, "DEER & BEAR" at Rocky Mountain in 2024 and 2025). The plan's rule
  ("whose animals are all Deer") would have left those deer Not Specified, so `emit` splits the box: the deer take
  Archery, the other animals keep the default weapon (small game now reads Small Game Weapons there, as it does in a
  box of its own). The plan's test that Rocky Mountain's bear hunts are Archery became the opposite, given the deer-only
  answer.
- **No `weapon_from_area` flag.** `resolveStateSeasons` recognises the case by the draft itself: weapon Archery and
  the Archery Only Area tag. The span keeps the draft's tags plus State Season, not the zone rows' (an "Either-Sex"
  from the zone's archery days doesn't describe the whole span).
- **Excepted animals lose the tag.** "Archery Only Area, except waterfowl" now keeps the tag off the excepted
  animals' hunts. Every other hunt in a tagged area still carries it, as Clayhole Swamp's and McGraw Ford's already
  did (turkey, coyote, small game, waterfowl); the tag describes the area.
- **Re-import, third case.** Besides "a Not Specified row matches a record that names its weapon", an archery-only
  area's state-season span matches every earlier "State Season" row there, whatever its weapon, so the 2023 Firearms
  and Primitive Weapons rows are absorbed (marks moved) instead of kept. The match score now puts "same weapon"
  first, so a record still Not Specified keeps its own row before a named weapon takes it.
- **How the seeds were made.** Each booklet was imported over a database seeded from the committed files: first
  with `main`'s parser (every row updated in place, nothing inserted: the committed seeds are what the parser makes),
  then with this branch's. 2023–2025 went through `verify-booklets --no-llm`; 2026's parser rows were imported with
  the same `extractForImport` and `persistExtraction` but without the verification gate (a throwaway script), so its
  two LLM rows stayed as kept rows. The 2026 file keeps its committed header (one LLM call, no warnings). The
  re-import merged away 13 rows in 2023, 2 in 2024 and 3 in 2025 (the zone-weapon state-season rows); in 2026 every
  parser row was updated in place.
- **Spirit Creek Forest's deer hunts** in 2023–2025 still aren't parsed ("no deer hunt", section 3); left for another
  fix.

## Changed Dec 18: every animal where the notes say so

The owner widened the rule after another review found Bartram Forest's turkey, small game and waterfowl seasons
hidden from a Weapon = Archery search. Choices and what changed (`fix/archery-only-areas`):

- **Notes-driven, not every animal.** Where an archery-only area's own notes say so plainly ("No firearms hunting
  (is) allowed", "Archery only for all species", Morgan Lake 2023's "Archery Only, No firearms"), every hunt that
  prints no weapon takes Archery (profile `archeryAllText`). It matches the same five areas in all four booklets:
  Bartram Forest, Camp Thunder, Echeconnee Creek, Morgan Lake and Rum Creek – Berry Creek. Areas whose notes allow
  firearms for turkey and small game, say the rule "applies only to deer", or describe a part of the area ("the
  archery-only area is archery only for all species", Clayhole Swamp's "Area west of Cowpen Swamp…") stay deer-only.
- **No tag on firearm hunts.** A hunt printing Firearms, Primitive Weapons or a shotgun weapon never carries the
  "Archery Only Area" tag: Clayhole Swamp's firearms deer hunts lie outside its archery-only part.
- **Seeds.** Re-importing the booklets over seeded data also changed unrelated fields (counties filled from today's
  land list, one older duplicate merged), so the committed seeds were patched instead: only the weapon and tag of
  the rows the new parser changed, and the booklet links' weapons to match (links key on weapon).
- **Existing databases.** A changed `hunts-YYYY.json` used to reach only fresh databases. Start-up now imports a held
  year again when its file hash changed (`seed_files` key `hunts-YYYY`) and the year still holds the booklet the
  file was read from.
