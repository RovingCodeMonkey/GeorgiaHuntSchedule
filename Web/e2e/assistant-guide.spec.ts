import { expect, test } from '@playwright/test';
import { acceptInviteAndSignIn, invite } from './support/accounts';
import { ADMIN_E2E_URL } from './support/admin-env';
import { PUBLIC_E2E_SITE } from './support/public-env';

test('opens the AI assistant guide from the menu, builds and copies a prompt', async ({ page, context }, testInfo) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/hunt/georgia?view=list&when=any');
  await page.getByRole('button', { name: 'Share and settings' }).click();
  await page.getByRole('menuitem', { name: 'Plan with an AI assistant' }).click();

  await expect(page).toHaveURL(/\/ai-assistant$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Plan your season with an AI assistant' })).toBeVisible();

  const installLink = page.getByRole('link', { name: 'Add to Claude' });
  const parsed = new URL((await installLink.getAttribute('href')) ?? '');
  expect(parsed.searchParams.get('connectorUrl')).toBe(`${PUBLIC_E2E_SITE}/mcp`);

  await page.screenshot({ path: `test-results/assistant-guide-${testInfo.project.name}.png`, fullPage: true });

  // Turkey hides deer-only priorities.
  await page.getByText('Turkey', { exact: true }).click();
  await expect(page.getByRole('button', { name: /Peak rut$/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Success rate$/ })).toHaveCount(0);

  // Switch back to Deer, set a driving distance and town; URL stays unchanged.
  await page.getByText('Deer', { exact: true }).click();
  await page.getByText('60 miles', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Town you leave from' }).fill('Athens');
  expect(page.url()).not.toContain('Athens');

  await page.getByRole('button', { name: 'Copy prompt' }).click();
  await expect(page.getByRole('button', { name: 'Copied. Paste it in your chat' })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('Stay within 60 miles of Athens.');

  await page.getByRole('button', { name: /^Copy: For each area/ }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('sign-in, antler and weapon rules');
});

test.describe('signed in with free dates', () => {
  test.use({ baseURL: ADMIN_E2E_URL });

  test('links from My free dates and pre-fills unbooked free days without touching the URL', async ({
    page,
    context,
  }, testInfo) => {
    const project = testInfo.project.name;
    await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.9.${project === 'phone' ? '1' : '2'}` });
    const email = `guide-${project}-${String(Date.now())}@example.org`;
    await acceptInviteAndSignIn(page, invite(email, 'user'), email);
    await expect(page).toHaveURL(/\/account/);

    // Pick a future range inside the 2026–27 hunt year that won't expire in the near term.
    const freeRes = await page.request.patch('/api/me/free-days', {
      data: { add: [{ from: '2027-04-10', to: '2027-04-15' }] },
    });
    expect(freeRes.status()).toBe(200);

    // Book two days inside the range via a dated hunt mark if available.
    const searchRes = await page.request.post('/api/hunts/search', {
      data: { scope: 'public', season: [2026], start_date: '2027-04-10', end_date: '2027-04-15', limit: 10 },
    });
    const { hunts } = (await searchRes.json()) as {
      hunts: { id: number; start_date: string | null; end_date: string | null }[];
    };
    const dated = hunts.find((h) => h.start_date !== null && h.end_date !== null);
    if (dated?.start_date && dated.end_date) {
      const bookFrom = dated.start_date > '2027-04-12' ? dated.start_date : '2027-04-12';
      const bookTo = dated.end_date < '2027-04-13' ? dated.end_date : '2027-04-13';
      if (bookFrom <= bookTo && bookFrom >= '2027-04-10' && bookTo <= '2027-04-15') {
        await page.request.put(`/api/me/marks/${String(dated.id)}`, {
          data: { status: 'going', days: [{ from: bookFrom, to: bookTo }] },
        });
      }
    }

    await page.goto('/hunt/georgia?view=calendar&cal=availability&on=2027-04-10');
    const phone = (page.viewportSize()?.width ?? 1440) < 1200;
    if (phone) {
      await page.getByRole('radiogroup', { name: 'Availability view' }).getByText('My free dates').click();
    }
    const link = page.getByRole('link', { name: 'Plan these days with an AI assistant' });
    await expect(link).toBeVisible();
    await link.click();

    await expect(page).toHaveURL(/\/ai-assistant$/);
    const datesInput = page.getByRole('textbox', { name: 'Your dates' });
    await expect(datesInput).toBeVisible();
    await expect(datesInput).toHaveValue(/Apr 10/);
    expect(page.url()).not.toContain('2027-04');
  });
});
