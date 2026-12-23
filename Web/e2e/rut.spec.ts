import { expect, test, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;
const list = (...values: string[]): string => encodeURIComponent(JSON.stringify(values));

test('filters deer hunts by rut stage on the committed rut map, and shows each area’s stage', async ({ page }) => {
  // Tuesday Nov 10, 2026: firearms season, peak breeding in much of middle Georgia.
  await page.clock.setFixedTime(new Date('2026-11-10T10:00:00'));
  await page.goto(`/hunt/georgia?view=list&animal=${list('Deer')}&rut=${list('peak')}`);
  await expect(page.getByText(/^[\d,]+ hunts? in 2026–2027$/)).toBeVisible();
  const chips = page.getByLabel('Active filters');
  await expect(chips.getByText('Rut: Peak breeding')).toBeVisible();
  await expect(chips.getByText('Open now')).toBeVisible();

  // Every result is a deer hunt whose area is in peak breeding in at least one part today.
  if (isPhone(page)) {
    const line = page.getByRole('group', { name: 'Rut on your dates (Nov 10)' }).first();
    await expect(line).toContainText('Peak breeding');
  } else {
    await expect(page.getByRole('columnheader', { name: /^Rut/ })).toBeVisible();
    await expect(page.getByRole('table').getByText('Peak breeding').first()).toBeVisible();
  }

  // The filter section is there while Deer is picked.
  if (isPhone(page)) await page.getByRole('button', { name: 'Filters' }).click();
  // One line saying what is picked; it opens to show the stages.
  await page.getByRole('button', { name: 'Deer rut, Peak breeding' }).click();
  const rut = page.getByRole('group', { name: 'Deer rut' });
  await expect(rut.getByRole('checkbox', { name: 'Peak breeding' })).toBeChecked();
  // The section has just opened: finish its height transition before the picture.
  await page.screenshot({ path: `test-results/rut-${test.info().project.name}.png`, animations: 'disabled' });
  if (isPhone(page)) await page.keyboard.press('Escape');

  // Removing Deer drops the rut filter and its section.
  await chips.getByLabel('Remove Deer').click();
  await expect(chips.getByText('Rut: Peak breeding')).toBeHidden();
  await expect(page).not.toHaveURL(/rut=/);
});

test('the Statewide county map shows each county’s peak rut week, with its stages on a click', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-10T10:00:00'));
  await page.goto('/hunt/georgia?scope=statewide&view=map&when=any');
  await expect(page.locator('[data-zone-counties="159"]')).toBeVisible();
  await page.getByRole('combobox', { name: 'Map shows' }).selectOption({ label: 'Peak rut week' });
  const legend = page.getByLabel('Peak rut week');
  if (isPhone(page)) await legend.getByRole('button', { name: 'Legend' }).click();
  await expect(legend.getByText('R3 · Nov 3–9 · 53 counties')).toBeVisible();
  await expect(legend.getByText('R6 · Dec 1–28 · 6 counties')).toBeVisible();
  await expect(legend.getByText('Less certain (few records)')).toBeVisible();
  await expect(page.locator('[data-map-idle="true"]')).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: `test-results/rut-map-${test.info().project.name}.png` });

  // A county in the middle of the state: its week, zone and stage dates.
  const box = await page.locator('canvas.maplibregl-canvas').boundingBox();
  if (!box) throw new Error('The map has no size');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByText(/^Peak week \w{3} \d+–\d+ · R\d /)).toBeVisible();
  await expect(page.getByRole('list', { name: /County rut stages$/ }).getByRole('listitem')).toHaveCount(5);
});
