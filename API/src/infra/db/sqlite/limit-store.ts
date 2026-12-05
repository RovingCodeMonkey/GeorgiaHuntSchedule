import { and, asc, eq, lte } from 'drizzle-orm';
import type { LimitStore } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { settle } from './lookups.js';
import { limitHits } from './schema.js';

const HOUR_MS = 60 * 60_000;
/** No limit counts back further than this, so older rows can always go. */
const LONGEST_WINDOW_MS = 31 * 24 * HOUR_MS;

export class SqliteLimitStore implements LimitStore {
  private lastPrune = 0;

  constructor(private readonly db: SqliteDb) {}

  hit(key: string, max: number, windowMs: number, now = Date.now()): Promise<number> {
    return settle(() =>
      this.db.transaction((tx) => {
        if (now - this.lastPrune > HOUR_MS) {
          // Keys nobody uses again would otherwise stay forever.
          tx.delete(limitHits)
            .where(lte(limitHits.at, now - LONGEST_WINDOW_MS))
            .run();
          this.lastPrune = now;
        }
        tx.delete(limitHits)
          .where(and(eq(limitHits.key, key), lte(limitHits.at, now - windowMs)))
          .run();
        const recent = tx
          .select({ at: limitHits.at })
          .from(limitHits)
          .where(eq(limitHits.key, key))
          .orderBy(asc(limitHits.at))
          .limit(max)
          .all();
        if (recent.length >= max) return Math.max(1, (recent[0]?.at ?? now) + windowMs - now);
        tx.insert(limitHits).values({ key, at: now }).run();
        return 0;
      }),
    );
  }
}
