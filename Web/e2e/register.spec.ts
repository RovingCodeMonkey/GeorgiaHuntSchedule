import { expect, test, type Page } from '@playwright/test';
import { ADMIN_E2E_URL } from './support/admin-env';
import { fillRegistration } from './support/accounts';
import { emailedLink } from './support/outbox';

/**
 * Open registration in a real browser: from the header's Sign in button to an account that marks a hunt. The staff
 * server runs with SIGNUP_MODE=open, and writes its emails to a folder (support/outbox.ts).
 */
test.use({ baseURL: ADMIN_E2E_URL });

// Its own client address per project: five sign-ups an hour is all one address gets.
test.beforeEach(async ({ context }, testInfo) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': testInfo.project.name === 'phone' ? '10.0.9.1' : '10.0.9.2' });
});

/** The header's button: an icon on phones, a word from `sm` up, and never both. */
const signInButton = (page: Page) => page.getByRole('banner').getByRole('link', { name: 'Sign in' });

/** The hunt search, settled: a picture for docs/design/screenshots/ shows no loader. */
async function openSearch(page: Page): Promise<void> {
  await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Turkey%22%5D');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
}

test('anyone creates an account from the header, confirms the email and marks a hunt', async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  const email = `register-${project}@example.org`;
  await openSearch(page);
  const before = new URL(page.url());
  await expect(signInButton(page)).toHaveCount(1);
  await page.screenshot({ path: `test-results/header-signed-out-${project}.png` });

  await signInButton(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  // The way back to the search it was pressed on.
  const back = new URL(new URL(page.url()).searchParams.get('redirect') ?? '', ADMIN_E2E_URL);
  expect(back.pathname + back.search).toBe(before.pathname + before.search);

  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Create an account' })).toBeVisible();
  await page.screenshot({ path: `test-results/register-${project}.png` });
  await fillRegistration(page, 'Hal Hunter', email);
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await emailedLink(email);

  // The second message works as the first does.
  await page.getByRole('button', { name: 'Send it again' }).click();
  await expect(page.getByText(`We’ve sent it to ${email} again.`)).toBeVisible();
  const link = await emailedLink(email, 2);

  await page.goto(link);
  await expect(page.getByText('Email confirmed.')).toBeVisible();
  await expect(page).toHaveURL(/\/hunt\/georgia$/);
  await expect(page.getByRole('button', { name: /^Account menu/ })).toBeVisible();
  await expect(signInButton(page)).toHaveCount(0);

  await openSearch(page);
  await page
    .getByRole('button', { name: /^Interested: /, pressed: false })
    .first()
    .click();
  await expect
    .poll(async () => {
      const answer = await page.request.get('/api/me/marks', { headers: { 'Cache-Control': 'no-cache' } });
      return ((await answer.json()) as { marks: { status: string }[] }).marks.map((m) => m.status);
    })
    .toEqual(['interested']);
});

test('a link that no longer works leads to the sign-in page, which says so', async ({ page }) => {
  await page.goto('/api/auth/verify-email?token=not-a-token&callbackURL=%2Fhunt%2Fgeorgia%3Fnotice%3Dverified');
  await expect(page).toHaveURL(/\/login\?/);
  await expect(page.getByRole('alert')).toContainText(/link/i);
  await expect(page.getByText(/confirmed/)).toHaveCount(0);
});
