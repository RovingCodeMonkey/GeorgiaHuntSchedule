import { notifications } from '@mantine/notifications';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { authClient } from '../../auth/client';
import { authErrorMessage, type AuthErrorLike } from '../../auth/messages';

export const passkeysQueryKey = ['account', 'passkeys'] as const;
export const accountsQueryKey = ['account', 'accounts'] as const;
export const sessionsQueryKey = ['account', 'sessions'] as const;

/** A Better Auth client result: data or an error, never both. */
export type AuthResult<T> = { data: T; error: null } | { data: null; error: AuthErrorLike };

/** For TanStack Query: the data, or throw the error's plain-language message. */
export async function authData<T>(result: Promise<AuthResult<T>>): Promise<T> {
  const outcome = await result;
  if (outcome.error) throw new Error(authErrorMessage(outcome.error));
  return outcome.data;
}

/** Runs an account action; shows a toast on success and returns the error message on failure. */
export async function runAction(
  action: () => Promise<{ error: AuthErrorLike | null }>,
  success?: string,
): Promise<string | null> {
  const { error } = await action();
  if (error) return authErrorMessage(error);
  if (success) notifications.show({ message: success, color: 'green' });
  return null;
}

/** One sign-in method on the account ("credential" is the password). */
export interface LinkedAccount {
  readonly id: string;
  readonly accountId: string;
  readonly providerId: string;
}

/** Sign-in methods on this account. */
export function useLinkedAccounts(): UseQueryResult<LinkedAccount[]> {
  return useQuery({ queryKey: accountsQueryKey, queryFn: () => authData(authClient.listAccounts()) });
}

/** "Chrome on Windows" from a user agent string. */
export function describeAgent(ua: string | null | undefined): string {
  if (!ua) return 'Unknown device';
  const has = (s: string): boolean => ua.includes(s);
  const browser = has('Edg/')
    ? 'Edge'
    : has('Firefox/')
      ? 'Firefox'
      : has('Chrome/')
        ? 'Chrome'
        : has('Safari/')
          ? 'Safari'
          : 'Browser';
  const os =
    has('iPhone') || has('iPad')
      ? 'iPhone/iPad'
      : has('Android')
        ? 'Android'
        : has('Windows')
          ? 'Windows'
          : has('Mac OS X')
            ? 'Mac'
            : has('Linux')
              ? 'Linux'
              : 'unknown system';
  return `${browser} on ${os}`;
}

/** "iPhone", "Windows"… from the browser, so the passkey list is recognisable. */
export function defaultPasskeyName(ua: string = navigator.userAgent): string {
  if (ua.includes('iPhone') || ua.includes('iPad')) return 'iPhone or iPad';
  if (ua.includes('Android')) return 'Android phone';
  if (ua.includes('Mac OS X')) return 'Mac';
  if (ua.includes('Windows')) return 'Windows PC';
  return 'This device';
}
