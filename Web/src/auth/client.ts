import { createAuthClient } from 'better-auth/client';
import { adminClient, twoFactorClient } from 'better-auth/client/plugins';
import { pageFetch } from '../api/client';

/**
 * Small inline equivalent of `oauthProviderClient()`: when the page URL carries a signed OAuth
 * authorize query (`sig` + `ba_param`), include it as `oauth_query` in POST bodies so Better Auth
 * resumes the OAuth flow right after sign-in or 2FA.
 */
function buildSignedOAuthQuery(search: string): string | null {
  const params = new URLSearchParams(search);
  if (!params.has('sig')) return null;
  const names = params.getAll('ba_param');
  if (names.length === 0) return null;
  const allowed = new Set(names);
  const out = new URLSearchParams();
  for (const [k, v] of params.entries()) {
    if (k === 'sig' || k === 'ba_param' || allowed.has(k)) out.append(k, v);
  }
  return out.toString();
}

const oauthQueryPlugin = {
  id: 'oauth-query-forward',
  fetchPlugins: [
    {
      id: 'oauth-query-forward',
      name: 'oauth-query-forward',
      description: 'Adds signed OAuth query parameters to auth POST bodies',
      hooks: {
        onRequest(ctx: { method?: string; body?: unknown; headers: Headers }): Promise<void> {
          if (typeof window === 'undefined') return Promise.resolve();
          if (ctx.method === 'GET' || ctx.method === 'DELETE') return Promise.resolve();
          const oauthQuery = buildSignedOAuthQuery(window.location.search);
          if (!oauthQuery) return Promise.resolve();
          const mediaType = ctx.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
          if (mediaType && mediaType !== 'application/json') return Promise.resolve();
          try {
            const raw = typeof ctx.body === 'string' ? ctx.body : '{}';
            const parsed: unknown = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return Promise.resolve();
            const obj = parsed as Record<string, unknown>;
            if (obj.oauth_query) return Promise.resolve();
            if (!mediaType) ctx.headers.set('content-type', 'application/json');
            ctx.body = JSON.stringify({ ...obj, oauth_query: oauthQuery });
          } catch {
            // Non-JSON body; leave untouched.
          }
          return Promise.resolve();
        },
      },
    },
  ],
};

/**
 * Better Auth's browser client for /api/auth/* (same origin: Vite proxies /api in development,
 * the API serves this app in production). Session cookies are httpOnly; this code never sees them.
 * The current user comes from `GET /api/me` (see ./session.ts), not from this client's store.
 */
export const authClient = createAuthClient({
  basePath: '/api/auth',
  plugins: [adminClient(), twoFactorClient(), oauthQueryPlugin],
  fetchOptions: {
    // Names the page's user, as on every request: the account changed is never whoever's signed in here since.
    customFetchImpl: pageFetch,
  },
});

export type AuthClient = typeof authClient;
