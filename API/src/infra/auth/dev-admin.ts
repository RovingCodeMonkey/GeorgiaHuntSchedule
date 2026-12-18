/**
 * A working admin account for a local site (`npm run user:dev-admin`): email, printed password and
 * an authenticator app already turned on, made through Better Auth's own endpoints so the rows are
 * exactly what the real flow makes. Refused on a production site. There is deliberately no
 * "skip MFA" setting: `user:totp` prints the current code instead.
 */
import { generateRandomString } from 'better-auth/crypto';
import { ValidationError } from '../../domain/errors.js';
import { OWNER_ROLE } from '../../domain/permissions.js';
import type { AuditActor } from '../../domain/stores.js';
import { keyFromTotpUri, totp } from '../../lib/totp.js';
import type { AuthService } from './index.js';

export const DEV_ADMIN_EMAIL = 'admin@localhost.test';

export interface DevAdmin {
  readonly email: string;
  readonly password: string;
  /** `otpauth://` link, to add the account to a phone app if wanted. */
  readonly totpURI: string;
  readonly key: Uint8Array;
  /** False when the account already existed and its password and app were reset. */
  readonly created: boolean;
}

/**
 * Throws unless this is a local site: never on `NODE_ENV=production` or an `https` APP_URL, so these
 * commands can't make a working admin (or print a code) on a real site.
 */
export function assertLocalSite(site: { nodeEnv: string; appUrl: string }): void {
  if (site.nodeEnv === 'production' || new URL(site.appUrl).protocol === 'https:') {
    throw new ValidationError(
      'Refused: this looks like a production site (NODE_ENV=production or an https APP_URL). ' +
        'Use npm run user:invite there.',
    );
  }
}

/** Creates the account, or resets its password and authenticator app when it exists. */
export async function makeDevAdmin(
  auth: AuthService,
  site: { nodeEnv: string; appUrl: string; clientIpHeader?: string },
  opts: { email?: string; actor: AuditActor },
): Promise<DevAdmin> {
  assertLocalSite(site);
  const email = (opts.email ?? DEV_ADMIN_EMAIL).trim().toLowerCase();
  const password = generateRandomString(24, 'a-z', 'A-Z', '0-9');

  const existing = await auth.resetMfa(email, { actor: opts.actor });
  if (existing) {
    await auth.setPassword(existing, password);
  } else {
    await auth.api.createUser({
      body: { email, password, name: 'Local admin', role: OWNER_ROLE, data: { emailVerified: true } },
    });
  }

  const call = async (path: string, body: unknown, cookie?: string): Promise<Response> => {
    const headers: Record<string, string> = { Origin: site.appUrl, 'Content-Type': 'application/json' };
    if (cookie) headers.Cookie = cookie;
    // These requests come from this machine: say so, so Better Auth's rate limits have an address.
    if (site.clientIpHeader) headers[site.clientIpHeader] = '127.0.0.1';
    const res = await auth.handler(
      new Request(`${site.appUrl}/api/auth${path}`, { method: 'POST', headers, body: JSON.stringify(body) }),
    );
    if (!res.ok) throw new Error(`${path} failed: ${String(res.status)} ${await res.text()}`);
    return res;
  };

  const cookie = cookiesOf(await call('/sign-in/email', { email, password }));
  const session = await auth.getSession(new Headers({ Cookie: cookie }));
  if (session?.user.role !== OWNER_ROLE) {
    throw new ValidationError(`${email} exists with role "${String(session?.user.role)}"; pick another --email`);
  }
  const { totpURI } = (await (await call('/two-factor/enable', { password }, cookie)).json()) as { totpURI: string };
  const key = keyFromTotpUri(totpURI);
  await call('/two-factor/verify-totp', { code: totp(key) }, cookie);
  return { email, password, totpURI, key, created: !existing };
}

const cookiesOf = (res: Response): string =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
