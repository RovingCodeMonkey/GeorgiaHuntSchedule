# Plan: staff imports as background jobs

Status: **Done** (Dec 29, 2026), built as `feat/staff-jobs` (migration `0056_jobs`). Found by the
[architecture review](2026-12-architecture-review.md), priority medium: only staff could start this work, but it slowed the public site
while it ran, and a timed-out import kept running unseen.

> Historical record, kept for the reasoning. The current rules are in
> [Background jobs](../architecture/api-auth-and-social.md#background-jobs) and
> [the request rules](../../.claude/rules/api-http.md).

## How the build differed from the plan

- **Permissions:** no `job` resource. Each kind of job needs what starting it needs (`import: run`, or `data: stage` for the land
  outlines), and a kind someone may not start answers like a job that doesn't exist.
- **Which land-outline actions are jobs:** the fetch and "Check now". The nightly check matches the outlines in the same thread, but is no
  job: nobody waits for it. Preview, apply and restore stay in the request: they match no outlines, and applying needs the main thread's queue of seed files.
- **A thread for each task,** not one kept waiting: what pdf.js and the canvas took is given back when it ends, and a crash ends one job.
  The heap limit is 512 MB (not the 384 MB of downloads: the 2026 booklet takes 330 MB). It doesn't count canvases and file bytes, so
  the thread also ends when the server has grown by 700 MB or takes 80% of its container, and after 30 minutes.
- **The requests for the land outlines stay on the main thread,** with the one client that paces them. Only the matching goes to the thread.
- **Jobs left by a restart all fail,** the waiting ones too: starting a booklet again by itself after a crash it may have caused would
  crash the server again.
- **An import whose hunt year isn't known yet** refuses every other import, as it could turn out to be the same year.
- **Storing a booklet held the database for 12 to 14 seconds** on the owner's computer, longer than the 5 seconds another write waits. The
  import now reads the earlier rows at once and writes in bulk, about 2 seconds. Old and new code stored the same rows, byte for byte, over five changed imports with staff rows and marks.
- **The body limit of staff routes moved behind the sign-in check:** before, a stranger could make the server take in 60 MB.
- **`REQUEST_TIMEOUT_MS`** is 5 minutes by default (it was 15).
- **After a finished fetch** the page links the load to review instead of opening it: by then staff may be typing something else.
- **No email** when an import is done, the plan's default. The owner hasn't answered the question at the end.
- **Left for later:** [a bear summary staff upload](2026-12-bear-summary-off-main-thread.md) was still read on the main thread; it is built since.

## The problem

These staff actions do minutes of CPU work inside one HTTP request, on the server's only JavaScript thread:

- `POST /api/admin/imports` (`API/src/http/routes/admin/imports.ts`): reads a booklet PDF of up to 60 MB with pdf.js,
  extracts every page, verifies the result, stores it, and draws page pictures (`API/src/infra/pdf/page-pictures.ts`).
- `POST /api/admin/booklets/:season/pdf` attaches a PDF and draws that year's page pictures.
- A `land-outlines` load (`API/src/services/data-sources/land-outlines.ts`, which calls `buildLandOutlines` in
  `API/src/services/land-outline-build.ts`) simplifies and merges every outline with turf.

pdf.js runs in Node with its "fake worker", which is the main thread. So while an import runs, public searches wait, as
they did during exports before [those moved to a worker thread](2026-12-export-off-main-thread.md).

The request is also the job's only handle:

- The admin routes allow 15 minutes (`REQUEST_TIMEOUT_MS`). When Hono's `timeout` answers `504`, the handler keeps
  running: the import may still finish, and staff aren't told.
- Nothing stops a second click from starting a second import of the same year while the first one runs. The limit is
  10 an hour.
- Caddy or a phone that drops the connection loses the result, even though the work finishes.

## Prerequisites and design notes (Dec 27 review)

Before building `feat/staff-jobs` (the next free migration was `0056` on Dec 29, 2026):

- **RBAC permissions (`API/src/domain/permissions.ts`):** `admin-permissions.test.ts` fails on any `/api/admin/*` route without
  an explicit `allow(...)` check. Decide whether `GET /api/admin/jobs`, `GET /api/admin/jobs/:id`, and job downloads reuse
  `import`/`data` permissions (checking per job kind) or add a `job` resource.
- **`land-outlines` CPU work happens during staging:** `buildLandOutlines` runs inside `fetchedOf` across
  `POST /api/admin/data/sources/land-outlines/fetch` (`stageFetch`), `check` (`runChecks`), and the daily check timer
  (`services/data-sources/check-timer.ts`), not during `applyLoad`. (`bear-harvest/upload` also runs pdf.js on the main
  thread.) Clarify which entry points move to jobs.
- **Worker heap limit on 2 GB Lightsail:** `deploy/compose.yaml` caps `app` at `mem_limit: 1200m` with
  `NODE_OPTIONS=--max-old-space-size=768` (applied per V8 isolate). Pass explicit `resourceLimits` (like
  `export-pool.ts`'s `maxOldGenerationSizeMb: 384`) so a 60 MB PDF + canvas render cannot OOM-kill the container.
- **Post-modularization wiring:** add `jobs` to `API/src/infra/db/sqlite/schema/` (barrel `schema.ts`), register it in
  `PRIVATE_TABLES` (`API/src/infra/db/sqlite/data-version.ts`), and register worker termination in `API/src/index.ts`'s
  `stop` list.

## What to change

1. **A `jobs` table (the next free migration when built):**
   - Columns: `id`, `kind` (`booklet-import`, `booklet-pictures`, `land-outlines`), `key` (for example the season),
     `status` (`queued`, `running`, `done`, `failed`), `progress` (JSON: step and pages done), `result` (JSON),
     `error`, `created_by`, `created_at`, `started_at` and `finished_at`.
   - A unique partial index on `(kind, key)` where `status IN ('queued','running')` makes "one at a time per year"
     a rule the database enforces.
2. **A job runner** (`API/src/services/jobs.ts`):
   - Runs one job at a time in a worker thread, reusing the worker set-up of `API/src/infra/workers/`. The worker opens its own
     SQLite connection; WAL lets readers carry on. Writes still go one at a time.
   - The worker posts progress messages, and the runner writes them to the job row.
   - On start-up, jobs left `running` by a crash become `failed` ("server restarted"), so nothing looks stuck forever.
3. **Routes:**
   - `POST /api/admin/imports` stores the upload, creates the job and returns `202` with the job id. When a job for that
     year is already queued or running, it returns `409` naming that job.
   - `GET /api/admin/jobs/:id` returns status and progress.
   - Audit stays as it is: the job records the same `import.booklet` entry when it finishes, with the starting user as
     actor.
   - The old in-request path stays behind no flag: one way only.
   - The `xlsx` / `csv` download of an import's rows becomes a link from the finished job, not the upload's response.
4. **Web (`Web/src/pages/admin/ImportsPage.tsx`, booklet and data-source pages):**
   - After upload, show progress ("Reading page 40 of 112") by polling the job every 2 s, then the same summary as
     today.
   - Leaving the page doesn't stop the job; the imports list shows running jobs.
5. **Request timeout:** with uploads no longer waiting for the work, `REQUEST_TIMEOUT_MS` can drop to a few minutes,
   enough for a 60 MB upload on a slow line.

## Abuse and failure cases

Each gets a test in the PR that builds this:

- **Someone without the permission** (signed out, not staff, or staff without `import: run`) starts, lists or opens a job, or
  downloads its rows: refused before the upload is read or anything about the job is looked up, as on every `/api/admin` route.
- **A guessed job id, or a download link passed on:** the link is an `/api/admin` address with the same checks, never a key that
  works by itself. An id that doesn't exist and a kind of job the person may not see get the same answer.
- **A second click, a retry or a second member of staff** for the same year: `409` naming the first job. One import, one audit entry.
- **Many uploads at once:** the hourly limit counts before the file is stored, and only so many jobs may wait. Past that the upload is
  refused, so a stolen session can't fill the disk with 60 MB files.
- **A file that isn't a booklet, or is made to be slow or huge:** the worker has a memory limit and a time limit. It ends as
  `failed`, and the public site goes on answering meanwhile.
- **The server stops or crashes halfway** (a deploy, out of memory): the stored hunts are those from before or those from after,
  never half of each. `running` jobs become `failed`, `queued` ones start again or fail, and no year stays blocked.
- **The uploaded PDF and the finished files:** deleted when the job ends or fails, and by the daily clean-up when neither happened.
  Their names on disk are the server's own, never the uploaded name.
- **An error's words:** `error` and the log hold no path of the server, key or text of the file beyond what staff see today.
- **The person who started it loses their role or account meanwhile:** the job finishes and the audit entry still names them; they
  can't open it any more.

## Compatibility

- The CLIs (`extract-booklet`, `import-booklet`) keep calling the services directly. No job table is involved, so
  nothing changes for local runs.
- Verification failures (`422` today) become a `failed` job with `result.verification`, and the page shows the same
  failed checks. "Force" starts a new job with `force: true`.
- e2e admin tests that upload a booklet must wait for the job; add a helper that polls until `done`.

## Tests

- **Store:** a second job of the same kind and year is refused while one is running. A `running` job is marked failed
  at start-up.
- **Runner:** progress and the result reach the job row. An exception inside the worker gives `failed` with the
  message, and the server keeps running.
- **Responsiveness:** while a booklet import runs, `GET /health` answers in under 100 ms.
- **e2e:** import, watch the progress, then see the summary.
- **Docs:** `docs/architecture/api-auth-and-social.md` (booklet upload flow), `.claude/rules/api-http.md` (the worker rule) and
  README (the import steps).

## Open question for the owner

Should a finished import email the staff member who started it? Not needed for a page they're watching, but useful for
a 10-minute import. The default is no email.

## Notes from the Dec 23 review

- **Crash recovery:** Mark/resume leftover `queued` jobs at startup — not only `running` — or they block `(kind, key)`
  permanently via the partial unique index; define temp storage and cleanup for the 60 MB uploaded PDF.
- **SQLite WAL locking:** Keep all PDF/turf CPU and LLM work outside SQLite write transactions, and batch writes so
  13k+ `data_version` triggers never stall live user writes past `busy_timeout=5000`.
- **Missing specs:** Add `GET /api/admin/jobs` (for the imports list) and the auth/storage/cleanup lifecycle for
  finished CSV/XLSX download links.
- Classify the `jobs` table as **non-public** in `API/src/infra/db/sqlite/data-version.ts` (so 2 s progress writes
  never flush the search cache).
- **Source archive:** the worker makes its own with `createSourceArchive(config)`, so a booklet's PDF and pictures, and a load's
  files, reach S3 in production ([built](2026-12-source-archive-s3.md)). `services/data-sources/seed-archive.ts` saves
  one seed file at a time within one thread only, so a load is still applied on the main thread, or that queue moves too.
- Terminate idle workers to free pdf.js/canvas RAM on 2 GB Lightsail, and terminate cleanly on `SIGTERM`.
