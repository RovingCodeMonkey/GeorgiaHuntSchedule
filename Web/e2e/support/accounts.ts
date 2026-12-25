import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { join } from 'node:path';
import { expect, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { ADMIN_E2E_ENV, ADMIN_E2E_URL, API_DIR } from './admin-env';

export const PASSWORD = 'correct horse battery staple e2e';

/** Invites through the API's command line (as the first admin is invited) and returns the link. */
export function invite(email: string, role: 'admin' | 'user'): string {
  const [link] = inviteAll([email], role);
  if (!link) throw new Error(`no invitation link for ${email}`);
  return link;
}

/**
 * Invites several people in one command run (each run starts a process and opens the database,
 * about 5 s on a loaded machine), named by their email's part before the `@`. Links in order.
 */
export function inviteAll(emails: readonly string[], role: 'admin' | 'user'): string[] {
  const out = execFileSync(
    process.execPath,
    [
      '--import',
      'tsx',
      join('src', 'cli', 'invite.ts'),
      ...emails.flatMap((email) => ['--email', email]),
      '--role',
      role,
    ],
    { cwd: API_DIR, env: { ...process.env, ...ADMIN_E2E_ENV }, encoding: 'utf8' },
  );
  const links = [...out.matchAll(/https?:\/\/\S+\/accept-invite\?token=\S+/g)].map((m) => m[0]);
  if (links.length !== emails.length) throw new Error(`expected ${String(emails.length)} invitation links in:\n${out}`);
  return links;
}

/** Opens the invitation, chooses a password, and signs in (landing on the account page). */
export async function acceptInviteAndSignIn(page: Page, link: string, email: string): Promise<void> {
  await page.goto(link);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD);
  await page.getByRole('textbox', { name: 'Confirm password' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create my account' }).click();
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, email);
}

/** Fills in and sends the "Create an account" form. */
export async function fillRegistration(page: Page, name: string, email: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD);
  await page.getByRole('textbox', { name: 'Confirm password' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
}

/** The email and password step of the sign-in page. */
export async function signIn(page: Page, email: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** Invites an admin, sets up their authenticator app, and signs in again with a code, landing on `redirect`. */
export async function staffSignIn(page: Page, context: BrowserContext, email: string, redirect: string): Promise<void> {
  await acceptInviteAndSignIn(page, invite(email, 'admin'), email);

  // The admin area stays closed until MFA is set up.
  await expect(page).toHaveURL(/\/account/);
  await expect(page.getByText('One more step')).toBeVisible();
  const authenticator = page.getByRole('region', { name: 'Authenticator app' });
  // The path a person takes: press the button first, read why nothing happened, then type the password.
  const box = authenticator.getByLabel('Your password (to turn the app on)');
  await authenticator.getByRole('button', { name: 'Set up an authenticator app' }).click();
  await expect(authenticator.getByText('Enter your password first')).toBeVisible();
  await expect(box).toBeFocused();
  await box.fill(PASSWORD);
  await authenticator.getByRole('button', { name: 'Set up an authenticator app' }).click();
  const secret = (
    await page
      .getByText(/Can’t scan\? Enter this key instead/)
      .locator('code')
      .innerText()
  ).trim();
  await page.getByLabel('2. Enter the 6-digit code it shows').fill(totp(secret));
  await page.getByRole('button', { name: 'Turn on' }).click();
  await page.getByRole('button', { name: 'I’ve saved them' }).click();

  // Signing in again now asks for the code.
  await context.clearCookies();
  expect((await page.request.get('/api/admin/overview')).status()).toBe(401);
  await page.goto(`/login?redirect=${encodeURIComponent(redirect)}`);
  await signIn(page, email);
  await page.getByRole('textbox', { name: 'Code', exact: true }).fill(totp(secret));
  await page.getByRole('button', { name: 'Verify' }).click();
}

/** RFC 6238 code (SHA-1, 6 digits, 30 s) from a base32 secret, as an authenticator app computes it. */
export function totp(base32Secret: string, at = Date.now()): string {
  const secret = base32Decode(base32Secret);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0xf;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

function base32Decode(text: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of text.replace(/=+$/, '').toUpperCase()) {
    const v = alphabet.indexOf(ch);
    if (v < 0) throw new Error(`bad base32 "${ch}"`);
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** A request outside the page takes a connection of its own: the server may just have closed the last one. */
const FRESH = { headers: { connection: 'close' } } as const;

const userId = async (page: Page): Promise<string> => {
  const me = (await (await page.request.get('/api/me')).json()) as { user: { id: string } };
  return me.user.id;
};

/** Two friends signed in, each in a browser of their own; Kayla's address starts with `network`. */
export async function twoFriends(
  page: Page,
  browser: Browser,
  testInfo: TestInfo,
  network = '10.0.6',
): Promise<{
  readonly stamp: string;
  readonly kayla: Page;
  readonly kaylaId: string;
  readonly samId: string;
  readonly close: () => Promise<void>;
}> {
  const project = testInfo.project.name;
  const stamp = `${project}-${String(Date.now())}`;
  const [samEmail, kaylaEmail] = [`sam-${stamp}@example.org`, `kayla-${stamp}@example.org`] as const;
  const [samLink, kaylaLink] = inviteAll([samEmail, kaylaEmail], 'user');
  if (!samLink || !kaylaLink) throw new Error('no invitations');
  const kaylaContext = await browser.newContext({
    ...testInfo.project.use,
    baseURL: ADMIN_E2E_URL,
    extraHTTPHeaders: { 'x-forwarded-for': `${network}.${project === 'phone' ? '1' : '2'}` },
  });
  const kayla = await kaylaContext.newPage();
  await acceptInviteAndSignIn(page, samLink, samEmail);
  await expect(page).toHaveURL(/\/account/);
  await acceptInviteAndSignIn(kayla, kaylaLink, kaylaEmail);
  await expect(kayla).toHaveURL(/\/account/);
  const [samId, kaylaId] = [await userId(page), await userId(kayla)];
  const asked = await page.request.post('/api/me/friends/requests', { ...FRESH, data: { user_id: kaylaId } });
  expect(asked.ok(), String(asked.status())).toBe(true);
  // A POST without a body needs the page's origin, as a browser sends it (the CSRF check).
  const accepted = await kayla.request.post(`/api/me/friends/requests/${samId}/accept`, {
    headers: { ...FRESH.headers, origin: new URL(ADMIN_E2E_URL).origin },
  });
  expect(accepted.ok(), String(accepted.status())).toBe(true);
  return { stamp, kayla, kaylaId, samId, close: () => kaylaContext.close() };
}
