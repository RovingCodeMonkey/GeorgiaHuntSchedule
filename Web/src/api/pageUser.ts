/**
 * Whose page this is, for the API client: it names them on every request (`client.ts`). The browser sends whoever's sign-in
 * it has by then, which on a page left open can be someone else's, and the site refuses that.
 */
import type { MeResponse } from '@ga-hunts/api/rpc';
import type { QueryClient } from '@tanstack/react-query';

export const ME_KEY = ['me'] as const;

/**
 * Whose copies on the phone the pages opened from, while the site hasn't said who is signed in (`trips/copies.ts`). A name
 * to go by, never a session. Under the trips' key, so whatever drops trips drops it too.
 */
export const PHONE_USER_KEY = ['trip', 'phone'] as const;

let queries: QueryClient | null = null;

/** Tells where the page keeps what it knows. */
export function servePage(queryClient: QueryClient): void {
  queries = queryClient;
}

/** The user the page shows: who the site said is signed in, else whose copies on the phone it opened from. */
export function pageUserId(): string | null {
  const me = queries?.getQueryData<MeResponse>(ME_KEY);
  if (me) return me.user?.id ?? null;
  return queries?.getQueryData<{ readonly id: string }>(PHONE_USER_KEY)?.id ?? null;
}

/**
 * Call it before a request, and what it returns once the answer is in: whether the page is still the same user's. An answer
 * that comes after someone else signed in is the last user's: nothing of it, and nothing put back, may go on the page.
 */
export function samePageUser(): () => boolean {
  const user = pageUserId();
  return () => pageUserId() === user;
}

/** Asks the site who is signed in here now. Someone else: what is the old user's leaves the page (`useMarksOwner`). */
export function askWhoIsIn(): void {
  void queries?.invalidateQueries({ queryKey: ME_KEY });
}
