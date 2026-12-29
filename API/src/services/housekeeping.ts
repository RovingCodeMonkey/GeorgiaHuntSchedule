/**
 * The one daily clean-up run. Anything that deletes old rows once a day registers a task here instead of starting a timer
 * of its own: add it to `housekeepingTasks`. One app instance runs it (Lightsail), so no lock is needed.
 */
import { nextTimeInWindow } from '../domain/data-checks.js';
import type { Stores } from '../domain/stores.js';
import type { PhotoStore } from '../domain/photos.js';
import { georgiaToday } from '../lib/georgia-today.js';
import type { Logger } from '../lib/logger.js';
import { saveAllSeeds } from './data-sources/seed-archive.js';
import type { DataSourceDeps } from './data-sources/types.js';
import type { StaffJobs } from './jobs.js';
import type { PhotoDeleter } from './photos/deleter.js';
import { sweepOrphanPhotos } from './photos/sweep.js';

export interface HousekeepingTask {
  /** Names it in the log. */
  readonly name: string;
  /**
   * Does the work and returns counts for the log (never whose rows they were). One that works in batches or waits checks
   * `signal` between steps: after a stop the database closes within seconds.
   */
  run(context: { readonly now: Date; readonly signal: AbortSignal }): Promise<Readonly<Record<string, number>>>;
}

/** The hours (Georgia time) a run starts in, before the daily check for new data. */
export const HOUSEKEEPING_WINDOW = { fromHour: 1, toHour: 2 } as const;

/** The sign-in service's part (`infra/auth/unverified.ts`). */
export interface UnverifiedAccounts {
  deleteUnverified(now: Date, signal: AbortSignal): Promise<number>;
}

/** What the daily run needs to clean up after trip photos. */
export interface PhotoCleanUp {
  readonly photoStore: PhotoStore;
  readonly photoDeleter: PhotoDeleter;
  /** Deletes the files that interrupted uploads left on the server's disk (`infra/photos/stream-sanitize.ts`). */
  clearLeftUploads(now: Date, signal: AbortSignal): Promise<number>;
}

/** How long the sign-ins of people who aren't staff stay in the change history. The privacy page says so. */
export const SIGN_INS_KEEP_MONTHS = 12;

function monthsBefore(now: Date, months: number): Date {
  const before = new Date(now);
  before.setUTCMonth(before.getUTCMonth() - months);
  return before;
}

/**
 * Every task of the daily run, in order. `sourceDeps` (the server gives it): seed files are saved again too. `accounts`
 * is null with sign-in off.
 */
export function housekeepingTasks(
  stores: Pick<Stores, 'clearExpiredSignIns' | 'outbox' | 'assistants' | 'audit' | 'trips'>,
  sourceDeps: DataSourceDeps | null = null,
  accounts: UnverifiedAccounts | null = null,
  photos: PhotoCleanUp | null = null,
  jobs: Pick<StaffJobs, 'cleanUp'> | null = null,
): HousekeepingTask[] {
  return [
    {
      name: 'expired-sign-ins',
      run: async ({ now }) => ({ ...(await stores.clearExpiredSignIns(now)) }),
    },
    {
      name: 'old-sign-ins',
      run: async ({ now }) => ({
        signIns: await stores.audit.deleteOldSignIns(monthsBefore(now, SIGN_INS_KEEP_MONTHS)),
      }),
    },
    ...(accounts
      ? [
          {
            name: 'unverified-accounts',
            run: async ({ now, signal }: { now: Date; signal: AbortSignal }) => ({
              accounts: await accounts.deleteUnverified(now, signal),
            }),
          },
        ]
      : []),
    {
      name: 'assistant-housekeeping',
      run: async ({ now }) => ({ ...(await stores.assistants.pruneExpired(now)) }),
    },
    {
      name: 'finished-trips',
      run: async ({ now }) => ({ ...(await stores.outbox.clearOldTrips(now)) }),
    },
    {
      name: 'save-photos-reminders',
      run: async ({ now }) => ({ reminders: await stores.outbox.remindSavePhotos(now) }),
    },
    // Written now, sent at 9 AM (`reminderAt`).
    {
      name: 'not-home-reminders',
      run: async ({ now }) => ({ reminders: await stores.outbox.remindNotHome(georgiaToday(now)) }),
    },
    ...(photos
      ? [
          {
            name: 'photo-deletes',
            run: async () => {
              await photos.photoDeleter.flush();
              return { flushed: 1 };
            },
          },
          {
            name: 'photo-left-uploads',
            run: async ({ now, signal }: { now: Date; signal: AbortSignal }) => ({
              files: await photos.clearLeftUploads(now, signal),
            }),
          },
          {
            name: 'photo-orphan-sweep',
            run: ({ now, signal }: { now: Date; signal: AbortSignal }) =>
              sweepOrphanPhotos({ trips: stores.trips, photoStore: photos.photoStore, now, signal }),
          },
        ]
      : []),
    ...(jobs ? [{ name: 'old-jobs', run: async ({ now }: { now: Date }) => ({ ...(await jobs.cleanUp(now)) }) }] : []),
    // Last: a slow S3 holds up nothing else.
    ...(sourceDeps
      ? [{ name: 'seed-files', run: ({ signal }: { signal: AbortSignal }) => saveAllSeeds(sourceDeps, signal) }]
      : []),
  ];
}

/** Runs the tasks one after another. One that fails is logged and doesn't stop the others. */
export async function runHousekeeping(
  tasks: readonly HousekeepingTask[],
  logger: Logger,
  context: { readonly now: Date; readonly signal: AbortSignal },
): Promise<void> {
  for (const task of tasks) {
    if (context.signal.aborted) return;
    try {
      logger.info('housekeeping', { task: task.name, ...(await task.run(context)) });
    } catch (err) {
      logger.error('housekeeping failed', { task: task.name, error: err instanceof Error ? err.message : String(err) });
    }
  }
}

export interface Housekeeping {
  /** Starts nothing more; resolves once a task that was running has ended. */
  stop(): Promise<void>;
}

export function startHousekeeping(
  tasks: readonly HousekeepingTask[],
  logger: Logger,
  clock: { readonly now?: () => Date; readonly random?: () => number } = {},
): Housekeeping {
  const now = clock.now ?? (() => new Date());
  const random = clock.random ?? Math.random;
  const stopping = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();

  const schedule = (): void => {
    if (stopping.signal.aborted) return;
    const at = nextTimeInWindow(now(), random, HOUSEKEEPING_WINDOW);
    timer = setTimeout(
      () => {
        running = runHousekeeping(tasks, logger, { now: now(), signal: stopping.signal }).finally(schedule);
      },
      Math.max(at.getTime() - now().getTime(), 1_000),
    );
    // The timer never keeps the process alive on its own.
    timer.unref();
  };
  schedule();

  return {
    stop: () => {
      stopping.abort();
      clearTimeout(timer);
      return running;
    },
  };
}
