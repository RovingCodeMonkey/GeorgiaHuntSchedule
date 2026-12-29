import type { QueryClient } from '@tanstack/react-query';
import { patchMe } from '../auth/session';

/** Puts into the user every page has whether their notifications are on in this browser now. */
export function setPushOn(queryClient: QueryClient, userId: string, on: boolean): void {
  patchMe(queryClient, userId, ({ push }) => (push ? { push: { ...push, on } } : {}));
}
