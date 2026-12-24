import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { Worker } from 'node:worker_threads';
import { ExportStoppedError, RateLimitedError } from '../../domain/errors.js';
import type { ExportPlace, ExportVisitor, HuntExporter, HuntExportJob } from '../../domain/hunt-export.js';
import type { ExportWorkerReply } from './export-worker.js';

/** Downloads that may wait for a free worker, across all visitors. */
export const EXPORT_QUEUE_LENGTH = 4;
/** Downloads one visitor may have running or waiting, so nobody takes every place. */
export const EXPORTS_PER_VISITOR = 2;
/** `Retry-After` when there is no room. */
export const EXPORT_RETRY_SECONDS = 5;
/** From taking a place to the finished file, waiting included. Shorter than the request's own limit (`PUBLIC_TIMEOUT_MS`). */
export const EXPORT_TIMEOUT_MS = 25_000;

/**
 * A download that needs more fails alone, instead of the container running out for everyone. Measured (Dec 2026): 20,000
 * rows as Excel fit in 256 MB, and all four hunt years together are 11,400.
 */
const WORKER_HEAP = { maxOldGenerationSizeMb: 384 } as const;

export interface ExportPoolOptions {
  /** Files built at once, each in its own thread (`EXPORT_WORKERS`). */
  readonly workers: number;
  readonly timeoutMs?: number;
  /** Replaced in tests. */
  readonly startWorker?: () => Worker;
}

interface Task {
  readonly job: HuntExportJob;
  readonly resolve: (file: Uint8Array<ArrayBuffer>) => void;
  readonly reject: (error: Error) => void;
}

/** A download's place, from `reserve` until its file is built or it is stopped. */
interface Place {
  readonly client: string;
  /** Set by `build`; before that the search is still running. */
  task: Task | null;
  /** Why it was stopped, for a `build` that comes after. */
  stopped: Error | null;
  /** Clears the timer and the abort listener. */
  cleanUp: () => void;
}

interface Slot {
  readonly worker: Worker;
  place: Place | null;
}

/**
 * A fixed number of threads that build download files, so a big Excel file never holds up other requests.
 * Threads start with the first downloads and are kept; one that crashes or is stopped mid-file is dropped, and
 * the next download starts another. Past the limits, `reserve` refuses (429).
 */
export class ExportPool implements HuntExporter {
  private readonly places = new Set<Place>();
  private readonly queue: Place[] = [];
  private readonly slots = new Set<Slot>();
  private readonly timeoutMs: number;
  private readonly startWorker: () => Worker;
  private closed = false;

  constructor(private readonly options: ExportPoolOptions) {
    this.timeoutMs = options.timeoutMs ?? EXPORT_TIMEOUT_MS;
    this.startWorker = options.startWorker ?? startExportWorker;
  }

  reserve({ client, signal }: ExportVisitor): ExportPlace {
    if (this.closed) throw restarting();
    if ([...this.places].filter((p) => p.client === client).length >= EXPORTS_PER_VISITOR) {
      throw new RateLimitedError(
        'Your last downloads are still being prepared. Wait a few seconds and try again.',
        EXPORT_RETRY_SECONDS,
      );
    }
    if (this.places.size >= this.options.workers + EXPORT_QUEUE_LENGTH) {
      throw new RateLimitedError(
        'Many people are downloading files right now. Wait a few seconds and try again.',
        EXPORT_RETRY_SECONDS,
      );
    }
    const place: Place = { client, task: null, stopped: null, cleanUp: () => undefined };
    const onAbort = (): void => {
      this.stop(place, new ExportStoppedError('The download was cancelled', true));
    };
    const timer = setTimeout(() => {
      this.stop(place, new ExportStoppedError('The download took too long. Try again, or narrow the search.'));
    }, this.timeoutMs);
    place.cleanUp = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    this.places.add(place);
    signal?.addEventListener('abort', onAbort);
    if (signal?.aborted) onAbort();
    return {
      build: (job) => this.build(place, job),
      release: () => {
        this.stop(place, new ExportStoppedError('The download was given up', true));
      },
    };
  }

  /** Stops every thread; downloads not finished are rejected. */
  async close(): Promise<void> {
    this.closed = true;
    const workers = [...this.slots].map((s) => s.worker);
    for (const place of [...this.places]) this.stop(place, restarting());
    this.slots.clear();
    await Promise.all(workers.map((w) => w.terminate()));
  }

  private build(place: Place, job: HuntExportJob): Promise<Uint8Array<ArrayBuffer>> {
    return new Promise((resolve, reject) => {
      if (place.stopped || !this.places.has(place)) {
        reject(place.stopped ?? new Error('This download was already built'));
        return;
      }
      place.task = { job, resolve, reject };
      this.queue.push(place);
      this.next();
    });
  }

  /** Hands waiting downloads to free threads, starting threads up to the limit. Never throws. */
  private next(): void {
    while (!this.closed) {
      const place = this.queue[0];
      if (!place?.task) return;
      let slot = [...this.slots].find((s) => !s.place);
      if (!slot && this.slots.size >= this.options.workers) return;
      this.queue.shift();
      try {
        slot ??= this.start();
        slot.worker.postMessage(place.task.job);
        slot.worker.ref();
        slot.place = place;
      } catch (error) {
        // No thread to be had, or a job that can't be sent: this download fails, not the server.
        this.settle(place)?.reject(asError(error));
      }
    }
  }

  private start(): Slot {
    const slot: Slot = { worker: this.startWorker(), place: null };
    slot.worker.unref();
    slot.worker.on('message', (reply: ExportWorkerReply) => {
      const { place } = slot;
      slot.place = null;
      // An idle thread doesn't keep the process running.
      slot.worker.unref();
      const task = place && this.settle(place);
      if ('file' in reply) task?.resolve(reply.file);
      else task?.reject(asError(reply.error));
      this.next();
    });
    // A crash (out of memory, a module that won't load) reports 'error', then 'exit'.
    slot.worker.on('error', (error) => {
      this.lose(slot, asError(error));
    });
    slot.worker.on('exit', (code) => {
      this.lose(slot, new Error(`The export worker stopped (exit code ${String(code)})`));
    });
    this.slots.add(slot);
    return slot;
  }

  /** A thread that ended by itself: its download fails, the ones waiting go on. */
  private lose(slot: Slot, reason: Error): void {
    this.slots.delete(slot);
    const { place } = slot;
    slot.place = null;
    if (place) this.settle(place)?.reject(reason);
    this.next();
  }

  /** Gives up a download wherever it is; does nothing once it is settled. */
  private stop(place: Place, reason: Error): void {
    if (!this.places.has(place)) return;
    place.stopped = reason;
    const waiting = this.queue.indexOf(place);
    if (waiting >= 0) this.queue.splice(waiting, 1);
    this.settle(place)?.reject(reason);
    const slot = [...this.slots].find((s) => s.place === place);
    if (!slot) return;
    // Mid-file, a thread can only be ended.
    slot.place = null;
    this.slots.delete(slot);
    void slot.worker.terminate();
    this.next();
  }

  /** Frees the place, and gives back whoever waits for the file. */
  private settle(place: Place): Task | null {
    this.places.delete(place);
    place.cleanUp();
    const { task } = place;
    place.task = null;
    return task;
  }
}

const restarting = (): Error => new ExportStoppedError('The server is restarting. Try the download again in a minute.');

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/**
 * The worker beside this file: `export-worker.js` in `dist/`. From the TypeScript sources (`npm run dev`, tests)
 * it is `export-worker.ts`, loaded through tsx, a dev dependency the built server never needs.
 */
export function startExportWorker(): Worker {
  // `--max-old-space-size` (production sets it in NODE_OPTIONS) would win over WORKER_HEAP. A thread reads it only when it
  // starts, so clearing it here leaves this thread's own heap as it is.
  setFlagsFromString('--max-old-space-size=0');
  if (!import.meta.url.endsWith('.ts')) {
    return new Worker(new URL('./export-worker.js', import.meta.url), { resourceLimits: WORKER_HEAP });
  }
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
  return new Worker(new URL('./export-worker.ts', import.meta.url), {
    execArgv: ['--import', tsx],
    resourceLimits: WORKER_HEAP,
  });
}
