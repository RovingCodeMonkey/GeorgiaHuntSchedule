# Plan: staff page picture for booklet hunts

Status: **Done** (Dec 18, 2026), as `feat/booklet-page-picture` (migration `0038_booklet_pages.sql`). Split from
[Booklet listing in hunt details](2026-12-booklet-excerpt.md) (PR #103, sections 1–8).

> Historical record, kept for why the page pictures work the way they do. The current rules are in
> [DESIGN.md](../../DESIGN.md) ("Hunt edit", "Booklet imports") and
> [docs/architecture/api-domain-features.md](../architecture/api-domain-features.md#booklet-page-pictures-staff).

Staff need a way to check the parser's text against the print without opening the PDF and paging to it. The admin
hunt edit page shows the printed page beside our hunt and its excerpt, with the hunt's line boxed. Hunters never see
it. **The pictures are drawn once, during the booklet import, and stored** (owner's decision, Dec 7, 2026); serving
one is reading a file.

## 1. What staff see

- **Admin hunt edit page** (`pages/admin/hunts/`): a **Booklet** panel beside the form, with two tabs: **Our text**
  (the same `BookletExcerpt` hunters see) and **Printed page** (the stored picture, lazy). The hunt's line has an
  accent rectangle drawn over it; a listing over several pages has a page switch ("Page 30 · 31"). Zoom in and out,
  and "Open full size" in a new tab.
- A staff-edited hunt shows the booklet's line (what it was edited from), so the edit and the print sit side by side.
- **No pictures on this server** for that year: "This server has no page pictures for the 2025–2026 booklet. Attach
  its PDF on Booklet imports." with a link.
- **Booklet imports** (`/admin/imports`): each hunt year shows its page pictures ("84 pages"), with **Attach PDF** for
  a year without them.

## 2. How it works

1. **Draw the pages during the import.** After a booklet passes verification, the import renders every page of the
   PDF with pdf.js and `@napi-rs/canvas` at 2× (about 1150 × 1500 px for the 576 × 756 pt page), encodes each as
   WebP (quality 80, about 150–250 KB) and stores it. This runs in `persistExtraction` (`services/import-booklet.ts`),
   so the admin upload (`POST /api/admin/imports`), `verify-booklets` and `extract-booklet` all do it. Pages are drawn
   one at a time to keep memory flat; a page that fails to draw is a report warning, not a failed import. A booklet
   whose pictures are already stored (same `sha256`) is skipped.
2. **Where they're stored.** Files in the source archive (`SourceArchive.put`), key
   `booklet/<sha256>/page-NNN.webp`, beside the PDF itself (`raw/booklet/<sha256>.pdf`): the folder
   `API/data/source-archive/` today (git-ignored), S3 once the [source archive plan](../plans/2026-12-source-archive-s3.md)
   lands. Not in SQLite: about 15 MB a booklet would bloat the database and its Litestream backups. Not in git: they
   would add about 15 MB every year. A new table `booklet_pages` (migration `0038_booklet_pages.sql`, or the next free
   number if another migration lands first; columns `season_start_year`, `page`, `sha256`, `width`, `height`, `bytes`;
   primary key `(season_start_year, page)`) records what is stored, and is replaced with the year's next import.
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
   Check `package-lock.json` and root `package.json` `allowScripts` show nothing unapproved.
7. **Web:** `useBookletPages()` and `adminWrites.attachBookletPdf` in `src/admin/api.ts` (keys under `'admin'`);
   `BookletPagePicture` (`pages/admin/hunts/`, lazy) and `src/admin/booklet.ts` (pure: scale a box, the page list of a
   listing).
8. **Tests:** draw a small PDF built with pdf-lib (as `test/helpers/bear-pdf.ts` does) through the import and check
   that each page is stored, is WebP of the expected size and isn't blank; a second import of the same file draws
   nothing; Attach refuses another booklet's sha and over-limit uploads; 404 with none stored; the admin route walk
   covers the new routes on its own; a component test for the box placement; e2e checks the "no pictures" state and
   the Our text tab (the committed fixtures are text, not PDFs).
9. **Docs:** [DESIGN.md](../../DESIGN.md) (admin hunt page, Booklet imports),
   [docs/architecture/api-domain-features.md](../architecture/api-domain-features.md) (archive keys, table, routes,
   drawing in the import), [docs/architecture/web-features.md](../architecture/web-features.md), and
   [README.md](../../README.md) (attach each year's PDF on the production server once).

## 3. Workstation and server steps

- Run `npm run extract-booklet` locally for each booklet year (`2023`–`2026`) to draw and store page images beside the
  already-extracted excerpts (`API/data/source-archive/booklet/<sha256>/page-NNN.webp`).
- On the production server, attach the four PDFs once on Booklet imports (`/admin/imports`). Later years need nothing
  extra: their admin upload draws the pages.

## How the build differed

- **No new store.** The page rows sit behind the existing `BookletStore` (`pages`, `pageCounts`, `replacePages`), since
  they belong to the same booklet year as the excerpts.
- **`SourceArchive.putAt(key, bytes)`.** The archive took only `raw/<source>/<sha256>.<ext>` keys, named by their own
  hash. Pages are named by their booklet's hash, so the archive gained `putAt` with a key check (`isArchiveKey`) that
  accepts the raw keys and `booklet/<sha256>/page-NNN.webp`, and nothing else. The PDF itself is archived at
  `raw/booklet/<sha256>.pdf`.
- **Bigger pictures than planned.** At 2× a 576 × 756 pt page is 1152 × 1512 px and about 280 KB as WebP at quality 80
  (the plan guessed 15 MB a booklet; the 2026 booklet's 92 pages are about 25 MB). Smaller scales blurred the
  print's 7 pt text at zoom, so 2× stayed. Drawing takes about 0.75 s a page.
- **The box rule.** A line's `box` is `[x, last line's baseline, width, height]`, where the height spans every wrapped
  line. Padding it evenly overlapped the line above, and a descent of a quarter of the height clipped the first line of
  wrapped entries. The outline that matched the 2026 print (checked by eye on page 40) runs from 1 pt below the box's
  top to 2 pt under the baseline, with 2 pt each side (`boxOnPicture` in `Web/src/admin/booklet.ts`).
- **`GET /api/admin/booklets`** lists each hunt year's picture count and whether this server can draw at all
  (`drawing`), so Booklet imports hides Attach PDF on a server without a source archive.
- **Cache header.** The admin router sets `Cache-Control: no-store` on every response; it now leaves the page route's
  `private, max-age=86400` (`BOOKLET_PAGE_CACHE`) in place, and only that value.
- **e2e.** The committed fixtures are text, so the e2e servers have no pictures; the component tests cover the
  "no pictures" state, the Our text tab, the page switch and the box placement instead of a new e2e check.
