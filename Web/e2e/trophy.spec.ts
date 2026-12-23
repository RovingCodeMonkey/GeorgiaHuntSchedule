import { expect, test } from '@playwright/test';

/** Deer hunts around middle Georgia, by trophy bucks and success (`near` as a shared link sends it). */
const SEARCH =
  '/hunt/georgia?view=list&when=any&near=32.84,-83.63&animal=%5B%22Deer%22%5D&weapon=%5B%22Firearms%22%5D&sort=%5B%22-trophy_success%22%2C%22start_date%22%5D';

test('sorts by trophy bucks and success, and the area page shows the records', async ({ page }) => {
  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  await page.goto(SEARCH);
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Sort by' })).toHaveValue('Trophy bucks + success');
  if (phone) {
    await expect(page.getByRole('img', { name: /best buck/i }).first()).toBeVisible();
    await expect(page.getByText(/\d bucks? by [\d,]+ hunters/).first()).toBeVisible();
  } else {
    await expect(page.getByRole('columnheader', { name: /Best buck/ })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Buck success' })).toBeVisible();
  }
  await page.screenshot({ path: `test-results/trophy-sort-${test.info().project.name}.png` });

  await page.getByRole('combobox', { name: 'Sort by' }).click();
  await expect(page.getByText('Weighs distance and the best buck on record there')).toBeVisible();
  await page.screenshot({ path: `test-results/trophy-sort-menu-${test.info().project.name}.png` });
  await page.getByRole('option', { name: /Best buck on record/ }).click();
  await expect(page).toHaveURL(/antlers/);

  const link = phone
    ? page.getByRole('link', { name: 'Area page' }).first()
    : page.getByRole('table').getByRole('link').first();
  await link.click();
  const panel = page.getByRole('region', { name: 'Trophy bucks' });
  await expect(panel.getByRole('table', { name: 'County records' })).toBeVisible();
  await panel.scrollIntoViewIfNeeded();
  await panel.screenshot({ path: `test-results/trophy-area-${test.info().project.name}.png` });
  await panel.getByRole('button', { name: 'About these scores' }).click();
  await expect(page.getByRole('dialog', { name: 'About these scores' })).toBeVisible();
});

test('offers no trophy sort once another animal is searched', async ({ page }) => {
  await page.goto('/hunt/georgia?when=any&animal=%5B%22Deer%22%2C%22Bear%22%5D&sort=%5B%22-trophy%22%5D');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Sort by' })).toHaveValue('Recommended');
});
