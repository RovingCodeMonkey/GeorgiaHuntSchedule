/**
 * Runs staff's background jobs (`domain/jobs.ts`), one at a time in the order they were started. The heavy part goes to a
 * thread (`JobTaskRunner`); this side keeps the queue, the uploaded files and what a job's row says when it fails.
 * Jobs don't outlive the server: `recover` fails whatever an earlier run left behind.
 */
import { NotFoundError, PdfError, RateLimitedError } from '../domain/errors.js';
import {
  JOB_KEEP_DAYS,
  LAND_OUTLINES_KEY,
  MAX_UNFINISHED_JOBS,
  SERVER_RESTARTED,
  TOO_MANY_JOBS,
  TOO_MANY_JOBS_RETRY_SECONDS,
  UNKNOWN_YEAR,
  isUnfinished,
  jobErrorText,
  type Job,
  type JobRowFormat,
  type LandOutlinesResult,
} from '../domain/jobs.js';
import type { AuditActor, Stores } from '../domain/stores.js';
import type { PageText } from '../domain/text.js';
import type { JobFiles } from '../infra/data/job-files.js';
import type { Logger } from '../lib/logger.js';
import { checkOwnPdf } from './booklet-pages.js';
import { runChecks } from './data-sources/check.js';
import { stageFetch } from './data-sources/loads.js';
import type { DataSourceDeps } from './data-sources/types.js';
import type { BookletImportTask, JobTaskRunner, OutlineTaskInput } from './job-tasks.js';
import type { OutlineBuild } from './land-outline-build.js';

/** An uploaded booklet, and who sent it. */
interface Upload {
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly actor: AuditActor;
}

export interface StaffJobsDeps {
  readonly stores: Stores;
  readonly runner: JobTaskRunner;
  readonly files: JobFiles;
  readonly logger: Logger;
}

const PDF_START = '%PDF-';
/** pdf.js and other readers accept the mark anywhere in the first kilobyte. */
const PDF_START_WITHIN = 1024;

export class StaffJobs {
  private last: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(private readonly deps: StaffJobsDeps) {}

  /** Refuses (429) an upload nobody has room for, before it is read. `JobStore.create` has the last word. */
  async assertRoom(): Promise<void> {
    if ((await this.deps.stores.jobs.unfinished()) >= MAX_UNFINISHED_JOBS) {
      throw new RateLimitedError(TOO_MANY_JOBS, TOO_MANY_JOBS_RETRY_SECONDS);
    }
  }

  /** ConflictError while the same hunt year is being imported. */
  async importBooklet(upload: Upload, options: Pick<BookletImportTask, 'options' | 'force'>): Promise<Job> {
    assertPdf(upload.bytes);
    const year = options.options.seasonStartYear;
    return this.startUpload('booklet-import', year === undefined ? UNKNOWN_YEAR : String(year), upload, (jobId, path) =>
      this.deps.runner.run({
        type: 'booklet-import',
        jobId,
        path,
        fileName: upload.fileName,
        actor: upload.actor,
        ...options,
      }),
    );
  }

  /** Refused at once unless it is the very booklet the year's hunts came from (`checkOwnPdf`). */
  async drawPictures(season: number, upload: Upload): Promise<Job> {
    assertPdf(upload.bytes);
    await checkOwnPdf(this.deps.stores, season, upload.bytes);
    return this.startUpload('booklet-pictures', String(season), upload, (jobId, path) =>
      this.deps.runner.run({
        type: 'booklet-pictures',
        jobId,
        path,
        fileName: upload.fileName,
        season,
        actor: upload.actor,
      }),
    );
  }

  /**
   * Fetches the land outlines and stages them, or runs their daily check now (`check`: how many requests it may make).
   * The requests are made here, by the one client that paces them all; matching the outlines goes to the thread.
   */
  async landOutlines(deps: DataSourceDeps, actor: AuditActor, check: number | null): Promise<Job> {
    const { jobs } = this.deps.stores;
    const job = await jobs.create({
      kind: 'land-outlines',
      key: LAND_OUTLINES_KEY,
      fileName: null,
      createdBy: actor.userId,
    });
    this.enqueue(job.id, async () => {
      await jobs.progress(job.id, { step: 'fetching', done: null, total: null });
      const result = await outlinesResult(
        {
          ...deps,
          buildOutlines: async (input) => {
            await jobs.progress(job.id, { step: 'building', done: null, total: null });
            const build = await this.buildOutlines(input);
            await jobs.progress(job.id, { step: 'storing', done: null, total: null });
            return build;
          },
        },
        actor,
        check,
      );
      await jobs.finish(job.id, 'land-outlines', result);
    });
    return job;
  }

  /** Matches fetched outlines to our lands off the main thread; also for the daily check, which is no job. */
  buildOutlines(input: OutlineTaskInput): Promise<OutlineBuild> {
    return this.deps.runner.run({ type: 'outline-build', input });
  }

  /**
   * The text of a small PDF, for a request that waits for it. ConflictError while anything else is in the thread;
   * a job started meanwhile waits for this, 30 seconds at most.
   */
  async readPdf(bytes: Uint8Array): Promise<readonly PageText[]> {
    assertPdf(bytes);
    return this.deps.runner.runNow({ type: 'pdf-text', bytes });
  }

  /** The rows of a finished import; NotFoundError when there are none (any more). */
  async rows(job: Job, format: JobRowFormat): Promise<Uint8Array<ArrayBuffer>> {
    const rows =
      job.kind === 'booklet-import' && job.status === 'done' ? await this.deps.files.rows(job.id, format) : null;
    if (!rows) throw new NotFoundError('The rows of this import are no longer kept');
    return rows;
  }

  /** At server start, before any request: whatever was unfinished died with the server before. */
  async recover(): Promise<void> {
    const failed = await this.deps.stores.jobs.failUnfinished(SERVER_RESTARTED);
    if (failed > 0) this.deps.logger.warn('jobs ended by a restart', { jobs: failed });
    await this.sweepFiles();
  }

  /** The daily clean-up: jobs past `JOB_KEEP_DAYS`, and files that belong to no job, or no longer to theirs. */
  async cleanUp(now: Date): Promise<{ readonly jobs: number; readonly files: number }> {
    const before = new Date(now.getTime() - JOB_KEEP_DAYS * 24 * 60 * 60_000);
    const jobs = await this.deps.stores.jobs.prune(before.toISOString());
    return { jobs, files: await this.sweepFiles() };
  }

  /** The server stops: the running job ends now, and none of those waiting starts. */
  async close(): Promise<void> {
    this.closed = true;
    await this.deps.runner.close();
    await this.deps.stores.jobs.failUnfinished(SERVER_RESTARTED);
  }

  /** Resolves when no job is left (tests). */
  async idle(): Promise<void> {
    let last;
    do {
      last = this.last;
      await last;
    } while (last !== this.last);
  }

  private async startUpload(
    kind: 'booklet-import' | 'booklet-pictures',
    key: string,
    upload: Upload,
    work: (jobId: number, path: string) => Promise<unknown>,
  ): Promise<Job> {
    const { stores, files } = this.deps;
    const job = await stores.jobs.create({ kind, key, fileName: upload.fileName, createdBy: upload.actor.userId });
    try {
      await files.saveUpload(job.id, upload.bytes);
    } catch (err) {
      await this.failed(job.id, err);
      throw err;
    }
    this.enqueue(job.id, () => work(job.id, files.uploadPath(job.id)));
    return job;
  }

  private enqueue(jobId: number, work: () => Promise<unknown>): void {
    this.last = this.last.then(() => this.runJob(jobId, work));
  }

  /** Never throws. */
  private async runJob(jobId: number, work: () => Promise<unknown>): Promise<void> {
    const { stores, files, logger } = this.deps;
    if (this.closed) return;
    try {
      if (!(await stores.jobs.start(jobId))) return;
      await work();
      await files.deleteUpload(jobId);
      logger.info('job ended', { job: jobId });
    } catch (err) {
      // While the server stops, the database may be closed already: the next start says what happened.
      await this.failed(jobId, err).catch((error: unknown) => {
        logger.error('job could not be marked failed', { job: jobId, error });
      });
    }
  }

  private async failed(jobId: number, err: unknown): Promise<void> {
    const { stores, files, logger } = this.deps;
    logger.warn('job failed', { job: jobId, error: err });
    // Not when the thread was ended just after it had stored everything: then the job is done, and its rows stay.
    if (await stores.jobs.fail(jobId, jobErrorText(err))) await files.deleteAll(jobId);
    else await files.deleteUpload(jobId);
  }

  private async sweepFiles(): Promise<number> {
    const { stores, files } = this.deps;
    let swept = 0;
    for (const id of await files.jobIds()) {
      const job = await stores.jobs.get(id);
      if (job && isUnfinished(job)) continue;
      if (job?.status === 'done') await files.deleteUpload(id);
      else {
        await files.deleteAll(id);
        swept += 1;
      }
    }
    return swept;
  }
}

async function outlinesResult(
  deps: DataSourceDeps,
  actor: AuditActor,
  check: number | null,
): Promise<LandOutlinesResult> {
  if (check === null) return { loadId: (await stageFetch('land-outlines', null, deps, actor)).id, check: null };
  const [report] = await runChecks(deps, { keys: ['land-outlines'], force: true, maxRequests: check, actor });
  if (!report) throw new NotFoundError('This server doesn’t check this source');
  return { loadId: report.staged.at(-1) ?? null, check: report };
}

function assertPdf(bytes: Uint8Array): void {
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, PDF_START_WITHIN));
  if (!start.includes(PDF_START)) throw new PdfError('Uploaded file is not a readable PDF');
}
