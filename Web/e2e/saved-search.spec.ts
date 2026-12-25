import { expect, test, type Page } from '@playwright/test';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite, signIn } from './support/accounts';

/**
 * "Remember my last search" against the sign-in e2e server: a signed-in user's last search comes back
 * on the bare address on another device, a link with filters still opens as written, and Forget on
 * the account page clears it.
 */
test.use({ baseURL: ADMIN_E2E_URL });

const address = (project: string): string => `10.0.3.${project === 'phone' ? '1' : '2'}`;

test.beforeEach(async ({ context }, testInfo) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': address(testInfo.project.name) });
});

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;
const BEAR = /animal=%5B%22Bear%22%5D/;
/** The results count ("4,311 hunts in 2026–2027", or "152 areas · 4,311 hunts in 2026–2027"), or none. */
const COUNT = /^([\d,]+ areas? · )?[\d,]+ hunts? in 2026–2027$/;
const COUNT_OR_NONE = /^([\d,]+ areas? · )?[\d,]+ hunts? in 2026–2027$|^No hunts/;

test('the last search follows the user to another device; links win; Forget clears it', async ({
  page,
  browser,
}, testInfo) => {
  const project = testInfo.project.name;
  const email = `saved-${project}-${String(testInfo.repeatEachIndex)}-${String(testInfo.retry)}@example.org`;
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);

  // Pick Bear, any time: saved a moment later.
  await page.goto('/hunt/georgia?view=list&when=any');
  await expect(page.getByText(COUNT)).toBeVisible();
  if (isPhone(page)) await page.getByRole('button', { name: 'Filters' }).click();
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/me/searches/search') && r.ok());
  await page.getByRole('combobox', { name: 'Animal' }).click();
  await page.getByRole('option', { name: 'Bear', exact: true }).first().click();
  await page.keyboard.press('Escape');
  await saved;

  // Another device, signed in as the same user: the bare address opens on that search.
  const other = await browser.newContext({
    baseURL: ADMIN_E2E_URL,
    viewport: page.viewportSize(),
    extraHTTPHeaders: { 'x-forwarded-for': address(project) },
  });
  const phone = await other.newPage();
  await phone.goto('/login');
  await signIn(phone, email);
  await expect(phone).not.toHaveURL(/\/login/);
  await phone.goto('/hunt/georgia');
  await expect(phone).toHaveURL(BEAR);
  await expect(phone).toHaveURL(/when=%22any%22|when=any/);

  // A link with its own filters opens as written.
  await phone.goto(`/hunt/georgia?animal=${encodeURIComponent(JSON.stringify(['Turkey']))}`);
  await expect(phone.getByText(COUNT_OR_NONE).first()).toBeVisible();
  await expect(phone).not.toHaveURL(BEAR);

  // Forget it on the account page: the bare address opens the default search again.
  await phone.goto('/account');
  await phone.getByRole('button', { name: 'Forget my saved search' }).click();
  await expect(phone.getByText('Saved search forgotten.')).toBeVisible();
  await phone.goto('/hunt/georgia');
  await expect(phone.getByText(COUNT_OR_NONE).first()).toBeVisible();
  await expect(phone).not.toHaveURL(BEAR);
  await other.close();
});
