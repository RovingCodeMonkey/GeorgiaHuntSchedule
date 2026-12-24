/**
 * The daily check's timer in the API process (`DATA_CHECKS=on`): once a day at a random minute between
 * 2 and 5 AM Georgia time. One app instance runs it (Lightsail), so no lock is needed; a second
 * instance would need one.
 */
import { nextCheckTime } from '../../domain/data-checks.js';
import { runChecks, type CheckRunOptions } from './check.js';
import type { DataSourceDeps } from './types.js';

export interface CheckTimer {
  /** Starts nothing more and gives up a running check; resolves once that has ended. */
  stop(): Promise<void>;
}

export function startCheckTimer(
  deps: DataSourceDeps,
  options: Pick<CheckRunOptions, 'maxRequests'>,
  clock: { now?: () => Date; random?: () => number } = {},
): CheckTimer {
  const now = clock.now ?? (() => new Date());
  const random = clock.random ?? Math.random;
  let timer: NodeJS.Timeout | null = null;
  const stopping = new AbortController();
  let running: Promise<void> = Promise.resolve();

  const schedule = (): void => {
    if (stopping.signal.aborted) return;
    const at = nextCheckTime(now(), random);
    deps.logger.info('next data check', { at: at.toISOString() });
    timer = setTimeout(
      () => {
        running = runChecks(deps, { maxRequests: options.maxRequests, signal: stopping.signal })
          .then(() => undefined)
          .catch((err: unknown) => {
            deps.logger.error('data check run failed', { error: err instanceof Error ? err.message : String(err) });
          })
          .finally(schedule);
      },
      Math.max(at.getTime() - now().getTime(), 1_000),
    );
    // The timer never keeps the process alive on its own.
    timer.unref();
  };
  schedule();

  return {
    stop() {
      stopping.abort();
      if (timer) clearTimeout(timer);
      return running;
    },
  };
}
