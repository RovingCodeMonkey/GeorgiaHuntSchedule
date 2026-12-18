import type Database from 'better-sqlite3';
import type { DatabaseHealth } from '../../../domain/stores.js';

/**
 * A trivial read (so a closed or broken handle throws), then the newest applied migration from
 * drizzle's own table (`created_at` is the migration's journal time, in milliseconds).
 */
export function databaseHealth(sqlite: Database.Database): DatabaseHealth {
  sqlite.prepare('SELECT 1').get();
  const row = sqlite.prepare('SELECT MAX(created_at) AS at FROM __drizzle_migrations').get() as
    { at: number | string | null } | undefined;
  const at = row?.at;
  return { latestMigrationAt: at === null || at === undefined ? null : new Date(Number(at)).toISOString() };
}
