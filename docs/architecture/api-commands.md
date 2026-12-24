# API Data and Maintenance Commands

Run these from `API/`. The everyday ones (`dev`, `check`, `test`) are in [API/AGENTS.md](../../API/AGENTS.md). Paths starting with `seed/`, `data/` or `test/` are in `API/`.

- `npm run verify-booklets -- [--only=2025] [--no-llm] [--verbose]`: extract, verify, write `data/<name>-output.{xlsx,md}`, and **import only verified seasons**.
- `npm run db:seed` / `npm run db:seed -- --export [--season=2026]`: load missing seeded hunt years (and import a held year again when its file changed since it was loaded, `seed_files` key `hunts-YYYY`, but only while the year's latest import read the same booklet as the file: a newer booklet staff uploaded is never overwritten; rows the file dropped stay, as in any re-import) or export booklet/excerpt/rut/feral-hog/land-change seeds (rule-made hunts `hog-rule`/`corps-rule` never export). Full yearly workflow is in [README](../../README.md).
- **Additional data & maintenance CLIs:**
  - `npm run extract -- <pdf> [--force]`: one-off import writing an output file; stores only a booklet that passes verification (`--force` overrides, exit 1 when refused).
  - `npm run extract-booklet -- <pdf> [--no-save]`: build booklet excerpts from PDF into `seed/booklet-YYYY.json` ([Booklet excerpts](api-domain-features.md#booklet-excerpts)); saving also draws the staff page pictures into the source archive ([Booklet page pictures](api-domain-features.md#booklet-page-pictures-staff)).
  - `npm run import-locations [csv]` / `npm run import-lands [-- --dry-run]`: import owner locations CSV or rebuild `seed/public-lands.json` ([Public lands](api-domain-features.md#public-lands)).
  - `npm run relink-lands [-- --dry-run]`: give committed hunt seeds the lands and counties an import would (never the dates), after `public-lands.json` or `LAND_LINK_VERSION` changes ([Land links](api-domain-features.md#land-links)).
  - `npm run import-geometries -- <file.geojson>`: upload staff area polygons.
  - `npm run import-land-shapes [-- --no-save] [--cache <file>]`: fetch DNR/FWS/DoD/PAD-US boundaries & designated areas into `seed/land-{shapes,areas}.geojson` ([Land outlines](api-domain-features.md#land-outlines)).
  - `npm run import-corps-maps -- --maps <folder> [--land "<land>"] [--no-fetch] [--dry-run]`: extract USACE GeoPDF/fitted/ArcGIS hunting areas into `seed/corps-hunting-areas.geojson` ([Corps hunting areas](api-domain-features.md#corps-of-engineers-lakes-and-hunting-areas)).
  - `npm run extract-zones -- <pdf> [--page N] [--force]`: store deer/bear zone maps into `seed/{deer,bear}-zones-YYYY.json` and rebuild Corps hunts ([Zone maps](api-domain-features.md#zone-maps)).
  - `npm run import-turkey`, `npm run import-wma-info`, `npm run import-harvest`: fetch and apply DNR Game Check turkey, WMA info, or WMA harvest summaries ([Data sources](api-data-sources.md)).
  - `npm run data:check [-- --source=cwd] [--force]`: run due daily source checks now (stages changes only).
  - `npm run antler-test`: the leave-one-out test every antler estimate must pass; prints each method's average miss ([Trophy antlers](api-data-sources.md#trophy-antlers-and-the-deer-registry)).
  - `npm run db:generate` / `npm run db:migrate [-- --check]` / `npm run db:backup [-- --to <file.db>]`: Drizzle migrations (`--check` lists pending ones without applying them, exit 10 when there are some) and online SQLite backups (never migrate: `openSqlite(path, { migrate: false })`). In production these run as `node dist/cli/<name>.js` (README "Deploying").
  - `npm run dump-text`, `npm run plan -- <pdf>`, `npm run recommend -- --lat=… --lon=… --animal=Deer`, `npm run user:invite -- --email <e> [--name <n>] [--email …] [--role admin]` (several `--email`s invite several people in one run; `--name` defaults to the part before `@`).
  - `npm run user:dev-admin [-- --email <e>]` / `npm run user:totp [-- --email <e>]`: a local admin with the authenticator app on, and its current code (refused on production sites). `npm run user:reset-mfa -- --email <e>`: remove an account's app after a lost phone or a changed `BETTER_AUTH_SECRET` (works in production; see [MFA recovery](api-auth-and-social.md#auth-and-permissions)).
