import { and, eq } from 'drizzle-orm';
import type { HomeShortcut, PhoneHomeEffect } from '../../../domain/home-shortcut.js';
import type { HomeShortcutStore } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { usable } from './friend-store.js';
import { settle } from './lookups.js';
import { homeShortcuts, user } from './schema.js';
import { phoneHomeTx } from './trip-check-ins.js';

export class SqliteHomeShortcutStore implements HomeShortcutStore {
  constructor(private readonly db: SqliteDb) {}

  of(userId: string): Promise<HomeShortcut | null> {
    return settle(
      () =>
        this.db
          .select({ createdAt: homeShortcuts.createdAt, lastUsedAt: homeShortcuts.lastUsedAt })
          .from(homeShortcuts)
          .where(eq(homeShortcuts.userId, userId))
          .get() ?? null,
    );
  }

  replace(userId: string, tokenHash: string, now: Date): Promise<HomeShortcut> {
    return settle(() => {
      const row = { tokenHash, createdAt: now.toISOString(), lastUsedAt: null };
      this.db
        .insert(homeShortcuts)
        .values({ userId, ...row })
        .onConflictDoUpdate({ target: homeShortcuts.userId, set: row })
        .run();
      return { createdAt: row.createdAt, lastUsedAt: null };
    });
  }

  remove(userId: string): Promise<void> {
    return settle(() => {
      this.db.delete(homeShortcuts).where(eq(homeShortcuts.userId, userId)).run();
    });
  }

  arrived(tokenHash: string, now: Date): Promise<readonly PhoneHomeEffect[] | null> {
    return settle(() =>
      // The write lock before reading: during a deploy, the other server's timer may be telling the others right now.
      this.db.transaction(
        (tx) => {
          const owner = tx
            .select({ userId: homeShortcuts.userId })
            .from(homeShortcuts)
            .innerJoin(user, eq(user.id, homeShortcuts.userId))
            .where(and(eq(homeShortcuts.tokenHash, tokenHash), usable()))
            .get();
          if (!owner) return null;
          tx.update(homeShortcuts)
            .set({ lastUsedAt: now.toISOString() })
            .where(eq(homeShortcuts.userId, owner.userId))
            .run();
          return phoneHomeTx(tx, owner.userId, now);
        },
        { behavior: 'immediate' },
      ),
    );
  }
}
