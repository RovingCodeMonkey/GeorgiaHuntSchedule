/**
 * Drains durable `photo_deletes` rows by removing objects from `PhotoStore` (both full and `.thumb`).
 * Failures stay queued with exponential backoff (1m, 5m, 15m, then hourly) and are never dropped,
 * so transient S3 failures never leave deleted photos behind.
 */
import type { OutboxStore } from '../../domain/stores.js';
import type { PhotoStore } from '../../domain/photos.js';
import type { Logger } from '../../lib/logger.js';

const AT_ONCE = 50;
const RETRY_MINUTES = [1, 5, 15, 60];

export interface PhotoDeleter {
  flush(): Promise<void>;
  stop(): Promise<void>;
}

export function createPhotoDeleter(deps: {
  readonly outbox: Pick<OutboxStore, 'pendingPhotoDeletes' | 'completePhotoDelete' | 'retryPhotoDelete'>;
  readonly photoStore: Pick<PhotoStore, 'delete'>;
  readonly logger: Logger;
  readonly now?: () => Date;
}): PhotoDeleter {
  const { outbox, photoStore, logger } = deps;
  const now = deps.now ?? (() => new Date());
  let stopped = false;
  let running: Promise<void> | null = null;

  const run = async (): Promise<void> => {
    try {
      for (;;) {
        const items = await outbox.pendingPhotoDeletes(now(), AT_ONCE);
        if (items.length === 0) return;
        for (const item of items) {
          if (stopped) return;
          try {
            await photoStore.delete(item.storageKey);
            await outbox.completePhotoDelete(item.id);
          } catch (error) {
            const minutes = RETRY_MINUTES[item.attempts] ?? 60;
            const nextAt = new Date(now().getTime() + minutes * 60_000).toISOString();
            logger.warn('photo deletion failed; retrying later', {
              deleteId: item.id,
              attempts: item.attempts + 1,
              nextAt,
              error: error instanceof Error ? error.message : String(error),
            });
            await outbox.retryPhotoDelete(item.id, nextAt).catch(() => undefined);
          }
        }
        // Avoid looping immediately on items whose next retry is still in the future.
        if (items.length < AT_ONCE) return;
      }
    } catch (error) {
      logger.error('photo delete queue could not be read', {
        error: error instanceof Error ? error.message : String(error),
      });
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
