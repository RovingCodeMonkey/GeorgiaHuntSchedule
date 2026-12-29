/**
 * The admin end-to-end server: sign-in on, a fresh database in the temp folder (seeded with the
 * committed hunt years at start-up), on its own port so the real database is never written.
 * Shared by the server launcher and the specs (which run the invite command against it).
 *
 * The port and folder are per checkout: `npm run test:e2e` from the root goes through
 * scripts/with-ports.mjs, which sets E2E_ADMIN_PORT and GA_SLOT (3100 and no suffix otherwise),
 * so two worktrees can run the tests at once. Playwright's workers inherit them.
 */
import { createECDH, createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** A port from the environment, else the usual one (with a warning inside a worktree, where it may clash). */
export function e2ePort(name: string, fallback: number): number {
  const port = Number(process.env[name]);
  if (Number.isInteger(port) && port > 0) return port;
  if (/[\\/]\.claude[\\/]worktrees[\\/]/.test(process.cwd()) && process.env.GA_E2E_PORT_WARNED !== '1') {
    process.env.GA_E2E_PORT_WARNED = '1';
    process.stderr.write(
      `${name} is unset: using the main checkout's port ${String(fallback)}. Run npm run test:e2e from the repository root for this worktree's ports.\n`,
    );
  }
  return fallback;
}

/** The temp folder's suffix: the checkout's slot when the root scripts set one. */
export const E2E_SLOT_SUFFIX = process.env.GA_SLOT ? `-${process.env.GA_SLOT}` : '';

export const ADMIN_E2E_PORT = e2ePort('E2E_ADMIN_PORT', 3100);
export const ADMIN_E2E_URL = `http://127.0.0.1:${String(ADMIN_E2E_PORT)}`;
export const API_DIR = resolve(import.meta.dirname, '..', '..', '..', 'API');
export const ADMIN_E2E_DIR = join(tmpdir(), `ga-hunts-e2e${E2E_SLOT_SUFFIX}`);
/** Where the server writes the emails it would send, a file each (support/outbox.ts reads them). */
export const ADMIN_E2E_OUTBOX = join(ADMIN_E2E_DIR, 'mail');
/** Where it writes the notifications it would send (support/push.ts reads them). */
export const ADMIN_E2E_PUSHES = join(ADMIN_E2E_DIR, 'push');

/** A key pair for notifications, made from a fixed text so every process has the same one. Nothing is ever sent with it. */
const pushKeys = createECDH('prime256v1');
pushKeys.setPrivateKey(createHash('sha256').update('ga-hunts e2e only').digest());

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
  ASSISTANTS: 'on',
  CONTACT_EMAIL: 'help@hunts.example.org',
  TRUSTED_ORIGINS: '',
  SIGNUP_MODE: 'open',
  SMTP_URL: '', // emails go to the log, and to files
  SOURCE_ARCHIVE_DIR: join(ADMIN_E2E_DIR, 'source-archive'), // booklet uploads, their pictures and job files
  SOURCE_ARCHIVE_BUCKET: '',
  MAIL_OUTBOX_DIR: ADMIN_E2E_OUTBOX,
  VAPID_PUBLIC_KEY: pushKeys.getPublicKey('base64url'),
  VAPID_PRIVATE_KEY: pushKeys.getPrivateKey('base64url'),
  VAPID_SUBJECT: 'mailto:e2e@example.org',
  PUSH_OUTBOX_DIR: ADMIN_E2E_PUSHES,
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
  STATS_URL: '',
  // No daily check of DNR's sources (a developer's .env may turn it on).
  DATA_CHECKS: 'off',
  // The specs share one browser; keep the per-client public limits out of the way.
  PUBLIC_REQUESTS_PER_MINUTE: '100000',
  EXPORTS_PER_MINUTE: '1000',
};
