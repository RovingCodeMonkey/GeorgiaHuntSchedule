import { describe, expect, it } from 'vitest';
import { authErrorMessage, oauthErrorMessage } from '../../src/auth/messages';

describe('auth messages', () => {
  it('maps known codes to plain language', () => {
    expect(authErrorMessage({ code: 'INVALID_EMAIL_OR_PASSWORD' })).toBe('That email and password don’t match.');
    expect(authErrorMessage({ code: 'MFA_REQUIRED' })).toMatch(/authenticator app/);
  });

  it('says to wait when rate-limited, whatever the code', () => {
    expect(authErrorMessage({ status: 429, code: 'INVALID_EMAIL_OR_PASSWORD' })).toMatch(/Too many attempts/);
  });

  it('says to wait an hour when staff tried too many codes to confirm a sign-in', () => {
    expect(authErrorMessage({ status: 429, code: 'TOO_MANY_CODES' })).toMatch(/Wait an hour/);
  });

  it('explains authenticator app problems', () => {
    expect(authErrorMessage({ status: 409, code: 'MFA_UNREADABLE' })).toMatch(/administrator to reset/);
    expect(authErrorMessage({ status: 429, code: 'ACCOUNT_TEMPORARILY_LOCKED' })).toMatch(/locked/);
    expect(authErrorMessage({ code: 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE' })).toMatch(/Sign in again/);
    expect(authErrorMessage({ code: 'TOTP_NOT_ENABLED' })).toMatch(/no authenticator app/);
    expect(authErrorMessage({ code: 'TOTP_ALREADY_ENABLED' })).toMatch(/already set up/);
  });

  it('falls back to a short server message, else a generic one', () => {
    expect(authErrorMessage({ message: 'Invalid origin' })).toBe('Invalid origin');
    expect(authErrorMessage({ message: 'x'.repeat(500) })).toBe('Something went wrong. Try again.');
    expect(authErrorMessage(null)).toBe('Something went wrong. Try again.');
  });

  it('reads the site’s own refusals too, which come in another shape', () => {
    const message = 'Someone else is signed in here now. Sign in again to go on.';
    expect(authErrorMessage({ status: 401, error: { code: 'UNAUTHORIZED', message } })).toBe(message);
    expect(authErrorMessage({ status: 401, code: 'UNAUTHORIZED', message })).toBe(message);
    expect(authErrorMessage({ error: { code: 'MFA_REQUIRED', message: 'x' } })).toMatch(/authenticator app/);
    expect(authErrorMessage({ error: 'invalid_request', message: 'Invalid origin' })).toBe('Invalid origin');
  });

  it('explains OAuth callback errors', () => {
    expect(oauthErrorMessage(undefined)).toBeNull();
    expect(oauthErrorMessage('signup_disabled')).toMatch(/invitation/);
    expect(oauthErrorMessage('weird')).toBe('Sign-in didn’t complete. Try again.');
  });
});
