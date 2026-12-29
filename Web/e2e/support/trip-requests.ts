import type { APIRequestContext, APIResponse, Page } from '@playwright/test';
import { TRIP_USER_HEADER } from '@ga-hunts/api/trip-user';

type Options = NonNullable<Parameters<APIRequestContext['post']>[1]>;
type Send = (path: string, options?: Options) => Promise<APIResponse>;

/** Who each page's browser was signed in as when it first asked. */
const users = new WeakMap<Page, Promise<string>>();

async function whoIsIn(page: Page): Promise<string> {
  const { user } = (await (await page.request.get('/api/me')).json()) as { user: { id: string } | null };
  if (!user) throw new Error('nobody is signed in on this page');
  return user.id;
}

/**
 * A spec's own requests that change a trip, naming the page's user as the app does: the site refuses one
 * without a name. Only here, never in `extraHTTPHeaders`: that would name the user on the page's own
 * requests too, and hide one that forgot.
 */
export function tripRequest(page: Page): Record<'post' | 'put' | 'patch' | 'delete', Send> {
  const send =
    (method: 'post' | 'put' | 'patch' | 'delete'): Send =>
    async (path, options = {}) => {
      const user = users.get(page) ?? whoIsIn(page);
      users.set(page, user);
      return page.request[method](path, {
        ...options,
        headers: { ...options.headers, [TRIP_USER_HEADER]: await user },
      });
    };
  return { post: send('post'), put: send('put'), patch: send('patch'), delete: send('delete') };
}
