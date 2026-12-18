/**
 * Applies pending database migrations (they also run automatically whenever the database is opened).
 *   npm run db:migrate
 *   npm run db:migrate -- --check    lists pending migrations without applying them: exit 10 when there are
 *                                    some, 0 when none (a deploy backs up before a release that migrates)
 */
import 'dotenv/config';
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadConfig } from '../config/env.js';
import { ConfigError } from '../domain/errors.js';
import { createStores } from '../infra/db/index.js';
import { migrationJournal, openSqlite, pendingMigrations, type MigrationEntry } from '../infra/db/sqlite/client.js';

/** Exit code of `--check` when migrations are pending (distinct from 1, a failure). */
const PENDING_EXIT_CODE = 10;

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { check: { type: 'boolean', default: false } } });
  const config = loadConfig();
  if (values.check) {
    const pending = checkPending(config.databaseUrl);
    if (pending.length === 0) {
      console.log(`No pending migrations: ${config.databaseUrl}`);
      return;
    }
    console.log(`${String(pending.length)} pending migration(s):\n  ${pending.map((m) => m.tag).join('\n  ')}`);
    process.exitCode = PENDING_EXIT_CODE;
    return;
  }
  const stores = createStores(config.databaseUrl, config.backup, { requireExisting: config.requireExistingDb });
  await stores.close();
  console.log(`Database is up to date: ${config.databaseUrl}`);
}

/** Pending migrations, read without migrating (or creating) the database. */
function checkPending(databaseUrl: string): MigrationEntry[] {
  const path = /^sqlite:(.+)$/.exec(databaseUrl)?.[1];
  if (!path || path === ':memory:') throw new ConfigError(`Nothing to check for DATABASE_URL "${databaseUrl}"`);
  if (!existsSync(path)) return migrationJournal();
  const connection = openSqlite(path, { migrate: false });
  try {
    return pendingMigrations(connection.sqlite);
  } finally {
    connection.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
