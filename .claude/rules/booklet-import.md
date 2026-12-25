---
paths:
  - 'API/src/parser/**'
  - 'API/src/config/profiles/**'
  - 'API/src/config/profile.ts'
  - 'API/src/infra/llm/**'
  - 'API/src/infra/pdf/**'
  - 'API/src/infra/db/sqlite/hunt-store.ts'
  - 'API/src/services/{pipeline,import-booklet,verify,fill-gaps,normalize,state-seasons,booklet,triage}.ts'
  - 'API/test/parser/**'
  - 'API/test/config/**'
---

# Booklet and import rules

- **Parser first, LLM only for gaps:**
  - Rotate Gemini models (`GEMINI_MODELS`, fallback `GEMINI_MODEL`). `infra/llm/gemini.ts` applies a `120s` request timeout (`AbortSignal.timeout`) and TTL exhaustion (`exhaustedUntil`, 24h default or `RetryInfo`) rather than permanent process-lifetime exhaustion; short-429 loops rotate cleanly. NEVER retry daily-quota 429s; use flash-lite in dev.
  - LLM gap filling is additive: parser rows stay, and only new `(area, animal, weapon, first_date)` identities are added.
- **Verification gates the DB:** only booklets passing `services/verify.ts` import (`verify-booklets`, `extract`, and HTTP `POST /api/admin/imports`, unless staff explicitly pass `force`). NEVER hand-edit outputs; diff parser output across all four booklet years after every parser change. Missing dates notice as `"Dates Not Published"`; typos go to LLM.
- **One row per animal and per date range:** deer-only tags stay on deer rows; `"State Season"` expands statewide/zone dates.
  - Archery-only area deer hunts without printed weapons default to **Archery** (never overriding printed weapons), and state-season deer listings there become one Archery span per zone (`resolveStateSeasons`).
  - Where the area's notes say so plainly (profile `archeryAllText`: "No firearms hunting allowed", "Archery only for all species"; five areas, pinned by `test/config/archery-all.test.ts`), every animal that prints no weapon is Archery, except those its line excepts ("…, except small game").
  - A label naming several weapons ("ARCHERY & PRIMITIVE", a list in `weaponHeaders`) gives one draft per weapon; under it a state season gives each only its own weapon's dates (`own_weapon_season`).
  - A label naming one weapon ("PRIMITIVE State season.") does the same, where the state has a season for that weapon. "State seasons; archery only." names it in the line or the box's prose (`archeryOnlyText`): the whole season, with a bow, for every animal of the box or the ones it says ("Archery only for deer").
  - A line with a state season and dates ("State season & Dec. 1-Jan. 14") gives a draft for each (`alsoStateSeason`).
  - Words that limit a state season ("through Jan. 1", "after Nov. 11", "except no … season Oct. 4-5", "January: …", "2nd season") become the draft's `season_limit` (`parser/season-limit.ts`), which `resolveStateSeasons` takes off the state's dates. Never read those dates as hunt days; a state season beside dates in words not known is reported as unresolved.
  - An animal with a state season limited to certain days, or with "hunting on designated dates only", leaves the area's general small game season (`except_animals`). An area that only lists dates keeps both, except for **quail**: a WMA's own quail dates are its only ones (`ownDatesAnimals`; the owner, Dec 25, 2026). Dates in one part of an area only ("QUAIL (WEST OF I-75)") leave the general season to the other part (`otherPart`).
  - Animals closed in a sentence of their own, in the area's notes or the hunt's ("No fox or bobcat hunting."), leave its state seasons too (`closedAnimals`). A sentence that says more ("No furbearer hunting … in archery only areas") closes nothing.
  - A state season "during small game dates" keeps only the days of the area's own small game season (`smallGameDates` in `state-seasons.ts`), or all of them where small game follows the state season or prints no dates.
  - A box's state season counts wherever it stands: in its prose beside hunt lines, or before "No furbearer hunting." (which closes only itself). "No hunt this year." at the start closes the box.
  - Prose that gives a part of the area days of its own ("Big Lazer Creek PFA: Wed. & Sat. during … state season.") gives one draft for that part and one for the rest, if it opens the rest (`seasonParts`).
  - A hunt printing a firearm (`firearmWeapons`) never carries the "Archery Only Area" tag (Clayhole Swamp's firearms deer hunts lie outside its archery-only part).
- **Re-import rule (`importSeasonTx` in `hunt-store.ts`):** hunt ids stay stable across re-imports within a DB.
  - Matches earlier booklet rows on same type, name, animal, and overlapping weapon/dates (with `"Not Specified"` → named weapon, an archery-only area's Archery record → a `"Small Game Weapons"` row, and archery-only state-season exceptions).
  - A row an older parser named after such a label ("X (Archery & Primitive)", weapon Firearms) matches area X's new rows (`earlierNames`, `labelSeason`), so marks and trips move with it.
  - A "State season" row also matches by its printed line, whatever its dates (`samePrintedLine`), so the seasons an older parser wrongly gave that line merge into the one that stays. When the line says archery only, any weapon matches (`archeryOnlyLine`). A row whose whole text ends that line matches too (the limit's date, once read as a hunt day), and an old Archery row matches the weapon its animal has where the line says "archery only for" others (`archeryForOthers`).
  - Updates the best match (`version` bumps only on change), replaces county/spec links, and absorbs leftover matches via `absorbHunts` (moving marks, invites and trip plans before deletion).
  - A state-season record of one part ("X (East of I-75)") matches the row the whole of X had from the same line, when X no longer has the animal (`wholeAreaName`).
  - A row left without a match stays (the file may lack hunts only Gemini read), but for one whose own printed state-season line is in the import and no longer gives its animal (`dropLineRows`). That one is deleted, unless a user marked, was invited to or planned it: then it stays and the import warns staff.
  - Staff rows (`origin = 'manual'`) are never overwritten by imports (`pending_import_json` surfaces changes for staff accept/dismiss); `imported_json` stays the original booklet version; rule-made hunts (`hog-rule`, `corps-rule`) are excluded from import matching and seed export.
