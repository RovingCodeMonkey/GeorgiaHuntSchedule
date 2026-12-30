import { parentPort, workerData } from 'node:worker_threads';
import type { AppConfig } from '../../config/env.js';
import { georgiaProfile } from '../../config/profiles/georgia.js';
import { PdfError } from '../../domain/errors.js';
import { jobErrorText } from '../../domain/jobs.js';
import { createLogger, type Logger } from '../../lib/logger.js';
import {
  readPdfText,
  runJobTask,
  type JobTask,
  type JobTaskDeps,
  type JobTaskResult,
} from '../../services/job-tasks.js';
import { createSourceArchive } from '../data/source-archive.js';
import { folderJobFiles, jobFilesDir } from '../data/job-files.js';
import { createStores } from '../db/index.js';
import { createLlmProvider } from '../llm/index.js';
import { pdfPageRenderer } from '../pdf/page-pictures.js';
import { PdfSource } from '../pdf/pdf-source.js';

/** The settings a task needs, as plain data. */
export type JobWorkerConfig = Pick<
  AppConfig,
  'databaseUrl' | 'backup' | 'llm' | 'logLevel' | 'sourceArchiveDir' | 'sourceBucket'
>;

/** What the thread is started with: it runs one task, answers once and is ended. */
export interface JobWorkerData {
  readonly config: JobWorkerConfig;
  readonly task: JobTask;
}

/** `failed`: the reason in words for staff. The error itself is in the log. `badPdf`: their file is the reason. */
export type JobWorkerReply =
  { readonly done: JobTaskResult<JobTask> } | { readonly failed: string; readonly badPdf: boolean };

const port = parentPort;
if (!port) throw new Error('job-worker.ts runs only as a worker thread');
const { config, task } = workerData as JobWorkerData;
const logger = createLogger(config.logLevel).child({ component: 'job' });

const loadPdf: JobTaskDeps['loadPdf'] = (bytes) => PdfSource.load(bytes);

async function run(): Promise<JobTaskResult<JobTask>> {
  if (task.type === 'pdf-text') return readPdfText(task, loadPdf);
  // The database must be the server's own: never a new, empty one.
  const stores = createStores(config.databaseUrl, config.backup, { requireExisting: true });
  try {
    return await runJobTask(task, depsOf(config, stores, logger));
  } finally {
    await stores.close();
  }
}

function depsOf(settings: JobWorkerConfig, stores: JobTaskDeps['stores'], log: Logger): JobTaskDeps {
  const files = folderJobFiles(jobFilesDir(settings));
  return {
    stores,
    profile: georgiaProfile,
    llm: createLlmProvider(settings, log),
    logger: log,
    pages: { stores, archive: createSourceArchive(settings), renderer: pdfPageRenderer(), logger: log },
    loadPdf,
    saveRows: (jobId, format, bytes) => files.saveRows(jobId, format, bytes),
  };
}

run().then(
  (done) => {
    port.postMessage({ done } satisfies JobWorkerReply);
  },
  (error: unknown) => {
    logger.error('job task failed', { task: task.type, error });
    port.postMessage({ failed: jobErrorText(error), badPdf: error instanceof PdfError } satisfies JobWorkerReply);
  },
);
