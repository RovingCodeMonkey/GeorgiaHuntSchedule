import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import type Database from 'better-sqlite3';

export interface SqliteBackupOptions {
  /** The live database file (":memory:" has nothing to back up). */
  readonly databasePath: string;
  /** null: `backups/` beside the database file. */
  readonly dir: string | null;
  /** Copies to keep; the oldest beyond this are deleted. */
  readonly keep: number;
}

/**
 * Online backup through SQLite's backup API: a consistent copy while readers and the writer carry
 * on (safe with WAL, unlike copying the file). The copy holds account data (password hashes,
 * sessions), so the folder is created private to the server's user and must stay out of git.
 */
export async function backupSqlite(
  sqlite: Database.Database,
  options: SqliteBackupOptions,
  reason: string,
  now = new Date(),
): Promise<string | null> {
  if (options.databasePath === ':memory:') return null;
  const dir = resolve(options.dir ?? join(dirname(options.databasePath), 'backups'));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const base = basename(options.databasePath, extname(options.databasePath));
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const file = join(dir, `${base}-${stamp}-${slug(reason)}.db`);
  await sqlite.backup(file);
  prune(dir, base, options.keep);
  return file;
}

/** Destination for a one-off copy (`npm run db:backup -- --to <file>`), outside the rotation. */
export async function backupSqliteTo(sqlite: Database.Database, destination: string): Promise<string> {
  const file = resolve(destination);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  await sqlite.backup(file);
  return file;
}

function slug(reason: string): string {
  return (
    reason
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'backup'
  );
}

/** Names start with the timestamp, so name order is age order. */
function prune(dir: string, base: string, keep: number): void {
  const copies = readdirSync(dir)
    .filter((name) => name.startsWith(`${base}-`) && name.endsWith('.db'))
    .sort()
    .reverse();
  for (const old of copies.slice(keep)) rmSync(join(dir, old), { force: true });
}
