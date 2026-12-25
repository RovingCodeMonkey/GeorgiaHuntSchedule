import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** The season pages, on the 2026–27 dates: `/hunt/georgia/seasons` and one for each animal. */

const OCTOBER = '2026-10-20T12:00:00';

async function expectAccessible(page: Page): Promise<void> {
  const heading = page.locator('#main-content h2').first();
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    // Loaded in the scheme: colours still changing over fail the contrast rule.
    await page.reload();
    await expect(heading).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
      .analyze();
    const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(
      serious.map((v) => ({ rule: v.id, where: v.nodes.map((n) => n.html.slice(0, 200)) })),
      colorScheme,
    ).toEqual([]);
  }
}

async function picture(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `test-results/${name}-${test.info().project.name}.png` });
}

test('the turkey page answers when the season is, and leads to its hunts', async ({ page }) => {
  await page.clock.setFixedTime(new Date(OCTOBER));
  await page.goto('/hunt/georgia/seasons/turkey');
  await expect(page).toHaveTitle('Georgia Turkey Season 2026–27: Dates by WMA');
  await expect(page.getByRole('heading', { name: 'Georgia turkey season 2026–27' })).toBeVisible();
  await expect(
    page.getByText('Turkey season runs March 27 to May 15, 2027 on private lands and April 3 to May 15 on WMAs'),
  ).toBeVisible();
  // Each hunt with its own rules, never one long season.
  const areas = page.getByRole('region', { name: 'Dates by area' });
  await expect(areas.getByRole('link', { name: 'Alapaha River WMA' })).toBeVisible();
  await expect(areas.getByText('Apr 3–9').first()).toBeVisible();
  await expect(areas.getByText('Quota: 15')).toBeVisible();
  await expectAccessible(page);
  await picture(page, 'season-page-turkey');

  const more = areas.getByRole('button', { name: /^Show all \d+ areas$/ });
  await more.click();
  await expect(more).toHaveCount(0);
  await expect(areas.getByRole('link', { name: 'Yuchi WMA' })).toBeAttached();

  await page.getByRole('link', { name: 'See turkey hunts on the map' }).click();
  await expect(page).toHaveURL(/animal=.*Turkey/);
  await expect(page.locator('[data-rendered-points]')).not.toHaveAttribute('data-rendered-points', '0', {
    timeout: 30_000,
  });
});

test('the deer page gives each zone, and opens the rut on the county map', async ({ page }) => {
  await page.clock.setFixedTime(new Date(OCTOBER));
  await page.goto('/hunt/georgia/seasons/deer');
  const zones = page.getByRole('region', { name: 'Dates by zone' });
  await expect(zones.getByText(/^Magenta/)).toBeVisible();
  await expect(zones.getByText('Antlerless Only').first()).toBeVisible();
  await expect(page.getByText(/Firearms season closes January 10, 2027 in most zones/)).toBeVisible();
  await expectAccessible(page);
  await picture(page, 'season-page-deer');

  await page.getByRole('link', { name: 'Rut dates by county' }).click();
  await expect(page).toHaveURL(/scope=statewide/);
  await expect(page.getByRole('combobox', { name: 'Map shows' })).toHaveValue('rut', { timeout: 30_000 });
});

test('after the season the page keeps its dates and says it is over', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-07-15T12:00:00'));
  await page.goto('/hunt/georgia/seasons/ducks');
  await expect(page.getByText('The 2026–27 season has ended')).toBeVisible();
  await expect(page.getByText('Georgia DNR usually releases the new booklet in August')).toBeVisible();
  await expect(page.getByText(/^Duck, merganser and coot season ran/)).toBeVisible();
  await picture(page, 'season-page-ended');
});

test('the list of seasons is in the menu, and leads to every animal and area', async ({ page }) => {
  await page.clock.setFixedTime(new Date(OCTOBER));
  await page.goto('/hunt/georgia');
  await page.getByRole('button', { name: 'Share and settings' }).click();
  await page.getByRole('menuitem', { name: 'Seasons' }).click();
  await expect(page).toHaveURL(/\/hunt\/georgia\/seasons$/);
  await expect(page.getByRole('list', { name: 'Animals' }).getByRole('link')).toHaveCount(9);
  await expect(page.getByRole('link', { name: 'Allatoona WMA', exact: true })).toBeAttached();
  await expectAccessible(page);
  await picture(page, 'seasons');
  await page.getByRole('link', { name: 'Feral hog', exact: true }).click();
  await expect(page.getByText('We have no statewide dates for feral hog hunting.')).toBeVisible();
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('a season page shows its dates and links to the areas', async ({ page }) => {
    await page.goto('/hunt/georgia/seasons/deer');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Georgia deer season 2026–27');
    await expect(page.getByRole('row', { name: /^Magenta/ })).toContainText('Antlerless Only');
    await page.getByRole('link', { name: 'Allatoona WMA', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Allatoona WMA hunting seasons 2026–27');
    await page.getByRole('link', { name: 'Turkey season' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Georgia turkey season 2026–27');
  });
});
