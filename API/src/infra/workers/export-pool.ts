import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { RateLimitedError } from '../../domain/errors.js';
import type { HuntExporter, HuntExportJob } from '../../domain/hunt-export.js';
import type { ExportWorkerReply } from './export-worker.js';

/** Downloads that may wait for a free worker, across all visitors. */
export const EXPORT_QUEUE_LENGTH = 4;
/** `Retry-After` when the queue is full. */
export const EXPORT_RETRY_SECONDS = 5;

export interface ExportPoolOptions {
  /** Files built at once, each in its own thread (`EXPORT_WORKERS`). */
  readonly workers: number;
  readonly queueLength?: number;
  /** From asking to the finished file, waiting included; by then the request has been answered 504. */
  readonly timeoutMs: number;
}

interface Task {
  readonly job: HuntExportJob;
  readonly resolve: (file: Uint8Array<ArrayBuffer>) => void;
  readonly reject: (error: Error) => void;
  readonly timer: NodeJS.Timeout;
}

interface Slot {
  readonly worker: Worker;
  task: Task | null;
}

/**
 * A fixed number of threads that build download files, so a big Excel file never holds up other requests.
 * Threads start with the first downloads and are kept; one that crashes or runs too long is dropped, and the
 * next download starts another. When every thread is busy and the queue is full, a job is refused (429).
 */
export class ExportPool implements HuntExporter {
  private readonly slots = new Set<Slot>();
  private readonly queue: Task[] = [];
  private readonly queueLength: number;
  private closed = false;

  constructor(private readonly options: ExportPoolOptions) {
    this.queueLength = options.queueLength ?? EXPORT_QUEUE_LENGTH;
  }

  checkRoom(): void {
    const busy = [...this.slots].filter((s) => s.task).length;
    if (busy + this.queue.length >= this.options.workers + this.queueLength) {
      throw new RateLimitedError(
        'Many people are downloading files right now. Wait a few seconds and try again.',
        EXPORT_RETRY_SECONDS,
      );
    }
  }

  async build(job: HuntExportJob): Promise<Uint8Array<ArrayBuffer>> {
    if (this.closed) throw new Error('The export pool is closed');
    this.checkRoom();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.expire(task);
      }, this.options.timeoutMs);
      const task: Task = { job, resolve, reject, timer };
      this.queue.push(task);
      this.next();
    });
  }

  /** Stops every thread; downloads not finished are rejected. */
  async close(): Promise<void> {
    this.closed = true;
    for (const task of this.queue.splice(0)) fail(task, new Error('The export pool is closed'));
    await Promise.all([...this.slots].map((slot) => this.drop(slot, new Error('The export pool is closed'))));
  }

  /** Hands waiting jobs to free threads, starting threads up to the limit. */
  private next(): void {
    while (this.queue.length > 0) {
      let slot = [...this.slots].find((s) => !s.task);
      if (!slot && this.slots.size < this.options.workers) slot = this.start();
      if (!slot) return;
      const task = this.queue.shift();
      if (!task) return;
      slot.task = task;
      slot.worker.ref();
      try {
        slot.worker.postMessage(task.job);
      } catch (error) {
        this.finish(slot);
        fail(task, asError(error));
      }
    }
  }

  private start(): Slot {
    const slot: Slot = { worker: startWorker(), task: null };
    slot.worker.on('message', (reply: ExportWorkerReply) => {
      const task = this.finish(slot);
      if (task && 'file' in reply) {
        clearTimeout(task.timer);
        task.resolve(reply.file);
      } else if (task) fail(task, asError(reply.error));
      this.next();
    });
    // A crash (out of memory, a module that won't load) reports 'error', then 'exit'.
    slot.worker.on('error', (error) => {
      void this.drop(slot, asError(error));
      this.next();
    });
    slot.worker.on('exit', (code) => {
      void this.drop(slot, new Error(`The export worker stopped (exit code ${String(code)})`));
      this.next();
    });
    this.slots.add(slot);
    return slot;
  }

  /** Marks a thread free; an idle one doesn't keep the process running. */
  private finish(slot: Slot): Task | null {
    const { task } = slot;
    slot.task = null;
    slot.worker.unref();
    return task;
  }

  private async drop(slot: Slot, reason: Error): Promise<void> {
    this.slots.delete(slot);
    const task = this.finish(slot);
    if (task) fail(task, reason);
    await slot.worker.terminate();
  }

  private expire(task: Task): void {
    const reason = new Error(`The download took longer than ${String(this.options.timeoutMs)} ms`);
    const waiting = this.queue.indexOf(task);
    if (waiting >= 0) {
      this.queue.splice(waiting, 1);
      fail(task, reason);
      return;
    }
    const slot = [...this.slots].find((s) => s.task === task);
    if (!slot) return;
    void this.drop(slot, reason);
    this.next();
  }
}

function fail(task: Task, error: Error): void {
  clearTimeout(task.timer);
  task.reject(error);
}

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/**
 * The worker beside this file: `export-worker.js` in `dist/`. From the TypeScript sources (`npm run dev`, tests)
 * it is `export-worker.ts`, loaded through tsx, a dev dependency the built server never needs.
 */
function startWorker(): Worker {
  if (!import.meta.url.endsWith('.ts')) return new Worker(new URL('./export-worker.js', import.meta.url));
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
  return new Worker(new URL('./export-worker.ts', import.meta.url), { execArgv: ['--import', tsx] });
}
