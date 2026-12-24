import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutboxStore, Stores } from '../../src/domain/stores.js';
import type { NoticeFacts } from '../../src/domain/trip-notices.js';
import { createLogger } from '../../src/lib/logger.js';
import { outboxSender } from '../../src/services/notices/outbox.js';
import { DUE_EVERY_MS, DUE_STALE_MS, startDueTimer } from '../../src/services/trips/due-timer.js';

const logger = createLogger('error');

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T23:30:00Z') });
  vi.spyOn(logger, 'error').mockImplementation(() => undefined);
  vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function fakes() {
  const tripDue = {
    waiting: vi.fn(() => Promise.resolve<number[]>([])),
    takeStep: vi.fn(() => Promise.resolve(true)),
    putOff: vi.fn(() => Promise.resolve()),
    linkedQuestion: vi.fn(() => Promise.resolve(null)),
  };
  const clearPhonePlaces = vi.fn(() => Promise.resolve(0));
  const sender = { flush: vi.fn(() => Promise.resolve()), stop: vi.fn(() => Promise.resolve()) };
  const stores = { tripDue, trips: { clearPhonePlaces } } as unknown as Pick<Stores, 'trips' | 'tripDue'>;
  return { tripDue, clearPhonePlaces, sender, stores };
}

describe('startDueTimer', () => {
  it('looks at start and every 30 seconds, clears phone places every 5 minutes, until it is stopped', async () => {
    const { tripDue, clearPhonePlaces, sender, stores } = fakes();
    const timer = startDueTimer({ stores, sender, logger });
    await vi.advanceTimersByTimeAsync(0);
    expect(tripDue.waiting).toHaveBeenCalledTimes(1);
    expect(sender.flush).toHaveBeenCalledTimes(1);
    expect(clearPhonePlaces).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(tripDue.waiting).toHaveBeenCalledTimes(11);
    expect(clearPhonePlaces).toHaveBeenCalledTimes(2);
    await timer.stop();
    expect(sender.stop).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(tripDue.waiting).toHaveBeenCalledTimes(11);
  });

  it('puts off a row that fails, and takes everyone else’s step', async () => {
    const { tripDue, sender, stores } = fakes();
    tripDue.waiting.mockResolvedValueOnce([1, 2, 3]);
    tripDue.takeStep.mockRejectedValueOnce(new Error('odd row'));
    const timer = startDueTimer({ stores, sender, logger });
    await vi.advanceTimersByTimeAsync(0);
    expect(tripDue.takeStep.mock.calls.map(([id]: unknown[]) => id)).toEqual([1, 2, 3]);
    expect(tripDue.putOff).toHaveBeenCalledExactlyOnceWith(1, new Date());
    await vi.advanceTimersByTimeAsync(DUE_STALE_MS);
    expect(timer.healthy()).toBe(true);
    await timer.stop();
  });

  it('is unhealthy when no pass finished for 5 minutes: it can’t read, can’t write, or hangs', async () => {
    const broken: ((f: ReturnType<typeof fakes>) => void)[] = [
      (f) => f.tripDue.waiting.mockRejectedValue(new Error('locked')),
      (f) => {
        f.tripDue.waiting.mockResolvedValue([1]);
        f.tripDue.takeStep.mockRejectedValue(new Error('disk full'));
        f.tripDue.putOff.mockRejectedValue(new Error('disk full'));
      },
      (f) => f.tripDue.waiting.mockReturnValue(new Promise(() => undefined)),
    ];
    for (const breakIt of broken) {
      const f = fakes();
      const timer = startDueTimer({ stores: f.stores, sender: f.sender, logger });
      await vi.advanceTimersByTimeAsync(0);
      breakIt(f);
      await vi.advanceTimersByTimeAsync(DUE_STALE_MS - DUE_EVERY_MS);
      expect(timer.healthy()).toBe(true);
      await vi.advanceTimersByTimeAsync(2 * DUE_EVERY_MS);
      expect(timer.healthy()).toBe(false);
      void timer.stop();
    }
  });

  it('doesn’t wait for a slow mail server, and looks for nobody with sign-in off', async () => {
    const slow = fakes();
    slow.sender.flush.mockReturnValue(new Promise(() => undefined));
    const timer = startDueTimer({ stores: slow.stores, sender: slow.sender, logger });
    await vi.advanceTimersByTimeAsync(DUE_STALE_MS * 2);
    expect(timer.healthy()).toBe(true);
    void timer.stop();

    const off = fakes();
    const without = startDueTimer({ stores: off.stores, sender: null, logger });
    await vi.advanceTimersByTimeAsync(DUE_STALE_MS * 2);
    expect(off.tripDue.waiting).not.toHaveBeenCalled();
    expect(off.clearPhonePlaces).toHaveBeenCalled();
    expect(without.healthy()).toBe(true);
    await without.stop();
  });
});

describe('outboxSender', () => {
  /** Notices whose words can't be read, beside one that is fine. */
  it('puts off a notice it can’t read and goes on with the rest, one run at a time', async () => {
    let waiting = [1, 2];
    const outbox = {
      waiting: vi.fn(() => Promise.resolve(waiting)),
      facts: vi.fn((id: number) =>
        id === 1 ? Promise.reject(new Error('odd row')) : Promise.resolve<NoticeFacts | null>(null),
      ),
      close: vi.fn((id: number) => {
        waiting = waiting.filter((x) => x !== id);
        return Promise.resolve();
      }),
      retry: vi.fn((id: number) => {
        waiting = waiting.filter((x) => x !== id);
        return Promise.resolve();
      }),
    };
    const send = vi.fn(() => Promise.resolve());
    const sender = outboxSender({
      outbox: outbox as unknown as OutboxStore,
      mailer: { send },
      write: () => null,
      logger,
    });
    const first = sender.flush();
    expect(sender.flush()).toBe(first);
    await first;
    expect(outbox.retry).toHaveBeenCalledExactlyOnceWith(1, new Date(Date.now() + 15 * 60_000).toISOString());
    expect(outbox.close).toHaveBeenCalledExactlyOnceWith(2, 'dropped');
    expect(send).not.toHaveBeenCalled();
    await sender.stop();
    outbox.waiting.mockClear();
    await sender.flush();
    expect(outbox.waiting).not.toHaveBeenCalled();
  });
});
