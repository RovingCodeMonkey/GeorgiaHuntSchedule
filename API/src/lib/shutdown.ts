/**
 * Stops the server in order, and always closes the database: open requests get a while to finish, then their connections
 * are cut, and closing (which writes the WAL into the database file) comes last, before Litestream copies the last writes.
 */
import type { Server } from 'node:http';
import type { Logger } from './logger.js';

/** Open requests and running jobs may take this long. */
export const DRAIN_MS = 7_500;
/** What cut connections and jobs get to end by themselves, before the database closes under them. */
const SETTLE_MS = 500;
/** The process ends by now whatever happens. Docker waits 15 s before it kills (`deploy/compose.yaml`). */
const DEADLINE_MS = 10_000;
/** A connection kept alive becomes idle only once its last answer is sent, so idle ones are closed again and again. */
const IDLE_SWEEP_MS = 250;

export interface ShutdownOptions {
  readonly server: Pick<Server, 'close' | 'closeIdleConnections' | 'closeAllConnections'>;
  /**
   * Called at once: stops timers and tells running work to end. A returned promise is waited for, no longer than open
   * requests are. Connections that Node hands over (WebSockets) must be ended here: `closeAllConnections` misses them.
   */
  readonly stop: readonly (() => unknown)[];
  readonly closeDatabase: () => Promise<void>;
  readonly logger: Logger;
  readonly exit?: (code: number) => void;
  readonly drainMs?: number;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The function that shuts down; calling it again changes nothing. */
export function createShutdown(options: ShutdownOptions): (reason: string) => Promise<void> {
  const { server, logger } = options;
  const exit = options.exit ?? ((code: number) => process.exit(code));
  let running: Promise<void> | null = null;

  const drain = async (): Promise<void> => {
    const sweep = setInterval(() => {
      server.closeIdleConnections();
    }, IDLE_SWEEP_MS);
    let cut: NodeJS.Timeout | undefined;
    let giveUp: NodeJS.Timeout | undefined;
    try {
      const requests = new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeIdleConnections();
      });
      // Each in a promise of its own, so one that throws stops neither the others nor the shutdown.
      const jobs = options.stop.map(async (stop) => {
        try {
          await stop();
        } catch (err) {
          logger.warn('could not stop a job cleanly', { error: messageOf(err) });
        }
      });
      const outOfTime = new Promise<void>((resolve) => {
        cut = setTimeout(() => {
          logger.warn('shutdown: cutting off what is still open');
          server.closeAllConnections();
          giveUp = setTimeout(resolve, SETTLE_MS);
        }, options.drainMs ?? DRAIN_MS);
      });
      await Promise.race([Promise.all([requests, ...jobs]), outOfTime]);
    } finally {
      clearInterval(sweep);
      clearTimeout(cut);
      clearTimeout(giveUp);
    }
  };

  const run = async (reason: string): Promise<void> => {
    logger.info('shutting down', { signal: reason });
    const deadline = setTimeout(() => {
      exit(1);
    }, DEADLINE_MS).unref();
    let code = 0;
    try {
      await drain();
    } catch (err) {
      code = 1;
      logger.error('shutdown: draining failed', { error: messageOf(err) });
    }
    try {
      await options.closeDatabase();
      logger.info('database closed');
    } catch (err) {
      code = 1;
      logger.error('could not close the database', { error: messageOf(err) });
    }
    clearTimeout(deadline);
    exit(code);
  };

  return (reason) => (running ??= run(reason));
}
