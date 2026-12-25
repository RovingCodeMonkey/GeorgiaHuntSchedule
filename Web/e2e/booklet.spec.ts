import { expect, test } from '@playwright/test';

const list = (values: string[]): string => encodeURIComponent(JSON.stringify(values));

// seed/booklet-2025.json: Allatoona WMA's listing, page 30; its deer firearms hunt of Oct 18-31 is the "HC" line.
test("shows a hunt's booklet listing with its own line marked", async ({ page }) => {
  // The details open at once: while they slide open, the listing's buttons move away between the press and the release.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(
    `/hunt/georgia?season=2025&when=dates&start_date=2025-10-20&end_date=2025-10-20` +
      `&location_name=${list(['Allatoona WMA'])}&animal=${list(['Deer'])}&specialty=${list(['Specialty'])}&view=list`,
  );
  await expect(page.getByText(/^1 hunt in 2025–2026$/)).toBeVisible();

  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  // Phones: the card's Details, where the listing loads when opened. Desktop: the table's Booklet button.
  if (phone) await page.getByRole('button', { name: 'Details', exact: true }).click();
  else await page.getByRole('button', { name: 'Booklet text: Deer · Firearms at Allatoona WMA' }).click();
  const booklet = phone
    ? page.getByRole('group', { name: 'From the booklet' })
    : page.getByRole('dialog', { name: 'Deer · Firearms at Allatoona WMA' });
  await expect(booklet.getByText('(2025–2026 booklet, page 30)')).toBeVisible();
  await expect(booklet.getByText('ALLATOONA WMA', { exact: true })).toBeVisible();
  await expect(booklet.getByText('DEER & BEAR')).toBeVisible();
  const current = booklet.locator('[aria-current="true"]');
  await expect(current).toHaveCount(1);
  await expect(current).toContainText('Oct. 18-31');
  await expect(current).toContainText('Specialty Hunt');

  const directions = booklet.getByRole('button', { name: 'Directions' });
  await expect(directions).toHaveAttribute('aria-expanded', 'false');
  await directions.click();
  await expect(booklet.getByText(/From Cartersville/)).toBeVisible();

  if (phone) {
    await current.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/booklet-excerpt-${test.info().project.name}.png` });
  }
});
