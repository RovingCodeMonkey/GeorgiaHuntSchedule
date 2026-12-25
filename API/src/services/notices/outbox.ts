/**
 * Sends the notices waiting in the outbox (`domain/trip-notices.ts`), one after another. The words are written now, from what
 * is true now: one that no longer stands is dropped. A try is put down before it is made, so a crash can send a notice
 * twice, never lose one. Nothing here logs an address, a phone's either.
 */
import type { MailMessage, Mailer } from '../../domain/mail.js';
import type { Pusher, PushMessage } from '../../domain/push.js';
import type { DeviceStore, OutboxStore } from '../../domain/stores.js';
import { noticeStands, retryNoticeAt, type NoticeFacts } from '../../domain/trip-notices.js';
import type { Logger } from '../../lib/logger.js';

const AT_ONCE = 50;
/** A notice that can't even be read is looked at again after this. */
const UNREADABLE_MS = 15 * 60_000;

export interface OutboxSender {
  /** Sends what is waiting; while a run goes on, the same run is returned. Never throws. */
  flush(): Promise<void>;
  /** Starts no more; resolves once the one being sent is done. */
  stop(): Promise<void>;
}

export function outboxSender(deps: {
  readonly outbox: OutboxStore;
  readonly mailer: Mailer;
  readonly write: (facts: NoticeFacts, now: Date) => MailMessage | null;
  /** Notifications to phones; null when the server has no keys for them. */
  readonly push?: {
    readonly pusher: Pusher;
    readonly write: (facts: NoticeFacts, now: Date) => PushMessage | null;
    readonly devices: Pick<DeviceStore, 'remove'>;
  } | null;
  readonly logger: Logger;
  readonly now?: () => Date;
}): OutboxSender {
  const { outbox, mailer, write, logger } = deps;
  const push = deps.push ?? null;
  const now = deps.now ?? (() => new Date());
  let stopped = false;
  let running: Promise<void> | null = null;

  /** The words are written here; the function sends them. Null when there is nothing to send, or no way to. */
  const prepare = (facts: NoticeFacts): (() => Promise<'sent' | 'gone'>) | null => {
    if (facts.notice.channel === 'push') {
      const { device } = facts.to;
      const message = push && device && push.write(facts, now());
      return (
        message &&
        (async () => {
          const outcome = await push.pusher.send(device, message);
          if (outcome === 'gone') await push.devices.remove(device.id);
          return outcome;
        })
      );
    }
    const message = write(facts, now());
    return (
      message &&
      (async () => {
        await mailer.send(message);
        return 'sent';
      })
    );
  };

  const factsOf = async (id: number): Promise<NoticeFacts | null> => {
    const facts = await outbox.facts(id);
    // Without keys nobody has a phone here, whatever they turned on while there were some: their emails go again.
    return facts && !push ? { ...facts, to: { ...facts.to, hasPhone: false, device: null } } : facts;
  };

  const deliver = async (id: number): Promise<void> => {
    const facts = await factsOf(id);
    const send = facts && noticeStands(facts) ? prepare(facts) : null;
    if (!facts || !send) {
      await outbox.close(id, 'dropped');
      return;
    }
    const { kind, channel, attempts, createdAt } = facts.notice;
    const again = retryNoticeAt(attempts + 1, createdAt, now());
    if (again !== null) await outbox.retry(id, again);
    try {
      if ((await send()) === 'gone') {
        await outbox.close(id, 'dropped');
        return;
      }
    } catch (error) {
      // What a mail server or a push service says can hold the address, so only its codes are logged.
      const why = { notice: id, kind, channel, tries: attempts + 1, ...errorCodes(error) };
      if (again !== null) {
        logger.warn('a notice was not sent; it is tried again', why);
        return;
      }
      logger.error('a notice was never sent', why);
      await outbox.close(id, 'failed');
      return;
    }
    await outbox.close(id, 'sent');
  };

  const run = async (): Promise<void> => {
    try {
      for (;;) {
        const ids = await outbox.waiting(now(), AT_ONCE);
        if (ids.length === 0) return;
        for (const id of ids) {
          if (stopped) return;
          try {
            await deliver(id);
          } catch (error) {
            logger.error('a notice could not be handled', { notice: id, error });
            await outbox.retry(id, new Date(now().getTime() + UNREADABLE_MS).toISOString());
          }
        }
      }
    } catch (error) {
      logger.error('the outbox could not be read', { error });
    }
  };

  return {
    flush() {
      if (stopped) return running ?? Promise.resolve();
      running ??= run().finally(() => {
        running = null;
      });
      return running;
    },
    stop() {
      stopped = true;
      return running ?? Promise.resolve();
    },
  };
}

/** `responseCode` is a mail server's, `statusCode` a push service's. */
export function errorCodes(error: unknown): Readonly<Record<string, string | number>> {
  const e = (typeof error === 'object' && error !== null ? error : {}) as Readonly<Record<string, unknown>>;
  return {
    ...(typeof e.code === 'string' ? { code: e.code } : {}),
    ...(typeof e.responseCode === 'number' ? { responseCode: e.responseCode } : {}),
    ...(typeof e.statusCode === 'number' ? { statusCode: e.statusCode } : {}),
  };
}
