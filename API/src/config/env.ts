import { createECDH } from 'node:crypto';
import { z } from 'zod';
import { ConfigError } from '../domain/errors.js';
import type { LogLevel } from '../lib/logger.js';
import {
  DEFAULT_DATABASE_URL,
  DEFAULT_GEMINI_MODELS,
  DEFAULT_GEMINI_RPM,
  DEFAULT_HARVEST_STATS_RPM,
  DEFAULT_HARVEST_STATS_URL,
  DEFAULT_DNR_WEB_RPM,
  DEFAULT_LOCATIONS_CSV,
  DEFAULT_SEED_DIR,
  DEFAULT_SOURCE_ARCHIVE_DIR,
  DEFAULT_TRIP_PHOTOS_DIR,
  DEFAULT_WEB_DIST,
} from './defaults.js';
import { DEFAULT_CHECK_MAX_REQUESTS } from '../domain/data-checks.js';

const csvList = z
  .string()
  .transform((s) =>
    s
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.string()).min(1));

/** "model-a=5,model-b=15" -> { "model-a": 5, "model-b": 15 } */
const rpmMap = z
  .string()
  .regex(/^\s*[\w.-]+\s*=\s*\d+(\s*,\s*[\w.-]+\s*=\s*\d+)*\s*$/, 'Expected "model=rpm,model=rpm"')
  .transform((s) =>
    Object.fromEntries(
      s.split(',').map((pair) => {
        const [model = '', rpm = '0'] = pair.split('=').map((x) => x.trim());
        return [model, Number(rpm)];
      }),
    ),
  );

export const SIGNUP_MODES = ['invite', 'open', 'approval'] as const;
export type SignupMode = (typeof SIGNUP_MODES)[number];

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  /**
   * The Vite dev server's port, for the development sign-in origins (APP_URL's default, trusted
   * origins). The root scripts set it per checkout (scripts/ports.mjs); production ignores it.
   */
  WEB_PORT: z.coerce.number().int().positive().default(5173),
  /**
   * Set by scripts/with-ports.mjs: outside production the server shuts down once that launcher
   * process is gone, so a killed `npm run dev` leaves nothing listening.
   */
  GA_PARENT_PID: z.coerce.number().int().positive().optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  /** The build's version (a git SHA or tag) that /health reports; "dev" when unset. */
  APP_VERSION: z.string().trim().min(1).optional(),

  /** "none" runs the deterministic parser only (no gap filling). */
  LLM_PROVIDER: z.enum(['gemini', 'none']).default('gemini'),
  GEMINI_API_KEY: z.string().min(1).optional(),
  /** Ordered rotation list. Falls back to the legacy single GEMINI_MODEL. */
  GEMINI_MODELS: csvList.optional(),
  GEMINI_MODEL: z.string().min(1).optional(),
  GEMINI_RPM: rpmMap.optional(),

  TRIAGE_MODE: z.enum(['heuristic', 'llm', 'auto']).default('heuristic'),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(60),
  PAGES_PER_CHUNK: z.coerce.number().int().min(1).max(10).default(5),
  EXTRACTION_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(2),
  /** Staff's requests. The longest are throttled fetches from DNR, up to about 3 minutes; an import is a job, not a request. */
  REQUEST_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(5 * 60 * 1000),
  LOCATIONS_CSV: z.string().min(1).default(DEFAULT_LOCATIONS_CSV),
  /** Seed files loaded into the database for any hunt year it doesn't have. */
  SEED_DIR: z.string().min(1).default(DEFAULT_SEED_DIR),
  /** Raw files behind data loads (fetched responses, uploads), one per content hash. */
  SOURCE_ARCHIVE_DIR: z.string().min(1).default(DEFAULT_SOURCE_ARCHIVE_DIR),
  /** The S3 bucket that keeps them in production instead of the folder, and the app's own key to it. All three or none. */
  SOURCE_ARCHIVE_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, 'Expected a bucket name')
    .optional(),
  SOURCES_ACCESS_KEY_ID: z.string().min(1).optional(),
  SOURCES_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  /** Trip photos folder for development, tests, and e2e (`TRIP_PHOTOS_BUCKET` overrides in production). */
  TRIP_PHOTOS_DIR: z.string().min(1).default(DEFAULT_TRIP_PHOTOS_DIR),
  /** Private encrypted unversioned S3 bucket for trip photos and its scoped key. All three or none. */
  TRIP_PHOTOS_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, 'Expected a bucket name')
    .optional(),
  TRIP_PHOTOS_ACCESS_KEY_ID: z.string().min(1).optional(),
  TRIP_PHOTOS_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  /** "sqlite:<path>" (or "sqlite::memory:"). Other dialects would add schemes here. */
  DATABASE_URL: z.string().startsWith('sqlite:', 'Expected sqlite:<path>').default(DEFAULT_DATABASE_URL),
  /** "true" in production: refuse to start on a missing database file (a failed restore) rather than create one. */
  REQUIRE_EXISTING_DB: z.enum(['true', 'false']).default('false'),
  /** Database copies (automatic before imports and merges, and `npm run db:backup`). Default: `backups/` beside the database. */
  BACKUP_DIR: z.string().min(1).optional(),
  /** How many copies to keep; older ones are deleted. */
  BACKUP_KEEP: z.coerce.number().int().min(1).max(1000).default(20),
  /** Built front end to serve (the Web workspace's `vite build` output). Ignored if missing. */
  WEB_DIST: z.string().min(1).default(DEFAULT_WEB_DIST),
  /**
   * Harvest summaries feature layer (…/FeatureServer/0). Set to "off" to disable harvest imports
   * (tests and e2e servers never call out). A blank value means the default, like every key.
   */
  HARVEST_STATS_URL: z.union([z.literal('off'), z.url({ protocol: /^https?$/ })]).default(DEFAULT_HARVEST_STATS_URL),
  /** Requests per minute to it; kept low on purpose so we are never taken for a bot. */
  HARVEST_STATS_RPM: z.coerce.number().int().min(1).max(10).default(DEFAULT_HARVEST_STATS_RPM),
  /**
   * "on": the daily check for new data at each source (a random minute 2–5 AM Georgia time) and the
   * admin "Check now" button. Off by default: tests, e2e servers and developer machines never call out.
   */
  DATA_CHECKS: z.enum(['on', 'off']).default('off'),
  /** Requests per minute to DNR's web pages (the CWD page): slow on purpose. */
  DNR_WEB_RPM: z.coerce.number().int().min(1).max(10).default(DEFAULT_DNR_WEB_RPM),
  /** Requests one check run may make, all sources together; a run that would go over carries on next time. */
  DATA_CHECK_MAX_REQUESTS: z.coerce.number().int().min(1).max(500).default(DEFAULT_CHECK_MAX_REQUESTS),

  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  // --- Sign-in and admin area (all off unless BETTER_AUTH_SECRET is set) ---
  /** Signs session cookies and tokens. Unset = no sign-in; every admin endpoint is disabled (404). */
  BETTER_AUTH_SECRET: z.string().min(32, 'Use at least 32 characters (e.g. openssl rand -base64 32)').optional(),
  /**
   * Versioned secrets, newest first (`2:<secret>,1:<secret>`), so the secret can change without
   * breaking authenticator apps already set up: new ones use the newest, older versions still
   * decrypt. Set-ups made before any version decrypt with BETTER_AUTH_SECRET, so keep it at the
   * old value when adding the first version.
   */
  BETTER_AUTH_SECRETS: csvList
    .pipe(
      z.array(
        z
          .string()
          .regex(/^\d+:.{32,}$/, 'Each entry is <version>:<secret>, the secret 32+ characters')
          .transform((entry) => {
            const at = entry.indexOf(':');
            return { version: Number(entry.slice(0, at)), value: entry.slice(at + 1) };
          }),
      ),
    )
    .refine((list) => new Set(list.map((s) => s.version)).size === list.length, 'Each version appears once')
    .optional(),
  /** The origin people open in the browser (OAuth callbacks, email links). */
  APP_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** The visit counter's origin (GoatCounter, `deploy/compose.yaml`). Unset: the Web counts nothing. */
  STATS_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** Extra browser origins allowed to call the API (e.g. the LAN dev server). */
  TRUSTED_ORIGINS: csvList.pipe(z.array(z.url())).optional(),
  /** invite: admins create accounts. open: anyone may register. approval: register, then an admin approves. */
  SIGNUP_MODE: z.enum(SIGNUP_MODES).default('open'),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  MICROSOFT_CLIENT_ID: z.string().min(1).optional(),
  MICROSOFT_CLIENT_SECRET: z.string().min(1).optional(),
  /** "common" (work and personal accounts), "organizations", "consumers" or a tenant id. */
  MICROSOFT_TENANT_ID: z.string().min(1).default('common'),
  /** smtp(s)://user:pass@host:port. Unset outside production: emails are written to the log instead. */
  SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
  /** With no SMTP_URL, each email is also written to this folder as a JSON file (the browser tests read them). */
  MAIL_OUTBOX_DIR: z.string().min(1).optional(),
  MAIL_FROM: z.string().min(3).default('Georgia Hunts <no-reply@localhost>'),
  /**
   * This site's own keys for notifications on phones (`npx web-push generate-vapid-keys`), and who a push service writes to
   * about them (`mailto:` or `https:`). All three or none: without them the site offers no notifications.
   */
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
  /** Each notification becomes a JSON file in this folder instead of going out (the browser tests read them). */
  PUSH_OUTBOX_DIR: z.string().min(1).optional(),
  /**
   * Where visitors write to: on the About, Privacy and Terms pages, and in "Report a problem". Unset: the site shows no
   * address. Set it only once mail to it arrives (docs/ops/launch-checklist.md).
   */
  CONTACT_EMAIL: z.email().optional(),
  /** Reject passwords found in breaches (Have I Been Pwned range API; only a hash prefix is sent). */
  PWNED_PASSWORD_CHECK: z.enum(['true', 'false']).default('true'),
  /** Header carrying the client IP, set by the reverse proxy (for sign-in rate limits). */
  CLIENT_IP_HEADER: z.string().min(1).default('x-forwarded-for'),
  /**
   * Addresses of reverse proxies in front of the API (exact IPs, comma-separated). Only requests
   * arriving from one of them may say who the client is in CLIENT_IP_HEADER; for everyone else the
   * header is replaced with the connection's address, so it can't be forged to dodge rate limits.
   */
  TRUSTED_PROXIES: csvList.pipe(z.array(z.union([z.ipv4(), z.ipv6()]))).optional(),

  // --- Public API limits (per client address, per API process) ---
  /** Public API requests a client may make per minute (search, map, filters). */
  PUBLIC_REQUESTS_PER_MINUTE: z.coerce.number().int().positive().default(300),
  /** File exports (CSV/XLSX, up to 50,000 rows each) a client may request per minute. */
  EXPORTS_PER_MINUTE: z.coerce.number().int().positive().default(10),
  /** Worker threads building export files, so how many are built at once across all clients. */
  EXPORT_WORKERS: z.coerce.number().int().min(1).max(4).default(1),
  /** Memory for finished answers to common searches (http/response-cache.ts), in megabytes; 0 keeps none. */
  SEARCH_CACHE_MB: z.coerce.number().min(0).max(1024).default(32),
  /** "on": mounts the public /mcp endpoint for AI assistants (`http/mcp/`). Off by default. */
  ASSISTANTS: z.enum(['on', 'off']).default('off'),
  /** "off": disables asking other groups in the area about someone overdue (no release needed). */
  NEARBY_ASKS: z.enum(['on', 'off']).default('on'),
});

export type TriageMode = 'heuristic' | 'llm' | 'auto';

export interface OAuthClientConfig {
  readonly clientId: string;
  readonly clientSecret: string;
}

/** Sign-in settings; present only when BETTER_AUTH_SECRET is set. */
export interface AuthConfig {
  readonly secret: string;
  /** BETTER_AUTH_SECRETS, newest first; empty when unset. */
  readonly secrets: readonly { readonly version: number; readonly value: string }[];
  /** Browser-visible origin, without a trailing slash. */
  readonly appUrl: string;
  readonly trustedOrigins: readonly string[];
  readonly signupMode: SignupMode;
  readonly google: OAuthClientConfig | null;
  readonly microsoft: (OAuthClientConfig & { readonly tenantId: string }) | null;
  /** null: write emails to the log (never in production). */
  readonly smtpUrl: string | null;
  /** Where the log mailer also writes each email as a file; null: nowhere (always in production). */
  readonly mailOutboxDir: string | null;
  readonly mailFrom: string;
  readonly pwnedPasswordCheck: boolean;
  readonly clientIpHeader: string;
  /** Proxies allowed to set `clientIpHeader` (exact addresses). */
  readonly trustedProxies: readonly string[];
  /** Secure (`__Secure-`) cookies: on whenever the app is served over HTTPS. */
  readonly secureCookies: boolean;
}

/** Notifications on phones (`infra/push`). */
export interface PushConfig {
  /** Browsers are given this one: a notification from anyone without the private one is refused. */
  readonly publicKey: string;
  readonly privateKey: string;
  readonly subject: string;
  /** Where each one is written instead of sent; null: they are sent (always in production). */
  readonly outboxDir: string | null;
}

export interface AppConfig {
  readonly port: number;
  /** The launcher to watch (GA_PARENT_PID): the server stops when it is gone. Always null in production. */
  readonly parentPid: number | null;
  readonly logLevel: LogLevel;
  /** Reported by /health: the deployed build (git SHA or tag), or "dev". */
  readonly appVersion: string;
  /**
   * The LLM used to fill parser gaps during extraction. Serving search never needs one, so a
   * missing GEMINI_API_KEY only disables it (`missingKey`); extraction commands refuse to run
   * without it unless told to use the parser alone (see `requireLlmProvider`).
   */
  readonly llm:
    | { readonly provider: 'none'; readonly missingKey: boolean }
    | {
        readonly provider: 'gemini';
        readonly apiKey: string;
        readonly models: readonly string[];
        readonly rpm: Readonly<Record<string, number>>;
      };
  readonly triageMode: TriageMode;
  readonly maxUploadBytes: number;
  readonly pagesPerChunk: number;
  readonly extractionConcurrency: number;
  readonly requestTimeoutMs: number;
  readonly locationsCsvPath: string;
  readonly seedDir: string;
  readonly sourceArchiveDir: string;
  /** null: raw files go into `sourceArchiveDir`. */
  readonly sourceBucket: {
    readonly bucket: string;
    readonly accessKeyId: string;
    readonly secretAccessKey: string;
  } | null;
  readonly tripPhotosDir: string;
  /** null: trip photos go into `tripPhotosDir`. */
  readonly tripPhotosBucket: {
    readonly bucket: string;
    readonly accessKeyId: string;
    readonly secretAccessKey: string;
  } | null;
  readonly databaseUrl: string;
  /** Refuse a missing database file instead of creating an empty one (`REQUIRE_EXISTING_DB`). */
  readonly requireExistingDb: boolean;
  readonly backup: BackupConfig;
  readonly nodeEnv: 'development' | 'test' | 'production';
  /**
   * The site's public origin (APP_URL), for addresses search engines and shared links read. null unless it is `https`:
   * a test site is never listed.
   */
  readonly siteUrl: string | null;
  /** The visit counter's origin (STATS_URL), which pages may send counts to. null: nothing is counted. */
  readonly statsUrl: string | null;
  /** Where visitors write to (CONTACT_EMAIL). null: the site shows no address. */
  readonly contactEmail: string | null;
  /** null: sign-in and the admin area are off (their endpoints return 404). */
  readonly auth: AuthConfig | null;
  /** null: no notifications on phones (no VAPID keys, or sign-in is off). */
  readonly push: PushConfig | null;
  readonly webDistPath: string;
  /** null: harvest imports are off (HARVEST_STATS_URL=off). */
  readonly harvestStats: { readonly url: string; readonly rpm: number } | null;
  /** The daily check (domain/data-checks.ts); `enabled` false: no timer and no "Check now". */
  readonly dataChecks: { readonly enabled: boolean; readonly webRpm: number; readonly maxRequests: number };
  /** How to tell who the client is (rate limits): CLIENT_IP_HEADER, believed only from TRUSTED_PROXIES. */
  readonly clientAddress: { readonly header: string; readonly trustedProxies: readonly string[] };
  readonly publicLimits: { readonly requestsPerMinute: number; readonly exportsPerMinute: number };
  readonly exportWorkers: number;
  /** Room for answers to common searches; 0: none are kept. */
  readonly searchCacheBytes: number;
  /** True when `ASSISTANTS=on` (mounts `/mcp`). */
  readonly assistants: boolean;
  /** True when `NEARBY_ASKS` is not set to `off`. */
  readonly nearbyAsks: boolean;
}

export interface BackupConfig {
  /** null: a `backups` folder beside the database file. */
  readonly dir: string | null;
  readonly keep: number;
}

/** Validates environment variables into a typed config. Throws ConfigError; never exits the process. */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  // `KEY=` (as in a fresh copy of .env.example) means "not set": defaults apply.
  const given = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value.trim() !== ''),
  );
  const parsed = EnvSchema.safeParse(given);
  if (!parsed.success) {
    throw new ConfigError(`Invalid environment configuration:\n${z.prettifyError(parsed.error)}`);
  }
  const env = parsed.data;

  const llm: AppConfig['llm'] =
    env.LLM_PROVIDER === 'none' || !env.GEMINI_API_KEY
      ? { provider: 'none', missingKey: env.LLM_PROVIDER === 'gemini' }
      : {
          provider: 'gemini',
          apiKey: env.GEMINI_API_KEY,
          models: env.GEMINI_MODELS ?? (env.GEMINI_MODEL ? [env.GEMINI_MODEL] : DEFAULT_GEMINI_MODELS),
          rpm: { ...DEFAULT_GEMINI_RPM, ...env.GEMINI_RPM },
        };

  return {
    port: env.PORT,
    parentPid: env.NODE_ENV === 'production' ? null : (env.GA_PARENT_PID ?? null),
    logLevel: env.LOG_LEVEL,
    appVersion: env.APP_VERSION ?? 'dev',
    llm,
    triageMode: env.TRIAGE_MODE,
    maxUploadBytes: Math.round(env.MAX_UPLOAD_MB * 1024 * 1024),
    pagesPerChunk: env.PAGES_PER_CHUNK,
    extractionConcurrency: env.EXTRACTION_CONCURRENCY,
    requestTimeoutMs: env.REQUEST_TIMEOUT_MS,
    locationsCsvPath: env.LOCATIONS_CSV,
    seedDir: env.SEED_DIR,
    sourceArchiveDir: env.SOURCE_ARCHIVE_DIR,
    sourceBucket: sourceBucket(env),
    tripPhotosDir: env.TRIP_PHOTOS_DIR,
    tripPhotosBucket: tripPhotosBucket(env),
    databaseUrl: env.DATABASE_URL,
    requireExistingDb: env.REQUIRE_EXISTING_DB === 'true',
    backup: { dir: env.BACKUP_DIR ?? null, keep: env.BACKUP_KEEP },
    nodeEnv: env.NODE_ENV,
    siteUrl: publicOrigin(env.APP_URL),
    statsUrl: env.STATS_URL === undefined ? null : new URL(env.STATS_URL).origin,
    contactEmail: env.CONTACT_EMAIL ?? null,
    auth: authConfig(env),
    push: env.BETTER_AUTH_SECRET ? pushConfig(env) : null,
    webDistPath: env.WEB_DIST,
    harvestStats: env.HARVEST_STATS_URL === 'off' ? null : { url: env.HARVEST_STATS_URL, rpm: env.HARVEST_STATS_RPM },
    dataChecks: {
      enabled: env.DATA_CHECKS === 'on',
      webRpm: env.DNR_WEB_RPM,
      maxRequests: env.DATA_CHECK_MAX_REQUESTS,
    },
    clientAddress: { header: env.CLIENT_IP_HEADER.toLowerCase(), trustedProxies: env.TRUSTED_PROXIES ?? [] },
    publicLimits: { requestsPerMinute: env.PUBLIC_REQUESTS_PER_MINUTE, exportsPerMinute: env.EXPORTS_PER_MINUTE },
    exportWorkers: env.EXPORT_WORKERS,
    searchCacheBytes: Math.round(env.SEARCH_CACHE_MB * 1024 * 1024),
    assistants: env.ASSISTANTS === 'on',
    nearbyAsks: env.NEARBY_ASKS === 'on',
  };
}

type Env = z.infer<typeof EnvSchema>;

function sourceBucket(env: Env): AppConfig['sourceBucket'] {
  const { SOURCE_ARCHIVE_BUCKET: bucket, SOURCES_ACCESS_KEY_ID: id, SOURCES_SECRET_ACCESS_KEY: secret } = env;
  if (!bucket && !id && !secret) return null;
  if (!bucket || !id || !secret) {
    throw new ConfigError(
      'Set all of SOURCE_ARCHIVE_BUCKET, SOURCES_ACCESS_KEY_ID and SOURCES_SECRET_ACCESS_KEY, or none',
    );
  }
  return { bucket, accessKeyId: id, secretAccessKey: secret };
}

function tripPhotosBucket(env: Env): AppConfig['tripPhotosBucket'] {
  const { TRIP_PHOTOS_BUCKET: bucket, TRIP_PHOTOS_ACCESS_KEY_ID: id, TRIP_PHOTOS_SECRET_ACCESS_KEY: secret } = env;
  if (!bucket && !id && !secret) return null;
  if (!bucket || !id || !secret) {
    throw new ConfigError(
      'Set all of TRIP_PHOTOS_BUCKET, TRIP_PHOTOS_ACCESS_KEY_ID and TRIP_PHOTOS_SECRET_ACCESS_KEY, or none',
    );
  }
  return { bucket, accessKeyId: id, secretAccessKey: secret };
}

/** Checked at start-up: with a wrong key every notification would fail, and nobody would see why. */
function pushConfig(env: Env): PushConfig | null {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = env;
  if (!publicKey && !privateKey && !subject) return null;
  if (!publicKey || !privateKey || !subject) {
    throw new ConfigError('Set all of VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT, or none');
  }
  if (!/^(?:mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/.test(subject)) {
    throw new ConfigError('VAPID_SUBJECT is mailto:<address> or an https address');
  }
  if (!isKeyPair(publicKey, privateKey)) {
    throw new ConfigError('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not a pair: make both with one command');
  }
  if (env.NODE_ENV === 'production' && env.PUSH_OUTBOX_DIR) {
    throw new ConfigError('PUSH_OUTBOX_DIR is for tests: notifications would go into files instead of out');
  }
  return { publicKey, privateKey, subject, outboxDir: env.PUSH_OUTBOX_DIR ?? null };
}

function isKeyPair(publicKey: string, privateKey: string): boolean {
  const secret = Buffer.from(privateKey, 'base64url');
  if (secret.length !== 32) return false;
  const pair = createECDH('prime256v1');
  try {
    pair.setPrivateKey(secret);
  } catch {
    return false;
  }
  return pair.getPublicKey().equals(Buffer.from(publicKey, 'base64url'));
}

function publicOrigin(appUrl: string | undefined): string | null {
  if (appUrl === undefined) return null;
  const { protocol, origin } = new URL(appUrl);
  return protocol === 'https:' ? origin : null;
}

function authConfig(env: Env): AuthConfig | null {
  if (!env.BETTER_AUTH_SECRET) return null;
  const production = env.NODE_ENV === 'production';
  if (production && !env.APP_URL) throw new ConfigError('APP_URL is required in production when sign-in is enabled');
  if (production && !env.SMTP_URL) {
    throw new ConfigError('SMTP_URL is required in production when sign-in is enabled (emails carry sign-in links)');
  }
  if (production && env.MAIL_OUTBOX_DIR) {
    throw new ConfigError('MAIL_OUTBOX_DIR is for tests: it would keep sign-in links in files');
  }
  // The Vite dev server (npm run dev); its port differs per checkout (scripts/ports.mjs).
  const devAppUrl = `http://localhost:${String(env.WEB_PORT)}`;
  const appUrl = (env.APP_URL ?? devAppUrl).replace(/\/+$/, '');
  if (production && !appUrl.startsWith('https://')) throw new ConfigError('APP_URL must use https in production');

  const pair = (id: string | undefined, secret: string | undefined, name: string): OAuthClientConfig | null => {
    if (!id && !secret) return null;
    if (!id || !secret) throw new ConfigError(`Set both ${name}_CLIENT_ID and ${name}_CLIENT_SECRET, or neither`);
    return { clientId: id, clientSecret: secret };
  };
  const microsoft = pair(env.MICROSOFT_CLIENT_ID, env.MICROSOFT_CLIENT_SECRET, 'MICROSOFT');

  // The dev server answers on both names; a cookie set on one isn't sent to the other.
  const devOrigins = production
    ? []
    : [devAppUrl, `http://127.0.0.1:${String(env.WEB_PORT)}`, `http://localhost:${String(env.PORT)}`];
  return {
    secret: env.BETTER_AUTH_SECRET,
    secrets: env.BETTER_AUTH_SECRETS ?? [],
    appUrl,
    trustedOrigins: [...new Set([appUrl, ...devOrigins, ...(env.TRUSTED_ORIGINS ?? []).map((o) => new URL(o).origin)])],
    signupMode: env.SIGNUP_MODE,
    google: pair(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, 'GOOGLE'),
    microsoft: microsoft && { ...microsoft, tenantId: env.MICROSOFT_TENANT_ID },
    smtpUrl: env.SMTP_URL ?? null,
    mailOutboxDir: env.MAIL_OUTBOX_DIR ?? null,
    mailFrom: env.MAIL_FROM,
    pwnedPasswordCheck: env.PWNED_PASSWORD_CHECK === 'true',
    clientIpHeader: env.CLIENT_IP_HEADER.toLowerCase(),
    trustedProxies: env.TRUSTED_PROXIES ?? [],
    secureCookies: appUrl.startsWith('https://'),
  };
}
