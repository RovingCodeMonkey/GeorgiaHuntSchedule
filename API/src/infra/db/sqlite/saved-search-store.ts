import { and, eq } from 'drizzle-orm';
import { readSavedSearch, type SavedSearch, type SavedSearchPage } from '../../../domain/saved-search.js';
import type { SavedSearchStore } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { settle } from './lookups.js';
import { savedSearches, userSettings } from './schema.js';

export class SqliteSavedSearchStore implements SavedSearchStore {
  constructor(private readonly db: SqliteDb) {}

  get(userId: string, page: SavedSearchPage): Promise<SavedSearch | null> {
    return settle(() => {
      return this.remember(userId) ? storedSearch(this.db, userId, page) : null;
    });
  }

  set(userId: string, page: SavedSearchPage, search: SavedSearch): Promise<void> {
    return settle(() => {
      if (!this.remember(userId)) return;
      const value = { search: JSON.stringify(search), updatedAt: new Date().toISOString() };
      this.db
        .insert(savedSearches)
        .values({ userId, page, ...value })
        .onConflictDoUpdate({ target: [savedSearches.userId, savedSearches.page], set: value })
        .run();
    });
  }

  clear(userId: string, page: SavedSearchPage): Promise<void> {
    return settle(() => {
      this.db
        .delete(savedSearches)
        .where(and(eq(savedSearches.userId, userId), eq(savedSearches.page, page)))
        .run();
    });
  }

  getRemember(userId: string): Promise<boolean> {
    return settle(() => this.remember(userId));
  }

  setRemember(userId: string, on: boolean): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        tx.insert(userSettings)
          .values({ userId, rememberSearch: on })
          .onConflictDoUpdate({ target: userSettings.userId, set: { rememberSearch: on } })
          .run();
        if (!on) tx.delete(savedSearches).where(eq(savedSearches.userId, userId)).run();
      });
    });
  }

  private remember(userId: string): boolean {
    return (
      this.db
        .select({ on: userSettings.rememberSearch })
        .from(userSettings)
        .where(eq(userSettings.userId, userId))
        .get()?.on ?? true
    );
  }
}

/** The saved search as stored, or null. The caller checks that remembering is on. */
export function storedSearch(db: SqliteDb, userId: string, page: SavedSearchPage): SavedSearch | null {
  const row = db
    .select({ search: savedSearches.search })
    .from(savedSearches)
    .where(and(eq(savedSearches.userId, userId), eq(savedSearches.page, page)))
    .get();
  return row ? readSavedSearch(row.search) : null;
}
