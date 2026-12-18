/**
 * Copies the database while the server keeps running (SQLite's online backup; safe with WAL).
 *   npm run db:backup                      into BACKUP_DIR (default data/backups), oldest pruned
 *   npm run db:backup -- --to <file.db>    a one-off copy somewhere else
 *
 * Imports and lookup merges back up automatically. Schedule this on the host for daily copies.
 * To restore: stop the server, replace the database file with a copy, and delete the old
 * `-wal`/`-shm` files beside it. Copies hold account data: keep them private.
 * A backup never migrates: the copy is the database as it was, pending migrations and all.
 */
import 'dotenv/config';
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadConfig } from '../config/env.js';
import { ConfigError } from '../domain/errors.js';
import { backupSqlite, backupSqliteTo } from '../infra/db/sqlite/backup.js';
import { openSqlite } from '../infra/db/sqlite/client.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { to: { type: 'string' } } });
  const config = loadConfig();
  const databasePath = /^sqlite:(.+)$/.exec(config.databaseUrl)?.[1];
  if (!databasePath || databasePath === ':memory:') {
    throw new ConfigError(`Nothing to back up for DATABASE_URL "${config.databaseUrl}"`);
  }
  if (!existsSync(databasePath)) throw new ConfigError(`No database at ${databasePath} to back up`);
  const connection = openSqlite(databasePath, { migrate: false });
  try {
    const file = values.to
      ? await backupSqliteTo(connection.sqlite, values.to)
      : await backupSqlite(connection.sqlite, { databasePath, ...config.backup }, 'manual');
    console.log(`Backed up ${databasePath} to ${String(file)}`);
  } finally {
    connection.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
