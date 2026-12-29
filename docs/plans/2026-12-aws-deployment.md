# Plan: deploy to AWS

<!-- plan
index: AWS deployment
status: In progress
next: The owner's first deploy, by the runbook (docs/ops/runbook.md), which has the uptime check too; the site's address will likely be huntgeorgia.rovingcodemonkey.io
mockups: no
build: none
gemini: none
-->

Status: **in progress** (Dec 18, 2026). The app changes are built: section 5 item 1 in
`fix/api-hardening-and-observability`, items 2 to 7 in `feat/deploy-app-readiness`. The image and `deploy/` (items 8 and 9)
are built too, and CI runs a practice deploy with them. Terraform (item 10) is written and tested against a made-up AWS, not yet
applied to a real account. Section 6 is answered; the address may still change. The workflows (item 12) are written, and their scripts practised in CI; they have not run against AWS. The [runbook](../ops/runbook.md) (items 13 and 14) is written. What is left is the owner's first deploy.

Goals, in order: deploys happen on their own after a merge, the database can be restored to any recent moment, the
whole environment can be rebuilt from nothing, pages are quick in the eastern US, and the monthly bill stays as low
as it can.

## 1. What the repo does today (checked, Dec 4, 2026)

These facts shape every choice below. Each was read from `main`, not assumed.

| Question                     | Answer in the repo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database                     | **SQLite** through better-sqlite3 and Drizzle ORM, WAL mode, `synchronous=NORMAL`, `busy_timeout=5000`, `foreign_keys=ON` (`API/src/infra/db/sqlite/client.ts`). No Postgres anywhere.                                                                                                                                                                                                                                                                                                                        |
| Schema changes               | **Drizzle Kit migrations** in `API/drizzle/sqlite/` (`0000_init.sql` through `0039_saved_searches.sql`, plus `meta/_journal.json`; next free number `0040`), made by `npm run db:generate` from `src/infra/db/sqlite/schema.ts`.                                                                                                                                                                                                                                                                              |
| When migrations run          | **Every time any process opens the database**: `openSqlite()` calls Drizzle's `migrate()`. That covers the server and every CLI. `npm run db:migrate` only opens and closes the database.                                                                                                                                                                                                                                                                                                                     |
| Database path                | `DATABASE_URL`, default `sqlite:data/hunts.db`, **relative to the working directory** (`API/`). Backups go to `BACKUP_DIR` (default `backups/` beside the database), newest `BACKUP_KEEP` (20) kept.                                                                                                                                                                                                                                                                                                          |
| Other files read at start-up | `seed/` (`SEED_DIR`, 43 committed files: `public-lands.json`, `hunts-2023..2026`, `booklet-2023..2026`, `deer-zones`/`bear-zones-2023..2026`, `harvest-2019..2025`, `turkey-spring-2022..2026`, `land-shapes`/`land-areas`/`corps-hunting-areas`/`corps-map-sources`, `corps-lands`, `feral-hogs`, `land-changes`, `bear-harvest-ga`, `county-notices`, `mast-ga`, `rut-ga`, `wma-info`, `ga-counties`/`ga-ecoregions`) and fallback `data/ga-locations-2026.csv` (`LOCATIONS_CSV`), both relative to `API/`. |
| Start-up writes              | Opening the server seeds `public-lands.json` (CSV fallback), loads missing hunt years and booklet excerpts, links hunt lands, seeds zone maps and all 10 data sources via `syncSeedLoads`, seeds counties/ecoregions, builds feral hog and Corps rule hunts, detects land changes, and recomputes harvest history (`src/bootstrap.ts`). A missing database file is created and seeded.                                                                                                                        |
| Web app                      | **Served by the API itself** from `WEB_DIST` (default `../Web/dist`), same origin, SPA fallback, immutable caching on `/assets`, CSP with the inline-script hash computed once at start-up (`src/http/web.ts`). There is no separate web server.                                                                                                                                                                                                                                                              |
| Builds                       | `npm run build` at the root: Vite builds `Web/dist`, then `tsc -p tsconfig.build.json` builds `API/dist` (CLIs included, as `dist/cli/*.js`). `npm start` runs `node dist/index.js` on :3000. Node 24 (`.nvmrc`).                                                                                                                                                                                                                                                                                             |
| Health                       | `GET /health` exists, outside `/api` and its rate limit. It queries the database (503 when it can't, or when the timer for people overdue on trips stopped) and returns `status`, `version` (from `APP_VERSION`), uptime, the LLM name and the newest migration's time.                                                                                                                                                                                                                                       |
| CI                           | `.github/workflows/check.yml`: a `check` job (`npm ci`, `npm run check`, `npm run build`) and an `e2e` job (Playwright), on PRs and pushes to `main`. No Dockerfile, no images, no deploy.                                                                                                                                                                                                                                                                                                                    |
| Proxy rules                  | `TRUSTED_PROXIES` takes **exact IP addresses** (no CIDR). Only those peers may set `CLIENT_IP_HEADER` (`x-forwarded-for`), which every rate limit keys on.                                                                                                                                                                                                                                                                                                                                                    |
| Production config            | `NODE_ENV=production` with sign-in on requires an `https` `APP_URL` and an `SMTP_URL`, plus `BETTER_AUTH_SECRET` (32+ characters). Rate limits under an hour are in memory, per process; daily and monthly ones (friend search and invites, hunt invites, import caps, notice emails, staff code step-up) are in the database (`limit_hits`), so a deploy doesn't reset them. With one app process that split is fine; a second process would need the short ones moved too.                                  |
| Repository                   | Public, so GitHub-hosted runners and GHCR are free for it.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## 2. Corrections to the proposal

The proposal from the chat was mostly right. These are the places where the repo calls for something different.

1. **One app container, not "API plus web app".** The API serves the built Web app from the same origin and computes
   the page CSP from the built `index.html`. Ship both in one image and let Caddy only terminate TLS and proxy. A
   separate web container would need CORS changes and a second CSP.
2. **Don't mount the volume over `API/data/`.** That folder holds committed `ga-locations-2026.csv`, which a
   volume would hide. Put the database and persistent archive under `/data/`
   (`DATABASE_URL=sqlite:/data/hunts.db`, `BACKUP_DIR=/data/backups`, `SOURCE_ARCHIVE_DIR=/data/source-archive`) and keep
   the image's working directory at `/app/API` so `seed/` and the CSV resolve.
3. **The restore must finish before the app first starts.** The server creates and seeds a fresh database when the
   file is missing. If it starts first on a new box, it writes an empty database (no accounts, no staff edits) that
   Litestream then starts replicating. Compose runs a one-shot `restore` service that the app waits on, and the app
   gets a new `REQUIRE_EXISTING_DB=true` setting so it refuses to start without a database in production.
4. **Migrations already run "once at deploy" for free, but they also run on every open.** Keep the automatic run
   (it is what makes rollback safe, see section 4), and add an explicit step in the deploy script before the swap, so
   a failing migration stops the deploy while the old release keeps serving.
5. **Drizzle's table rebuilds can delete rows.** Drizzle applies all pending migrations inside one `BEGIN … COMMIT`,
   and `PRAGMA foreign_keys=OFF` is ignored inside a transaction. A generated "recreate table" migration for `hunts`
   or `public_lands` would `DROP TABLE` the parent with `foreign_keys=ON`, and the `ON DELETE CASCADE` children
   (`hunt_counties`, `hunt_specifications`, `hunt_harvest_history`, `public_land_geometries`, zone tables) would be
   emptied. The migration step must turn foreign keys off before `migrate()` and run `PRAGMA foreign_key_check` after.
6. **Drizzle skips migrations that are older than the newest applied one.** It compares each migration's journal
   timestamp with the latest row in `__drizzle_migrations`, not by name. A migration generated on a branch before
   another merged one would be skipped in production without an error. A unit test must hold the journal in order.
7. **Lightsail, x86, 2 GB.** See section 3.1 for why it beats EC2 t4g.small here. Lightsail has no Graviton
   instances, so the image is built for `linux/amd64` on ordinary runners. better-sqlite3 ships prebuilt glibc
   binaries for it, so use a Debian (`bookworm-slim`) base, not Alpine.
8. **Caddy needs a fixed address.** `TRUSTED_PROXIES` takes exact IPs, and Docker hands out container addresses as it
   likes. Give the Compose network a fixed subnet and Caddy a fixed `ipv4_address`, and put that address in
   `TRUSTED_PROXIES`. Without it, every visitor shares one rate-limit bucket.
9. **Production CLIs run from `dist`, not `npm run`.** The `npm run user:invite`, `db:backup` and `db:migrate`
   scripts use `tsx`, a dev dependency the image won't have. In production they are
   `docker compose exec app node dist/cli/invite.js …` and so on.
10. **The backup CLI migrates before it copies.** `cli/backup.ts` opens the database with `openSqlite()`, which runs
    `migrate()` first. Run from the new image as the pre-migration snapshot, it would apply the migrations and then
    copy the already-migrated file. A backup must never migrate: it opens with `{ migrate: false }` (section 5 item 3).

## 3. Architecture

```
            Route 53 (or the current DNS host): A record → Lightsail static IP
                                   │
  ┌────────────── Lightsail instance, us-east-1, 2 GB, Ubuntu 24.04 ─────────────┐
  │ Docker Compose, network 172.30.0.0/24                                        │
  │                                                                              │
  │  caddy (172.30.0.10)  :80 :443  TLS (Let's Encrypt), zstd/gzip, → app:3000   │
  │  app                  ghcr.io/rovingcodemonkey/georgiahuntschedule:<sha>     │
  │                       API + Web/dist, /data volume, not published to host    │
  │  litestream           replicates /data/hunts.db → S3, same uid as app        │
  │  restore (one-shot)   litestream restore -if-db-not-exists -if-replica-exists│
  │                                                                              │
  │  volumes: data (/data: hunts.db, backups/, source-archive/), caddy_data (TLS) │
  └──────────────────────────────────────────────────────────────────────────────┘
                 │ WAL frames, every second                       ▲ images
                 ▼                                                │
  S3 bucket ga-hunts-db (us-east-1, versioned, SSE, no public)   GHCR (public image)
    litestream/   continuous replica, 7-day retention              ▲
    snapshots/    pre-migration copies, 90-day lifecycle           │
  S3 bucket ga-hunts-sources (versioned, SSE, no public)            │
    raw DNR files the admin data-sources plan archives             │
  S3 bucket ga-hunts-trip-photos (unversioned, SSE, no public)     │
    private trip photos (deleted means deleted)                    │
                                                       GitHub Actions: check → image → deploy
```

### 3.1 Host: Lightsail over EC2

|                     | Lightsail 2 GB (x86)                           | EC2 t4g.small (Graviton)               |
| ------------------- | ---------------------------------------------- | -------------------------------------- |
| Compute             | about $12/month, 2 vCPU burst, 2 GB, 60 GB SSD | about $12.30/month, 2 vCPU burst, 2 GB |
| Public IPv4         | included                                       | about $3.65/month                      |
| Disk                | included                                       | about $1.60/month (20 GB gp3)          |
| Data out            | 3 TB included                                  | 100 GB free, then $0.09/GB             |
| IAM role on the box | not supported (needs a scoped access key)      | instance profile                       |
| **Total**           | **about $12**                                  | **about $17.50**                       |

Pick **Lightsail**. The one cost is that Litestream needs an access key, because Lightsail instances can't take an
IAM role. Scope that key's IAM user to the one bucket. The app gets a **second key** of its own, scoped to the
`ga-hunts-sources` bucket (read and write, no delete; versioning keeps every file), for the
[source archive plan](../history/2026-12-source-archive-s3.md)'s archive of raw DNR files. Keeping it separate means a leaked app key can't touch the database replica. The 1 GB plan ($7) is too tight: a staff booklet import runs
pdf.js over a 60 MB PDF in the same process. Add 2 GB of swap in the bootstrap as a safety net. Check current
prices on the [Lightsail pricing page](https://aws.amazon.com/lightsail/pricing) before applying.

Other costs: S3 for a database of tens of MB is cents a month; Route 53 is $0.50/month only if DNS moves there; GHCR
and Actions minutes are free for a public repository; SES (for `SMTP_URL`) is $0.10 per 1,000 emails. **Expected
total: about $13/month.**

### 3.2 Speed in the eastern US

- us-east-1 (Virginia) is within about 15 ms of Georgia.
- Searches are local SQLite reads with no network hop; the data is a few tens of MB and stays in the page cache.
- `/assets/*` already has year-long immutable caching. The app sends its own files, outlines and common searches already compressed;
  Caddy leaves those alone and adds zstd/gzip to the rest.
- A CDN isn't needed for this audience. If it is ever wanted, CloudFront goes **in front of** Caddy, not instead of
  it: CloudFront still needs an HTTPS origin, which is Caddy's certificate. Adding it later means:
  - a cache behaviour that never caches `/api/*` (searches are POSTs; sign-in and admin carry cookies) and forwards
    cookies and the `Origin` header there;
  - trusting CloudFront's address ranges for the client address, which needs CIDR support (section 5 item 11);
  - letting only CloudFront reach ports 80/443. EC2 security groups can do that with AWS's managed prefix list;
    Lightsail's firewall can't, so a CDN is also a reason to move to EC2.

### 3.3 Terraform (`infra/terraform/`)

Built; the files are the truth where they differ from this section, and [their README](../../infra/terraform/README.md) has the first
apply. What building them added:

- **GitHub signs in with ids, not only names** (checked Dec 23, 2026): this repository is new enough to get "immutable subjects", so
  the roles trust `repo:RovingCodeMonkey@12619918/GeorgiaHuntSchedule@1478631578:…`. The name-only form first written in 3.5 would
  have been refused. Every role also requires `ref` = `refs/heads/main`.
- **A rebuilt server has the old one's name,** so Terraform would not move the address and firewall to it by itself.
  `replace_triggered_by` does; `box/tests/rebuild.tftest.hcl` holds it.
- **The launch script is one line** (`bootstrap.sh`, encoded): Lightsail has been seen to run only the first line of a longer one.
  `/opt/ga-hunts/.ready` exists only if all of it worked.
- **Two SSH keys:** the owner's for `ubuntu` (sudo), the workflows' for `deploy` (Docker, no sudo).
- **A restart at 18:00 UTC** (midday in Georgia) when a security update needs one; without it, kernel fixes would never take effect. Docker itself is only
  updated by a rebuild.
- `base` also makes the SMTP user, and the SPF and DMARC records. Its output `server_env` has the values for `.env`.
- The deploy role can't read `base.tfstate`, which holds the server's keys. So `box` takes nothing from `base`'s state, and finds
  the address by its name, `ga-hunts`.
- Litestream's key opens `litestream/` and `snapshots/` only. A new replica path (4.2) must stay under `litestream/`.

Two stacks, so a rebuild never touches the data or the address:

- **`infra/terraform/base`** (applied by hand, rarely): the state bucket (S3 backend with `use_lockfile`), the
  replica bucket (versioning on, public access blocked, SSE-S3, lifecycle: non-current versions expire after 30
  days, `snapshots/` after 90), the Litestream IAM user and key, the GitHub OIDC provider and three roles (deploy:
  Lightsail and state; restore test: read-only on `ga-hunts-db`; `seed-sync.yml`: read-only on `ga-hunts-sources`
  `seeds/*`), the trip photos bucket (`ga-hunts-trip-photos`, private, encrypted, unversioned) with its own `trip_photos` IAM
  user and key, the Lightsail static IP, and the DNS record if it lives in Route 53.
- **`infra/terraform/box`** (applied by the rebuild workflow): the Lightsail instance, its key pair, the static-IP
  attachment, the firewall (22, 80, 443) and `user_data` that installs Docker and the Compose plugin (no AWS CLI: Compose
  runs it as a container, `snapshot-upload`), turns on `unattended-upgrades` (security updates), adds swap and creates `/opt/ga-hunts`.
  - **Never set `create_before_destroy` on the instance.** Terraform's default (destroy, then create) guarantees
    only one Litestream ever writes to the replica; two writers on one replica path corrupt it.

The static IP lives in `base`, so DNS never changes when the box is replaced. SSH has to stay open to the world,
because GitHub-hosted runners have no fixed addresses: key-only, no passwords, a dedicated `deploy` user, and
fail2ban. A later option is pull-based deploys (the box polls for a new tag), but that is more moving parts than this
project needs.

### 3.4 Compose (`deploy/compose.yaml`) and Caddy

Built; the files are the truth where they differ from this section. What building them added:

- `volume-owner`, a one-shot before `restore`, gives the new volume to uid 1000. Docker makes it root's, and neither
  Litestream nor the app runs as root.
- The app's settings are named one by one in `compose.yaml` instead of `env_file: .env`, so the app never holds Litestream's
  key (3.1). **A new setting that production changes must be added there**, such as the source archive's three (3.5).
- `lb_try_duration` is 30 s, not 15: the app takes about 5 s to start on a fast desktop with its database in place.
- HTTP/3 is off, because the firewall keeps UDP 443 shut.
- The Caddyfile is `deploy/caddy/Caddyfile`, and its folder is mounted. The workflows copy the folder.
- `migrate.js` can fail after its migrations were kept (the foreign-key check comes last). `deploy.sh` then writes `.blocked`,
  and refuses every deploy until someone restores the copy and deletes that file. The [runbook](../ops/runbook.md#a-migration-damaged-the-database) has the steps.
- A failed release's log stays on the server (`failed-release.log`): the repository's workflow logs are public.

- `restore`: `litestream restore -if-db-not-exists -if-replica-exists -config /etc/litestream.yml /data/hunts.db`.
  It does nothing on a box that already has a database, and nothing on the very first deploy (empty bucket).
- `litestream`: `litestream replicate`, `depends_on: restore (completed)`, runs as uid 1000 so files it creates
  beside the database stay writable by the app. Pin a 0.5.x image tag: 0.5 changed the replica format (LTX) and the
  config, so follow its docs, not 0.3-era examples.
- `app`: the release image, `depends_on: litestream (started)`, so Compose stops the app before Litestream and the
  app's final WAL checkpoint is replicated. Healthcheck: `node -e "fetch('http://127.0.0.1:3000/health')…"` (the
  slim image has no curl). Environment from `/opt/ga-hunts/.env` (mode 600), plus fixed settings in the Compose file:
  `NODE_ENV=production`, `DATABASE_URL=sqlite:/data/hunts.db`, `BACKUP_DIR=/data/backups`, `BACKUP_KEEP=10`,
  `SOURCE_ARCHIVE_DIR=/data/source-archive`, `DATA_CHECKS=on`, `REQUIRE_EXISTING_DB=true`, `TRUSTED_PROXIES=172.30.0.10`,
  `HARVEST_STATS_URL` left at its default.
- `caddy`: fixed address `172.30.0.10`, `caddy_data` volume (so a restart doesn't re-issue certificates; a rebuilt box
  re-issues, which is well inside Let's Encrypt's limits).
- Every service: `logging: { driver: json-file, options: { max-size: 10m, max-file: "3" } }`. Docker's default log
  driver never rotates, and would slowly fill the disk.

```caddyfile
{$SITE_HOST} {
  encode zstd gzip
  reverse_proxy app:3000 {
    # Hold requests for a few seconds while the app container is replaced.
    lb_try_duration 30s
  }
}
```

Caddy sets `X-Forwarded-For` itself. No timeout is needed for staff booklet uploads: Caddy has no read timeout by
default, and the app already caps them (`MAX_UPLOAD_MB`, `REQUEST_TIMEOUT_MS`).

### 3.5 Secrets

GitHub environment `production` holds them; the deploy job writes `/opt/ga-hunts/.env` over SSH with `umask 077`.
Parameter Store would need yet another access key on Lightsail, so it buys nothing here.

- App: `BETTER_AUTH_SECRET`, `APP_URL`, `SIGNUP_MODE=open` (also what blank means; `invite` until SES gives production access,
  because its sandbox only mails verified addresses), `SMTP_URL` (SES SMTP credentials; leave the SES sandbox first), `MAIL_FROM`,
  optional `GEMINI_API_KEY` and the Google/Microsoft OAuth pairs.
- Litestream: `LITESTREAM_ACCESS_KEY_ID`, `LITESTREAM_SECRET_ACCESS_KEY`, bucket name.
- App S3 ([source archive plan](../history/2026-12-source-archive-s3.md)): `SOURCE_ARCHIVE_BUCKET`,
  `SOURCES_ACCESS_KEY_ID`, `SOURCES_SECRET_ACCESS_KEY`.
- Trip photos S3 (`ga-hunts-trip-photos`, private, encrypted, unversioned): `TRIP_PHOTOS_BUCKET`,
  `TRIP_PHOTOS_ACCESS_KEY_ID`, `TRIP_PHOTOS_SECRET_ACCESS_KEY` (read, write, list, and delete on this bucket only;
  `TRIP_PHOTOS_DIR` is used in development and tests).
- Deploy: SSH private key, `SITE_HOST`. **The host key can't be a stored secret:** a rebuilt server has a new one. Both workflows ask AWS
  for it (`aws lightsail get-instance-access-details --instance-name ga-hunts --query accessDetails.hostKeys`; the deploy role may) and write
  `known_hosts` from that. The full answer also holds a
  short-lived login for `ubuntu`, and the workflow logs are public, so never print it. Never `StrictHostKeyChecking=no`. To check on the first server: how soon after its start AWS has the keys.
- AWS for Terraform and the restore test: none stored, both use OIDC roles.

Keeping them out of the public image and away from pull requests:

- **Restrict the `production` environment to the `main` branch** (deployment branch rule), so a workflow run from a PR
  branch can never read its secrets. Scope the OIDC roles' trust policies the same way
  (3.3 has the exact subjects: `…:environment:production` for deploys, `…:ref:refs/heads/main` for the restore test).
- **Pin third-party actions to commit SHAs** in `release.yml`, `rebuild.yml` and `restore-test.yml` (with the tag in a
  comment). These workflows hold the deploy key and the OIDC roles, so a moved tag must not be able to run new code
  there. Dependabot's `github-actions` updates keep the pins current
  ([security and housekeeping follow-ups](../history/2026-12-security-hygiene.md), item 3; architecture review, Dec 18, 2026).
- **Never pass a secret as a Docker build argument** or `ENV`: both stay readable in the published image's history.
  `APP_VERSION` is the only build argument. Use BuildKit `--secret` if a build ever needs one.
- `.dockerignore` excludes `.env*` and every database file, so a careless `COPY . .` can't leak them.
- The Web bundle has no build-time configuration (no `import.meta.env` or `VITE_` variables today). Keep it that way:
  anything given to Vite at build time is public in the JavaScript.
- `.env` on the box is mode 600, owned by the `deploy` user; only that user and root can read it.

### 3.6 Image (`Dockerfile` at the root)

Multi-stage, `node:24-bookworm-slim`:

1. **build**: copy the root and both workspace `package.json` files and `package-lock.json`, `npm ci`, copy the
   sources, `npm run build`. Pass `APP_VERSION` (the commit SHA) as a build argument.
2. **runtime**: copy the root, `API/` **and `Web/`** `package.json` files and `package-lock.json` (`npm ci` refuses a
   lock file whose workspaces are missing), `npm ci --omit=dev -w @ga-hunts/api` (prod dependencies only), then copy `API/dist`,
   `API/drizzle`, `API/seed`, `API/data/ga-locations-2026.csv` and `Web/dist`. `WORKDIR /app/API`,
   `ENV WEB_DIST=/app/Web/dist APP_VERSION=…`, `USER node`, `CMD ["node", "dist/index.js"]`.

`.dockerignore`: `node_modules`, `**/dist`, `.env*`, `API/data/*.db*`, `API/data/*.pdf`, `API/data/backups`,
`API/data/source-archive`, `Web/test-results`, `.claude`, `.git`.

## 4. Deploys, rollback and schema changes

The workflows are built; the files are the truth where they differ from 4.1 to 4.3. What building them added:

- **`deploy.yml`** holds the deploy job, and `release.yml` and `rebuild.yml` both call it. The work is in `deploy/server.sh`, which CI
  practises over real SSH (`deploy/test/server.sh`); `deploy/restore-test.sh` is practised by `deploy/test/stack.sh`.
- **A deploy survives a lost connection:** `deploy.sh` runs in a session of its own on the server.
- **A setting that is missing, empty where `compose.yaml` needs it, or holds a quote** stops the deploy before the server is touched.
- **The image is built without a cache.** It would save two minutes after 20 of checks, and need two more third-party actions that can
  write packages.
- **`rebuild.yml` plans before it stops the old server,** and starts that one again if Terraform fails. It refuses to replace a server it
  can't stop, unless the box "The old server is broken" is ticked.
- **Litestream 0.5 takes no daily copy when nothing was written** (read in its source, v0.5.21), and outside some months the daily data
  check doesn't write every day either. So the app marks the database every hour (`API/src/services/heartbeat.ts`), and the restore test
  reads that mark from the restored copy: older than 3 hours fails.
- **`bootstrap.sh` makes the deploy user first,** or fail2ban could shut out the workflow that waits for a new server.
- **To check on the first server:** that AWS gives the host keys as `ssh-ed25519` and `AAAA…`, and how soon after the start.
- **The old server is deleted only when Litestream ended without an error,** which means its last copy reached S3.
- **In the [runbook](../ops/runbook.md):**
  - Going back to an earlier release is re-running its deploy job, which GitHub allows for 30 days; after that, a rebuild with its tag.
    A later rebuild with a blank tag brings the newer release back, so give the tag then too.
  - Terraform shuts the firewall before it deletes the server. If the delete then fails, the old site can't be started again: run the
    rebuild once more with "The old server is broken" ticked. Its data is in S3 already.
  - A rebuild cancelled while Terraform runs can leave its lock behind (`terraform force-unlock`).
  - GitHub turns the weekly schedule off after 60 days without a commit.

### 4.1 Release workflow (`.github/workflows/release.yml`)

On push to `main`:

1. **check**: the existing `npm run check` and build (call `check.yml` as a reusable workflow so they can't drift).
2. **image**: `docker buildx build --platform linux/amd64`, push `ghcr.io/rovingcodemonkey/georgiahuntschedule:<sha>`
   and `:main`, with the GHA layer cache. Make the GHCR package public once, so the box pulls without a token (the
   image holds only public code and the public seed data).
3. **deploy** (environment `production`, `concurrency: deploy`, never cancelled midway): SSH in, write `.env`, and
   run `/opt/ga-hunts/deploy.sh <sha>`. The job runs only when the repository variable `DEPLOY_ENABLED` is `true`
   (`if: vars.DEPLOY_ENABLED == 'true'`), so merges before the box exists still publish images without failing.

`deploy/deploy.sh` (copied to the box by the workflow each time). On a new box it starts
everything (`docker compose up -d`), waits up to 5 minutes for a healthy site and writes `.release`. Otherwise:

1. `docker compose pull app` for the new tag. Read the running tag from `.release` as `PREVIOUS`.
2. `docker compose run --rm --no-deps app node dist/cli/migrate.js --check`. If migrations are pending:
   1. `node dist/cli/backup.js --to /data/snapshots/pre-<sha>.db`, then copy it to
      `s3://<bucket>/snapshots/` with the `snapshot-upload` service (and delete the local copy). The backup CLI opens without migrating (section 2
      item 10), so the snapshot really is the schema before this release.
   2. `node dist/cli/migrate.js` against the live database while the old release keeps serving. If it fails, stop:
      the old release is still up, and the snapshot is in S3.
3. `IMAGE_TAG=<sha> docker compose up -d --no-deps app`. Caddy holds requests during the swap (`lb_try_duration`).
   `--no-deps` leaves `restore` and `litestream` alone (without it Compose re-runs the one-shot `restore`).
4. Poll `/health` (through Caddy, on the real host name) for up to 60 s until it answers `200` with
   `"version": "<sha>"` and `"db": { "ok": true }`.
5. Healthy: write `<sha>` to `.release` and to `IMAGE_TAG` in `.env` (so `docker compose` by hand uses the running image),
   prune old images (keep the last three), restart Litestream if its key or version changed, reload Caddy's config. Unhealthy:
   `IMAGE_TAG=$PREVIOUS docker compose up -d --no-deps app`, check health again, and fail the job loudly either way.

A rollback never runs a down-migration: thanks to expand/contract (4.3), the previous release works with the new
schema. Drizzle's migrator also leaves the database alone when the code is older than the database (it only applies
migrations newer than the latest one recorded), so the old image's automatic migrate on open is a no-op.

### 4.2 Rebuild environment (`.github/workflows/rebuild.yml`, manual)

Inputs: image tag (default: the one in the latest successful release) and a confirmation word.

0. If the old box still answers SSH, `docker compose stop app litestream` there (app first, so its last WAL
   checkpoint is replicated). Otherwise `terraform apply` kills it mid-write and up to the last second of writes is
   lost.
1. `terraform apply -replace=aws_lightsail_instance.app` in `infra/terraform/box` (OIDC role; `TF_VAR_owner_public_key` and
   `TF_VAR_deploy_public_key` from repository variables).
2. Wait for SSH as `deploy` and for `/opt/ga-hunts/.ready` (fail if `cloud-init status` says it ended without that file).
3. Copy `compose.yaml`, `caddy/`, `litestream.yml` and `deploy.sh`; write `.env`.
4. `deploy.sh <tag>`: `restore` pulls the latest replica, then Litestream, then the app, then Caddy.
5. The script checks health as in 4.1; the static IP moves with the attachment, so DNS doesn't change.

**Point-in-time recovery** (bad data, not a lost box) is a runbook step, not a workflow: `deploy/restore.sh <moment>` on the
server. It fetches and checks the file while the site runs, stops `app` and `litestream`, moves `hunts.db*` aside, and starts again. A
pre-migration snapshot restores the same way from `snapshots/`, and `undo` puts the replaced database back.

**Verified for the runbook (Dec 24, 2026):** what Litestream 0.5 does when it starts replicating a database that is
older than the replica. It goes on from the replica's newest transaction with a full copy of the older database (0.5.21,
`checkDatabaseBehindReplica`; tried locally, and practised by `deploy/test/stack.sh`). So the history stays one, no new replica path
is needed, and moments from before the restore can still be reached. Three details:

- A file made from several others carries the time of the newest, so a restore never holds anything later than the moment asked for,
  and for moments more than 5 minutes ago it can be up to 30 seconds older.
- Writes from the last half minute before a restore can be merged with the first copy after it, and are then out of reach. That is
  what `undo` is for: `restore.sh` keeps the replaced file.
- For a moment still to come, Litestream takes the newest state without a word. `restore.sh` refuses that.

### 4.3 Weekly test restore (`.github/workflows/restore-test.yml`)

Scheduled weekly and runnable by hand, on a GitHub-hosted runner (free, nothing to clean up on AWS):

1. OIDC into the read-only role; install the pinned Litestream release.
2. `litestream restore` the replica to a temporary file.
3. `PRAGMA integrity_check` must say `ok`; `PRAGMA foreign_key_check` must be empty.
4. Start the API image against the copy (`DATABASE_URL`, `REQUIRE_EXISTING_DB=true`, sign-in off) and call
   `/health` and a search for the latest season: it must return hunts.
5. Check the newest object in the replica is recent. The runner can't tell whether the site saw writes (public
   searches don't write), so don't rely on write traffic: set Litestream's `snapshot.interval` (e.g. `24h`) and fail
   when the newest replica object is older than that interval plus a margin (e.g. 26 h). Confirm first that 0.5
   writes a snapshot each interval even when nothing changed; if it doesn't, the box writes a heartbeat row once a
   day instead. A failed run emails the repository owner.

The restored file holds password hashes and sessions: keep it on the runner's temp disk, never upload it as an
artifact.

### 4.4 Schema changes in this repo

**Making one** (unchanged tooling):

1. Edit `API/src/infra/db/sqlite/schema.ts` (or `auth-schema.ts`).
2. `npm run db:generate` from `API/`. Read the SQL before committing it. Never edit an applied migration (already a
   rule in `.claude/rules/api-database.md`).
3. If the branch is rebased onto a `main` that gained a migration, delete the branch's migration and generate it
   again, so its journal timestamp is newer (the new unit test, section 5 item 7, fails otherwise).
4. `npm run check`, then `npm run test:e2e`: both e2e servers start from a fresh database, so the whole migration chain
   runs from 0000.

**Expand/contract rules** (the previous release must keep working on the new schema):

| Change                                         | Release N (expand)                                                           | Release N+1 or later (contract)                                                       |
| ---------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Add a column                                   | Nullable, or `NOT NULL DEFAULT …`. The old code's inserts don't name it.     | none                                                                                  |
| Add a table or index                           | Just add it.                                                                 | none                                                                                  |
| Rename a column                                | Add the new column, write both, backfill in the migration, read the new one. | Stop writing the old one; drop it.                                                    |
| Drop a column                                  | Stop reading and writing it (and remove it from Drizzle's schema).           | `ALTER TABLE … DROP COLUMN`, or a rebuild if it is indexed, a key or in a constraint. |
| Change a type or constraint, add a foreign key | Add a new column with the new shape, write both, backfill.                   | Rebuild the table without the old column.                                             |
| Make a column `NOT NULL`                       | Backfill, have the code always write it.                                     | Rebuild with the constraint.                                                          |

Why this works here: Drizzle selects columns by name, so extra columns are invisible to old code, and the server, the
CLIs and the Web are all in one image, so there is no skew between them. The one outside reader is a browser tab
still running the old Web bundle; keep API responses backwards compatible for one release (add fields, don't
remove or rename them in the same release).

**SQLite's limited `ALTER TABLE`.** SQLite does `ADD COLUMN`, `RENAME COLUMN`, `RENAME TABLE` and (3.35+) `DROP
COLUMN` with limits. Anything else, and Drizzle Kit emits a rebuild: `CREATE TABLE __new_x`, `INSERT … SELECT`,
`DROP TABLE x`, `ALTER TABLE __new_x RENAME TO x`. For this schema a rebuild needs care:

- **Foreign keys must be off during it**, or the `DROP` cascades into the child tables (section 2 item 5). The
  migrate change in section 5 does that for every migration and checks `foreign_key_check` afterwards.
- **Triggers and virtual tables don't come along.** Rebuilding `public_land_geometries` drops the three R\*Tree
  triggers from `0001_spatial_rtree.sql`; the migration must create them again and refill
  `public_land_geometry_rtree`.
- **Indexes** on the rebuilt table must be recreated in the same migration (Drizzle Kit usually does; check).
- **Big tables:** hunts are a few thousand rows a year, so rebuilds take well under a second, and the old release's
  reads wait on `busy_timeout`. No online-migration tooling is needed.
- `RENAME COLUMN` and `RENAME TABLE` work in SQLite but break the previous release: always go through
  expand/contract instead.

**Data changes outside migrations.** Start-up also writes: it loads missing seed years and recomputes harvest history.
These are additive and idempotent, so a rollback leaves harmless extra rows. Keep them that way: a seed-format change
needs the loader to accept the old format for one release.

## 5. Changes to make

Code and config, in a sensible order. Items 1 to 7 are app changes with tests; 8 onwards is infrastructure.

1. **Health check** (done in `fix/api-hardening-and-observability`, see [its record](../history/2026-12-api-hardening-and-observability.md)) (`API/src/http/routes/health.ts`): add `version` (from `APP_VERSION`, `"dev"` when unset) and a
   database check (`SELECT 1` plus the latest `__drizzle_migrations` timestamp through a new small store method, so the
   SQL stays in `infra/db/sqlite`). Answer `503` when the database check fails. Keep it outside `/api` (no rate limit)
   and leave the response free of secrets. Add `APP_VERSION` to `config/env.ts` and `.env.example`.
2. **Foreign-key-safe migrations** (done in `feat/deploy-app-readiness`) (`API/src/infra/db/sqlite/client.ts`): set `foreign_keys = OFF` before
   `migrate()`, run `PRAGMA foreign_key_check` after it and throw if it returns rows, then set `foreign_keys = ON`.
   Test: a migration that rebuilds a parent table keeps its children's rows.
3. **`migrate --check`** (done in `feat/deploy-app-readiness`) (`API/src/cli/migrate.ts`): print pending migrations and exit 10 when there are some, 0
   when none, without applying them (read the journal and `__drizzle_migrations`, compare as Drizzle does). Needs
   a way to open without migrating: add a `{ migrate: false }` option to `openSqlite`. `cli/backup.ts` uses it too
   (section 2 item 10). Test: backing up a database with a pending migration leaves it unapplied in both files.
4. **`REQUIRE_EXISTING_DB`** (done in `feat/deploy-app-readiness`) (`config/env.ts`, `infra/db/index.ts`): when `true`, refuse to open a database file that
   doesn't exist (a `ConfigError` naming the path), so a box whose restore failed never serves an empty site.
5. **Backup CLI exit and docs** (done in `feat/deploy-app-readiness`): `dist/cli/backup.js --to` already works; document the production commands
   (`docker compose exec app node dist/cli/<name>.js`) for `invite`, `backup`, `migrate` and `seed`.
6. **Seed and start-up** (done in `feat/deploy-app-readiness`): nothing to change, but add a test that opening a database twice changes nothing the second
   time (start-up idempotence is what makes rollback safe).
7. **Migration journal test** (done in `feat/deploy-app-readiness`) (`API/test/infra/db/migrations.test.ts`): journal `when` values strictly increase with
   `idx`, every journal tag has its `.sql` file and every `.sql` file is in the journal.
8. **`Dockerfile`, `.dockerignore`** (done) at the root (section 3.6). CI: build the image in `check.yml` on PRs (no push) so
   a broken Dockerfile fails the PR.
9. **`deploy/`** (done): `compose.yaml`, `caddy/Caddyfile`, `litestream.yml`, `deploy.sh`, `.env.example` (names only). The `image`
   job in `check.yml` also runs `deploy/test/stack.sh`: these files with a stand-in for S3, through a first start, a migration,
   a failed migration, a release that doesn't start, and a lost server restored from the copy.
10. **`infra/terraform/base` and `infra/terraform/box`** (written; the owner applies `base` at the first deploy) (section 3.3), with a short README for the first, manual
    apply. `base` also creates the `ga-hunts-sources` bucket (with versioning ON), the app's IAM user scoped to it,
    the `seed-sync.yml` read-only OIDC role (see the [source archive plan](../history/2026-12-source-archive-s3.md)), and the
    SES domain identity with DKIM records.
11. **Optional:** CIDR ranges in `TRUSTED_PROXIES` (`http/client-address.ts`), only needed if a CDN or load
    balancer ever sits in front of Caddy.
12. **Workflows** (written; they first run for real at the first deploy): `release.yml`, `rebuild.yml`, `restore-test.yml` (sections 4.1 to 4.3); turn `check.yml` into a
    reusable workflow as well.
13. **Uptime check** (written in the [runbook](../ops/runbook.md#uptime-check); the owner turns it on at the first deploy, and it must be on before the public launch): an external monitor (any free pinger) on `https://<host>/health` every few minutes, alerting
    by email. Without it, only the weekly restore test notices a dead site.
14. **Docs** (done): `docs/ops/runbook.md` (first deploy, rebuild, point-in-time restore, restore from a pre-migration
    snapshot, rotating the Litestream key and `BETTER_AUTH_SECRET`, inviting the first admin); README's "Deploying"
    and "Backups" sections point to it; `API/AGENTS.md` gets the migration rules from 4.4 and the new settings;
    the root `AGENTS.md` names `deploy/` and `infra/`.

### First deploy

Everything above is built, so the rest is the owner's: the [runbook](../ops/runbook.md#first-deploy) has the steps, the uptime check
included. When the server has run for some weeks and a restore, a rebuild and a rollback have each been done on it, this plan is done.

## 6. Open questions for Anthony

- ~~Domain name, and whether DNS moves to Route 53.~~ **Route 53** (Dec 18): Terraform `base` creates the hosted zone
  and the records. The domain itself was still to be named; Terraform takes it as a variable (`domain_name`), so the
  infrastructure can be written before it is chosen.
- ~~SES for email, or another SMTP provider.~~ **SES** (Dec 18): `base` creates the domain identity with DKIM records
  in the Route 53 zone. Request production access as soon as the domain is set (next point).
- ~~Whether sign-in is turned on in production from day one.~~ **Effectively yes** (Dec 5): hunt marks, friends and
  hunt invites all need accounts, and accounts arrive by emailed invitation. So `SMTP_URL` and `BETTER_AUTH_SECRET`
  are needed on day one, and **leaving the SES sandbox is a blocker for the first deploy**: in the sandbox SES only
  mails verified addresses, so invitations to anyone else would fail. Request production access (a support form,
  usually answered in a day) as soon as the domain is chosen.
- **The address, for now** (owner, Dec 22, 2026): likely **`huntgeorgia.rovingcodemonkey.io`**, a subdomain of the owner's
  own domain. What that changes:
  - The Route 53 zone is for `huntgeorgia.rovingcodemonkey.io` only (`domain_name`). The rest of `rovingcodemonkey.io`
    stays where it is: the owner adds the zone's four NS records for `huntgeorgia` once, at
    Namecheap (Advanced DNS, host `huntgeorgia`).
  - SES sends from the subdomain (`no-reply@huntgeorgia.rovingcodemonkey.io`), so its DKIM, SPF and DMARC records all
    live in the new zone and can't affect mail for the main domain.
  - "For now" means it may move. Keep the host name in settings only (`SITE_HOST`, `APP_URL`, `MAIL_FROM`), never in code.
    A move later needs redirects from this address kept running, and people who installed the app or saved a sign-in
    start again on the new one.
- **Since then** (Dec 22, 2026): registration is open to anyone
  ([its record](../history/2026-12-open-registration/README.md)), so `/opt/ga-hunts/.env` sets `SIGNUP_MODE=open`. The public launch is
  planned for about July 2027. Two points from the [site review](../history/2026-12-site-review.md):
  - **Publish an A record only, no AAAA.** Docker can hand the app its own gateway address for IPv6 visitors, which
    would put them all in one rate-limit bucket. Adding IPv6 needs that checked. The limits
    already count IPv6 by network ([security follow-ups](../history/2026-12-security-hygiene.md), item 7).
  - **Run on the real host for some weeks before opening.** The restore, rebuild and rollback are only trustworthy once
    each has been done there. The [build order](README.md) leaves room for it.
- Photo uploads for avatars are not planned yet (only Google and Microsoft sign-in photos show). If they come, they
  need storage: the sources bucket's key pattern (a separate bucket and key) fits, with images served through the app.
- [Trips](../history/2026-12-trips/README.md), after the launch, change three things here: a private bucket for photos with a key of
  its own (stage 3), keys for phone notifications (stage 2, done: the `VAPID_*` settings), and connections that stay open. The app must close
  those first at shutdown (`stop` in `API/src/lib/shutdown.ts`), or one that doesn't answer holds a deploy for 8 seconds. Caddy needs no change.

## Notes from the Dec 23 review

- **Done** in Phase 0 [server reliability](../history/2026-12-server-reliability-and-housekeeping.md): restarts at `18:00 UTC`,
  container `mem_limit`s, and a test that `compose.yaml` and `.env.example` name the same settings.
- **Done:** what Litestream 0.5 does after a restore to an earlier moment (4.2). The idle
  `snapshot.interval` is settled: no copy without writes, hence the hourly mark (section 4).
- **Done** (item 12): a deploy that rewrites `.env` keeps the running release’s `IMAGE_TAG` line, and `deploy.sh` changes it
  only once the new release is healthy.
- **Done** (item 12): `deploy/server.sh` asks `get-instance-access-details` for the host keys only, and shows no more than the
  last line of an error.
- Track runtime env vars added by other plans (`CONTACT_EMAIL`, `STATS_URL`, `SEARCH_CACHE_MB`, `ASSISTANTS`,
  `SOURCE_ARCHIVE_BUCKET` / `SOURCES_*`) in `deploy/compose.yaml`, `deploy/.env.example`, and `deploy.yml`.
