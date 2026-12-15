# Plan: the booklet's full listing in a hunt's details

<!-- plan
index: Booklet listing in hunt details
status: In progress
next: Section 9, the staff page picture, as `feat/booklet-page-picture`
mockups: no
-->

Status: **In progress** (Dec 15, 2026). Sections 1–8 are built (`feat/booklet-excerpt`); section 9, the staff page
picture, is next as its own PR `feat/booklet-page-picture`.

**As built (Dec 15, 2026), where it differs from section 5:**

- **No `hunt_excerpts` table and no relink.** `booklet_links` keeps each link's hunt identity (location type and name,
  animal, weapon, dates) beside its excerpt and lines, and a hunt is matched when it is read: an import row by its
  own values, a staff row by `imported_json` (`staff_edited`). Nothing is keyed by hunt id, so imports, staff edits
  and `absorbHunts` need no step, and nothing can fall out of step.
- **`booklet_sources`** (not `booklet_seeds`): one row per hunt year with the PDF's file and SHA-256 (from the import
  or the seed) and the seed file's hash. Migration `0034`.
- **Seed rule:** a seed file loads only for a hunt year the database holds, and is refused when its `source.sha256`
  isn't the year's latest import's.
- **Seed sizes** are about 0.8 MB a year (1.4 MB for 2026), not 0.4 MB: every line keeps its page box for section 9.
- **Web:** a cluster card gives each species a "Booklet text" link (a dialog) instead of the listing inline, so a
  shared listing isn't repeated.

A hunt's **Details** show the whole entry the booklet prints for it (the area's listing, or the statewide table row),
not just the one line the hunt came from, with that line marked. The badges and data lines on cards stay as they are.

## 1. What exists today

- **Each hunt keeps one line of the booklet.** `source_text` and `source_page` are stored on `hunts`
  (`API/src/infra/db/sqlite/schema.ts`), exported in the seed (`API/seed/hunts-YYYY.json`), and returned in `HuntDto`.
  For a WMA hunt that line is only the bullet: Allatoona WMA's 2025 firearms hunt reads `"HC Oct. 18-31"` (page 30).
  The area's name, its icons (`C HC`), acres and phone, the `DEER & BEAR` / `FIREARMS` box it sits in, and the
  `AREA NOTES` are all lost.
- **Where it shows:** `HuntCard`'s Details (`Web/src/components/results/HuntCard.tsx`) end with
  "Booklet (PDF page 30): HC Oct. 18-31". The desktop table and the area page's season rows show no booklet text;
  the area page's Notes tab lists `bag_limit_notes` and the booklet pages (`Web/src/components/area/AreaNotes.tsx`).
- **The parser already walks every listing line in order.** `parseListings` (`API/src/parser/listings.ts`) reads
  each page's lines in reading order (`readingOrderLines`, `parser/layout.ts`: text, items with x/y/size/font, and the
  column block) and runs a state machine over them: area header, icon line, info line (acres, phone), species and
  weapon boxes, `»` hunt lines, `AREA NOTES`, `DIRECTIONS`, skipped boxes (dog training, ranges). It keeps
  `AreaState.allText` (every line of the area) but throws it away in `closeArea`; `ParsedArea` keeps only name, type,
  pages, tags and counts. Icons are glyphs of icon fonts (`Q`, `b`, `HC`), decoded by the legend
  (`parser/legend.ts`).
- **Statewide and zone hunts** come from tables (`parser/statewide.ts`, `parser/table.ts`): each `ParsedTable` has a
  `title` ("YELLOW", "EXTENDED ARCHERY SEASON"), rows with cells, and `notes`.
- **LLM rows** (gap filling, `services/fill-gaps.ts`) carry the printed line as `source_text` but no position. 2026
  used one LLM call; 2023–2025 used none.
- **Imports:** `npm run verify-booklets` extracts, verifies and imports a booklet from `API/data/*.pdf` (gitignored),
  then `db:seed -- --export` writes the seed. **Start-up seeds only hunt years the database lacks**
  (`seedMissingSeasons`, `services/seed.ts`), so a changed `hunts-YYYY.json` never reaches an existing database.
- **Re-import rule:** hunt ids are stable within a database but not across fresh seeds; staff rows
  (`origin='manual'`) are never changed by an import and remember their booklet values in `imported_json`.
- **Fixtures:** `API/test/fixtures/2023`, `2024` and `2025` hold every page's text items (`npm run dump-text`), so
  listings for those years can be tested without the PDFs. 2026 has no full set.
- **PDF downloads** from DNR and eRegulations were refused from the cloud before, so the booklets live on the owner's
  workstation only.
- **DESIGN.md rule 5:** "Keep the path from any hunt to its booklet page and source text."

Seasons held: 2023 (2,272 hunts, 217 places), 2024 (2,092, 218), 2025 (2,182, 206), 2026 (4,890, 229).

## 2. Text or a picture of the listing

|                                    | **Text excerpt** (recommended)                                                 | **Image snapshot**                                                                                                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How it's made                      | Kept from the lines the parser already reads; no new dependency                | Render pages with pdf.js in Node (`@napi-rs/canvas`, already in the lockfile as pdf.js's optional dependency, prebuilt, no install script), crop each listing's boxes, encode WebP |
| Listings over columns and pages    | Natural: the lines are already in reading order                                | Several crops per listing, stitched; neighbouring areas share a column, so crops must stop at the next header                                                                      |
| Mark the hunt's own line           | Yes, by line index                                                             | Only by drawing a box on the picture                                                                                                                                               |
| Phones, dark mode, zoom            | Reflows to any width, follows the theme, readable outdoors (rule 6)            | Fixed-width print column, white page at night, pinch to read                                                                                                                       |
| Screen readers, find in page, copy | Yes (rule 7)                                                                   | No (alt text can't hold the listing)                                                                                                                                               |
| Size                               | ≈ 220 listings × ~1.5 KB ≈ 0.4 MB a year of JSON                               | ≈ 220 listings × ~40–60 KB ≈ 10–15 MB a year; ≈ 50 MB in git for four years, growing yearly                                                                                        |
| Faithfulness                       | Words exactly as printed; layout simplified; icons shown as their legend names | Exactly as printed, icons included                                                                                                                                                 |
| Risk                               | A reading-order slip shows a line in the wrong place (tested against fixtures) | A crop cuts a line or catches the next area or an advert; legal question of republishing the publisher's page art                                                                  |

**Recommendation: text.** It reuses what the parser already reads, costs no native dependency, works on phones, at
night and with screen readers, and can mark the hunt's own line. The one thing a picture does better, the icons,
the text keeps by naming each icon from the booklet's own legend ("Q" → "Quota", shown as a small badge), which is
clearer than the glyph. Staff also get a picture of the printed page (section 9), where it helps check
the parser.

## 3. What the hunter sees

- **Card Details** (phones and the list view): the last line "Booklet (PDF page 30): HC Oct. 18-31" becomes a
  **"From the booklet"** block, page label first ("2025–2026 booklet, page 30" or "pages 30–31"), then the listing:
  - the area name as printed, its icons as small outlined badges with their legend names, acres and phone;
  - each box heading (`DEER & BEAR`, `TURKEY`) as a small heading, weapon labels (`ARCHERY`, `FIREARMS`) in bold;
  - hunt lines as a list, **the hunt's own line highlighted** (accent background, `aria-current="true"`, "This hunt"
    visually hidden); when one bullet makes several of our rows (Deer and Bear both from `» Sept. 13-Oct. 17`), the
    same line is highlighted for each;
  - `AREA NOTES` and other prose as paragraphs. `DIRECTIONS` collapse behind "Directions" (decided; long and rarely
    needed from a hunt card; the area page shows them).
  - It loads when Details opens (a short skeleton), so searches don't grow.
- **Statewide and zone hunts:** the table's title, its column headings and the hunt's row (all of it, as printed),
  then the table's notes.
- **Desktop table and area page season rows:** a small "Booklet" button (icon with a label for screen readers) opens
  the same block in a modal.
- **Area page, Notes tab:** the full listing(s) for the land's places that season, in booklet order, replacing the
  notes list (the notes are inside the listing). Sub-areas listed under other names show each listing.
- **Fallbacks:** a hunt without an excerpt (an LLM row with no position, a staff-added hunt, a year not yet
  re-extracted) shows today's line: "Booklet (PDF page N): …". A **staff-edited** hunt shows the listing with a note
  "Staff corrected this hunt; the booklet printed:" above it (rule 5: the booklet stays the authority, and staff edits
  stay visible).
- **Not changed:** card badges, the two-line data budget, the table's columns.

## 4. Design choices

1. **One excerpt per listing, not per hunt.** Allatoona WMA's listing holds about 12 of our rows; storing it once and
   pointing hunts at their lines keeps it small and lets the area page show the same thing.
2. **Kept as typed lines, not HTML or Markdown.** Each line is `{ kind, text, page, box }` with kind one of `title`,
   `icons`, `info`, `box`, `label`, `hunt`, `heading` (AREA NOTES, DIRECTIONS…), `body`. Icons are
   `{ glyph, name }` from the legend. The Web decides the look; nothing from the PDF is rendered as markup, so no
   escaping risk. `box` is the line's rectangle on the page in PDF points (`[x, y, width, height]`, from the layout
   items), used only by the staff page picture (section 9). Statewide tables are
   `{ kind: 'table', title, headings, rows, notes }`, each row with its `box`.
3. **Kept beside the hunts, linked by the hunt's identity, not its id.** Hunt ids differ between databases, so the
   seed links an excerpt line to `(location_type, location_name, animal, weapon_type, start_date, end_date)`, the
   identity the re-import matcher already uses. A relink after every import and seed load (like
   `relinkHarvestStats`) resolves it to hunt ids. Staff rows match by `imported_json` (what they were edited from).
4. **Its own seed file, loaded when it changed.** `seed/booklet-YYYY.json` with the booklet's `sha256`. Start-up
   loads a file whose hash differs from the one stored (as `land-shapes.geojson` does), so existing databases get
   the excerpts without re-seeding hunts. A file whose booklet `sha256` differs from `hunts-YYYY.json`'s is refused
   (the excerpts must come from the same PDF as the hunts).
5. **No re-import of hunts.** Extracting excerpts runs triage and the parsers only: no LLM, no verification gate on
   hunts, no change to hunt rows, ids, marks or staff edits. Future booklet imports write both in one run.
6. **Fetched on demand.** `HuntDto` gains only `has_excerpt: boolean`; the text comes from its own endpoint when
   Details opens, cached for good (the excerpt changes only with a booklet).

## 5. Build

### API

1. **Parser** (`parser/listings.ts`): give `AreaState` a `lines: ExcerptLine[]` filled in `processLine` with the line's
   kind (the classification it already makes), its text, page and, for `hunt` lines, an index. Each `DraftHunt` from
   a listing gets `excerpt: { area_key, line }`. Header icon lines keep their glyphs and the legend's names.
   Cross-referenced areas ("same season dates and regulations as X") get their own short listing plus X's lines,
   marked as copied. `ParsedArea` returns the lines; `ListingParseResult` gains `listings`.
2. **Tables** (`parser/statewide.ts`): each draft from a table row gets `excerpt: { table, row }`; `ParsedTable`
   is turned into a table excerpt (title, headings, rows, notes).
3. **Domain** (`domain/booklet.ts`): `BookletExcerptSchema` (listing or table), `BookletSeedSchema`
   (`{ format, seasonStartYear, source: { file, sha256 }, excerpts: [{ key, page_from, page_to, body }],
links: [{ identity, excerpt, lines }] }`), port `BookletStore` in `stores.ts`.
4. **Storage** (migration `0028_booklet_excerpts.sql`, `npm run db:generate`):
   - `booklet_excerpts`: `id`, `season_start_year`, `key` (area key or `table:<page>:<n>`), `location_type`,
     `title`, `page_from`, `page_to`, `body_json`; unique `(season_start_year, key)`.
   - `hunt_excerpts`: `hunt_id` (primary key, cascade on delete), `excerpt_id` (cascade), `lines_json` (line indexes).
   - `booklet_seeds`: `season_start_year` (primary key), `file`, `sha256`, `seed_sha256`, `loaded_at`.
   - `absorbHunts` moves `hunt_excerpts` too (the re-import rule: every table keyed by hunt id).
5. **Service** (`services/booklet.ts`): `storeBooklet(season, seed)` replaces that year's excerpts in one
   transaction, then `relinkBooklet(stores, season)` matches each link's identity to hunt ids (exact match first;
   staff rows by `imported_json`); it reports links that found no hunt and hunts left without an excerpt.
   `relinkBooklet` also runs after every booklet import, seed load, and staff create/update/revert/accept (as
   `relinkHarvestStats` does).
6. **Seed files** (`infra/data/booklet-files.ts`): read and write `seed/booklet-YYYY.json` (one excerpt per line, as
   the other seeds). Start-up (`bootstrap.ts`) loads each file whose hash changed (`seedBooklets`).
   `db:seed -- --export` writes them back with the hunts.
7. **Import:** `pipeline.ts` returns the listings and tables; `persistExtraction` (`services/import-booklet.ts`)
   stores them in the same run as the hunts. `verify.ts` gains a warning (not a failure) for parser hunts with no
   excerpt line.
8. **Command** `npm run extract-booklet -- <pdf> [--no-save]` (`cli/extract-booklet.ts`, like `extract-zones`):
   loads the PDF, checks its `sha256` against that year's `hunts-YYYY.json`, runs triage and both parsers, stores the
   excerpts (after a backup), relinks, prints coverage (hunts with an excerpt by location type and origin, links that
   matched nothing, the 10 longest listings), and writes `seed/booklet-YYYY.json`.
9. **HTTP:** `GET /api/hunts/:id/booklet` (public, declared after the named routes; `IdParamSchema`) returns
   `HuntBookletDto` = `{ season, file, excerpt, lines, staff_edited }` or 404 when none; ETag with
   `Cache-Control: no-cache`. `GET /api/public-lands/:id/booklet?season=` returns the land's excerpts in booklet
   order. `HuntDto.has_excerpt` (one batch lookup per page). Both DTOs exported from `http/rpc.ts`. The CSV/Excel
   export keeps `source_text` as it is.
10. **Tests:** parser tests over the 2023–2025 fixtures (Allatoona 2025: lines in order, the firearms hunt's line
    marked, icons named, a listing that continues on the next column and page, a cross-reference, a skipped dog
    training box); table excerpts; the seed rule (loads when changed, refuses another booklet's sha); relink (exact,
    staff by `imported_json`, absorbed rows move); the routes (404, ETag, DTO shape).

### Web

11. `useHuntBooklet(id, enabled)` (key `['hunt-booklet', id]`, `staleTime: Infinity`) and `useLandBooklet(id,
season)` in `src/api/queries.ts`; both keys join `refreshAfterWrite`.
12. `src/booklet/excerpt.ts` (pure, unit-tested): page label, which lines to highlight, grouping lines into boxes,
    directions folded.
13. `src/components/booklet/BookletExcerpt.tsx` (listing and table), `BookletButton.tsx` (modal for the table and
    season rows). `HuntCard` swaps its last Detail for it when `has_excerpt`, else keeps today's line.
14. Area page Notes tab uses `useLandBooklet` and `BookletExcerpt`; `AreaNotes` keeps its notes list as the fallback
    for years without excerpts.
15. Tests: component tests with msw (highlight, `aria-current`, fallback line, staff note, directions toggle);
    e2e: open Details on a known 2025 hunt (`when=any`) and see its listing; a phone screenshot
    `booklet-excerpt-phone.png` for DESIGN.md.

### Docs

16. DESIGN.md (card Details, table button, Notes tab, rule 5 wording), both CLAUDE.md files (tables, seed rule,
    command, endpoints), README's yearly import (`verify-booklets` now stores the excerpts too, and the seed export
    writes `booklet-YYYY.json` to commit beside `hunts-YYYY.json`; `extract-booklet` is for years imported before).

## 6. Re-running for every year held (on the workstation)

The booklets are only on the owner's machine and DNR's hosts refused cloud downloads, so this runs locally. No Gemini
key is needed and no hunt changes.

```sh
cd API
npm run extract-booklet -- "data/2023-2024 Hunting and Fishing Regulations.pdf"
npm run extract-booklet -- "data/2024-2025 Hunting and Fishing Regulations.pdf"
npm run extract-booklet -- "data/2025-2026 Hunting and Fishing Regulations.pdf"
npm run extract-booklet -- "data/2026-2027 Hunting and Fishing Regulations.pdf"
git add seed/booklet-2023.json seed/booklet-2024.json seed/booklet-2025.json seed/booklet-2026.json
```

- Each run refuses a PDF whose `sha256` isn't the one in that year's `hunts-YYYY.json` (a re-downloaded booklet
  may differ: then the hunts need `verify-booklets` first).
- Check each run's coverage: every parser hunt should have an excerpt; LLM rows (one in 2026) and staff-added hunts
  may not, and show today's line.
- Spot-check a few listings in the app against the PDF: one that spans two columns, one across a page, a VPA, a zone
  table.
- The cloud can build and test everything except the 2026 file, since 2023–2025 page fixtures are committed. If the
  owner prefers, the 2026 pages can be dumped with `npm run dump-text` and committed as fixtures too.

Order: the build PR ships the code with the four seed files (generated locally); without them, everything falls back
to today's line.

## 7. Steps

1. Parser and tables keep their lines, with fixture tests (API step 1–2, 10).
2. Storage, seed files, relink, command, import (API 3–8). Run section 6 locally and commit the four seed files.
3. Endpoints and `has_excerpt` (API 9).
4. Web: card Details, table and season-row button, Notes tab (Web 11–15).
5. Docs (16). One PR, `feat/booklet-excerpt`, or two (API with seeds, then Web) if the first grows large.
6. Staff page picture (section 9), its own PR `feat/booklet-page-picture` after the first.

## 8. Decisions and open questions

Decided by the owner (Dec 7, 2026):

1. **Directions** are folded behind "Directions" on the hunt card (section 3).
2. **Searching the listing text** is not wanted; no later filter.

3. **Page picture for staff** is wanted, drawn and stored during the import (Dec 7, 2026): see section 9.

## 9. Staff page picture

Staff need a way to check the parser's text against the print without opening the PDF and paging to it. The admin
hunt edit page shows the printed page beside our hunt and its excerpt, with the hunt's line boxed. Hunters never see
it. **The pictures are drawn once, during the booklet import, and stored** (owner's decision, Dec 7, 2026); serving
one is reading a file.

### What staff see

- **Admin hunt edit page** (`pages/admin/hunts/`): a **Booklet** panel beside the form, with two tabs: **Our text**
  (the same `BookletExcerpt` hunters see) and **Printed page** (the stored picture, lazy). The hunt's line has an
  accent rectangle drawn over it; a listing over several pages has a page switch ("Page 30 · 31"). Zoom in and out,
  and "Open full size" in a new tab.
- A staff-edited hunt shows the booklet's line (what it was edited from), so the edit and the print sit side by side.
- **No pictures on this server** for that year: "This server has no page pictures for the 2025–2026 booklet. Attach
  its PDF on Booklet imports." with a link.
- **Booklet imports** (`/admin/imports`): each hunt year shows its page pictures ("84 pages"), with **Attach PDF** for
  a year without them.

### How it works

1. **Draw the pages during the import.** After a booklet passes verification, the import renders every page of the
   PDF with pdf.js and `@napi-rs/canvas` at 2× (about 1150 × 1500 px for the 576 × 756 pt page), encodes each as
   WebP (quality 80, about 150–250 KB) and stores it. This runs in `persistExtraction` (`services/import-booklet.ts`),
   so the admin upload (`POST /api/admin/imports`), `verify-booklets` and `extract-booklet` all do it. Pages are drawn
   one at a time to keep memory flat; a page that fails to draw is a report warning, not a failed import. A booklet
   whose pictures are already stored (same `sha256`) is skipped.
2. **Where they're stored.** Files in the source archive (`SourceArchive.put`), key
   `booklet/<sha256>/page-NNN.webp`, beside the PDF itself (`raw/booklet/<sha256>.pdf`): the folder
   `API/data/source-archive/` today (git-ignored), S3 once the [source archive plan](2026-12-source-archive-s3.md)
   lands. Not in SQLite: about 15 MB a booklet would bloat the database and its Litestream backups. Not in git: they
   would add about 15 MB every year. A table `booklet_pages` (`season_start_year`, `page`, `sha256`, `width`,
   `height`, `bytes`; primary key `(season_start_year, page)`) records what is stored, and is replaced with the
   year's next import.
3. **Years imported before** (every year today): `extract-booklet` draws and stores them on the workstation along with
   the excerpts. The production server gets its own with **Attach PDF**: `POST /api/admin/booklets/:season/pdf`
   (multipart; permission `import: ['run']`, the same as booklet uploads; audited `booklet.attach`; counts toward the
   10-an-hour upload limit) stores the PDF and draws the pages, without touching hunts or excerpts. It is refused
   unless its `sha256` is the one the year's hunts came from (`imports.file_sha256` / the seed's `source.sha256`), so
   the picture always matches our text.
4. **Serve a page.** `GET /api/admin/booklets/:season/pages/:page` (permission `hunt: ['read']`, under `requireStaff`
   like every admin route) streams the stored WebP. `Cache-Control: private, max-age=86400` and an ETag of `sha256` +
   page. Unknown page or none stored: 404.
5. **Box the hunt's line.** `AdminHuntDetailDto` gains `booklet` (the excerpt with each line's `box` and the hunt's
   line indexes) and `booklet_pages` (`{ count, width, height }` or null). The Web scales the PDF-point box to the
   picture and draws it as an absolutely placed outline over the `<img>`, so the stored picture stays clean and one
   page serves every hunt on it.
6. **Dependency:** declare `@napi-rs/canvas` as a direct dependency of `API` (it is already installed as pdf.js's
   optional one, with prebuilt binaries for Windows, Linux and the Docker image, and no install script to approve).
   Check `npm approve-scripts --allow-scripts-pending` shows nothing new.
7. **Web:** `useBookletPages()` and `adminWrites.attachBookletPdf` in `src/admin/api.ts` (keys under `'admin'`);
   `BookletPagePicture` (`pages/admin/hunts/`, lazy) and `src/admin/booklet.ts` (pure: scale a box, the page list of a
   listing).
8. **Tests:** draw a small PDF built with pdf-lib (as `test/helpers/bear-pdf.ts` does) through the import and check
   that each page is stored, is WebP of the expected size and isn't blank; a second import of the same file draws
   nothing; Attach refuses another booklet's sha and over-limit uploads; 404 with none stored; the admin route walk
   covers the new routes on its own; a component test for the box placement; e2e checks the "no pictures" state and
   the Our text tab (the committed fixtures are text, not PDFs).
9. **Docs:** DESIGN.md (admin hunt page, Booklet imports), API/CLAUDE.md (archive keys, table, routes, drawing in the
   import), README (attach each year's PDF on the production server once).

### Workstation and server steps

- Section 6's `extract-booklet` runs also draw and store each year's pages locally (a few minutes a booklet).
- On the production server, attach the four PDFs once on Booklet imports. Later years need nothing extra: their
  admin upload draws the pages.
