import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Stores } from '../../src/domain/stores.js';
import { createLogger } from '../../src/lib/logger.js';
import { startPhonePlaceTimer } from '../../src/services/trips/clean-up.js';

describe('startPhonePlaceTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('looks at start and every few minutes, also after a failure, until it is stopped', async () => {
    const clearPhonePlaces = vi.fn(() => Promise.resolve(0));
    clearPhonePlaces.mockRejectedValueOnce(new Error('locked'));
    const logger = createLogger('error');
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const timer = startPhonePlaceTimer({ trips: { clearPhonePlaces } } as unknown as Pick<Stores, 'trips'>, logger);
    await vi.advanceTimersByTimeAsync(0);
    expect(clearPhonePlaces).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(clearPhonePlaces).toHaveBeenCalledTimes(2);
    timer.stop();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(clearPhonePlaces).toHaveBeenCalledTimes(2);
  });
});
