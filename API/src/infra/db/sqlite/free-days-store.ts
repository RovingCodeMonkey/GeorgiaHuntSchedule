import { asc, eq } from 'drizzle-orm';
import type { DayRange } from '../../../domain/mark-days.js';
import type { FreeDayStore } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { settle } from './lookups.js';
import { freeDays } from './schema.js';

export class SqliteFreeDayStore implements FreeDayStore {
  constructor(private readonly db: SqliteDb) {}

  list(userId: string): Promise<DayRange[]> {
    return settle(() => this.read(this.db, userId));
  }

  change(userId: string, next: (current: readonly DayRange[]) => DayRange[]): Promise<DayRange[]> {
    return settle(() =>
      // One transaction: a change that throws (a limit) leaves the stored days as they were.
      this.db.transaction((tx) => {
        const days = next(this.read(tx, userId));
        tx.delete(freeDays).where(eq(freeDays.userId, userId)).run();
        if (days.length > 0) {
          tx.insert(freeDays)
            .values(days.map((d) => ({ userId, fromDate: d.from, toDate: d.to })))
            .run();
        }
        return days;
      }),
    );
  }

  private read(db: Pick<SqliteDb, 'select'>, userId: string): DayRange[] {
    return db
      .select({ from: freeDays.fromDate, to: freeDays.toDate })
      .from(freeDays)
      .where(eq(freeDays.userId, userId))
      .orderBy(asc(freeDays.fromDate))
      .all();
  }
}
