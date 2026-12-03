import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env.js';
import { ConfigError } from '../../src/domain/errors.js';
import { requireLlmProvider } from '../../src/infra/llm/index.js';
import { createLogger } from '../../src/lib/logger.js';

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
});

describe('loadConfig sign-in settings', () => {
  const secret = 'x'.repeat(32);

  it('is off without BETTER_AUTH_SECRET, and invite-only by default when on', () => {
    expect(loadConfig({}).auth).toBeNull();
    const auth = loadConfig({ BETTER_AUTH_SECRET: secret }).auth;
    expect(auth).toMatchObject({ signupMode: 'invite', appUrl: 'http://localhost:5173', google: null, smtpUrl: null });
    expect(auth?.trustedOrigins).toContain('http://127.0.0.1:5173');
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
  });
});
