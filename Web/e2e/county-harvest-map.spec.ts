import { expect, test, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;

test('the Statewide county map shows bears taken by county, with a county’s figures on a click', async ({ page }) => {
  await page.goto('/hunt/georgia?scope=statewide&view=map&when=any');
  await expect(page.locator('[data-zone-counties="159"]')).toBeVisible();
  await page.getByRole('combobox', { name: 'Map shows' }).selectOption({ label: 'Bears taken by county' });
  const legend = page.getByLabel('Bears taken by county');
  if (isPhone(page)) await legend.getByRole('button', { name: 'Legend' }).click();
  await expect(legend.getByText('Bears per 100 sq mi per year, five-season average')).toBeVisible();
  await expect(legend.getByText(/^High · 10 or more · \d+ count(y|ies)$/)).toBeVisible();
  await expect(legend.getByText('Reported only as zone totals')).toBeVisible();
  await expect(legend.getByText(/County-wide, private land included/)).toBeVisible();
  await expect(page.locator('[data-map-idle="true"]')).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: `test-results/bear-map-${test.info().project.name}.png` });

  // A county in the middle of the state is outside DNR's bear county table.
  const box = await page.locator('canvas.maplibregl-canvas').boundingBox();
  if (!box) throw new Error('The map has no size');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByText(/only as zone totals, not by county/)).toBeVisible();
});

test('the Statewide county map shows gobblers by county, every county with a level', async ({ page }) => {
  await page.goto('/hunt/georgia?scope=statewide&view=map&when=any');
  await expect(page.locator('[data-zone-counties="159"]')).toBeVisible();
  await page.getByRole('combobox', { name: 'Map shows' }).selectOption({ label: 'Gobblers by county' });
  const legend = page.getByLabel('Gobblers by county');
  if (isPhone(page)) await legend.getByRole('button', { name: 'Legend' }).click();
  await expect(legend.getByText('High · 0.30 or more · 25 counties')).toBeVisible();
  await expect(legend.getByText('Rare · under 0.08 · 21 counties')).toBeVisible();
  await expect(legend.getByText('Reported only as zone totals')).toHaveCount(0);
  await expect(page.locator('[data-map-idle="true"]')).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: `test-results/turkey-map-${test.info().project.name}.png` });

  const box = await page.locator('canvas.maplibregl-canvas').boundingBox();
  if (!box) throw new Error('The map has no size');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByText(/^about \d+ gobblers a spring · [\d.]+ gobblers per sq mi per spring$/)).toBeVisible();
  await expect(page.getByText(/^Springs: 2026: \d+/)).toBeVisible();
});
