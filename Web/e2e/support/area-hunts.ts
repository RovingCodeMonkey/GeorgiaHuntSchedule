import { expect, test, type Page } from '@playwright/test';

/**
 * With no animal picked, phones show a land as one card: its hunts, with their marks, open in it. The desktop table has
 * a row for each hunt, so there this does nothing.
 */
export async function openHunts(page: Page, land: string): Promise<void> {
  if (test.info().project.name !== 'phone') return;
  await page.getByRole('button', { name: new RegExp(`^\\d+ hunts? at ${land}$`) }).click();
  await expect(page.getByRole('region', { name: `Hunts at ${land}` }).getByRole('listitem')).not.toHaveCount(0);
}
