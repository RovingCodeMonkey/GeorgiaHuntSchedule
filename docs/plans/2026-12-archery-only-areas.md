# Plan: Archery-only areas give their deer hunts the Archery weapon

Status: **Todo** (Dec 7, 2026). Branch: `fix/archery-only-areas`.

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
