/**
 * The admin end-to-end server: sign-in on, a fresh database in the temp folder (seeded with the
 * committed hunt years at start-up), on its own port so the real database is never written.
 * Shared by the server launcher and the specs (which run the invite command against it).
 */
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const ADMIN_E2E_PORT = 3100;
export const ADMIN_E2E_URL = `http://127.0.0.1:${String(ADMIN_E2E_PORT)}`;
export const API_DIR = resolve(import.meta.dirname, '..', '..', '..', 'API');
export const ADMIN_E2E_DIR = join(tmpdir(), 'ga-hunts-e2e');

/**
 * Every setting the API reads that could reach the outside world or the real data is given here,
 * blank where it must be off: dotenv never overrides a variable that is already set, so the
 * developer's API/.env (SMTP, OAuth apps, AI key) can't leak into the test server.
 */
export const ADMIN_E2E_ENV: Readonly<Record<string, string>> = {
  NODE_ENV: 'development',
  PORT: String(ADMIN_E2E_PORT),
  LOG_LEVEL: 'warn',
  DATABASE_URL: `sqlite:${join(ADMIN_E2E_DIR, 'hunts.db')}`,
  BACKUP_DIR: join(ADMIN_E2E_DIR, 'backups'),
  WEB_DIST: resolve(API_DIR, '..', 'Web', 'dist'),
  BETTER_AUTH_SECRET: 'e2e-only-secret-0123456789-abcdefghij',
  APP_URL: ADMIN_E2E_URL,
  TRUSTED_ORIGINS: '',
  SIGNUP_MODE: 'invite',
  SMTP_URL: '', // emails go to the log
  PWNED_PASSWORD_CHECK: 'false', // no network
  // Each test sends its own client address (admin.spec.ts); the browser connects from localhost,
  // which stands in for a reverse proxy here.
  CLIENT_IP_HEADER: 'x-forwarded-for',
  TRUSTED_PROXIES: '127.0.0.1',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  MICROSOFT_CLIENT_ID: '',
  MICROSOFT_CLIENT_SECRET: '',
  LLM_PROVIDER: 'none',
  GEMINI_API_KEY: '',
  // A blank value would mean the default (the live service), so this one says "off".
  HARVEST_STATS_URL: 'off',
  // No daily check of DNR's sources (a developer's .env may turn it on).
  DATA_CHECKS: 'off',
  // The specs share one browser; keep the per-client public limits out of the way.
  PUBLIC_REQUESTS_PER_MINUTE: '100000',
  EXPORTS_PER_MINUTE: '1000',
};
