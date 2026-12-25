/**
 * Work an answer doesn't wait for (sign-in emails), kept track of so that a shutdown can wait for it. A task that fails is
 * logged here: nobody else hears of it.
 */
import type { Logger } from './logger.js';

export interface BackgroundTasks {
  run(what: string, task: Promise<unknown>): void;
  /** Resolves once nothing is running, tasks started meanwhile included. */
  settled(): Promise<void>;
}

export function backgroundTasks(logger: Logger): BackgroundTasks {
  const running = new Set<Promise<void>>();
  return {
    run(what, task) {
      const tracked: Promise<void> = task
        .then(
          () => undefined,
          (error: unknown) => {
            logger.error('background task failed', { task: what, error });
          },
        )
        .finally(() => {
          running.delete(tracked);
        });
      running.add(tracked);
    },
    async settled() {
      while (running.size > 0) await Promise.all(running);
    },
  };
}
