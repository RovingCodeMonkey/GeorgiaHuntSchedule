import { SEARCH_PATH } from '../app/addresses';

/** Where the link that confirms an email leads: signed in, on the hunt search (`useEmailConfirmed`). */
export const CONFIRMED_PATH = `${SEARCH_PATH}?notice=verified`;

/**
 * Where to go after signing in. Only paths on this site are accepted ("/admin?x=1"); anything
 * else (another site, "//host", "javascript:") falls back to the hunt search, so a crafted
 * `?redirect=` link can't send someone elsewhere.
 */
export function safeRedirect(target: unknown, fallback = SEARCH_PATH): string {
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//') || target.includes('\\')) {
    return fallback;
  }
  try {
    const url = new URL(target, 'https://same-origin.invalid');
    // Looked at once more when tidied up: "/.//host" has become "//host".
    if (url.origin !== 'https://same-origin.invalid' || url.pathname.startsWith('//')) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
