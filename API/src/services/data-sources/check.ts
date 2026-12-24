/**
 * The daily check for new data (admin data-sources plan, section 6): each source's cheap probes, a
 * download only when one moved, and a staged load (origin `auto`) only when the download differs from
 * what is applied. Nothing is applied. One run at a time; a run has a request budget (all sources
 * together) and stops when it is used, carrying on next time. A failing source backs off (1, 2, 4, 7
 * days). Run by the server's timer (`DATA_CHECKS=on`), "Check now" and `npm run data:check`.
 */
import {
  backoffDays,
  CheckBudgetExceeded,
  type CheckReport,
  type SourceCheck,
  type SourceProbes,
} from '../../domain/data-checks.js';
import { SOURCE_KEYS, type SourceKey } from '../../domain/data-sources.js';
import { NotFoundError } from '../../domain/errors.js';
import type { AuditActor } from '../../domain/stores.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import { checksSource, stageChecked } from './loads.js';
import { adapterOf } from './registry.js';
import type { DataSourceDeps } from './types.js';

/** Who automatic loads are recorded as. */
export const CHECK_ACTOR: AuditActor = { userId: null, label: 'check', requestId: null };

/**
 * A check's next date is pulled this much earlier, so tomorrow's run (a random minute 2–5 AM) still
 * finds a daily source due after today's ran late in the window.
 */
const SLACK_MS = 12 * 3_600_000;
const DAY_MS = 86_400_000;
/** Error text kept for the badge. */
const MAX_ERROR_LENGTH = 300;

export interface CheckRunOptions {
  /** Only these sources (default: every source this server checks). */
  readonly keys?: readonly SourceKey[];
  /** Check even when a source isn't due yet ("Check now"). */
  readonly force?: boolean;
  /** Requests the run may make. */
  readonly maxRequests: number;
  readonly actor?: AuditActor;
  readonly now?: () => Date;
  /** Aborted at shutdown: the run ends without waiting for an answer, and the source it was on stays due. */
  readonly signal?: AbortSignal;
}

/** The server is shutting down. Not a failure of the source. */
class CheckStopped extends Error {
  constructor() {
    super('The server is shutting down');
  }
}

/** `work`, given up as soon as `signal` aborts (what it was doing ends with the process). */
function unlessStopped<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const stop = (): void => {
      reject(new CheckStopped());
    };
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', stop);
    });
  });
}

let running: Promise<unknown> = Promise.resolve();

/** Runs the checks, one run at a time (the timer and "Check now" may overlap). */
export function runChecks(deps: DataSourceDeps, options: CheckRunOptions): Promise<CheckReport[]> {
  const run = running.then(
    () => runOnce(deps, options),
    () => runOnce(deps, options),
  );
  running = run.catch(() => undefined);
  return run;
}

async function runOnce(deps: DataSourceDeps, options: CheckRunOptions): Promise<CheckReport[]> {
  const probes = deps.probes;
  if (!probes) throw new NotFoundError('This server doesn’t check sources (DATA_CHECKS is off)');
  const now = options.now ?? (() => new Date());
  const actor = options.actor ?? CHECK_ACTOR;
  let used = 0;
  const stopped = (): boolean => options.signal?.aborted === true;
  const spend = (): void => {
    if (stopped()) throw new CheckStopped();
    if (used >= options.maxRequests) throw new CheckBudgetExceeded();
    used++;
  };
  const metered: SourceProbes = {
    layerEdited: (url) => {
      spend();
      return probes.layerEdited(url);
    },
    groupFigures: (url, groupBy, sumFields) => {
      spend();
      return probes.groupFigures(url, groupBy, sumFields);
    },
    page: (url, previous) => {
      spend();
      return probes.page(url, previous);
    },
    file: (url, previous) => {
      spend();
      return probes.file(url, previous);
    },
    ...(probes.postForm
      ? {
          postForm: (url: string, fields: Readonly<Record<string, string>>) => {
            spend();
            return probes.postForm?.(url, fields) ?? Promise.reject(new Error('postForm unavailable'));
          },
        }
      : {}),
  };

  const reports: CheckReport[] = [];
  let outOfBudget = false;
  for (const key of options.keys ?? SOURCE_KEYS) {
    if (stopped()) break;
    const adapter = adapterOf(key);
    const spec = adapter.check;
    if (!spec || !checksSource(adapter, deps)) {
      if (options.keys) reports.push(report(key, 'skipped', 'This server doesn’t check this source'));
      continue;
    }
    if (outOfBudget) {
      reports.push(report(key, 'budget', 'Not checked: the run used its request budget; it carries on next time'));
      continue;
    }
    const at = now();
    const previous = await deps.stores.sourceChecks.get(key);
    if (!options.force && previous && previous.nextCheckAt > at.toISOString()) {
      reports.push(report(key, 'skipped', `Not due until ${previous.nextCheckAt.slice(0, 10)}`));
      continue;
    }
    try {
      const result = await unlessStopped(
        spec.run({ deps, probes: metered, previous: previous?.probes ?? {}, now: at, spend }),
        options.signal,
      );
      const staged: number[] = [];
      for (const found of result.found) {
        const load = await stageChecked(key, found.season, found.fetched, deps, actor);
        if (load) staged.push(load.id);
      }
      const checkedAt = now().toISOString();
      await deps.stores.sourceChecks.save({
        sourceKey: key,
        probes: result.probes,
        checkedAt,
        changedAt: result.changed ? checkedAt : (previous?.changedAt ?? null),
        lastOkAt: checkedAt,
        failures: 0,
        lastError: null,
        // An unchanged source keeps what the last change left for staff to look at.
        note: result.changed ? result.note : (previous?.note ?? null),
        nextCheckAt: nextAt(at, spec.everyDays(georgiaToday(at))),
      });
      const outcome = staged.length > 0 ? 'staged' : result.changed ? 'changed' : 'unchanged';
      const message = staged.length > 0 ? `${result.message}: staged for review` : result.message;
      reports.push({ sourceKey: key, outcome, staged, message });
    } catch (err) {
      if (err instanceof CheckStopped) {
        deps.logger.info('data check stopped: the server is shutting down', { source: key });
        break;
      }
      if (err instanceof CheckBudgetExceeded) {
        // Not a failure: nothing is saved, so the source is due again next time.
        outOfBudget = true;
        reports.push(report(key, 'budget', err.message));
        continue;
      }
      const failure = await recordFailure(deps, key, previous, err, at);
      deps.logger.warn('data check failed', { source: key, failures: failure.failures, error: failure.lastError });
      reports.push(report(key, 'failed', failure.lastError ?? 'The check failed'));
    }
  }
  if (reports.length > 0) {
    deps.logger.info('data checks', {
      requests: used,
      results: reports.map((r) => `${r.sourceKey}: ${r.outcome}`),
    });
  }
  return reports;
}

async function recordFailure(
  deps: DataSourceDeps,
  key: SourceKey,
  previous: SourceCheck | null,
  err: unknown,
  at: Date,
): Promise<SourceCheck> {
  const failures = (previous?.failures ?? 0) + 1;
  const check: SourceCheck = {
    sourceKey: key,
    probes: previous?.probes ?? {},
    checkedAt: at.toISOString(),
    changedAt: previous?.changedAt ?? null,
    lastOkAt: previous?.lastOkAt ?? null,
    failures,
    lastError: errorText(err),
    note: previous?.note ?? null,
    nextCheckAt: nextAt(at, backoffDays(failures)),
  };
  await deps.stores.sourceChecks.save(check);
  return check;
}

function nextAt(at: Date, days: number): string {
  return new Date(at.getTime() + days * DAY_MS - SLACK_MS).toISOString();
}

/** Our own errors' messages (they say which service failed); never a stack. */
function errorText(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.length > MAX_ERROR_LENGTH ? `${text.slice(0, MAX_ERROR_LENGTH - 1)}…` : text;
}

function report(sourceKey: SourceKey, outcome: CheckReport['outcome'], message: string): CheckReport {
  return { sourceKey, outcome, staged: [], message };
}
