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
  USER_ALREADY_EXISTS: 'An account with this email already exists.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'An account with this email already exists.',
  // OAuth callback errors (?error= on the login page)
  signup_disabled: 'There is no account for that email. Sign-in is by invitation; ask an administrator.',
  account_not_linked:
    'That account isn’t linked to an invitation. Use the email address you were invited with, or sign in with your password.',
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
}

export function authErrorMessage(error: AuthErrorLike | null | undefined): string {
  if (!error) return FALLBACK;
  if (error.code === 'TOO_MANY_CODES') return MESSAGES.TOO_MANY_CODES ?? RATE_LIMITED;
  if (error.status === 429) return RATE_LIMITED;
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code] ?? FALLBACK;
  return error.message && error.message.length < 200 ? error.message : FALLBACK;
}

/** The message for an OAuth `?error=` code, or null when there is none. */
export function oauthErrorMessage(code: string | undefined): string | null {
  if (!code) return null;
  return MESSAGES[code] ?? 'Sign-in didn’t complete. Try again.';
}
