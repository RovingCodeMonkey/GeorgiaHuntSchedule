import type { FetchStatus } from '@tanstack/react-query';

/** True when a query was paused offline before it could populate non-placeholder data. */
export function isPausedWithoutData(query: {
  readonly fetchStatus: FetchStatus;
  readonly data: unknown;
  readonly isPlaceholderData?: boolean;
}): boolean {
  return query.fetchStatus === 'paused' && (query.data === undefined || query.isPlaceholderData === true);
}
