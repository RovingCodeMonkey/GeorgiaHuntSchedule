import type { QueryClient } from '@tanstack/react-query';
import { meQuery } from '../auth/session';

/** Puts into the user every page has whether notifications are on in this browser now. */
export function setPushOn(queryClient: QueryClient, on: boolean): void {
  queryClient.setQueryData(meQuery.queryKey, (me) =>
    me?.user?.push ? { ...me, user: { ...me.user, push: { ...me.user.push, on } } } : me,
  );
}
