import { expect, test, type Page } from '@playwright/test';
import { PUBLIC_E2E_SITE } from './support/public-env';

/** The Help and FAQ page (`/help`). */

const QUOTA = 'Why don’t I see quota hunts?';

async function picture(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `test-results/${name}-${test.info().project.name}.png` });
}

test('the menu leads to Help, its contents to a topic, and a question opens and has a link', async ({ page }) => {
  await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Turkey%22%5D');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  await page.getByRole('banner').getByRole('button', { name: 'Share and settings' }).click();
  await page.getByRole('menuitem', { name: 'Help and FAQ' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Help and FAQ' })).toBeVisible();
  await expect(page).toHaveTitle('Help and FAQ · Georgia Hunting Seasons');
  await picture(page, 'help');

  await page
    .getByRole('navigation', { name: 'Topics' })
    .getByRole('link', { name: 'Quota, youth and other specialty hunts' })
    .click();
  const topic = page.getByRole('heading', { level: 2, name: 'Quota, youth and other specialty hunts' });
  await expect(topic).toBeInViewport();
  // Clear of the fixed header.
  const header = await page.getByRole('banner').boundingBox();
  await expect
    .poll(async () => (await topic.boundingBox())?.y ?? 0)
    .toBeGreaterThanOrEqual((header?.y ?? 0) + (header?.height ?? 0));

  await page.getByRole('button', { name: QUOTA }).click();
  await expect(page.getByText('They are hidden unless you ask for them.')).toBeVisible();
  await expect(page).toHaveURL(/\/help#faq-quota-hunts$/);
  await picture(page, 'help-question');
});

test('a link to a question opens it on screen', async ({ page }) => {
  await page.goto('/help#faq-shared-link');
  const question = page.getByRole('button', { name: 'What does a shared link include?' });
  await expect(question).toHaveAttribute('aria-expanded', 'true');
  await expect(question).toBeInViewport();
  await expect(question).toBeFocused();
});

test('every picture loads, and the page never scrolls sideways', async ({ page }) => {
  await page.goto('/help');
  const pictures = page.locator('main img');
  await expect(pictures).toHaveCount(4);
  for (const shown of await pictures.all()) {
    await shown.scrollIntoViewIfNeeded();
    await expect.poll(() => shown.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  }
  const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wider).toBe(0);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('it can be read, and the sitemap lists it', async ({ page, request }) => {
    expect(await (await request.get('/sitemap.xml')).text()).toContain(`<loc>${PUBLIC_E2E_SITE}/help</loc>`);
    await page.goto('/help');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Help and FAQ');
    await expect(page.getByRole('heading', { level: 3, name: QUOTA })).toBeVisible();
  });
});
