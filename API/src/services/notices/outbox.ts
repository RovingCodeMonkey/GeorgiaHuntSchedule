/**
 * Sends the notices waiting in the outbox (`domain/trip-notices.ts`), one after another. The words are written now, from what
 * is true now: one that no longer stands is dropped. A try is put down before it is made, so a crash can send an email
 * twice, never lose one. Nothing here logs an address.
 */
import type { MailMessage, Mailer } from '../../domain/mail.js';
import type { OutboxStore } from '../../domain/stores.js';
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
  readonly logger: Logger;
  readonly now?: () => Date;
}): OutboxSender {
  const { outbox, mailer, write, logger } = deps;
  const now = deps.now ?? (() => new Date());
  let stopped = false;
  let running: Promise<void> | null = null;

  const deliver = async (id: number): Promise<void> => {
    const facts = await outbox.facts(id);
    const message = facts && noticeStands(facts) ? write(facts, now()) : null;
    if (!facts || !message) {
      await outbox.close(id, 'dropped');
      return;
    }
    const { kind, attempts, createdAt } = facts.notice;
    const again = retryNoticeAt(attempts + 1, createdAt, now());
    if (again !== null) await outbox.retry(id, again);
    try {
      await mailer.send(message);
    } catch (error) {
      // A mail server's message can hold the address, so only its codes are logged.
      const why = { notice: id, kind, tries: attempts + 1, ...mailErrorCodes(error) };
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

function mailErrorCodes(error: unknown): { readonly code?: string; readonly responseCode?: number } {
  const e = (typeof error === 'object' && error !== null ? error : {}) as { code?: unknown; responseCode?: unknown };
  return {
    ...(typeof e.code === 'string' ? { code: e.code } : {}),
    ...(typeof e.responseCode === 'number' ? { responseCode: e.responseCode } : {}),
  };
}
