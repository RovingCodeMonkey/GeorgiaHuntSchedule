import { expect, test, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;
const list = (...values: string[]): string => encodeURIComponent(JSON.stringify(values));

test('filters deer hunts by rut stage on the committed rut map, and shows each area’s stage', async ({ page }) => {
  // Tuesday Nov 10, 2026: firearms season, peak breeding in much of middle Georgia.
  await page.clock.setFixedTime(new Date('2026-11-10T10:00:00'));
  await page.goto(`/?view=list&animal=${list('Deer')}&rut=${list('peak')}`);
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
  const rut = page.getByRole('group', { name: 'Deer rut' });
  await expect(rut.getByRole('checkbox', { name: 'Peak breeding' })).toBeChecked();
  await page.screenshot({ path: `test-results/rut-${test.info().project.name}.png` });
  if (isPhone(page)) await page.keyboard.press('Escape');

  // Removing Deer drops the rut filter and its section.
  await chips.getByLabel('Remove Deer').click();
  await expect(chips.getByText('Rut: Peak breeding')).toBeHidden();
  await expect(page).not.toHaveURL(/rut=/);
});
