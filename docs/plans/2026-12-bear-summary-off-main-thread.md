# Plan: read an uploaded bear summary off the main thread

<!-- plan
index: Read an uploaded bear harvest summary in a thread of its own
status: Todo
next: Build as `fix/bear-upload-thread` (no migration)
mockups: no
build: Opus, high
gemini: Neon, high
-->

Status: **Todo** (Dec 29, 2026). Left out of [staff's background jobs](../history/2026-12-staff-background-jobs.md)
(`feat/staff-jobs`), which moved every other PDF off the main thread. Priority **low**: it happens once a year.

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
