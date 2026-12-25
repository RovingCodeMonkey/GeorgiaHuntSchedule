import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env.js';
import { ConfigError } from '../../src/domain/errors.js';
import { requireLlmProvider } from '../../src/infra/llm/index.js';
import { createLogger } from '../../src/lib/logger.js';
import { vapidEnv } from '../helpers/push.js';

const logger = createLogger('error');

describe('loadConfig', () => {
  it('treats empty values (a fresh copy of .env.example) as not set', () => {
    const config = loadConfig({ GEMINI_API_KEY: '', PORT: '', BETTER_AUTH_SECRET: '  ' });
    expect(config.port).toBe(3000);
    expect(config.auth).toBeNull();
    expect(config.seedDir).toBe('seed');
  });

  it('serves without a Gemini key, but extraction commands refuse to run without one', () => {
    const config = loadConfig({});
    expect(config.llm).toEqual({ provider: 'none', missingKey: true });
    expect(() => requireLlmProvider(config, logger)).toThrow(ConfigError);
  });

  it('allows parser-only extraction when the LLM is switched off on purpose', () => {
    const config = loadConfig({ LLM_PROVIDER: 'none' });
    expect(config.llm).toEqual({ provider: 'none', missingKey: false });
    expect(requireLlmProvider(config, logger)).toBeNull();
  });

  it('uses Gemini when a key is given', () => {
    expect(loadConfig({ GEMINI_API_KEY: 'test-key' }).llm.provider).toBe('gemini');
  });

  it('keeps only the origin of STATS_URL, so nothing else reaches the pages’ security policy', () => {
    expect(loadConfig({ STATS_URL: '' }).statsUrl).toBeNull();
    expect(loadConfig({ STATS_URL: 'https://stats.example.org/count?x=1' }).statsUrl).toBe('https://stats.example.org');
    expect(() => loadConfig({ STATS_URL: 'stats.example.org' })).toThrow(ConfigError);
  });

  it('takes an email address as CONTACT_EMAIL, or none', () => {
    expect(loadConfig({ CONTACT_EMAIL: '' }).contactEmail).toBeNull();
    expect(loadConfig({ CONTACT_EMAIL: 'help@hunts.example.org' }).contactEmail).toBe('help@hunts.example.org');
    expect(() => loadConfig({ CONTACT_EMAIL: 'hunts.example.org' })).toThrow(ConfigError);
  });

  it('watches the launcher named by GA_PARENT_PID, never in production', () => {
    expect(loadConfig({}).parentPid).toBeNull();
    expect(loadConfig({ GA_PARENT_PID: '4242' }).parentPid).toBe(4242);
    expect(loadConfig({ GA_PARENT_PID: '4242', NODE_ENV: 'production' }).parentPid).toBeNull();
    expect(() => loadConfig({ GA_PARENT_PID: 'x' })).toThrow(ConfigError);
  });
});

describe('loadConfig source archive', () => {
  it('is a folder unless the bucket and both halves of its key are given', () => {
    expect(loadConfig({ SOURCE_ARCHIVE_BUCKET: '', SOURCES_ACCESS_KEY_ID: '' }).sourceBucket).toBeNull();
    const all = {
      SOURCE_ARCHIVE_BUCKET: 'practice-sources',
      SOURCES_ACCESS_KEY_ID: 'id',
      SOURCES_SECRET_ACCESS_KEY: 'secret',
    };
    expect(loadConfig(all).sourceBucket).toEqual({
      bucket: 'practice-sources',
      accessKeyId: 'id',
      secretAccessKey: 'secret',
    });
    for (const name of Object.keys(all)) {
      expect(() => loadConfig({ ...all, [name]: '' })).toThrow(/Set all of SOURCE_ARCHIVE_BUCKET/);
    }
    expect(() => loadConfig({ ...all, SOURCE_ARCHIVE_BUCKET: 'elsewhere.example/x' })).toThrow(/bucket name/);
  });
});

describe('loadConfig sign-in settings', () => {
  const secret = 'x'.repeat(32);

  it('is off without BETTER_AUTH_SECRET, and open to anyone by default when on', () => {
    expect(loadConfig({}).auth).toBeNull();
    const auth = loadConfig({ BETTER_AUTH_SECRET: secret }).auth;
    expect(auth).toMatchObject({ signupMode: 'open', appUrl: 'http://localhost:5173', google: null, smtpUrl: null });
    expect(auth?.trustedOrigins).toContain('http://127.0.0.1:5173');
  });

  it('takes the dev sign-in origins from WEB_PORT (a worktree runs Vite on its own port)', () => {
    const auth = loadConfig({ BETTER_AUTH_SECRET: secret, WEB_PORT: '4011', PORT: '4010' }).auth;
    expect(auth?.appUrl).toBe('http://localhost:4011');
    expect(auth?.trustedOrigins).toEqual(['http://localhost:4011', 'http://127.0.0.1:4011', 'http://localhost:4010']);
    expect(auth?.trustedOrigins).not.toContain('http://127.0.0.1:5173');
  });

  it('rejects a short secret and half-configured OAuth clients', () => {
    expect(() => loadConfig({ BETTER_AUTH_SECRET: 'short' })).toThrow(ConfigError);
    expect(() => loadConfig({ BETTER_AUTH_SECRET: secret, GOOGLE_CLIENT_ID: 'id' })).toThrow(ConfigError);
  });

  it('requires an https APP_URL and SMTP in production', () => {
    const prod = { NODE_ENV: 'production', BETTER_AUTH_SECRET: secret };
    expect(() => loadConfig(prod)).toThrow(/APP_URL/);
    expect(() => loadConfig({ ...prod, APP_URL: 'https://hunts.example.org' })).toThrow(/SMTP_URL/);
    expect(() => loadConfig({ ...prod, APP_URL: 'http://hunts.example.org', SMTP_URL: 'smtp://mail:25' })).toThrow(
      /https/,
    );
    const auth = loadConfig({ ...prod, APP_URL: 'https://hunts.example.org/', SMTP_URL: 'smtps://u:p@mail:465' }).auth;
    expect(auth).toMatchObject({ appUrl: 'https://hunts.example.org', secureCookies: true });
    expect(auth?.trustedOrigins).toEqual(['https://hunts.example.org']);
    const mailFiles = {
      ...prod,
      APP_URL: 'https://hunts.example.org',
      SMTP_URL: 'smtp://mail:25',
      MAIL_OUTBOX_DIR: 'x',
    };
    expect(() => loadConfig(mailFiles)).toThrow(/MAIL_OUTBOX_DIR/);
  });

  it('takes all three keys for notifications or none, and only a pair that belongs together', () => {
    const vapid = vapidEnv();
    const auth = { BETTER_AUTH_SECRET: secret };
    expect(loadConfig(auth).push).toBeNull();
    // Notifications go to accounts: without sign-in there are none.
    expect(loadConfig(vapid).push).toBeNull();
    expect(loadConfig({ ...auth, ...vapid }).push).toEqual({
      publicKey: vapid.VAPID_PUBLIC_KEY,
      privateKey: vapid.VAPID_PRIVATE_KEY,
      subject: 'mailto:owner@example.org',
      outboxDir: null,
    });
    expect(() => loadConfig({ ...auth, ...vapid, VAPID_SUBJECT: '' })).toThrow(/VAPID_SUBJECT/);
    expect(() => loadConfig({ ...auth, ...vapid, VAPID_SUBJECT: 'owner@example.org' })).toThrow(/mailto:/);
    for (const wrong of [vapidEnv().VAPID_PRIVATE_KEY, vapid.VAPID_PUBLIC_KEY, 'x'.repeat(43), 'A'.repeat(43)]) {
      expect(() => loadConfig({ ...auth, ...vapid, VAPID_PRIVATE_KEY: wrong })).toThrow(/not a pair/);
    }
    const live = {
      ...auth,
      ...vapid,
      NODE_ENV: 'production',
      APP_URL: 'https://hunts.example.org',
      SMTP_URL: 'smtp://mail:25',
    };
    expect(loadConfig(live).push).not.toBeNull();
    expect(() => loadConfig({ ...live, PUSH_OUTBOX_DIR: 'x' })).toThrow(/PUSH_OUTBOX_DIR/);
  });
});
