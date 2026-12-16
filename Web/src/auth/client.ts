import { createAuthClient } from 'better-auth/client';
import { adminClient, twoFactorClient } from 'better-auth/client/plugins';

/**
 * Better Auth's browser client for /api/auth/* (same origin: Vite proxies /api in development,
 * the API serves this app in production). Session cookies are httpOnly; this code never sees them.
 * The current user comes from `GET /api/me` (see ./session.ts), not from this client's store.
 */
export const authClient = createAuthClient({
  basePath: '/api/auth',
  plugins: [adminClient(), twoFactorClient()],
  fetchOptions: {
    customFetchImpl: (input, init) => globalThis.fetch(input, init),
  },
});

export type AuthClient = typeof authClient;
