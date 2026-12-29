/** Plain-language messages for auth error codes (Better Auth's and ours). */
const MESSAGES: Readonly<Record<string, string>> = {
  INVALID_EMAIL_OR_PASSWORD: 'That email and password don’t match.',
  INVALID_PASSWORD: 'That password is not right.',
  EMAIL_NOT_VERIFIED: 'Confirm your email first. We’ve sent you a new link.',
  BANNED_USER: 'This account is disabled or awaiting approval. Contact an administrator.',
  INVALID_TOKEN: 'This link has expired or was already used. Ask for a new one.',
  TOKEN_EXPIRED: 'This link has expired. Ask for a new one.',
  PASSWORD_TOO_SHORT: 'That password is too short.',
  PASSWORD_TOO_LONG: 'That password is too long.',
  PASSWORD_COMPROMISED: 'That password has appeared in a data breach. Choose a different one.',
  INVALID_CODE: 'That code is not right. Check the time on your phone and try again.',
  INVALID_TWO_FACTOR_COOKIE: 'Your sign-in took too long. Start again.',
  TOO_MANY_ATTEMPTS: 'Too many attempts. Wait a few minutes and try again.',
  SESSION_EXPIRED: 'For your security, sign in again to do this.',
  SESSION_NOT_FRESH: 'For your security, sign in again to do this.',
  FAILED_TO_UNLINK_LAST_ACCOUNT: 'You can’t remove your only way to sign in.',
  LAST_ADMIN: 'You are the only administrator. Make someone else an administrator first.',
  MFA_REQUIRED: 'Set up an authenticator app first.',
  MFA_STEP_UP: 'Enter a code from your authenticator app to continue.',
  TOO_MANY_CODES: 'Too many codes tried. Wait an hour and try again.',
  MFA_UNREADABLE:
    'Your authenticator app can’t be checked on this server (its settings changed). Ask an administrator to reset your app.',
  ACCOUNT_TEMPORARILY_LOCKED: 'Too many wrong codes. This account is locked for a while; try again later.',
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: 'Too many wrong codes. Sign in again to get a new try.',
  TOTP_NOT_ENABLED: 'This account has no authenticator app yet. Set one up from your account page.',
  TOTP_ALREADY_ENABLED: 'An authenticator app is already set up. Use the one you have, or turn it off first.',
  USER_ALREADY_EXISTS: 'An account with this email already exists.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'An account with this email already exists.',
  // OAuth callback errors (?error= on the login page)
  signup_disabled: 'There is no account for that email. Sign-in is by invitation; ask an administrator.',
  account_not_linked:
    'That email address already has an account here. Sign in with your password, then link the other one from your account page.',
  unable_to_link_account:
    'We couldn’t link that account. Sign in with your password, then link it from your account page.',
  email_not_found: 'That provider didn’t share an email address.',
  access_denied: 'Sign-in was cancelled.',
};

const RATE_LIMITED = 'Too many attempts. Wait a minute and try again.';
const FALLBACK = 'Something went wrong. Try again.';

export interface AuthErrorLike {
  readonly code?: string | undefined;
  readonly message?: string | undefined;
  readonly status?: number | undefined;
  /** Our own refusals come as every other answer of the site's does (`ErrorBody`), not as Better Auth's. */
  readonly error?: unknown;
}

/** The code and message of an error, whichever of the two shapes it has. */
function flat(error: AuthErrorLike): AuthErrorLike {
  const own = error.error;
  if (typeof own !== 'object' || own === null) return error;
  const text = (key: 'code' | 'message'): string | undefined => {
    const value = (own as Readonly<Record<string, unknown>>)[key];
    return typeof value === 'string' ? value : undefined;
  };
  return { code: text('code'), message: text('message'), status: error.status };
}

export function authErrorMessage(answer: AuthErrorLike | null | undefined): string {
  if (!answer) return FALLBACK;
  const error = flat(answer);
  // 429s whose own message says more than "wait a minute".
  if (error.code === 'TOO_MANY_CODES' || error.code === 'ACCOUNT_TEMPORARILY_LOCKED') {
    return MESSAGES[error.code] ?? RATE_LIMITED;
  }
  if (error.status === 429) return RATE_LIMITED;
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code] ?? FALLBACK;
  return error.message && error.message.length < 200 ? error.message : FALLBACK;
}

/** The message for an OAuth `?error=` code, or null when there is none. */
export function oauthErrorMessage(code: string | undefined): string | null {
  if (!code) return null;
  return MESSAGES[code] ?? 'Sign-in didn’t complete. Try again.';
}
