# Georgia Hunting Seasons

Search every hunting season in Georgia's annual hunting regulations booklet by animal, weapon, place, date and
distance, on a phone, tablet or PC.

- **`API/`**: Node + Hono. It extracts the Georgia DNR booklet PDF into structured hunts (a deterministic parser,
  with optional Gemini gap filling), verifies the result against the PDF, stores it in SQLite and serves search.
- **`Web/`**: React + Mantine + MapLibre. It offers a list, a map, or both, with filters kept in the URL so searches can be shared.
  Each public land has an area page (map, this year's seasons on a timeline, past harvest), and a harvest results page
  shows Georgia DNR's check-in results season by season.

The design brief for visual work is [DESIGN.md](DESIGN.md). Working notes for coding agents (Claude Code, Gemini CLI, Antigravity) are in
[AGENTS.md](AGENTS.md), [API/AGENTS.md](API/AGENTS.md) and [Web/AGENTS.md](Web/AGENTS.md), with detailed feature references under
[`docs/architecture/`](docs/architecture/README.md). Planned work and its status is in
[docs/plans](docs/plans/README.md); finished plans and decision logs are in [docs/history](docs/history/README.md).

## Getting started

Requires Node 24 or later (`.nvmrc`; the API uses Node 24 features).

```sh
npm install        # once, at the repo root (npm workspaces)
npm run dev        # API on :3000, Web on http://localhost:5173
```

Open http://localhost:5173. In a git worktree the ports differ (each worktree has its own; `npm run ports` shows them),
so several checkouts can run at once. `npm run stop` stops what this checkout started.

**No setup is needed for data.** The hunt data is committed in [`API/seed/`](API/seed), one file per hunt year
(`hunts-2026.json` is the 2026–2027 season). On start-up the API creates `API/data/hunts.db` and loads any seeded year
the database doesn't have yet. Public lands come from the committed `API/seed/public-lands.json` (falling back to
`API/data/ga-locations-2026.csv` if absent).

To seed without starting the server, or to see which years the database holds:

```sh
cd API
npm run db:seed
```

### Configuration (optional)

Copy `API/.env.example` to `API/.env` to change settings. Every value has a default, and a blank value counts as unset.

- `GEMINI_API_KEY` is needed only to _import_ booklets with LLM gap filling. Search never needs it.
- `BETTER_AUTH_SECRET` (32+ characters) turns on sign-in and the admin area. Without it, every admin endpoint returns 404.
- `ASSISTANTS=on` mounts the `/mcp` endpoint for AI assistants (off by default). To test it from Claude or ChatGPT locally,
  set `ASSISTANTS=on` and `APP_URL=https://<tunnel-host>` in `API/.env`, run `npm run build` and `npm start`, and expose the
  API port through a temporary HTTPS tunnel — see
  [Testing AI assistants through a tunnel](docs/architecture/local-development.md#testing-ai-assistants-through-a-tunnel).
- `CONTACT_EMAIL` is where visitors write to. The About, Privacy and Terms pages show it, and "Report a problem" writes to it. Without
  it the site names no address and has no such link.
- `TRIP_PHOTOS_DIR` (local folder, default `data/trip-photos`) or `TRIP_PHOTOS_BUCKET`, `TRIP_PHOTOS_ACCESS_KEY_ID`, and
  `TRIP_PHOTOS_SECRET_ACCESS_KEY` (private, encrypted, unversioned S3 bucket `ga-hunts-trip-photos`) store trip photos.

### Sign-in and the admin area

Anyone can create an account (`SIGNUP_MODE=open`, the default): the header's **Sign in** button leads there, and the emailed
link signs them in. Staff are always invited. To let in the first administrator:

```sh
cd API
# in API/.env: BETTER_AUTH_SECRET=<openssl rand -base64 32>
npm run user:invite -- --email you@example.org --name "Your Name"
```

Links in emails start with `APP_URL`, which defaults to the dev site (`http://localhost:5173`, `npm run dev`). If you
run the built app with `npm start`, set `APP_URL=http://localhost:3000` in `API/.env` first (in a worktree, the API port
`npm run ports` shows).

1. Open the printed link and choose a password (15+ characters). In development, emails are written to the API log
   instead of being sent.
2. Set up an authenticator app from your account page. The admin area stays closed until you do.
3. Invite other staff from the admin area.

#### A local admin for development and testing

On your own machine you don't need an invite or a phone:

```sh
cd API
npm run user:dev-admin   # prints the email (admin@localhost.test), a password and the app key
npm run user:totp        # prints the current 6-digit code
```

Sign in with the email and password, then paste the code. Run `user:dev-admin` again to reset the password and the app
(`--email` picks another account; both commands take it). Both are refused on a production site (`NODE_ENV=production`
or an `https` `APP_URL`). There is no setting to skip MFA.

#### Locked out of the admin area

- **Lost the phone with the authenticator app:** on the server, run
  `npm run user:reset-mfa -- --email you@example.org` (in `API/`). It removes the app and backup codes, signs the
  account out everywhere and is written to the audit log. The next sign-in sets up the app again. It works in
  production, because whoever can run commands on the server already holds the database and the secret.
- **Changed `BETTER_AUTH_SECRET`:** stored authenticator keys are encrypted with it, so codes stop working. The API
  names each affected account in its start-up log, and the code page says to ask an administrator. Either put the old
  secret back, or reset each account's app with `user:reset-mfa`. To change the secret without breaking anyone's
  app, keep `BETTER_AUTH_SECRET` at the old value and add the new one as `BETTER_AUTH_SECRETS=2:<new secret>` (newest
  first, comma-separated). Changing the cookie-signing secret this way may sign everyone out once.

Optional settings, all in `API/.env.example`:

- **Google / Microsoft sign-in:** `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID` and
  `MICROSOFT_CLIENT_SECRET`. Register the redirect URI `<APP_URL>/api/auth/callback/google` (or `/microsoft`).
- **Production:** `NODE_ENV=production` requires an `https` `APP_URL` and `SMTP_URL`.
  - Run behind a reverse proxy that terminates HTTPS and sets `X-Forwarded-For`; sign-in and public rate limits key on it.
    Put the proxy's address in `TRUSTED_PROXIES`. From any other address the header is ignored (it could be forged),
    and every client behind an unlisted proxy shares one rate-limit bucket.
- **Closing registration:** set `SIGNUP_MODE=invite`. The Sign in button and the "Create an account" page go, and only
  invited people get an account; staff sign in through `/admin`. With `approval`, an admin approves each new account.

### Production

```sh
npm run build
npm start          # one server on :3000: API plus the built Web app
```

### Deploying

The root `Dockerfile` builds one image with the API and the Web app. [`deploy/`](deploy/compose.yaml) runs it on a server with
Docker: HTTPS (Caddy), a continuous copy of the database to S3 (Litestream), and `deploy.sh`, which puts a release on and takes
it back if it isn't healthy. The settings are in `deploy/.env.example`. The AWS server and what it needs are described in
[`infra/terraform/`](infra/terraform/README.md), and aren't running yet
([plan](docs/plans/2026-12-aws-deployment.md)). **What to do with the live server** (first deploy, uptime check, rebuild, going back)
is in the [runbook](docs/ops/runbook.md). Every merge into `main` publishes an image to GitHub's registry
([`release.yml`](.github/workflows/release.yml)); once there is a server, it is deployed too. However it is run:

- **One server process, one persistent disk.** The database is SQLite (`API/data/hunts.db`, WAL mode). Run a single
  instance with `API/data/` on storage that survives restarts and redeploys. Several instances would each need their own
  database, and the rate limits below would be counted per instance.
- **Reverse proxy:** terminate HTTPS there and set `TRUSTED_PROXIES` to its address (see above). `CLIENT_IP_HEADER`
  names the header it sets (default `x-forwarded-for`).
- **Public limits**, per client address and per process: `PUBLIC_REQUESTS_PER_MINUTE` (default 300) for searches,
  filters and map data, and `EXPORTS_PER_MINUTE` (default 10) for CSV/Excel downloads. Across everyone, `EXPORT_WORKERS`
  (default 1, at most 4) is how many of those files are built at once; four more may wait, and one
  address may have two. Refusals are `429` with
  `Retry-After`. Public request bodies are capped at 64 KB and requests at 30 seconds; staff routes have their own limits
  (`MAX_UPLOAD_MB`, `REQUEST_TIMEOUT_MS`).
- **Memory for common searches:** `SEARCH_CACHE_MB` (default 32, per process) holds finished answers and the hunt lists that
  "near me" searches share, and the ones unused
  longest go first. `0` turns it off, except for
  reference data and what near-me searches share of each hunt (about 8 MB for each hunt year in use). Staff edits, imports and a CLI run against the live database clear it by themselves.
- **How much a server can carry:** `node scripts/load-test.mjs --url …` measures it. Its first lines say how to start the
  server for the test; never aim it at a site people are using.
- **Content-Security-Policy:** pages are sent with a strict policy that allows the inline dark-mode script in
  `index.html` by its hash. The hash is computed when the server starts, so **restart the server after rebuilding Web**.
- **Reported messages and illegal content (US law):** US law
  ([18 U.S.C. § 2258A](https://www.law.cornell.edu/uscode/text/18/2258A)) requires a site that learns of child sexual
  abuse material on it to report it to NCMEC’s [CyberTipline](https://report.cybertip.org/). It does not require
  looking for it. Reported trip messages email `CONTACT_EMAIL` (or active admins when unset) and appear under
  **Reported messages** in the admin area; staff see only the reported message and its photo, and opening or acting on
  a report is written to the audit log.
- **Nearby overdue requests kill switch:** `NEARBY_ASKS` defaults to `on` and controls whether opted-in groups/hunters
  can send or receive "Have you seen ...?" alerts when someone is overdue. Set `NEARBY_ASKS=off` to disable both manual
  and automatic requests immediately without changing user preferences.
- **Backups:** keep `BACKUP_DIR` on the persistent disk too, and copy it off the machine regularly (next section).
- **A missing database is an error in production:** set `REQUIRE_EXISTING_DB=true`, so a server whose database
  restore failed refuses to start rather than create an empty database and serve an empty site. Leave it unset for the
  very first start, which builds the database from `API/seed/`. With `deploy/` a blank value means `true`, so that first
  start needs `REQUIRE_EXISTING_DB=false` in its `.env`; clear it afterwards.
- **Migrations** run whenever any process opens the database, with foreign keys off while they run and checked
  afterwards. `node dist/cli/migrate.js --check` lists pending migrations without applying them (exit code 10 when
  there are some, 0 when none), so a deploy can back up first.
- **Commands on the server** run from the build, not through `npm run`. In the Docker set-up they look like
  `docker compose exec app node dist/cli/<name>.js`:

  | Task                      | Command                                                           |
  | ------------------------- | ----------------------------------------------------------------- |
  | Invite someone            | `node dist/cli/invite.js --email <e> [--name <n>] [--role admin]` |
  | Back up now               | `node dist/cli/backup.js [--to <file.db>]` (never migrates)       |
  | Pending migrations        | `node dist/cli/migrate.js --check`                                |
  | Apply migrations          | `node dist/cli/migrate.js`                                        |
  | Load missing seeded years | `node dist/cli/seed.js`                                           |

### Backups

The API copies the database into `API/data/backups/` (`BACKUP_DIR`) before every booklet import and lookup merge,
keeping the newest 20 (`BACKUP_KEEP`). For regular copies, schedule `npm run db:backup` (from `API/`) on the host;
`npm run db:backup -- --to <file.db>` writes a one-off copy elsewhere. Copies are safe to take while the server runs.

Copies contain account data (password hashes, sessions): keep them private and out of git (`data/backups/` is ignored).

**The live server** copies its database to S3 all the time, and `deploy/restore.sh` puts it back to any moment of the last 7 days
([runbook](docs/ops/runbook.md#back-to-an-earlier-moment)). Anywhere else, to restore, follow these steps in order:

1. Stop the server.
2. Replace `API/data/hunts.db` with the copy.
3. Delete `hunts.db-wal` and `hunts.db-shm` beside it, if present.
4. Start the server.

### Package updates

Dependabot opens pull requests with new versions of the packages ([settings](.github/dependabot.yml)):

- **Every week:** one with all small updates for `API/` and `Web/`, and one for each new major version, which may need changes to the
  code. A version is at least a week old before it is offered.
  - And one for each new version of Caddy, Litestream or the AWS command line on the server. GitHub sends no security alerts for these,
    so don't leave them waiting.
- **Every month:** one for the actions the workflows use, and one for Terraform's providers. Merging the second changes nothing in
  AWS by itself.
- **Any day:** a security fix for a package.

Review and merge them like any other: the same checks run, and once there is a server, a merge deploys.

**If GitHub emails that "package audit" failed** (it runs every Wednesday), its log names the package with a serious hole. Usually
Dependabot has already opened the fix. If there is none yet, see "Dependencies" in
[Local development](docs/architecture/local-development.md#dependencies); if the log only says that npm didn't answer, run it again.

## Importing a new year's booklet

Georgia DNR publishes the new booklet each summer. Its regulations page says the booklet is made available in August.
Each booklet covers July 1 to June 30.

1. **Download the PDF.**
   - Start at the Wildlife Resources Division's [regulations page](https://georgiawildlife.com/regulations).
   - The full guide PDF is also under "PDF Downloads" on [eRegulations](https://www.eregulations.com/georgia/hunting), DNR's publishing partner.
   - Save it in `API/data/` with the same naming as earlier years, e.g. `API/data/2027-2028 Hunting and Fishing Regulations.pdf`.
   - PDFs are gitignored; they are large and can be downloaded again.

2. **Set the LLM key (recommended).**
   - Put `GEMINI_API_KEY=…` in `API/.env`. A free Google AI Studio key works.
   - Gemini fills the gaps the parser can't read; the free tier allows about 20 requests per model per day, which is enough for one booklet.
   - Without a key, add `--no-llm` to step 3 to use the parser alone.

3. **Extract, verify and import:**

   ```sh
   cd API
   npm run verify-booklets -- --only=2027 --verbose
   ```

   `--only` matches part of the file name. The hunt year is read from the booklet itself. The command:
   - writes `data/<name>-output.xlsx` (every hunt, for review) and `data/<name>-output-report.md` (checks and warnings);
   - **imports into the database only if every verification check passes**, together with the booklet's own text for each hunt (the area listings and statewide table rows hunters see under "From the booklet");
   - deletes the outputs of a failed booklet, so only verified results remain.

   If it fails, read the report. A new booklet layout usually needs a parser or profile fix (`API/src/config/profiles/georgia.ts`), not a hand edit of the output. After any parser change, re-run all booklets (`npm run verify-booklets`), because fixes for one year have broken others.

4. **Check it in the app.** Run `npm run dev` from the root. The new year is the default in the Hunt year picker.

5. **Update the seed and commit:**

   ```sh
   npm run db:seed -- --export --season=2027    # writes API/seed/hunts-2027.json and booklet-2027.json
   git add API/seed/hunts-2027.json API/seed/booklet-2027.json
   ```

   Everyone else gets the new year the next time their server starts. A changed file of a year they already hold (a parser fix re-exported) is imported again at start-up too, keeping hunt ids and marks, unless their database holds a newer booklet for that year.

   **Booklet text for a year imported before** (the hunts are in, but `booklet-YYYY.json` is missing or stale): `npm run extract-booklet -- "data/2027-2028 Hunting and Fishing Regulations.pdf"` (in `API/`) reads it from the same PDF without the AI or touching hunts, prints how many hunts it covers, and writes the seed file to commit. It refuses a PDF that isn't the one the year's hunts came from.

   **Page pictures for staff:** the admin hunt page shows the booklet's printed page with the hunt's lines outlined. The import draws them (and `extract-booklet` does, for years imported before) into the source archive, never into git or the database. Every other server needs each year's PDF once: on **Booklet imports**, under Page pictures, press **Attach PDF** beside the year. It takes only the very booklet that year's hunts came from, and draws its pages in the background in about a minute.

   **Feral hog hunts need no step:** the import rebuilds them from the new year's seasons at every land known to have hogs (staff's marks, else the booklet saying so), and other databases rebuild them when they load the seed. They are never written to the seed file. Staff mark lands on the admin land page (Feral hogs); after marking lands in production, `npm run db:seed -- --export` also writes `API/seed/feral-hogs.json`: commit it so new databases start with the same marks.

   **Review the new and expanded land flags:** the import flags lands first open to hunting that year (New) and lands whose booklet acres grew by 10% and 100 acres (Expanded); they show on the public site at once. In the admin area, **New and expanded** (its count is the new year's flags nobody has looked at) lists them; tick "Only … flags found by the import", then **Keep** or **Remove** each (a renamed area or a merged tract is not new). Add what the booklet can't show (a tract bought mid-year, with DNR's link) with **Add a flag**. Afterwards `npm run db:seed -- --export` also writes `API/seed/land-changes.json` (staff's removals and additions): commit it.

6. **Zone maps:** read which county is in which deer zone (from the booklet's colour zone map) and bear zone (from its county lists) into the database, then commit the two seed files it also writes:

   ```sh
   npm run extract-zones -- "data/2027-2028 Hunting and Fishing Regulations.pdf"
   # writes API/seed/deer-zones-2027.json and API/seed/bear-zones-2027.json
   ```

   It finds the zone map page by its legend and county names (or pass `--page N`). It refuses to write if a county, legend colour or bear zone is missing or unknown. Check each layer of the Statewide map before committing (no restart needed). Other databases pick the files up at their next start. Extended Archery and Dog-Deer Permit counties need no step: they come from the hunts themselves. County outlines (`API/seed/ga-counties.geojson`, U.S. Census Bureau, public domain) don't change yearly.

   A seed file is loaded only for a year the database doesn't have. So a _corrected_ seed for a year that already exists does not replace that year in an existing database. To pick it up, delete `API/data/hunts.db*` and restart.

7. **Quota application dates:** compare `quotaDeadlines` in `API/src/config/profiles/georgia.ts` with DNR's [quota page](https://georgiawildlife.com/hunting/quota). Season plans say when to apply from it, and nothing checks it automatically.

**Harvest statistics:** once the state publishes a finished season's check-in results (Georgia DNR "WMA Hunt Summaries"), load them from the admin area's **Data sources** page (WMA hunt summaries → "Fetch and preview"), or from `API/`:

```sh
npm run import-harvest -- --year=2026          # the 2026-2027 season; repeat --year for more (run oldest first)
```

Either way the season is fetched, previewed and then applied. The preview shows what would be added, changed or removed, what matched loosely, which area names matched none of our places, and which statistics describe none of our hunts; on the page, staff can match an unknown name to a place (or mark it "not one of ours") and preview again. Applying stores the season and recomputes every hunt's **history** (last season's hunters, harvest and success, and an average success rate weighted toward recent seasons). Every load is kept, and any earlier one can be restored from the same page. **Commit the season's seed file** (`API/seed/harvest-YYYY.json`: the CLI writes it; on the page, use the load's "Seed file" link), so other databases load the season at their next start without calling the DNR. A changed seed file replaces a season loaded from an older seed at the next start, but never one staff applied: that is staged for review instead. Area names can also go in `harvest.areaAliases` in `API/src/config/profiles/georgia.ts`. The ArcGIS layer is queried slowly on purpose (`HARVEST_STATS_RPM`, default 4 a minute); the raw rows of every fetch are kept in `API/data/source-archive/` (`SOURCE_ARCHIVE_DIR`).

**Daily check for new data** (`DATA_CHECKS=on`, production only): once a day at a random minute between 2 and 5 AM Georgia time, the API asks each source whether it changed (the WMA summaries layer's last edit and per-season figures; the turkey layers' last edits and per-spring figures; the DNR property layer's last edit; the CWD page, conditionally; the rut map PDF's headers, monthly, DNR's bear page for a new acorn survey PDF, and DNR's Harvest Summaries page for a new bear summary PDF, all three of which only leave a note; the Georgia Deer Registry, monthly, compared row by row with hunters' names dropped as it is read) and downloads only what moved. What differs from the applied data is **staged** for review (nothing is applied on its own), and the Data sources page badges it. Requests are paced (`HARVEST_STATS_RPM`, `DNR_WEB_RPM`) and capped per run (`DATA_CHECK_MAX_REQUESTS`); a failing source waits 1, 2, 4, then 7 days. Run it by hand from `API/` with `npm run data:check [-- --source=cwd] [--force]`, or with "Check now" on a source's page.

**Other DNR figures** shown around an area (details in
[docs/architecture/api-data-sources.md](docs/architecture/api-data-sources.md)). Start
each year's round on the admin **Data sources** page: each source's badge says what is waiting for review, what is due
("Expected") and what the daily check noticed. Each source is also a committed seed file under `API/seed/` that other
databases load at their next start. What you apply on the live site reaches it by itself, as a
[weekly pull request](docs/ops/runbook.md#the-weekly-seed-file-pull-request); after applying a load anywhere else,
download its seed file and commit it.

- **CWD Management Area counties**, whenever DNR's [CWD page](https://georgiawildlife.com/CWD) changes (with the daily check on, a changed page's county list is staged for review on its own): edit the list in the admin area (Data sources → CWD Management Area → Edit the list), check the preview (the public lands and deer hunts that gain or lose the notice) and apply it. Download the load's seed file into `county-notices.json` and commit it, so new databases start with it.
- **Deer rut map**, when DNR and UGA publish a new one (about once a decade; with the daily check on, a replaced PDF leaves a note on the source): transcribe it into a CSV (`county,peak_start,low_sample`, one row per county) and upload it in the admin area (Data sources → Deer rut map → Upload a file), with a new map key so the old map stays stored and can be restored. To fix one county's week, use Fix a county. Check the preview, apply it, then download the load's seed file into `rut-ga.json` and commit it.
- **North Georgia bear harvest**, each summer after the fall season (with the daily check on, a new PDF on DNR's [Harvest Summaries](https://georgiawildlife.com/harvest-summaries) page leaves a note): download DNR's North Georgia Black Bear Harvest Summary PDF, then in the admin area, Data sources → Bear harvest summary → Upload a file, with its season and DNR's link. Rows the reader can't place for certain come back blank: Finish in the form types them from the PDF (also the SubTotal rows if they weren't read). Without a readable PDF, "Type a summary" starts the season from last year's counties and WMAs. Apply refuses until every row is typed and the columns add up to the PDF's SubTotal rows. Then download the load's seed file into `bear-harvest-ga.json` and commit it (the newest summary's zone chart replaces the zone totals, since DNR revises earlier years).
- **Turkey (Game Check)**, once a spring season closes (from June 1): in the admin area, Data sources → Turkey harvest (Game Check), fetch the spring, check the preview (each county's gobblers against the applied spring, WMA names that matched none of our places) and apply it; or run `npm run import-turkey -- --spring=2027` in `API/`, which does the same and writes `turkey-spring-2027.json`. A spring still running can be previewed but not applied. The summer brood survey comes out in the fall: fetch the spring again then (with the daily check on, both are staged for review on their own). Download the load's seed file into `API/seed/` and commit it.
- **Acorn survey**, each September (with the daily check on, a new PDF on DNR's bear page leaves a note): in the admin area, Data sources → Acorn survey → Enter a survey, pick the new year and type the five ratings per route, the regions and the North Georgia total from DNR's "Mast Summary" PDF (linked from georgiawildlife.com/bear-info), or paste the rows from a spreadsheet; leave blank cells blank. A new route goes in first (Acorn survey routes → Edit the routes: the WMA it lies on, or, for a region route, its counties). Check the preview, apply it, then download the load's seed file into `mast-ga.json` and commit it. Areas without a route show their ecoregion's rating; which ecoregion an area is in comes from `ga-ecoregions.geojson`, EPA's Level IV ecoregions of Georgia (U.S. EPA, Office of Research and Development, public domain; Griffith, Omernik et al.). It needs no yearly update; `node scripts/ecoregions-to-geojson.mjs <unzipped ga_eco_l4 folder>` in `API/` rebuilds it from EPA's download.
- **DNR facilities** (camping, ADA, boat ramp, DNR page): in the admin area, Data sources → WMA amenities (DNR), fetch and check the preview (the lands whose values change, names that matched none of our places), then apply; or run `npm run import-wma-info` in `API/`, which does the same and rewrites `wma-info.json`. With the daily check on, a changed layer is staged on its own. When DNR is wrong about a land, set its amenities on the land's admin page (Amenities → Set by staff…): DNR's later changes never overwrite them.
- **Corps of Engineers lakes**, before each fall (the projects' pages change their permits and rules; nothing checks them automatically, since the Corps sites refuse automated requests): in the admin area, Data sources → Corps of Engineers lakes → Edit the list, update each project's permit, rules, contact and the hunts its published rules allow (an animal, the only weapon allowed or Georgia's, the animal whose seasons it follows) and "Rules as of". Type only what the rules say. Check the preview (the Corps hunts the latest hunt year gains or loses), apply it, then download the load's seed file into `corps-lands.json` and commit it. The hunts themselves need no step: the site makes them from Georgia's seasons for each lake's counties, and rebuilds them after every booklet import and zone map extraction.
- **Corps of Engineers hunting maps**, when a project publishes new ones (the Corps sites refuse automated requests, so save the maps by hand from the project's Hunting page into one folder): `npm run import-corps-maps -- --maps <folder> [--dry-run]` (in `API/`). It reads every source in `API/seed/corps-map-sources.json`, finding each map file by its SHA-256 (a source whose file isn't in the folder keeps its areas), fetches the Savannah District's ArcGIS layers (Thurmond, Hartwell, Russell; `--no-fetch` keeps what the file holds), keeps the pieces in Georgia, prints each area's acres (check them against the map's figures) and rewrites `seed/corps-hunting-areas.geojson`. A new GeoPDF (ArcMap's export, with georeferencing) needs only a `geopdf` entry with its SHA-256: the area's name comes from its title ("… Hunting Area") and its shape from the legend's "Hunting Area" colour; put real restrictions it prints in the entry's `designation` and in the project's rules. A map without coordinates (a print map, a photo) needs a `fit` entry: control points ([x, y, longitude, latitude]) fitted by hand, and each area's fill colours or outline colour; the entry's `note` says how the last one was fitted. Then run `npm run import-land-shapes`. Commit the seeds.
- **New public lands**: `npm run import-lands` (in `API/`) rewrites `public-lands.json`: the owner's locations file plus every booklet place that links to none of its lands but a published map outlines (DNR's hunting map, the Fish and Wildlife Service's refuges, the Defense Department's posts, PAD-US). Run it after importing a new booklet, then `npm run relink-lands` and `npm run import-land-shapes`, and commit the seeds. It prints the places still without a land; if the booklet adds real areas that `import-lands` can't place, add them to `API/data/ga-locations-2026.csv` (or an alias in `landLinks`) and run `npm run import-lands` again. Map points and distance search come from the outlines, else from the file's points. Start-up adds the new lands only; lands staff deleted or renamed never come back.
- **Public land outlines**: `npm run import-land-shapes` (in `API/`) rewrites `land-shapes.geojson` and `land-areas.geojson` (the no-hunting, archery-only and other areas marked inside each land) from Georgia DNR's hunting map, DNR's older managed lands layer, the Fish and Wildlife Service's refuges, the Defense Department's posts and USGS PAD-US. Run it when DNR or USGS publish a new version, or when new public lands appear. It prints the lands left without an outline, the guessed ones (tracts given their WMA's outline, Okefenokee's hunt units given the refuge's, the national forest cut at I-75) and the locations-file points that lie outside their outline; fix those points in the admin area. A new source spelling may need an entry in the profile's `outlines` section. The command applies them as a load of the `land-outlines` data source; staff can also fetch a new version from the admin area's Data sources page, where the monthly check stages one when DNR edits the map. Start-up applies the committed files through the seed rule (a changed file is only staged for review where staff applied a load); staff uploads and hidden outlines are kept.
- **Quota application deadlines**: check `quotaDeadlines` in `API/src/config/profiles/georgia.ts` against [Georgia DNR's quota page](https://georgiawildlife.com/hunting/quota) each summer before deer quota opens.
- **AI assistant connection steps**: follow the steps in `Web/src/assistant/connect.tsx` once in a real assistant, update anything whose menu changed, and bump `CONNECT_STEPS_CHECKED`.

## Commands

Run from the repo root.

| Command                       | What it does                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                 | API (watch mode) and Web dev server, on this checkout's ports                                                                                                                                                                                                                                                                                                           |
| `npm run ports`               | This checkout's ports (main checkout: API 3000, Web 5173; a worktree: its own slot from 4010) and what listens on them                                                                                                                                                                                                                                                  |
| `npm run stop`                | Stops the servers this checkout started, leftovers included. `-- --all`: every checkout's; `-- --list`: show only                                                                                                                                                                                                                                                       |
| `npm run check`               | Script tests, the docs format check, then typecheck, lint and unit tests for both workspaces. Run before committing.                                                                                                                                                                                                                                                    |
| `npm run check:ci`            | `npm run check`, then the build and the first-load budget, as CI does                                                                                                                                                                                                                                                                                                   |
| `npm run check:docs`          | Only the script tests and the docs format check: enough when only documents changed. CI also runs just this for such a PR into `main`.                                                                                                                                                                                                                                  |
| `npm run worktree -- fix/x`   | A new worktree on its own branch, with its packages and ports. `-- --list` and `-- --remove <name>`: [Local development](docs/architecture/local-development.md#a-new-worktree)                                                                                                                                                                                         |
| `npm run test:e2e`            | Builds Web and runs Playwright (phone and desktop) against two throwaway servers seeded from the committed data: public search on :3200, staff flows on :3100 (a worktree's own e2e ports there). Your own database and dev servers are never touched. One file only: `npm run test:e2e -- e2e/marks.spec.ts`. First time: `npx playwright install chromium` in `Web/`. |
| `npm run build` / `npm start` | Production build, then serve                                                                                                                                                                                                                                                                                                                                            |

API-only commands (`extract`, `import-geometries`, `db:migrate`, …) are listed in
[docs/architecture/api-commands.md](docs/architecture/api-commands.md).

## Data and privacy

- **What the site keeps about people** is on its own page, `/privacy`, in plain words. Questions, wrong dates and requests go to the
  address in `CONTACT_EMAIL` (`huntgeorgia@rovingcodemonkey.io` on the live site; [set-up](docs/ops/runbook.md#the-contact-address)).
- **Visitors:** the live site can count page visits and which search features are used, with GoatCounter on its own server: no
  cookies, nobody else's tracker, never a location. It is off unless `STATS_URL` is set.
- **Notifications** about trips go to phones and computers through the browser makers' own services (Google, Apple, Mozilla, Microsoft),
  encrypted so that only the browser can read them. They are off unless `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` are
  set ([how](docs/ops/runbook.md#notifications-on-phones)).
- Hunt data comes from Georgia DNR's published regulations. The app is a search aid; the official booklet is authoritative.
- `API/data/ga-locations-2026.csv` (public land names, positions, deer zones and counties) was compiled by the author from
  Georgia DNR's public pages and the booklet.
- County outlines (`API/seed/ga-counties.geojson`) are from the U.S. Census Bureau (public domain). Deer and bear zones
  are read from the booklet.
- Public land outlines (`API/seed/land-shapes.geojson`) and the areas marked inside them (`API/seed/land-areas.geojson`)
  come from Georgia DNR's interactive hunting map (WRD_WMA_Public), then DNR's managed lands layer (GADNR_Managed_Lands,
  version dnr18b), the US Fish and Wildlife Service's National Realty Tracts (national wildlife refuges), the
  Department of Defense's Military Installations, Ranges, and Training Areas (MIRTA: army posts; public domain) and,
  where none of them has one, from USGS's Protected Areas Database of the United States: U.S. Geological Survey (USGS)
  Gap Analysis Project (GAP), 2024, PAD-US 4.1, https://doi.org/10.5066/P96WBCHS (public domain). A Corps of Engineers
  lake's outline is worked out from PAD-US minus the US Army Corps of Engineers' reservoir and recreation area layers
  (public domain), and a national forest's land outside its WMAs is the PAD-US forest minus the WMAs' outlines. Where
  we have a Corps project's hunting maps (`API/seed/corps-hunting-areas.geojson`, sources in
  `API/seed/corps-map-sources.json`), its outline and marked areas are the hunting areas traced from the US Army Corps
  of Engineers' maps (public domain): the Mobile District's georeferenced maps (Allatoona), print and photo maps
  fitted by hand (West Point, Walter F. George, Hartwell's Quarry; approximate), and the Savannah District's ArcGIS
  layers (Thurmond, Hartwell, Russell).
- Corps of Engineers projects' permits and rules (`API/seed/corps-lands.json`) are summarised from the projects' and
  recreation.gov's public pages and Georgia DNR's federal area pages, each with its link and date.
- Harvest statistics, when imported, come from the DNR's public ArcGIS layer behind its "WMA Hunt Summaries" dashboard.
- The user's exact location stays in the browser. Searches and downloads send it rounded to about 0.6 miles (1 km), and it isn't stored. It is never put in a URL, unless the user chooses to share it with a link, and then it is rounded the same way.
- Base maps are free and need no API keys: OpenFreeMap, plus USGS Topo and Imagery. Their attributions must stay visible.

## Licence

[MIT](LICENSE). The licence covers the code. Hunt regulations are Georgia DNR's; see "Data and privacy" above.
