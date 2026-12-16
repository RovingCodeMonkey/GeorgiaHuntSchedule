import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.js';

export type SqliteDb = BetterSQLite3Database<typeof schema>;

export interface SqliteConnection {
  readonly db: SqliteDb;
  /** Underlying driver handle (PRAGMAs, closing). */
  readonly sqlite: Database.Database;
  close(): void;
}

/** Project-root `drizzle/sqlite`, the same distance from `src/…` and `dist/…`. */
const MIGRATIONS_FOLDER = join(import.meta.dirname, '..', '..', '..', '..', 'drizzle', 'sqlite');

/** Milliseconds a writer waits for a lock before failing with SQLITE_BUSY. */
const BUSY_TIMEOUT_MS = 5000;

/**
 * Opens (creating if needed) a SQLite database and applies pending migrations.
 * `path` may be ":memory:" for tests.
 *
 * - WAL journal: readers never block the single writer and vice versa.
 * - foreign_keys: SQLite leaves FK enforcement off unless asked.
 * - synchronous=NORMAL: durable across application crashes in WAL mode, fewer fsyncs.
 */
export function openSqlite(path: string): SqliteConnection {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma(`busy_timeout = ${String(BUSY_TIMEOUT_MS)}`);
  sqlite.pragma('synchronous = NORMAL');
  sqlite.pragma('temp_store = MEMORY');

  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return {
    db,
    sqlite,
    close: () => {
      try {
        sqlite.pragma('optimize');
      } catch {
        /* already closed */
      }
      sqlite.close();
    },
  };
}
