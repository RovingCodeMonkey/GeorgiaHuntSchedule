import { expect, test, type Browser, type Page } from '@playwright/test';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite } from './support/accounts';

/**
 * Friends against the sign-in e2e server (its own fresh database, so these tests may write).
 * Two hunters, each in their own browser context: one finds the other by email and asks to be
 * friends; the other sees the request on their avatar and accepts it.
 */
test.use({ baseURL: ADMIN_E2E_URL });

/** Each person gets their own client address, so Better Auth's per-address sign-in limit isn't shared. */
function address(project: string, person: number): string {
  return `10.0.2.${String((project === 'phone' ? 10 : 20) + person)}`;
}

test.beforeEach(async ({ context }, testInfo) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': address(testInfo.project.name, 0) });
});

/** A second signed-in hunter in a browser context of their own. */
async function secondHunter(browser: Browser, project: string, email: string): Promise<Page> {
  const context = await browser.newContext({
    baseURL: ADMIN_E2E_URL,
    extraHTTPHeaders: { 'x-forwarded-for': address(project, 1) },
  });
  const page = await context.newPage();
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);
  return page;
}

test('a hunter finds another by email, sends a friend request, and it is accepted', async ({
  page,
  browser,
}, testInfo) => {
  const project = testInfo.project.name;
  const annEmail = `friends-ann-${project}@example.org`;
  const bobEmail = `friends-bob-${project}@example.org`;
  await acceptInviteAndSignIn(page, invite(annEmail, 'user'), annEmail);
  await expect(page).toHaveURL(/\/account/);
  const bob = await secondHunter(browser, project, bobEmail);

  // Ann finds Bob by his exact email and asks.
  await page.goto('/friends');
  await page.getByRole('textbox', { name: 'Email, phone or name' }).fill(bobEmail);
  await page.getByRole('button', { name: 'Search' }).click();
  const found = page.getByRole('list', { name: 'People found' });
  await expect(found.getByText(`friends-bob-${project}`)).toBeVisible();
  await found.getByRole('button', { name: 'Add friend' }).click();
  await expect(found.getByText('Request sent')).toBeVisible();

  // Bob sees the request on his avatar and accepts it on the Friends page.
  await bob.goto('/');
  await bob.getByRole('button', { name: 'Account menu (1 friend request)' }).click();
  await bob.getByRole('menuitem', { name: /Friends/ }).click();
  const requests = bob.getByRole('region', { name: 'Friend requests' });
  await expect(requests.getByText(`friends-ann-${project}`)).toBeVisible();
  await requests.getByRole('button', { name: 'Accept' }).click();
  await expect(bob.getByRole('region', { name: 'Your friends' }).getByText(`friends-ann-${project}`)).toBeVisible();

  await page.reload();
  await expect(page.getByRole('region', { name: 'Your friends' }).getByText(`friends-bob-${project}`)).toBeVisible();
  await page.screenshot({ path: `test-results/friends-${project}.png`, fullPage: true });
  await bob.context().close();
});
