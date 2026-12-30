import { mkdirSync, readFileSync } from 'node:fs';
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

export interface OpenOptions {
  /** Apply pending migrations (default). Off for the backup CLI and `migrate --check`, which must never migrate. */
  readonly migrate?: boolean;
  /** Tests only: another migrations folder (Drizzle's layout: `meta/_journal.json` and `<tag>.sql`). */
  readonly migrationsFolder?: string;
}

/**
 * Opens (creating if needed) a SQLite database and applies pending migrations.
 * `path` may be ":memory:" for tests.
 *
 * - WAL journal: readers never block the single writer and vice versa.
 * - foreign_keys: SQLite leaves FK enforcement off unless asked. It stays off while migrations run, so a migration
 *   that rebuilds a parent table (create new, copy, drop old, rename) doesn't cascade the drop into its children;
 *   `foreign_key_check` must then find nothing broken, or opening fails.
 * - synchronous=NORMAL: durable across application crashes in WAL mode, fewer fsyncs.
 */
export function openSqlite(path: string, options: OpenOptions = {}): SqliteConnection {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  try {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma(`busy_timeout = ${String(BUSY_TIMEOUT_MS)}`);
    sqlite.pragma('synchronous = NORMAL');
    sqlite.pragma('temp_store = MEMORY');

    const db = lockingAtOnce(drizzle(sqlite, { schema }));
    if (options.migrate ?? true) migrateKeepingForeignKeys(sqlite, db, options.migrationsFolder ?? MIGRATIONS_FOLDER);
    sqlite.pragma('foreign_keys = ON');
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
  } catch (err) {
    sqlite.close();
    throw err;
  }
}

/**
 * Transactions take the write lock when they begin (`BEGIN IMMEDIATE`), waiting up to `BUSY_TIMEOUT_MS` for it. By default
 * SQLite takes it at the first write, and a transaction that has read by then fails at once when another connection wrote in
 * between: a booklet import's own thread, or a command beside the running server.
 */
function lockingAtOnce<T extends SqliteDb>(db: T): T {
  const transaction = db.transaction.bind(db);
  db.transaction = (work, config) => transaction(work, { behavior: 'immediate', ...config });
  return db;
}

/** `Stores.atomically`. The stores' own transactions inside it become savepoints. */
export async function atomically<T>(sqlite: Database.Database, work: () => Promise<T>): Promise<T> {
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    const result = await work();
    sqlite.exec('COMMIT');
    return result;
  } catch (err) {
    // Some errors (a full disk) have rolled back already.
    if (sqlite.inTransaction) sqlite.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Runs Drizzle's migrations with foreign keys off (the PRAGMA is ignored inside a transaction, so it is set before
 * Drizzle opens one), then refuses a database the migrations left with foreign keys pointing nowhere. Only rows a
 * migration broke count: an open with nothing to apply checks nothing, and rows already broken before don't stop
 * the server.
 */
function migrateKeepingForeignKeys(sqlite: Database.Database, db: SqliteDb, migrationsFolder: string): void {
  if (pendingMigrations(sqlite, migrationsFolder).length === 0) return;
  sqlite.pragma('foreign_keys = OFF');
  const before = new Set(brokenForeignKeys(sqlite));
  migrate(db, { migrationsFolder });
  const broken = brokenForeignKeys(sqlite).filter((row) => !before.has(row));
  if (broken.length > 0) {
    throw new Error(
      `Migrations left ${String(broken.length)} rows with broken foreign keys: ${broken.slice(0, 5).join(', ')}`,
    );
  }
}

/** `PRAGMA foreign_key_check`, one "table row N -> parent" line per broken reference. */
function brokenForeignKeys(sqlite: Database.Database): string[] {
  const rows = sqlite.pragma('foreign_key_check') as { table: string; rowid: number; parent: string }[];
  return rows.map((r) => `${r.table} row ${String(r.rowid)} -> ${r.parent}`);
}

export interface MigrationEntry {
  readonly tag: string;
  /** The journal's `when`, milliseconds: what Drizzle stores as `__drizzle_migrations.created_at`. */
  readonly when: number;
}

/** Every migration in the committed journal, oldest first. */
export function migrationJournal(migrationsFolder: string = MIGRATIONS_FOLDER): MigrationEntry[] {
  const journal = JSON.parse(readFileSync(join(migrationsFolder, 'meta', '_journal.json'), 'utf8')) as {
    entries: { tag: string; when: number }[];
  };
  return journal.entries.map(({ tag, when }) => ({ tag, when }));
}

/**
 * The journal's migrations this database hasn't applied, decided as Drizzle's migrator does: every one newer than
 * the newest applied `created_at` (all of them when the table doesn't exist yet).
 */
export function pendingMigrations(
  sqlite: Database.Database,
  migrationsFolder: string = MIGRATIONS_FOLDER,
): MigrationEntry[] {
  const table = sqlite
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
    .get();
  const row = table
    ? (sqlite.prepare('SELECT MAX(created_at) AS at FROM __drizzle_migrations').get() as { at: number | string | null })
    : undefined;
  const latest = row?.at === null || row?.at === undefined ? null : Number(row.at);
  return migrationJournal(migrationsFolder).filter((m) => latest === null || m.when > latest);
}
