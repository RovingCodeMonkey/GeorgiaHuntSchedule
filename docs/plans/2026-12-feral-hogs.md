# Plan: Feral hogs as a hunt category

Status: **done** (Dec 8, 2026), as `feat/feral-hogs` (PR #NN). The owner answered the open questions on Dec 8
(section 9); "How the build differed" is at the end.

> Historical record, kept for why hog hunts are generated rows and how lands get marked. The current rules are in
> [DESIGN.md](../../DESIGN.md) ("Feral hogs"), the root [CLAUDE.md](../../CLAUDE.md) ("Feral hogs") and
> [API/CLAUDE.md](../../API/CLAUDE.md) ("Feral hogs"); read those, not this, before changing them.

The owner wants **Feral Hog** to be something hunters can search for. Hogs have no season of their own on public
land: they may be taken whenever another season is open there, with that season's weapons. Hog hunts should show only
at public land known to have hogs, and staff mark which land (or section of it) does.

## 1. The rule, and what we already have

**DNR's rule** ([2026–27 regulations, "Bear, Turkey, Feral Hog, Alligator, Small Game"](https://www.eregulations.com/georgia/hunting/bear-turkey-feral-hog-alligator-small-game)),
for WMAs and National Forest land: no limit; hogs may be taken

| During                 | With               |
| ---------------------- | ------------------ |
| archery deer season    | archery equipment  |
| primitive weapons deer | primitive weapons  |
| firearms deer season   | deer weapons       |
| turkey season          | turkey weapons     |
| small game season      | small game weapons |

No night hunting and no hunting over bait (both allowed on private land). Rule 391-4-2-.60(14) also lets hogs be
taken incidentally during deer and bear seasons. Federal refuges (NWRs, Cumberland Island) set their own rules and
print their own hog hunts.

**What the data has today** (committed seeds, `API/seed/hunts-YYYY.json`):

- `Feral Hog` is already an animal (`SUGGESTED_ANIMALS`, profile aliases `HOG`, `FERAL HOGS`…). The booklet prints
  real hog hunts at 5 or 6 places a year: Ossabaw Island WMA, Cumberland Island NS, Harris Neck, Savannah and Wassaw
  NWRs.
- `Small Game Weapons` is **already a weapon**: 1,256 of the 2026 hunts have it (small game rows with no weapon
  named get it in `parser/listings.ts:685` and `parser/statewide.ts:130`). The Weapon dropdown lists every weapon the
  season and side have (`filterOptions`, `hunt-query.ts:424`), so it is already a choice on the public side. Hog rows
  made from small game seasons will carry it, so picking Feral Hog + Small Game Weapons works with no new option.
- The booklet's area notes mention hogs at **51 places** across 2023–2026 (40 public-land places in 2026 outside
  Federal Land), almost all "Feral hogs may be hunted (and taken) with dogs" on a coyote line in May, plus "coyote &
  hog season" (Moody Forest, Spirit Creek). The profile already has `listings.alsoFeralHogText` for this wording, but
  nothing reads it.
- DNR's WMA hunt summaries include hog hunts (Ossabaw "Feral Hog Jan 16 – Jan 18" in `harvest-2024.json`), which the
  harvest import drops today (`parser/harvest-label.ts:14`).

## 2. Where to learn which land has hogs (recommendation)

No published dataset answers "does this WMA have hogs":

- DNR's WMA pages (e.g. [Alapaha River WMA](https://georgiawildlife.com/alapaha-river-wma)) list activities, not
  species. DNR's property layer (our `wma-info` source) has no species field either.
- USDA APHIS's [feral swine distribution map](https://aphis-prod.azureedge.us/operational-wildlife-activities/feral-swine/distribution)
  is by county, and nearly every Georgia county is in it, so it can't tell one WMA from another.

So we combine what we have, strongest first, and let staff decide:

1. **Staff's mark** (the admin toggle, section 5) always wins: "Has hogs", "No hogs", or "Use the evidence".
2. **Booklet evidence**, recomputed on every import and seed load: a land whose hunts include `Feral Hog` rows, or
   whose listing text or notes match `alsoFeralHogText` (widened to "coyote & hog season"). This marks about 40 lands
   with no staff work, and staff see the quoted line that did it.
3. **Harvest evidence**: a land with a `Feral Hog` row in DNR's WMA summaries (needs the harvest import to keep hog
   labels as evidence instead of dropping them; it still stores no hog statistics).
4. Everything else is **unknown**, which shows no hog hunts.

The first build seeds staff marks from the owner's own knowledge (`seed/feral-hogs.json`, section 4.5), so lands hunters know have hogs, but
whose listing doesn't say it, are covered from day one.

## 3. Insert rows, or work them out when reading? (recommendation: insert generated rows)

**Insert rows.** Working hog hunts out at read time sounds lighter, but every feature built so far is keyed on a hunt
row:

| Feature                                  | Read-time hog hunts                                             | Inserted rows                 |
| ---------------------------------------- | --------------------------------------------------------------- | ----------------------------- |
| Marks, days on marks, hunt invites       | No id: `hunt_marks.hunt_id` and `hunt_invites` are foreign keys | Work as is                    |
| Search filters, sort, paging, counts     | A `UNION` of a generated set in every query                     | Work as is                    |
| Map points, zone names, calendar, export | Same `UNION` in four more queries                               | Work as is                    |
| Area page Seasons tab                    | Same                                                            | Works as is                   |
| Re-import keeps ids (`importSeasonTx`)   | Ids would have to be invented and kept stable some other way    | Same matching rule, section 4 |
| Admin hunts list                         | Invisible to staff                                              | Listed, read-only, filterable |

The cost of inserting is keeping the rows in step with their seasons and the land marks. That is one rebuild function
run at a few known moments (section 4.3), and the rows are never exported to seed files, so the committed data stays
the booklet's.

## 4. API

### 4.1 Data model (migration: the next free number when built)

Migrations `0028_saved_searches` and `0028_booklet_excerpts` are both named in other plans; whichever lands first
takes 0028. This one is `NNNN_feral_hogs.sql`, made with `npm run db:generate`.

- **`hunts.origin` gains `'hog-rule'`** (`HUNT_ORIGINS` in `domain/stores.ts`). Such a row is a hog hunt made from
  other seasons: animal `Feral Hog`, the land and location name of its seasons, merged dates, weapon from section 4.2.
  `source_text` says what made it ("Feral hogs may be taken during the archery deer season"); `source_page` is its
  first season's page.
- **`hunt_hog_sources`** (`hunt_id` → the hog row, cascade; `source_hunt_id` → the season it came from, cascade;
  primary key both): which seasons a hog row covers. Details and the area page read it to say "During: Deer ·
  Archery, Sept 12 – Jan 10".
- **`land_feral_hogs`** (staff's marks): `public_land_id` (cascade), `location_name` (`''` = the whole land, else one
  section's booklet name), `status` (`yes` | `no`), `note`, `updated_at`, `updated_by`; primary key
  (`public_land_id`, `location_name`). A section's row overrides the land's. Writes move the land's `version`
  (409 when stale), as amenities do.
- **Evidence is not stored**: `hogEvidence(season, landIds)` (pure over the season's rows) finds it when rebuilding,
  and the admin page reads it live.

Hunts with no public land (a few parks and tracts) can't be marked: staff link them to a land first. Federal Land is
left out of the rule (its refuges print their own hog hunts, which stay as they are); see question 2.

### 4.2 Which seasons make hog hunts, and with what weapon (`domain/feral-hogs.ts`, pure)

`hogWeapon(animal, weapon, tags)`:

| Season's animal                                               | Season's weapon                                | Hog weapon                                |
| ------------------------------------------------------------- | ---------------------------------------------- | ----------------------------------------- |
| Deer, Bear                                                    | Archery, Primitive Weapons, Firearms, Shotgun… | the same                                  |
| Deer, Bear                                                    | Not Specified                                  | Not Specified (deer weapons)              |
| Turkey                                                        | Not Specified                                  | **Turkey Weapons** (new name, question 3) |
| Turkey, small game                                            | Archery (archery-only area)                    | Archery                                   |
| Small game (`harvest.smallGameAnimals`)                       | Small Game Weapons, Not Specified              | Small Game Weapons                        |
| A line matching `alsoFeralHogText`                            | any                                            | the line's weapon, plus its tags (dogs)   |
| Anything else (waterfowl, dove, alligator, coyote, trapping…) | —                                              | none                                      |

- Tags kept: Quota, Youth, Mobility-Impaired, Specialty, Dog Hunting, Archery Only Area (so the
  [Specialty filter](../history/2026-12-animal-and-specialty-filters.md) hides quota hog hunts like quota deer hunts). Deer-only tags
  (`DEER_ONLY_TAGS`) are dropped.
- **Merging:** seasons at one location name with the same hog weapon and kept tags merge into one hog row per run of
  overlapping or touching dates. 2026, the 40 booklet-evidence places: 604 seasons → about **302 hog rows** (4,890
  hunts today). Undated seasons make one undated hog row per weapon.
- Statewide and County Zone rows never make hog rows (public land only). A land that already has the booklet's own
  `Feral Hog` rows still gets rule rows (hogs during other seasons), except Federal Land.

### 4.3 Rebuild (`services/feral-hogs.ts`, store `HuntStore.replaceHogHunts`)

`rebuildHogHunts(stores, season, landIds?)` works out the hog rows for those lands (every land when absent) and hands
them to `replaceHogHunts(season, landIds, records)`, one transaction, which **keeps ids** with the import's matching
rule (`assignMatches` in `hunt-store.ts`): a new row updates the `hog-rule` row at the same location name and weapon
whose dates overlap most; leftovers are absorbed (`absorbHunts`, so marks and invites move); unmatched rows are
inserted; rows no longer made are deleted (their marks go with them, as with a staff delete).

It runs:

- after `persistExtraction` and `seedMissingSeasons` (next to `relinkHarvestStats`);
- after a staff hunt create, edit, delete, revert, accept or dismiss pending (that land only);
- after a hog mark changes (that land only), and after a land merge or a hunt's land changing;
- at start-up when the rule's version (`HOG_RULE_VERSION`, a constant) differs from the stored one, so a changed
  rule reaches every database.

Guards: imports never match `hog-rule` rows (`importSeasonTx` filters `origin = 'import'` already), harvest relinking
skips them, staff can't edit or delete them (409 "Change its season or the land's hog mark"), and `exportSeason`
leaves them out.

### 4.4 Search and DTOs

- **Hidden unless asked for.** A hog row matches only when the search's Animal filter includes `Feral Hog`
  (question 1). Without that, a hog land's results would show every season twice. The booklet's own `Feral Hog` rows
  keep today's behaviour. This applies to search, locations, names, calendar and export alike (one `where` clause in
  `hunt-query.ts`).
- `rut_stage` keeps returning Deer only; CWD notices, rut and nearby harvest stay null on hog rows; harvest history is
  null.
- `HuntDto.hog_rule`: `{ seasons: [{ animal, weapon_type, start_date, end_date }] }` on a `hog-rule` row, null
  otherwise. Map points carry the same for the popup.
- `PublicLandDto.feral_hogs`: `{ status: 'yes' | 'unknown', sections_without: string[] }` (`no` lands read as
  `unknown` publicly: we don't claim there are no hogs).
- `filterOptions` gains `Feral Hog` on the public side as soon as one hog row exists (it lists distinct animals);
  `Turkey Weapons` joins the Weapon list the same way.

### 4.5 Staff routes

- `GET /api/admin/public-lands/:id/feral-hogs` (`publicLand: ['read']`): the land's sections (its location names in
  the latest season), each with staff's mark, the evidence (kind, season, quoted line) and what the rule makes
  (hog rows now and after, marks on rows that would go).
- `PUT /api/admin/public-lands/:id/feral-hogs` (`publicLand: ['update']`): `{ version, marks: [{ location_name,
status: 'yes' | 'no' | null, note? }] }` (`null` clears staff's mark, back to the evidence). Audited
  `feral-hogs.set` with the sections and statuses; rebuilds the land's hog rows for every held season.
- The admin public lands list gains `hogs` (`yes` | `no` | `evidence` | `unknown`) and a `hogs=` filter, so staff
  can work through the lands.

Not a data source (`data_loads`): this is staff judgment about one land at a time, not a published file to stage and
compare. The amenities pattern (versioned land, audited, immediate) fits it. Seeds instead:

- **`seed/feral-hogs.json`**: staff's marks by land name key and location name. `db:seed -- --export` writes it;
  start-up applies it when the database has no staff marks (like zone maps: a stored set is left alone). The owner
  commits it after marking lands in production, so fresh clones and e2e servers get the same hog hunts.

## 5. Admin UI

- **Land edit page** (`pages/admin/lands/PublicLandEditPage.tsx`): a new `FeralHogsSection` beside
  `AmenitiesSection`. One row per section (one row for a single-name land): a `SegmentedControl` **Use the evidence
  / Has hogs / No hogs**, the evidence as a quoted line with its season ("2026 booklet p. 112: Feral hogs may be
  hunted with dogs"), an optional note, and a summary under Save: "Adds 23 hog hunts in 2026" or "Removes 8 hog
  hunts; 2 people have marked them". A removal goes through `ConfirmButton`. A 409 shows the page's conflict alert.
- **Lands list** (`PublicLandsPage.tsx`): a **Hogs** column (Has hogs · From the booklet · No hogs · Unknown) and its
  filter.
- **Hunts list and edit page:** `hog-rule` rows show an `OriginBadge` "Hog rule", open read-only with links to their
  seasons and to the land's hog section. The origin filter gains it.
- Pure helpers in `Web/src/admin/feral-hogs.ts` (`hogStatusLabel`, `evidenceLine`, `hogChangeSummary`), unit-tested.

## 6. Web (public)

- **Animal dropdown:** `Feral Hog` appears as soon as hog rows exist (label "Feral hog" in sentence case like the
  others, question 4). With [animal groups](../history/2026-12-animal-and-specialty-filters.md) (built) it is in the ungrouped list.
- **Cards and table:** a hog row reads like any hunt (Feral Hog · Archery · dates) plus one line "During deer archery
  season" (two or more: "During deer archery and small game seasons"), from `hogRuleLine(hog_rule)` in
  `src/hogs/hogs.ts` (pure). Details lists each season with its dates and adds DNR's limits: "No limit. No night
  hunting or baiting on public land." The [booklet listing](2026-12-booklet-excerpt.md) for a hog row is its
  seasons' listings.
- **Area page:** the summary shows a "Feral hogs" chip when `feral_hogs.status` is `yes`, and the Seasons tab lists
  hog rows only while the area page's animal is Feral Hog (`AREA_ANIMALS` gains it).
- **Calendar, map, export:** nothing new; hog rows come with the Animal filter. In the
  [week of bars](2026-12-calendar-week-bars.md) they are ordinary spans.
- **Search → Harvest switch:** Feral Hog isn't kept (harvest has Deer and Bear only).
- **Remembered search, Open soon:** no new URL keys, so nothing to add to the saved-search key table.

## 7. Build steps (one PR, `feat/feral-hogs`)

1. Domain: `hogWeapon`, `hogEvidence`, `hogRows` (merge) in `domain/feral-hogs.ts`, with tests over the 2025 and
   2026 seeds (Alligator Creek, Altamaha tracts, an archery-only area, a quota hunt).
2. Migration, schema, `HUNT_ORIGINS`, `HuntStore.replaceHogHunts`, guards in import, harvest relink, export and staff
   edits; `land_feral_hogs` store with audit.
3. Rebuild service and its triggers; start-up rule version; `seed/feral-hogs.json` read and export.
4. Search clause (`Feral Hog` only), `HuntDto.hog_rule`, `PublicLandDto.feral_hogs`, map points.
5. Staff routes and lands list column; `test/http/admin-routes.test.ts` covers the new routes automatically.
6. Admin Web: `FeralHogsSection`, lands column and filter, read-only hog rows.
7. Public Web: card and table line, details, area page chip and animal, `src/hogs/hogs.ts` tests.
8. e2e: a staff test marks a land Has hogs and finds its hog hunts with Feral Hog + Archery (desktop and phone use
   different lands); a public test checks a hog card's "During deer archery season" line.
9. Docs: `DESIGN.md` (hog rows, the opt-in rule, the land chip), both `CLAUDE.md` files, `README.md`'s yearly import
   (re-mark nothing; rows rebuild themselves).

## 8. Fit with other plans

- **Archery-only areas:** once that fix lands, those areas' deer seasons are Archery and their hog rows follow. Build
  either first; the rebuild picks up the change.
- **Specialty and Hunt specifics filters:** hog rows carry Quota, Youth and the other specialty tags, so they hide
  and show with them. Their "Not Specified weapon" question applies to hog rows from deer seasons with no weapon.
- **Animal groups:** Feral Hog stays ungrouped; clustering never merges hog rows with deer rows.
- **Admin data sources:** the harvest import's hog labels become evidence, not statistics. No new source.
- **Booklet listing, saved search, open soon, calendar week of bars:** nothing changes in them.

## 9. Open questions

1. **Hidden unless Feral Hog is picked?** Recommended. Otherwise every season at a hog land shows twice in an
   unfiltered search.
2. **Which land types follow the rule?** Recommended: WMA, PFA, VPA and State Park when marked; Federal Land only
   through its own printed hog hunts. Should National Forest land outside WMAs (location type WMA in our data) count?
   The rule names it, so yes by default.
3. **Turkey season weapon:** a new weapon name **Turkey Weapons** (like Small Game Weapons), or keep Not Specified?
   Recommended: Turkey Weapons, so "Archery" doesn't wrongly include them.
4. **Label:** keep DNR's "Feral hog", or show "Hogs"? Recommended: Feral hog (the booklet's and DNR's word, and the
   existing animal name).
5. **Incidental take during bear season** (391-4-2-.60(14)): bear seasons are in the table above. Drop them if the
   owner reads the rule as deer only.

**Owner's answers (Dec 8, 2026):**

1. Hidden unless Feral Hog is picked in the Animal filter. The booklet's own printed hog hunts keep showing as before.
2. The rule covers WMA, PFA, VPA, State Park, and Federal Land whose name is a National Forest. Refuges, Fort
   Stewart and the USACE lakes get no generated rows; their printed hog hunts stay.
3. Turkey seasons with weapon Not Specified give the hog weapon **Turkey Weapons** (recommended default kept).
4. The label stays "Feral hog" (recommended default kept).
5. Bear seasons are included (recommended default kept).
6. Seed marks: the booklet evidence plus the owner's list of places known to have hogs, matched as whole places
   (`seed/feral-hogs.json`, 34 lands). Federal places on the list that are not National Forest get the chip (status
   yes) but no rows.
7. Area page: a "Feral hogs" chip in the summary, plus a separate collapsed "Feral hogs" section under the seasons
   listing the hog hunts (markable). The main seasons list stays unchanged.

## How the build differed

- **Migration** `0029_feral_hogs` (0028 was the Recommended sort's).
- **`PublicLandDto.feralHogs`** is camelCase like the other land fields, and carries the profile's hog `animal`, so
  the area page searches its hog hunts without naming the animal in Web code.
- **Area page:** its own collapsed section (answer 7) instead of a Feral Hog choice in `AREA_ANIMALS`. It searches
  `animal=[Feral Hog]` at the land, so it lists the booklet's printed hog hunts too.
- **The hide clause** (`HuntFilter.hideHogRule`) is set by `withProfileGroups` after group expansion, so a group
  holding Feral Hog would also show them.
- **Map points** carry no `hog_rule`; the popup reads like any hunt.
- **Harvest evidence** (DNR's summaries' hog labels) isn't read yet; evidence is the booklet's hog rows and lines.
- **DNR's limits** ("No limit. No hunting at night or over bait on public land.") are the hog rows' `bag_limit_notes`,
  so Details shows them as it does any bag limit.
- **The admin summary** counts additions for the latest season only ("Adds 9 hog hunts in the latest season");
  removals count every season's rows and the marks on them.
- **Real seeds:** 34 of 34 seed marks matched; 1,737 hog rows over 2023–2026 (2026: 485 rows at 51 lands). A full
  rebuild takes about 2.5 s.
- **Places on the owner's list with no generated rows:** Fort Stewart, Eufaula NWR, the J. Strom Thurmond Lake USACE
  row and Bond Swamp NWR are Federal Land outside the rule (chip only). Chattahoochee National Forest's own row
  links no hunts; its hunts sit on the WMAs inside it. Chattahoochee Fall Line WMA's Almo, Ft. Perry and Hilliard
  hunt rows link to no public land, so they get no hog rows until staff link them.
