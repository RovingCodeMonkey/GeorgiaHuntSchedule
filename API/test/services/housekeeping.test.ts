import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Stores } from '../../src/domain/stores.js';
import { georgiaToday } from '../../src/lib/georgia-today.js';
import { createLogger } from '../../src/lib/logger.js';
import {
  housekeepingTasks,
  runHousekeeping,
  startHousekeeping,
  type HousekeepingTask,
} from '../../src/services/housekeeping.js';

const logger = createLogger('error');
const HOUR = 3_600_000;
/** Dec 5, 2026, midnight in Georgia. */
const MIDNIGHT = new Date('2026-12-05T05:00:00.000Z');

const task = (name: string, run: HousekeepingTask['run'] = () => Promise.resolve({ rows: 1 })) => ({
  name,
  run: vi.fn(run),
});

describe('a housekeeping run', () => {
  it('goes on after a task that fails', async () => {
    const broken = task('broken', () => Promise.reject(new Error('locked')));
    const next = task('next');
    await runHousekeeping([broken, next], logger, { now: MIDNIGHT, signal: new AbortController().signal });
    expect(broken.run).toHaveBeenCalledOnce();
    expect(next.run).toHaveBeenCalledOnce();
  });

  it('starts no further task once it is stopped', async () => {
    const stopping = new AbortController();
    const first = task('first', () => {
      stopping.abort();
      return Promise.resolve({});
    });
    const second = task('second');
    await runHousekeeping([first, second], logger, { now: MIDNIGHT, signal: stopping.signal });
    expect(second.run).not.toHaveBeenCalled();
  });

  it('clears expired sign-ins, assistant rows and finished trips, and writes the day’s reminders', async () => {
    const clearExpiredSignIns = vi.fn(() => Promise.resolve({ sessions: 1, verifications: 2, rateLimits: 3 }));
    const pruneExpired = vi.fn(() =>
      Promise.resolve({ accessTokens: 1, refreshTokens: 1, clientAssertions: 0, approvalTokens: 2, changes: 0 }),
    );
    const clearOldTrips = vi.fn(() => Promise.resolve({ events: 4, people: 1, followers: 2, photos: 1 }));
    const remindSavePhotos = vi.fn(() => Promise.resolve(1));
    const remindNotHome = vi.fn(() => Promise.resolve(2));
    const outbox = { clearOldTrips, remindSavePhotos, remindNotHome } as unknown as Stores['outbox'];
    const assistants = { pruneExpired } as unknown as Stores['assistants'];
    const deleteOldSignIns = vi.fn(() => Promise.resolve(7));
    const audit = { deleteOldSignIns } as unknown as Stores['audit'];
    const trips = {} as unknown as Stores['trips'];
    const signal = new AbortController().signal;
    await runHousekeeping(housekeepingTasks({ clearExpiredSignIns, outbox, assistants, audit, trips }), logger, {
      now: MIDNIGHT,
      signal,
    });
    expect(clearExpiredSignIns).toHaveBeenCalledExactlyOnceWith(MIDNIGHT);
    // A year back.
    expect(deleteOldSignIns).toHaveBeenCalledExactlyOnceWith(new Date('2025-12-05T05:00:00.000Z'));
    expect(pruneExpired).toHaveBeenCalledExactlyOnceWith(MIDNIGHT);
    expect(clearOldTrips).toHaveBeenCalledExactlyOnceWith(MIDNIGHT);
    expect(remindSavePhotos).toHaveBeenCalledExactlyOnceWith(MIDNIGHT);
    expect(remindNotHome).toHaveBeenCalledExactlyOnceWith(georgiaToday(MIDNIGHT));
  });
});

describe('accounts whose email was never confirmed', () => {
  const stores = {} as Parameters<typeof housekeepingTasks>[0];

  it('are deleted in the daily run, and only with sign-in on', async () => {
    const deleteUnverified = vi.fn(() => Promise.resolve(3));
    const cleanUp = housekeepingTasks(stores, null, { deleteUnverified }).find((t) => t.name === 'unverified-accounts');
    const { signal } = new AbortController();
    expect(await cleanUp?.run({ now: MIDNIGHT, signal })).toEqual({ accounts: 3 });
    expect(deleteUnverified).toHaveBeenCalledExactlyOnceWith(MIDNIGHT, signal);
    expect(housekeepingTasks(stores).map((t) => t.name)).not.toContain('unverified-accounts');
  });
});

describe('files that interrupted photo uploads left', () => {
  it('are deleted in the daily run', async () => {
    const clearLeftUploads = vi.fn(() => Promise.resolve(2));
    const photos = { clearLeftUploads } as unknown as Parameters<typeof housekeepingTasks>[3];
    const stores = {} as Parameters<typeof housekeepingTasks>[0];
    const cleanUp = housekeepingTasks(stores, null, null, photos).find((t) => t.name === 'photo-left-uploads');
    const { signal } = new AbortController();
    expect(await cleanUp?.run({ now: MIDNIGHT, signal })).toEqual({ files: 2 });
    expect(clearLeftUploads).toHaveBeenCalledExactlyOnceWith(MIDNIGHT, signal);
  });
});

describe('the daily timer', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: MIDNIGHT });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs once a day, between 1 and 2 AM in Georgia', async () => {
    const daily = task('daily');
    const housekeeping = startHousekeeping([daily], logger, { random: () => 0.5 });
    await vi.advanceTimersByTimeAsync(1.4 * HOUR);
    expect(daily.run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0.2 * HOUR);
    expect(daily.run).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(24 * HOUR);
    expect(daily.run).toHaveBeenCalledTimes(2);

    await housekeeping.stop();
    await vi.advanceTimersByTimeAsync(48 * HOUR);
    expect(daily.run).toHaveBeenCalledTimes(2);
  });

  it('waits for a running task when stopped, and tells it to stop', async () => {
    let finish: (() => void) | undefined;
    let seen: AbortSignal | undefined;
    const slow = task('slow', ({ signal }) => {
      seen = signal;
      return new Promise((resolve) => {
        finish = () => {
          resolve({});
        };
      });
    });
    const housekeeping = startHousekeeping([slow], logger, { random: () => 0 });
    await vi.advanceTimersByTimeAsync(1.1 * HOUR);

    let ended = false;
    const stopped = housekeeping.stop().then(() => {
      ended = true;
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(seen?.aborted).toBe(true);
    expect(ended).toBe(false);
    finish?.();
    await stopped;
    expect(ended).toBe(true);
  });
});
