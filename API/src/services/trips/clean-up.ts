/**
 * Deletes where phones were at check-ins, an hour after everyone on the trip is home safe. That can't wait for the daily
 * clean-ups (`services/housekeeping.ts`), so it looks every few minutes, and once at start for what came due while the
 * server was off.
 */
import type { Stores } from '../../domain/stores.js';
import type { Logger } from '../../lib/logger.js';

const EVERY_MS = 5 * 60_000;

export interface PhonePlaceTimer {
  stop(): void;
}

export function startPhonePlaceTimer(stores: Pick<Stores, 'trips'>, logger: Logger): PhonePlaceTimer {
  const run = async (): Promise<void> => {
    try {
      const deleted = await stores.trips.clearPhonePlaces(new Date());
      if (deleted > 0) logger.info('phone places of finished trips deleted', { deleted });
    } catch (error) {
      logger.error('deleting phone places failed', { error });
    }
  };
  void run();
  const timer = setInterval(() => void run(), EVERY_MS);
  timer.unref();
  return {
    stop: () => {
      clearInterval(timer);
    },
  };
}
