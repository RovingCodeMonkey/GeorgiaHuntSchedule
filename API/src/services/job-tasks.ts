/**
 * The heavy part of staff's background jobs (`services/jobs.ts`), as run by a job's own thread
 * (`infra/workers/job-worker.ts`): plain data in, plain data out. A task that belongs to a job ends the job itself, in the
 * transaction that stores its work, so a crash leaves both or neither.
 */
import { readFile } from 'node:fs/promises';
import type { BookletProfile } from '../config/profile.js';
import type { DocumentSource } from '../domain/document.js';
import { ConflictError, PdfError } from '../domain/errors.js';
import type { BookletImportResult, JobProgress, JobRowFormat, OnProgress } from '../domain/jobs.js';
import type { HuntRecord } from '../domain/hunt.js';
import type { AuditActor, ImportSummary, Stores } from '../domain/stores.js';
import type { PageText } from '../domain/text.js';
import type { VerificationReport } from '../domain/verification.js';
import type { LlmProvider } from '../infra/llm/types.js';
import type { Logger } from '../lib/logger.js';
import { attachBookletPdf, type BookletPageDeps } from './booklet-pages.js';
import { toCsv, toXlsx } from './export.js';
import { importBooklet } from './import-booklet.js';
import { buildLandOutlines, type OutlineBuild, type OutlineBuildInput } from './land-outline-build.js';
import type { ExtractionOptions, ExtractionResult } from './pipeline.js';

export interface BookletImportTask {
  readonly type: 'booklet-import';
  readonly jobId: number;
  /** Where the uploaded PDF is on the server's disk. */
  readonly path: string;
  readonly fileName: string;
  readonly options: Omit<ExtractionOptions, 'onProgress' | 'onSeason'>;
  readonly force: boolean;
  /** Whoever started it: named in the change history, whatever became of their account meanwhile. */
  readonly actor: AuditActor;
}

export interface BookletPicturesTask {
  readonly type: 'booklet-pictures';
  readonly jobId: number;
  readonly path: string;
  readonly fileName: string;
  readonly season: number;
  readonly actor: AuditActor;
}

/** Everything the outline build needs but the profile, which has functions. */
export type OutlineTaskInput = Omit<OutlineBuildInput, 'profile'>;

export interface OutlineTask {
  readonly type: 'outline-build';
  readonly input: OutlineTaskInput;
}

/** Reads the text of a small PDF while staff wait for the answer. It needs no database. */
export interface PdfTextTask {
  readonly type: 'pdf-text';
  readonly bytes: Uint8Array;
}

export type JobTask = BookletImportTask | BookletPicturesTask | OutlineTask | PdfTextTask;
/** What a task answers; a job's own task stores its result instead. */
export type JobTaskResult<T extends JobTask> = T extends OutlineTask
  ? OutlineBuild
  : T extends PdfTextTask
    ? readonly PageText[]
    : null;

/** Runs tasks off the server's main thread (`infra/workers/job-thread.ts`). */
export interface JobTaskRunner {
  /** Waits for the tasks before it. JobStoppedError when it was ended from outside. */
  run<T extends JobTask>(task: T): Promise<JobTaskResult<T>>;
  /** For a request that waits for the answer: `taskRunningError` instead of waiting for another task. */
  runNow<T extends JobTask>(task: T): Promise<JobTaskResult<T>>;
  /** Ends the running task and refuses the others. */
  close(): Promise<void>;
}

export interface JobTaskDeps {
  /** On a connection of the task's own (`Stores.atomically`). */
  readonly stores: Stores;
  readonly profile: BookletProfile;
  readonly llm: LlmProvider | null;
  readonly logger: Logger;
  /** Absent: this server keeps no page pictures. */
  readonly pages: BookletPageDeps | null;
  readonly loadPdf: (bytes: Uint8Array) => Promise<DocumentSource>;
  /** Keeps an import's rows for download. */
  saveRows(jobId: number, format: JobRowFormat, bytes: Uint8Array): Promise<void>;
}

export const VERIFICATION_FAILED =
  'Booklet verification failed. Review the failed checks or force the import to override.';

const RUNNING: Readonly<Record<JobTask['type'], string>> = {
  'booklet-import': 'a booklet is being imported',
  'booklet-pictures': 'the page pictures of a booklet are being drawn',
  'outline-build': 'the land outlines are being matched',
  'pdf-text': 'another PDF is being read',
};

/** One task at a time: two together could need more memory than the server has. */
export const taskRunningError = (running: JobTask['type']): ConflictError =>
  new ConflictError(`The server can’t read this file now, because ${RUNNING[running]}. Try again in a few minutes.`);

/**
 * The most `pdf-text` answers: the server's own thread takes the answer over and reads tables from it, so a PDF made to
 * hold millions of words would stop every other answer after all. DNR's bear summary has 2 pages, 660 items and 2,252 characters.
 */
export const PDF_TEXT_LIMITS = { pages: 100, items: 5_000, characters: 100_000 } as const;

export async function readPdfText(
  { bytes }: PdfTextTask,
  loadPdf: JobTaskDeps['loadPdf'],
): Promise<readonly PageText[]> {
  const tooLong = new PdfError('This PDF has far more pages or text than expected. Is it the right file?');
  const pdf = await loadPdf(bytes);
  // After the first page: a small file can hold 30,000, half a minute's work that a booklet import would wait for.
  const pages = await pdf.pages((_done, total) => {
    if (total > PDF_TEXT_LIMITS.pages) throw tooLong;
  });
  const items = pages.flatMap((page) => page.items);
  const characters = items.reduce((sum, item) => sum + item.str.length, 0);
  if (items.length > PDF_TEXT_LIMITS.items || characters > PDF_TEXT_LIMITS.characters) throw tooLong;
  return pages;
}

export async function runJobTask<T extends JobTask>(task: T, deps: JobTaskDeps): Promise<JobTaskResult<T>>;
export async function runJobTask(task: JobTask, deps: JobTaskDeps): Promise<JobTaskResult<JobTask>> {
  switch (task.type) {
    case 'pdf-text':
      return readPdfText(task, deps.loadPdf);
    case 'outline-build':
      return buildLandOutlines({ ...task.input, profile: deps.profile });
    case 'booklet-import':
      await runBookletImport(task, deps);
      return null;
    case 'booklet-pictures':
      await runBookletPictures(task, deps);
      return null;
  }
}

async function runBookletImport(task: BookletImportTask, deps: JobTaskDeps): Promise<void> {
  const { stores, logger } = deps;
  const { jobId } = task;
  const bytes = new Uint8Array(await readFile(task.path));
  const { result, verification, summary } = await importBooklet(
    await deps.loadPdf(bytes),
    { name: task.fileName, bytes },
    { profile: deps.profile, llm: task.options.useLlm ? deps.llm : null, stores, logger, pages: deps.pages },
    {
      ...task.options,
      onProgress: progressWriter(stores, jobId),
      onSeason: (season) => stores.jobs.setKey(jobId, String(season)),
      beforeStoring: async (extraction, checks) => {
        await saveRows(deps, jobId, extraction.records);
        return async (stored, fileSha256) => {
          await stores.audit.record({
            actor: task.actor,
            action: 'import.booklet',
            entity: 'import',
            entityId: String(stored.importId),
            after: {
              seasonStartYear: extraction.seasonStartYear,
              sourceFile: task.fileName,
              fileSha256,
              rowsInserted: stored.rowsInserted,
              rowsUpdated: stored.rowsUpdated,
              rowsReplaced: stored.rowsReplaced,
              rowsKept: stored.rowsKept,
              warnings: extraction.warnings.length,
              verificationPassed: checks.passed,
              forced: !checks.passed,
            },
          });
          await stores.jobs.finish(jobId, 'booklet-import', importResult(extraction, checks, stored));
        };
      },
    },
    task.force,
  );
  if (!summary) await stores.jobs.fail(jobId, VERIFICATION_FAILED, importResult(result, verification, null));
}

const importResult = (
  result: ExtractionResult,
  verification: VerificationReport,
  summary: ImportSummary | null,
): BookletImportResult => ({
  seasonStartYear: result.seasonStartYear,
  import: summary,
  verification,
  records: result.records.length,
  warnings: result.warnings.length,
});

async function saveRows(deps: JobTaskDeps, jobId: number, records: readonly HuntRecord[]): Promise<void> {
  await deps.saveRows(jobId, 'xlsx', await toXlsx(records));
  await deps.saveRows(jobId, 'csv', await toCsv(records));
}

async function runBookletPictures(task: BookletPicturesTask, deps: JobTaskDeps): Promise<void> {
  const { stores } = deps;
  if (!deps.pages) throw new Error('This server keeps no booklet page pictures');
  const { season, jobId } = task;
  await attachBookletPdf(deps.pages, season, new Uint8Array(await readFile(task.path)), {
    onProgress: progressWriter(stores, jobId),
    record: async ({ sha256, drawn, failed, skipped }) => {
      await stores.audit.record({
        actor: task.actor,
        action: 'booklet.attach',
        entity: 'booklet',
        entityId: String(season),
        after: { sourceFile: task.fileName, fileSha256: sha256, drawn, failed },
      });
      await stores.jobs.finish(jobId, 'booklet-pictures', { season, drawn, failed, skipped });
    },
  });
}

/** How often a job's row is written while it goes page by page: the page asks every two seconds. */
const PROGRESS_EVERY_MS = 1_000;

/** Writes a job's progress to its row: every new step, and its pages about once a second. */
export function progressWriter(stores: Pick<Stores, 'jobs'>, jobId: number, now = () => Date.now()): OnProgress {
  let last: { readonly step: JobProgress['step']; readonly at: number } | null = null;
  return (progress) => {
    const at = now();
    if (last?.step === progress.step && at - last.at < PROGRESS_EVERY_MS) return;
    last = { step: progress.step, at };
    // Progress is only shown: a database too busy to take it doesn't fail the job.
    stores.jobs.progress(jobId, progress).catch(() => undefined);
  };
}
