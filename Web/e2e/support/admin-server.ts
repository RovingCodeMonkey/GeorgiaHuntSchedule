/**
 * Starts the API for the admin end-to-end tests (Playwright's second webServer):
 * removes the previous run's database, then runs the API in this process with ADMIN_E2E_ENV.
 *   npx tsx e2e/support/admin-server.ts
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ADMIN_E2E_DIR, ADMIN_E2E_ENV, API_DIR } from './admin-env';

rmSync(ADMIN_E2E_DIR, { recursive: true, force: true });
Object.assign(process.env, ADMIN_E2E_ENV);
// The API resolves its data files (seed, locations CSV, migrations) from its own folder.
process.chdir(API_DIR);
await import(pathToFileURL(join(API_DIR, 'src', 'index.ts')).href);
