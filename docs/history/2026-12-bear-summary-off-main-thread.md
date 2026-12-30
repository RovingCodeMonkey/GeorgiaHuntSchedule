# Plan: read an uploaded bear summary off the main thread

Status: **Done** (Dec 29, 2026), built as `fix/bear-upload-thread`. Left out of [staff's background jobs](2026-12-staff-background-jobs.md)
(`feat/staff-jobs`), which moved every other PDF off the main thread. Priority **low**: it happens once a year.

> Historical record, kept for the reasoning. The current rules are in
> [Background jobs](../architecture/api-auth-and-social.md#background-jobs) and
> [the request rules](../../.claude/rules/api-http.md).

## How the build differed from the plan

- **A `409`, not a second thread.** A booklet import takes up to 670 MB, and a second thread beside it could push the server past the
  limit that ends both. While anything is in the thread, the upload is refused with what is running. The other way round, a job started
  while a summary is read waits for it, 30 seconds at most.
- **The answer has a limit too** (`PDF_TEXT_LIMITS`). The main thread takes the thread's answer over and reads the tables from it, so a
  small PDF made to hold millions of words would have stopped it after all.
- **The upload limit was already 2 MB** (`MAX_SOURCE_UPLOAD_BYTES`), not `MAX_UPLOAD_MB`. A small file can still unpack to a huge one.
- **The page changed in one way:** staff now read the server's own words for a file that can't be read or took too long, where it said
  "Something went wrong. Try again.".
- **What the security review found** (four low findings, all fixed here): too many pages are refused after the first, as 30,000 empty ones
  kept a waiting import for 28 seconds; every limit has a test; and an answer that comes after someone else signed in no longer opens the
  last person's preview, on every data source page. Hunts and public lands
  [have a plan of their own](../plans/2026-12-staff-forms-page-user.md).
- **The HTTP tests** are in `test/http/admin-jobs.test.ts`, beside those of the jobs, whose helpers they use.

## Why

`POST /api/admin/data/sources/bear/upload` reads DNR's PDF with pdf.js inside the request (`parseBearSummary` through the
`upload.parse` of `API/src/services/data-sources/bear.ts`). DNR's own file has a few pages. But staff can
send any PDF up to `MAX_UPLOAD_MB`, and a big or damaged one stops every search until it is read, with no time or memory limit.

## What to change

- Add a task `pdf-text` to `JobTask` (`API/src/services/job-tasks.ts`): bytes in, the pages' text items out. It needs no database. Run it
  in the job thread (`API/src/infra/workers/job-thread.ts`), which has the time and memory limits already.
- `DataSourceDeps` gets `readPdf(bytes)`, as it has `buildOutlines`; the bear adapter uses it instead of `PdfSource.load`. The command
  line and tests keep reading in place.
- The request waits for the answer, because staff see the preview at once. Give this task a limit of its own of about 30 seconds, and
  don't let it wait behind a running booklet import: it needs a second thread, or a `409` that says what is running.

## Compatibility

No migration and no change to the answer or the page.

## Abuse and failure cases

- **A PDF made to be slow or huge:** the thread ends at its limit, the upload answers with an error in words, and `GET /health` goes on
  answering in under 100 ms meanwhile.
- **A file that isn't a PDF:** refused before a thread starts, as for booklets (`assertPdf`).
- **Two uploads at once, or one during a booklet import:** together they stay within the container's memory (`deploy/compose.yaml`).
- **Someone without `data: stage`:** refused before the file is read, as today.

## Tests

`test/services/bear-source.test.ts` stays as it is. Add the abuse cases above to `test/infra/workers/job-thread.test.ts` and
`test/http/admin-data.test.ts`.
