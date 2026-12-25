/**
 * The public end-to-end server: sign-in off and a fresh database in the temp folder, seeded with
 * the committed hunt years and zone maps at start-up, on its own port. Tests never depend on (or
 * touch) a developer's own server or database. Port and folder are per checkout, as in admin-env.ts
 * (E2E_PUBLIC_PORT, else 3200).
 */
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { API_DIR, E2E_SLOT_SUFFIX, e2ePort } from './admin-env';

export const PUBLIC_E2E_PORT = e2ePort('E2E_PUBLIC_PORT', 3200);
export const PUBLIC_E2E_URL = `http://127.0.0.1:${String(PUBLIC_E2E_PORT)}`;
export const PUBLIC_E2E_DIR = join(tmpdir(), `ga-hunts-e2e-public${E2E_SLOT_SUFFIX}`);

/** The address the server believes it has; nothing answers there. */
export const PUBLIC_E2E_SITE = 'https://hunts.example.org';

/** The visit counter's address; nothing answers there but what a test's `page.route` gives. */
export const E2E_STATS_URL = 'https://stats.hunts.example.org';

/** As ADMIN_E2E_ENV: every outward-facing setting given, blank where it must be off. */
export const PUBLIC_E2E_ENV: Readonly<Record<string, string>> = {
  NODE_ENV: 'development',
  PORT: String(PUBLIC_E2E_PORT),
  LOG_LEVEL: 'warn',
  DATABASE_URL: `sqlite:${join(PUBLIC_E2E_DIR, 'hunts.db')}`,
  BACKUP_DIR: join(PUBLIC_E2E_DIR, 'backups'),
  WEB_DIST: resolve(API_DIR, '..', 'Web', 'dist'),
  // As a public site, so pages carry what search engines read (e2e/page-heads.spec.ts).
  APP_URL: PUBLIC_E2E_SITE,
  STATS_URL: E2E_STATS_URL,
  ASSISTANTS: 'on',
  CONTACT_EMAIL: 'help@hunts.example.org',
  BETTER_AUTH_SECRET: '', // sign-in off
  SMTP_URL: '',
  MAIL_OUTBOX_DIR: '',
  VAPID_PUBLIC_KEY: '', // no notifications without sign-in
  VAPID_PRIVATE_KEY: '',
  VAPID_SUBJECT: '',
  PUSH_OUTBOX_DIR: '',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  MICROSOFT_CLIENT_ID: '',
  MICROSOFT_CLIENT_SECRET: '',
  LLM_PROVIDER: 'none',
  GEMINI_API_KEY: '',
  HARVEST_STATS_URL: 'off',
  // No daily check of DNR's sources (a developer's .env may turn it on).
  DATA_CHECKS: 'off',
  // One browser makes every request: the per-client limits would otherwise trip mid-run.
  PUBLIC_REQUESTS_PER_MINUTE: '100000',
  EXPORTS_PER_MINUTE: '1000',
};
