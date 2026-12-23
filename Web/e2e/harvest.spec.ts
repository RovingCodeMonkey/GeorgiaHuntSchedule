import { expect, test, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;

/** The result count from "455 results in 2025–2026". */
async function resultCount(page: Page, season: string): Promise<number> {
  const text = await page.getByText(new RegExp(`results? in ${season}$`)).innerText();
  return Number(/^[\d,]+/.exec(text)?.[0].replaceAll(',', '') ?? Number.NaN);
}

test('opens harvest results from the search on the season before the hunt year, and goes back', async ({ page }) => {
  await page.goto('/hunt/georgia?when=any&animal=%5B%22Bear%22%5D');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();

  await page.getByText('Harvest', { exact: true }).first().click();
  await expect(page).toHaveURL(/\/harvest\?.*season=2025/);
  await expect(page).toHaveURL(/animal=Bear/);
  await expect(page.getByRole('combobox', { name: 'Harvest season' })).toHaveValue(/^2025–(2026|26)$/);
  expect(await resultCount(page, '2025–2026')).toBeGreaterThan(0);
  await expect(page.getByLabel('Totals').getByText(/bears?$/)).toBeVisible();

  await page.getByText('Public land', { exact: true }).first().click();
  await expect(page).toHaveURL(/\/hunt\/georgia\?.*animal=%5B%22Bear%22%5D/);
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
});

test('shows a season as reported, sorted and filtered', async ({ page }) => {
  await page.goto('/hunt/georgia/harvest');
  await expect(page.getByRole('combobox', { name: 'Harvest season' })).toHaveValue(/^2025–(2026|26)$/);
  const all = await resultCount(page, '2025–2026');
  expect(all).toBeGreaterThan(100);
  await expect(page.getByLabel('Totals').getByText('Hunter check-ins')).toBeVisible();
  await page.screenshot({ path: `test-results/harvest-${test.info().project.name}.png` });

  if (isPhone(page)) {
    await page.getByRole('combobox', { name: 'Sort by' }).click();
    await page.getByRole('option', { name: 'Most hunters' }).click();
  } else {
    await page.getByRole('table').getByRole('button', { name: 'Hunters' }).click();
  }
  await expect(page).toHaveURL(/sort=-hunters/);

  if (isPhone(page)) await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByRole('combobox', { name: 'Weapon' }).click();
  await page.getByRole('option', { name: 'Archery' }).click();
  await expect(page).toHaveURL(/weapon=%5B%22Archery%22%5D/);
  if (isPhone(page)) await page.getByRole('button', { name: /^Show / }).click();
  expect(await resultCount(page, '2025–2026')).toBeLessThan(all);

  // A public land row leads to its area page, on the harvest tab.
  await page.getByRole('link', { name: 'Area page' }).first().click();
  await expect(page).toHaveURL(/\/area\/\d+-[a-z-]+\?tab=harvest/);
  await expect(page.getByRole('heading', { name: /harvest by season$/ })).toBeVisible();
});

test('older seasons are listed in full, and say when they have no bear figures', async ({ page }) => {
  await page.goto('/hunt/georgia/harvest?season=2019');
  expect(await resultCount(page, '2019–2020')).toBeGreaterThan(100);
  // No 2019 booklet, so no row is marked as missing from it.
  await expect(page.getByText('Not in our booklet')).toHaveCount(0);

  // Not the header's Bear quick filter (which opens the search).
  await page
    .getByText('Bear', { exact: true })
    .and(page.locator(':not([aria-label="Quick filters"] *)'))
    .first()
    .click();
  await expect(page.getByText('No bear figures for 2019–2020')).toBeVisible();
});

test('compares totals with another season over the same areas', async ({ page }) => {
  await page.goto('/hunt/georgia/harvest?compare=2024');
  await expect(page.getByText(/^Changes compare the same [\d,]+ areas in 2024–25\.$/)).toBeVisible();
  await expect(
    page
      .getByLabel('Totals')
      .getByText(/^(▲|▼) \d+%$|^No change$/)
      .first(),
  ).toBeVisible();
});
