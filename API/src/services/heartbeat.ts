/**
 * Marks the database every hour while the production server runs. Public searches write nothing, so without this a quiet
 * site and a dead copy in S3 would look the same to the weekly restore test (`deploy/restore-test.sh`).
 */
import type { Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';

const EVERY_MS = 3_600_000;

export interface Heartbeat {
  stop(): void;
}

export function startHeartbeat(stores: Pick<Stores, 'markAlive'>, logger: Logger): Heartbeat {
  const beat = (): void => {
    stores.markAlive(new Date()).catch((err: unknown) => {
      logger.warn('could not mark the database', { error: err instanceof Error ? err.message : String(err) });
    });
  };
  beat();
  // The timer never keeps the process alive on its own.
  const timer = setInterval(beat, EVERY_MS).unref();
  return {
    stop: () => {
      clearInterval(timer);
    },
  };
}
