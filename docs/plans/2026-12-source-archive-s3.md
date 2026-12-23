# Plan: raw source files in S3, and seed files reaching git on their own

<!-- plan
index: Raw source files in S3
status: Todo
next: The S3 adapter, seeds written on apply, `seed-sync.yml` (the bucket, key and role are in Terraform)
mockups: no
build: Opus, medium
gemini: Orchestrator (Neon)
-->

Status: **Todo**. Waits for the [AWS deployment](2026-12-aws-deployment.md)'s Terraform. Split out of the
[admin data-sources plan](../history/2026-12-admin-data-sources.md) (its step 3) when the rest of that plan was built;
its sections 7 and 11 hold the reasoning.

## What exists

- Every data load archives the raw file it read (a fetch's rows as JSON, an uploaded PDF, JSON or CSV, the CWD page)
  through the `SourceArchive` port (`put`, `get`), keyed `raw/<source>/<sha256>.<ext>` so a file is stored once. The
  only adapter is a folder (`SOURCE_ARCHIVE_DIR`, default `API/data/source-archive/`, git-ignored), used by
  developers, e2e and (until this plan lands, persisted at `/data/source-archive`) production.
- A load's seed file(s) (the files committed in `API/seed/`) are downloadable from its source page
  (`GET /api/admin/data/loads/:id/seed`, with `?part=N` for multi-file sources such as `land-outlines`). Staff commit
  them by hand.
- The start-up seed rule (`syncSeedLoads`) never overwrites a staff apply with an older committed file: a changed file
  is staged for review instead.

## Build (one PR, after the deployment's base Terraform)

1. **Bucket** (done, in `infra/terraform/base`; the key may also list the bucket, so a missing file answers 404 and not 403):
   a second bucket beside the deployment's database bucket, e.g. `ga-hunts-sources` (us-east-1, SSE-S3,
   public access blocked, **versioning on**, **no expiry** on `raw/`; not the database bucket, whose lifecycle expires old
   versions after 30 days). The app's IAM user gets `s3:PutObject` and `s3:GetObject` on it, no delete. A few hundred MB
   a year at most. The deployment's Terraform gains the bucket and policy.
2. **S3 adapter** for `SourceArchive`, chosen by config (`SOURCE_ARCHIVE_BUCKET`); the folder (`SOURCE_ARCHIVE_DIR`) stays the default.
   Its three settings (`SOURCE_ARCHIVE_BUCKET`, `SOURCES_ACCESS_KEY_ID`, `SOURCES_SECRET_ACCESS_KEY`) also go into `deploy/compose.yaml`
   and `deploy/.env.example`; `terraform output server_env` already gives their values.
3. **Seeds written on apply:** after every apply, the server writes every seed file returned by `seedFilesOf` (e.g.
   both `land-shapes.geojson` and `land-areas.geojson` for `land-outlines`) to `seeds/<file>` in the bucket; place
   aliases go to `seeds/place-aliases.json`.
4. **`seed-sync.yml`** (weekly GitHub Action authenticating via a **GitHub OIDC role** from `infra/terraform/base`
   scoped read-only to `seeds/*`, no static AWS keys): copies those files into `API/seed/` and, when anything changed,
   pushes a `chore/seed-sync-YYYY-MM-DD` branch and opens a PR for the owner to merge. It never pushes to `main`, and it
   reads our bucket, not DNR, so it adds no traffic to DNR.
5. **Re-use (optional):** `npm run data:reparse -- --source=bear --season=2025` re-reads an archived file into a new
   staged load (after a parser fix, without asking DNR again).

## Tests

- The S3 adapter against a fake client (put once per hash, get, missing key).
- An apply writes all seed file(s) from `seedFilesOf` to the archive's `seeds/` (folder adapter in tests).
- The Action is checked by hand on its first run.

## Notes from the Dec 23 review

- Pick between `@aws-sdk/client-s3` and a minimal SigV4 `fetch` helper (`aws4fetch`) up front.
- Surface post-apply S3 `PutObject` failures with a retry path so `seed-sync.yml` doesn't miss updates silently.
- Ensure `staff-background-jobs`'s worker thread initializes the S3 `SourceArchive` adapter when running imports/outlines.
- Pin third-party actions in `seed-sync.yml` to commit SHAs, dedup against an already-open `seed-sync` PR, and allowlist
  target filenames inside `API/seed/`.
