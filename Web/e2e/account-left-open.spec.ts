import { expect, request as playwrightRequest, test } from '@playwright/test';
import { ADMIN_E2E_URL } from './support/admin-env';
import { PASSWORD, twoFriends } from './support/accounts';
import { holdReads } from './support/held-reads';

/**
 * Sam's account page stays open and Kayla signs in on the same browser. What is tapped there would land on Kayla's account, as
 * the cookie is hers: the server refuses it, and the page becomes hers. Trips have their own in `trips.spec.ts`.
 */
test.use({ baseURL: ADMIN_E2E_URL });

const SAID = 'Someone else is signed in here now. Sign in again to go on.';
const FRESH = { connection: 'close' } as const;

test('an account page left open makes no key for, and signs out nowhere, whoever signed in since', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const context = page.context();
  const last = testInfo.project.name === 'phone' ? '1' : '2';
  // Addresses of its own, as the sign-in limit counts the specs before it.
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.14.${last}` });
  const { stamp, kayla, kaylaId, close } = await twoFriends(page, browser, testInfo, '10.0.15');
  const origin = new URL(ADMIN_E2E_URL).origin;

  // Each of them is signed in on a second device too, and Kayla's phone has its key.
  const secondDevice = async (email: string) => {
    const device = await playwrightRequest.newContext({
      baseURL: ADMIN_E2E_URL,
      extraHTTPHeaders: { ...FRESH, origin, 'x-forwarded-for': `10.0.16.${last}` },
    });
    const signedIn = await device.post('/api/auth/sign-in/email', { data: { email, password: PASSWORD } });
    expect(signedIn.ok(), String(signedIn.status())).toBe(true);
    return device;
  };
  const samsTablet = await secondDevice(`sam-${stamp}@example.org`);
  const kaylasTablet = await secondDevice(`kayla-${stamp}@example.org`);
  const made = await kayla.request.post('/api/me/home-shortcut', { headers: { ...FRESH, origin } });
  expect(made.ok(), String(made.status())).toBe(true);
  const { token } = (await made.json()) as { token: string };

  const sams = await context.cookies();
  const kaylas = await kayla.context().cookies();
  const whoIsIn = async (request: typeof samsTablet): Promise<string | undefined> =>
    ((await (await request.get('/api/me')).json()) as { user: { id: string } | null }).user?.id;

  // "Set it up" would have replaced the key of Kayla's phone, and shown the new one on Sam's page.
  await page.goto('/account');
  const home = page.getByRole('region', { name: 'Home safe from your phone' });
  await expect(home.getByRole('button', { name: 'Set it up' })).toBeVisible();
  const letGo = await holdReads(page);
  await context.addCookies(kaylas);
  const noKey = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/api/me/home-shortcut'),
  );
  await home.getByRole('button', { name: 'Set it up' }).click();
  expect((await noKey).status()).toBe(401);
  await expect(home.getByText(SAID)).toBeVisible();
  await expect(home.getByText(/^Bearer gahome_/)).toBeHidden();
  letGo();
  // The page is Kayla's now, and says so.
  await expect(home.getByRole('button', { name: 'Make a new key' })).toBeVisible();
  await expect(home.getByText(SAID)).toBeHidden();
  const phone = await playwrightRequest.newContext();
  const called = await phone.post(`${ADMIN_E2E_URL}/api/trips/home-shortcut`, {
    headers: { ...FRESH, authorization: `Bearer ${token}` },
  });
  expect(called.status()).toBe(200);

  // The same again with "Sign out everywhere else": Kayla's other device stays signed in.
  await context.addCookies(sams);
  await page.goto('/account');
  const devices = page.getByRole('region', { name: 'Where you’re signed in' });
  await expect(devices.getByRole('button', { name: 'Sign out everywhere else' })).toBeVisible();
  const letGoAgain = await holdReads(page);
  await context.addCookies(kaylas);
  const notHers = page.waitForResponse('**/api/auth/revoke-other-sessions');
  await devices.getByRole('button', { name: 'Sign out everywhere else' }).click();
  expect((await notHers).status()).toBe(401);
  await expect(devices.getByText(SAID)).toBeVisible();
  letGoAgain();
  await expect(home.getByRole('button', { name: 'Make a new key' })).toBeVisible();
  expect(await whoIsIn(kaylasTablet)).toBe(kaylaId);
  expect(await whoIsIn(kayla.request)).toBe(kaylaId);

  await Promise.all([samsTablet.dispose(), kaylasTablet.dispose(), phone.dispose()]);
  await close();
});
