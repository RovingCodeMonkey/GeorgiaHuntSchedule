/**
 * Applies pending database migrations (they also run automatically whenever the
 * database is opened).   npm run db:migrate
 */
import 'dotenv/config';
import { loadConfig } from '../config/env.js';
import { createStores } from '../infra/db/index.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const stores = createStores(config.databaseUrl, config.backup);
  await stores.close();
  console.log(`Database is up to date: ${config.databaseUrl}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
