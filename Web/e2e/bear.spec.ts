import { expect, test, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;
const list = (...values: string[]): string => encodeURIComponent(JSON.stringify(values));

test('bear hunts show bear harvest around the area, from the committed DNR summaries', async ({ page }) => {
  await page.goto(`/hunt/georgia?view=list&when=any&animal=${list('Bear')}&location_name=${list('Chestatee WMA')}`);
  await expect(page.getByText(/^[\d,]+ hunts? in 2026–2027$/)).toBeVisible();

  // Chestatee is in DNR's WMA table, so the headline is counted on the WMA itself.
  const line = page.getByRole('group', { name: 'Bear harvest around this area' }).first();
  if (isPhone(page)) {
    await expect(line).toContainText('Bears taken on this WMA:');
  } else {
    await expect(page.getByRole('columnheader', { name: /^Bears nearby/ })).toBeVisible();
  }
  await expect(line).toContainText(/about \d+ a year \(2019–25\)/);
  await page.screenshot({ path: `test-results/bear-${test.info().project.name}.png` });

  // The detail names each county with its level, county-wide, and DNR's source.
  await line.getByRole('button', { name: 'More: bear harvest details' }).click();
  const detail = page.getByRole('dialog');
  await expect(detail.getByText('Lumpkin County')).toBeVisible();
  await expect(detail.getByText('White County')).toBeVisible();
  await expect(detail.getByText('County-wide')).toBeVisible();
  await expect(detail.getByRole('link', { name: /North Georgia Black Bear Harvest Summary/ })).toBeVisible();
  await page.keyboard.press('Escape');

  // Desktop: the column sorts, most bears first.
  if (!isPhone(page)) {
    await page.getByRole('button', { name: /Bears nearby/ }).click();
    await expect(page).toHaveURL(/sort=.*-nearby_harvest/);
  }
});

test('deer hunts at the same WMA show no bear figures', async ({ page }) => {
  await page.goto(`/hunt/georgia?view=list&when=any&animal=${list('Deer')}&location_name=${list('Chestatee WMA')}`);
  await expect(page.getByText(/^[\d,]+ hunts? in 2026–2027$/)).toBeVisible();
  await expect(page.getByRole('group', { name: 'Bear harvest around this area' })).toHaveCount(0);
  if (!isPhone(page)) await expect(page.getByRole('columnheader', { name: /^Bears nearby/ })).toHaveCount(0);
});

test('the area page’s Harvest tab leads Bear with the harvest around the area', async ({ page }) => {
  const res = await page.request.post('/api/hunts/search', {
    data: { season: [2026], location_name: ['Chestatee WMA'], animal: ['Bear'], limit: 1 },
  });
  const body = (await res.json()) as { hunts: { public_land_id: number | null }[] };
  const id = body.hunts[0]?.public_land_id;
  if (id === undefined || id === null) throw new Error('Chestatee WMA has no public land');

  await page.goto(`/hunt/georgia/area/${String(id)}?tab=harvest&animal=Bear`);
  const panel = page.getByRole('region', { name: 'Bear harvest around this area' });
  await expect(panel).toBeVisible();
  await expect(panel.getByText(/^On this WMA: about \d+ bears a year$/)).toBeVisible();
  await expect(panel.getByText('Lumpkin County')).toBeVisible();
  await panel.screenshot({ path: `test-results/area-bear-${test.info().project.name}.png` });
});
