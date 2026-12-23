import { expect, test, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;
const list = (...values: string[]): string => encodeURIComponent(JSON.stringify(values));

test('turkey hunts show gobblers reported on the WMA, from the committed Game Check springs', async ({ page }) => {
  await page.goto(`/hunt/georgia?view=list&when=any&animal=${list('Turkey')}&location_name=${list('Cohutta WMA')}`);
  await expect(page.getByText(/^[\d,]+ hunts? in 2026–2027$/)).toBeVisible();

  // Cohutta averages about 22 gobblers a spring, enough for a number counted on the WMA.
  const line = page.getByRole('group', { name: 'Turkey harvest around this area' }).first();
  if (isPhone(page)) {
    await expect(line).toContainText('Gobblers reported on this WMA:');
  } else {
    await expect(page.getByRole('columnheader', { name: /^Gobblers nearby/ })).toBeVisible();
  }
  await expect(line).toContainText(/about \d+ a spring \(springs 2022–26\)/);
  await page.screenshot({ path: `test-results/turkey-${test.info().project.name}.png` });

  // The detail: Game Check on the WMA with a rate (enough birds on enough land), its counties, the brood survey.
  await line.getByRole('button', { name: 'More: turkey harvest details' }).click();
  const detail = page.getByRole('dialog');
  await expect(detail.getByText(/^On this WMA: about \d+ gobblers a spring$/)).toBeVisible();
  await expect(detail.getByText('Fannin County')).toBeVisible();
  await expect(detail.getByText('County-wide')).toBeVisible();
  await expect(detail.getByText(/^Blue Ridge, \d{4}: [\d.]+ poults per hen/)).toBeVisible();
  await page.keyboard.press('Escape');
});

test('deer hunts at the same WMA show no turkey figures', async ({ page }) => {
  await page.goto(`/hunt/georgia?view=list&when=any&animal=${list('Deer')}&location_name=${list('Cohutta WMA')}`);
  await expect(page.getByText(/^[\d,]+ hunts? in 2026–2027$/)).toBeVisible();
  await expect(page.getByRole('group', { name: 'Turkey harvest around this area' })).toHaveCount(0);
  if (!isPhone(page)) await expect(page.getByRole('columnheader', { name: /nearby/ })).toHaveCount(0);
});

test('the area page’s Harvest tab offers Turkey', async ({ page }) => {
  const res = await page.request.post('/api/hunts/search', {
    data: { season: [2026], location_name: ['Cohutta WMA'], animal: ['Turkey'], limit: 1 },
  });
  const body = (await res.json()) as { hunts: { public_land_id: number | null }[] };
  const id = body.hunts[0]?.public_land_id;
  if (id === undefined || id === null) throw new Error('Cohutta WMA has no public land');

  await page.goto(`/hunt/georgia/area/${String(id)}?tab=harvest`);
  await page.getByRole('radiogroup', { name: 'Animal' }).getByText('Turkey', { exact: true }).click();
  await expect(page).toHaveURL(/animal=Turkey/);
  const panel = page.getByRole('region', { name: 'Turkey harvest around this area' });
  await expect(panel).toBeVisible();
  await expect(panel.getByText(/gobblers per sq mi per spring · 2026: \d+/).first()).toBeVisible();
  await panel.screenshot({ path: `test-results/area-turkey-${test.info().project.name}.png` });
});
