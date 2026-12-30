import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { Worker } from 'node:worker_threads';
import { JobStoppedError, PdfError } from '../../domain/errors.js';
import { SERVER_RESTARTED } from '../../domain/jobs.js';
import type { Logger } from '../../lib/logger.js';
import { taskRunningError, type JobTask, type JobTaskResult, type JobTaskRunner } from '../../services/job-tasks.js';
import type { JobWorkerConfig, JobWorkerData, JobWorkerReply } from './job-worker.js';

/** From a task's start. A booklet takes one to three minutes; the AI's slow free tier can add several. */
export const JOB_TIMEOUT_MS = 30 * 60_000;
/** A person waits for this one. A small file takes about 2 seconds, starting the thread included. */
export const PDF_TEXT_TIMEOUT_MS = 30_000;
const timeoutOf = (task: JobTask): number => (task.type === 'pdf-text' ? PDF_TEXT_TIMEOUT_MS : JOB_TIMEOUT_MS);

/**
 * A task that needs more ends alone, instead of the container running out for everyone. Measured (Dec 2026): the 2026
 * booklet, 112 pages, takes 330 MB of heap and 670 MB in all, pictures included.
 */
const WORKER_HEAP = { maxOldGenerationSizeMb: 512 } as const;
const MB = 1024 * 1024;
/**
 * The heap limit doesn't count file bytes, decoded images and canvases, which a PDF can make huge: the task also ends when
 * the whole server has grown this much since it started.
 */
export const JOB_MEMORY_BYTES = 700 * MB;
/**
 * Or when the whole server takes this share of what its container has, as Linux ends it at the limit: 960 of 1200 MB
 * (`mem_limit`, `deploy/compose.yaml`). Without a container there is no such limit. Run from the TypeScript sources, a thread
 * loads the compiler too and leaves hundreds of MB behind; the built server gets all of it back.
 */
const SERVER_MEMORY_SHARE = 0.8;
const serverLimit = (): number => process.constrainedMemory() * SERVER_MEMORY_SHARE || Infinity;
/** Often: a small made-up PDF took several hundred MB within half a second. */
const MEMORY_CHECK_MS = 50;
const STOP_WAIT_MS = 10_000;

export interface JobThreadOptions {
  readonly config: JobWorkerConfig;
  readonly logger: Logger;
  /** Instead of the task's own limit (tests). */
  readonly timeoutMs?: number;
  readonly memoryBytes?: number;
  /** The server's memory in bytes, replaced in tests. */
  readonly memoryUsed?: () => number;
  /** Replaced in tests. */
  readonly startWorker?: (data: JobWorkerData) => Worker;
}

/**
 * Runs the heavy part of staff's jobs, one task at a time, each in a thread of its own that ends with it: what pdf.js and the
 * canvas took is given back, and a crash, an endless loop or too much memory ends that task and nothing else.
 */
export class JobThread implements JobTaskRunner {
  private last: Promise<unknown> = Promise.resolve();
  private stopRunning: ((reason: JobStoppedError) => Promise<void>) | null = null;
  /** The running task's type, then those waiting. */
  private readonly unfinished: JobTask['type'][] = [];
  private closed = false;

  constructor(private readonly options: JobThreadOptions) {}

  run<T extends JobTask>(task: T): Promise<JobTaskResult<T>> {
    this.unfinished.push(task.type);
    const mine = this.last
      .then(() => this.start(task))
      .finally(() => {
        this.unfinished.shift();
      });
    this.last = mine.catch(() => undefined);
    return mine as Promise<JobTaskResult<T>>;
  }

  async runNow<T extends JobTask>(task: T): Promise<JobTaskResult<T>> {
    const [running] = this.unfinished;
    if (running) throw taskRunningError(running);
    return this.run(task);
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.stopRunning?.(new JobStoppedError(SERVER_RESTARTED));
  }

  private start(task: JobTask): Promise<JobTaskResult<JobTask>> {
    return new Promise((resolve, reject) => {
      if (this.closed) throw new JobStoppedError(SERVER_RESTARTED);
      const { config, logger } = this.options;
      const memoryUsed = this.options.memoryUsed ?? (() => process.memoryUsage.rss());
      const { memoryBytes = JOB_MEMORY_BYTES } = this.options;
      const serverMemoryBytes = serverLimit();
      const before = memoryUsed();
      let most = before;
      const inMb = (): object => ({ beforeMb: Math.round(before / MB), mostMb: Math.round(most / MB) });
      const worker = (this.options.startWorker ?? startJobWorker)({ config, task });

      const end = async (settle: () => void): Promise<void> => {
        if (this.stopRunning !== stop) return; // settled already
        this.stopRunning = null;
        clearTimeout(timer);
        clearInterval(memoryTimer);
        logger.info('job task ended', { task: task.type, ...inMb() });
        // Before the next task, and before anybody is told: nothing of this one is written after that. A few native calls
        // can't be interrupted, so it isn't waited for forever: a job already marked failed can't store anything any more.
        await Promise.race([worker.terminate(), sleep(STOP_WAIT_MS, null, { ref: false })]);
        settle();
      };
      const stop = (reason: JobStoppedError): Promise<void> =>
        end(() => {
          reject(reason);
        });
      this.stopRunning = stop;

      const timer = setTimeout(
        () => {
          logger.warn('job task took too long', { task: task.type });
          void stop(new JobStoppedError('This took too long, so it was stopped. Is it the right file?'));
        },
        this.options.timeoutMs ?? timeoutOf(task),
      );
      const memoryTimer = setInterval(() => {
        const used = memoryUsed();
        most = Math.max(most, used);
        if (used - before < memoryBytes && used < serverMemoryBytes) return;
        logger.warn('job task needed too much memory', { task: task.type, ...inMb() });
        void stop(new JobStoppedError(TOO_MUCH_MEMORY));
      }, MEMORY_CHECK_MS);

      worker.on('message', (reply: JobWorkerReply) => {
        void end(() => {
          if ('done' in reply) resolve(reply.done);
          else reject(reply.badPdf ? new PdfError(reply.failed) : new JobStoppedError(reply.failed));
        });
      });
      // A crash reports 'error', then 'exit'.
      worker.on('error', (error: Error) => {
        logger.error('job thread failed', { task: task.type, error });
        const outOfMemory = 'code' in error && error.code === 'ERR_WORKER_OUT_OF_MEMORY';
        void end(() => {
          reject(outOfMemory ? new JobStoppedError(TOO_MUCH_MEMORY) : error);
        });
      });
      worker.on('exit', (code) => {
        void end(() => {
          reject(new Error(`The job thread stopped (exit code ${String(code)})`));
        });
      });
    });
  }
}

const TOO_MUCH_MEMORY =
  'This needed more memory than the server can spare, so it was stopped. Is it the right file? If it is, try again later.';

/**
 * The worker beside this file: `job-worker.js` in `dist/`. From the TypeScript sources (`npm run dev`, tests) it is
 * `job-worker.ts`, loaded through tsx, a dev dependency the built server never needs.
 */
export function startJobWorker(data: JobWorkerData): Worker {
  // `--max-old-space-size` (production sets it in NODE_OPTIONS) would win over WORKER_HEAP. A thread reads it only when it
  // starts, so clearing it here leaves this thread's own heap as it is.
  setFlagsFromString('--max-old-space-size=0');
  const options = { workerData: data, resourceLimits: WORKER_HEAP };
  if (!import.meta.url.endsWith('.ts')) return new Worker(new URL('./job-worker.js', import.meta.url), options);
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
  return new Worker(new URL('./job-worker.ts', import.meta.url), { ...options, execArgv: ['--import', tsx] });
}
