/**
 * Starts the API for the public end-to-end tests (Playwright's first webServer): removes the
 * previous run's database, then runs the API in this process with PUBLIC_E2E_ENV.
 *   npx tsx e2e/support/public-server.ts
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR } from './admin-env';
import { PUBLIC_E2E_DIR, PUBLIC_E2E_ENV } from './public-env';

rmSync(PUBLIC_E2E_DIR, { recursive: true, force: true });
Object.assign(process.env, PUBLIC_E2E_ENV);
// The API resolves its data files (seed, locations CSV, migrations) from its own folder.
process.chdir(API_DIR);
await import(pathToFileURL(join(API_DIR, 'src', 'index.ts')).href);
