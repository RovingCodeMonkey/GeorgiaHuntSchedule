import { ApiError } from '../api/client';

/**
 * What to tell staff when an admin request fails. The staff API's own messages for conflicts and
 * validation are written for people, so they are shown; auth failures get fixed wording.
 */
export function adminErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Try again.';
  switch (error.code) {
    case 'SESSION_EXPIRED':
    case 'UNAUTHORIZED':
      return 'Your admin sign-in has expired. Sign in again to continue.';
    case 'MFA_REQUIRED':
      return 'Add a passkey or an authenticator app to your account first.';
    case 'FORBIDDEN':
      return 'You don’t have permission to do this.';
    case 'RATE_LIMITED':
      return 'Too many changes in a short time. Wait a minute and try again.';
    case 'CONFLICT':
    case 'VALIDATION_FAILED':
    case 'NOT_FOUND':
    case 'NETWORK':
      return error.message;
    default:
      return error.requestId
        ? `Something went wrong (reference ${error.requestId}). Try again.`
        : 'Something went wrong. Try again.';
  }
}

/** True when the failure was a stale version: the editor should reload before trying again. */
export function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'CONFLICT';
}
