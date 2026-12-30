import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { SourceArchive } from '../../src/domain/data-sources.js';
import type { Job, JobKind, JobOf } from '../../src/domain/jobs.js';
import type { Stores } from '../../src/domain/stores.js';
import { folderJobFiles, type JobFiles } from '../../src/infra/data/job-files.js';
import { pdfPageRenderer } from '../../src/infra/pdf/page-pictures.js';
import { PdfSource } from '../../src/infra/pdf/pdf-source.js';
import { createLogger } from '../../src/lib/logger.js';
import {
  runJobTask,
  taskRunningError,
  type JobTask,
  type JobTaskDeps,
  type JobTaskRunner,
} from '../../src/services/job-tasks.js';
import { StaffJobs } from '../../src/services/jobs.js';

const logger = createLogger('error');

/** What a job's thread has, over the test's own stores and without an AI. */
export function taskDeps(stores: Stores, files: JobFiles, archive: SourceArchive | null = null): JobTaskDeps {
  return {
    stores,
    profile: georgiaProfile,
    llm: null,
    logger,
    pages: archive && { stores, archive, renderer: pdfPageRenderer(), logger },
    loadPdf: (bytes) => PdfSource.load(bytes),
    saveRows: (jobId, format, bytes) => files.saveRows(jobId, format, bytes),
  };
}

/**
 * Runs tasks right here instead of in a thread (which can't share an in-memory database), one at a time. `hold()` keeps
 * those that start from now on waiting until `release()`.
 */
export class InlineTasks implements JobTaskRunner {
  readonly ran: JobTask[] = [];
  private readonly unfinished: JobTask['type'][] = [];
  private gate: { readonly opened: Promise<void>; readonly open: () => void } | null = null;

  constructor(private readonly deps: JobTaskDeps) {}

  hold(): void {
    let open = (): void => undefined;
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    this.gate = { opened, open };
  }

  release(): void {
    this.gate?.open();
    this.gate = null;
  }

  run: JobTaskRunner['run'] = async (task) => {
    this.unfinished.push(task.type);
    try {
      await this.gate?.opened;
      this.ran.push(task);
      return await runJobTask(task, this.deps);
    } finally {
      this.unfinished.shift();
    }
  };

  runNow: JobTaskRunner['runNow'] = async (task) => {
    const [running] = this.unfinished;
    if (running) throw taskRunningError(running);
    return this.run(task);
  };

  close(): Promise<void> {
    return Promise.resolve();
  }
}

export interface TestJobs {
  readonly jobs: StaffJobs;
  readonly tasks: InlineTasks;
  readonly files: JobFiles;
  /** Where the uploads and rows are. */
  readonly dir: string;
  /** Waits until every job has ended, and returns this one. */
  ended(id: number): Promise<Job>;
  remove(): Promise<void>;
}

export async function testJobs(stores: Stores, archive: SourceArchive | null = null): Promise<TestJobs> {
  const dir = await mkdtemp(join(tmpdir(), 'ga-jobs-test-'));
  const files = folderJobFiles(dir);
  const tasks = new InlineTasks(taskDeps(stores, files, archive));
  const jobs = new StaffJobs({ stores, runner: tasks, files, logger });
  return {
    jobs,
    tasks,
    files,
    dir,
    ended: async (id) => {
      await jobs.idle();
      const job = await stores.jobs.get(id);
      if (!job) throw new Error(`no job ${String(id)}`);
      return job;
    },
    remove: () => rm(dir, { recursive: true, force: true }),
  };
}

/** The job's result, when it is a finished job of this kind. */
export function resultOf<K extends JobKind>(job: Job, kind: K): NonNullable<JobOf<K>['result']> {
  expect(job).toMatchObject({ kind, status: 'done', error: null });
  if (!job.result) throw new Error('the job has no result');
  return job.result as NonNullable<JobOf<K>['result']>;
}
