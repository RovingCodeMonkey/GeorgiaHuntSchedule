/**
 * Looks every 30 seconds, and once at start, for people on trips who missed their time (`domain/trip-due.ts`), and has their
 * notices sent. One row that fails is put off and holds up nobody else. `/health` fails when no pass finished for
 * 5 minutes (`healthy`), because a timer that stopped looks like a quiet evening.
 *
 * It also deletes where phones were, an hour after everyone on a trip is home safe: that can't wait for the daily clean-ups
 * (`services/housekeeping.ts`). One app instance runs it (Lightsail).
 */
import type { Stores } from '../../domain/stores.js';
import type { Logger } from '../../lib/logger.js';
import type { OutboxSender } from '../notices/outbox.js';
import type { PhotoDeleter } from '../photos/deleter.js';
import type { TripLiveHub } from './live.js';

export const DUE_EVERY_MS = 30_000;
/** Without a finished pass for this long, `/health` answers 503. */
export const DUE_STALE_MS = 5 * 60_000;
const CLEAR_PLACES_MS = 5 * 60_000;
const ROWS_AT_ONCE = 200;

export interface DueTimer {
  /** A pass finished in the last 5 minutes. */
  healthy(): boolean;
  /** Starts nothing more; resolves once a pass, and an email being sent, are done. */
  stop(): Promise<void>;
}

export function startDueTimer(deps: {
  readonly stores: Pick<Stores, 'trips' | 'tripDue'> & Partial<Pick<Stores, 'nearby'>>;
  /** Null when sign-in is off: there are no trips to watch then, only old places to delete. */
  readonly sender: OutboxSender | null;
  readonly photoDeleter?: PhotoDeleter | null;
  readonly logger: Logger;
  readonly tripLive?: Pick<TripLiveHub, 'broadcastNews'> | null;
  readonly nearbyAsksEnabled?: boolean;
  readonly onNearbyAskCreated?: (ask: {
    readonly askId: number;
    readonly nonce: string;
    readonly ownerEmail: string;
    readonly areaLabel: string;
    readonly recipientCount: number;
    readonly requesterLabel: string;
    readonly isAuto: boolean;
  }) => Promise<void>;
  readonly now?: () => Date;
}): DueTimer {
  const {
    stores,
    sender,
    photoDeleter = null,
    logger,
    tripLive = null,
    nearbyAsksEnabled = false,
    onNearbyAskCreated,
  } = deps;
  const now = deps.now ?? (() => new Date());
  let finishedAt = now().getTime();
  let clearedAt = Number.NEGATIVE_INFINITY;
  let stopped = false;
  let running: Promise<void> | null = null;

  const takeSteps = async (): Promise<void> => {
    let failed: unknown = null;
    for (const id of await stores.tripDue.waiting(now(), ROWS_AT_ONCE)) {
      if (stopped) return;
      try {
        const took = await stores.tripDue.takeStep(id, now());
        if (took && tripLive) {
          const linked = await stores.tripDue.linkedQuestion(id).catch(() => null);
          if (linked) tripLive.broadcastNews(linked.trip.id, linked.trip.rev);
        }
      } catch (error) {
        logger.error('a step for someone overdue failed', { due: id, error });
        // When this fails too, nothing can be written, and the pass doesn't count as finished.
        await stores.tripDue.putOff(id, now()).catch((e: unknown) => {
          failed = e;
        });
      }
    }
    if (failed) throw failed instanceof Error ? failed : new Error('putting off a step failed');
  };

  const clearPlaces = async (): Promise<void> => {
    if (now().getTime() - clearedAt < CLEAR_PLACES_MS) return;
    clearedAt = now().getTime();
    try {
      const deleted = await stores.trips.clearPhonePlaces(now());
      if (deleted > 0) logger.info('phone places of finished trips deleted', { deleted });
    } catch (error) {
      logger.error('deleting phone places failed', { error });
    }
  };

  const runAutoAsks = async (): Promise<void> => {
    if (!nearbyAsksEnabled || !stores.nearby) return;
    try {
      const created = await stores.nearby.runDueAsks(now(), { enabled: nearbyAsksEnabled });
      for (const ask of created) {
        if (ask.ownerEmail && onNearbyAskCreated) {
          await onNearbyAskCreated(ask.ownerEmail).catch((error: unknown) => {
            logger.warn('failed to send owner nearby ask email', { error, askId: ask.id });
          });
        }
        if (tripLive) {
          const trip = await stores.trips.get(ask.tripId, ask.aboutId).catch(() => null);
          if (trip) tripLive.broadcastNews(ask.tripId, trip.rev);
        }
      }
    } catch (error) {
      logger.error('automatic nearby asks failed', { error });
    }
  };

  const pass = async (): Promise<void> => {
    try {
      if (sender) {
        await takeSteps();
        await runAutoAsks();
      }
      finishedAt = now().getTime();
    } catch (error) {
      logger.error('looking for people overdue failed', { error });
    }
    // Not waited for: a slow mail server or S3 delete never holds up the next pass.
    void sender?.flush();
    void photoDeleter?.flush();
    await clearPlaces();
  };

  const tick = (): void => {
    if (stopped || running) return;
    running = pass().finally(() => {
      running = null;
    });
  };
  tick();
  const timer = setInterval(tick, DUE_EVERY_MS);
  timer.unref();

  return {
    healthy: () => now().getTime() - finishedAt < DUE_STALE_MS,
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running;
      await sender?.stop();
      await photoDeleter?.stop();
    },
  };
}
