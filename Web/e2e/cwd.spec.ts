import { expect, test, type Page } from '@playwright/test';

const list = (...values: string[]): string => encodeURIComponent(JSON.stringify(values));

test('deer hunts in the CWD Management Area carry a notice, on results and the area page', async ({ page }) => {
  await page.goto(`/hunt/georgia?view=list&when=any&animal=${list('Deer')}&location_name=${list('Grand Bay WMA')}`);
  await expect(page.getByText(/^[\d,]+ hunts? in 2026–2027$/)).toBeVisible();

  // Grand Bay WMA lies in Lanier and Lowndes counties, both in the committed CMA.
  const badge = page.getByRole('button', { name: /^CWD area: Part of this area is in/ }).first();
  await expect(badge).toBeVisible();
  await page.screenshot({ path: `test-results/cwd-${test.info().project.name}.png` });
  await badge.click();
  const dropdown = page.getByRole('dialog');
  await expect(dropdown.getByText(/\(Lanier and Lowndes counties\)\. Carcass transport/)).toBeVisible();
  await expect(dropdown.getByRole('link', { name: /DNR's CWD rules/ })).toHaveAttribute(
    'href',
    'https://georgiawildlife.com/CWD',
  );
  await page.keyboard.press('Escape');

  // The area page says it too, above the tabs.
  await page.goto(`/hunt/georgia/area/${await landId(page)}`);
  const alert = page.getByRole('alert');
  await expect(alert.getByText('CWD area')).toBeVisible();
  await expect(alert.getByText(/Lanier and Lowndes counties/)).toBeVisible();
  await alert.screenshot({ path: `test-results/cwd-area-${test.info().project.name}.png` });
});

test('other animals’ hunts at the same area carry no CWD notice', async ({ page }) => {
  await page.goto(`/hunt/georgia?view=list&when=any&animal=${list('Turkey')}&location_name=${list('Grand Bay WMA')}`);
  await expect(page.getByText(/^[\d,]+ hunts? in 2026–2027$/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^CWD area/ })).toHaveCount(0);
});

test('the Statewide county map outlines the CWD Management Area on deer layers only', async ({ page }) => {
  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  await page.goto('/hunt/georgia?scope=statewide&view=map&when=any');
  await expect(page.locator('[data-zone-counties="159"]')).toBeVisible();
  if (phone) await page.getByRole('button', { name: 'Legend' }).click();
  await expect(page.getByText('CWD Management Area')).toBeVisible();
  await page.getByRole('combobox', { name: 'Map shows' }).selectOption({ label: 'Bear zones' });
  await expect(page.getByText('CWD Management Area')).toBeHidden();
});

/** Grand Bay WMA's public land id, from the API (ids aren't fixed across seed loads). */
async function landId(page: Page): Promise<number> {
  const res = await page.request.get('/api/public-lands/near?lat=30.95&lon=-83.2&radius_miles=20');
  const body = (await res.json()) as { lands?: { id: number; name: string }[] } | { id: number; name: string }[];
  const lands = Array.isArray(body) ? body : (body.lands ?? []);
  const land = lands.find((l) => l.name === 'Grand Bay WMA');
  if (!land) throw new Error('Grand Bay WMA not found near Valdosta');
  return land.id;
}
