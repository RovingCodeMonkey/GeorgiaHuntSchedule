import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * The front page and the calendar while no season is open: the 2026–27 dates, seen in July 2027 and in August 2026.
 * How many hunts and areas there are isn't written here: that changes whenever the booklet is read better.
 */

const JULY = '2027-07-15T12:00:00';
const AUGUST = '2026-08-10T12:00:00';

async function expectAccessible(page: Page): Promise<void> {
  const heading = page.locator('#main-content h3').first();
  for (const colorScheme of ['light', 'dark'] as const) {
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
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.reload();
  await expect(heading).toBeVisible();
}

async function picture(page: Page, name: string): Promise<void> {
  // The map beside the list (desktop) has to be drawn first.
  const map = page.locator('[data-rendered-points]');
  if ((await map.count()) > 0) {
    await expect(map).not.toHaveAttribute('data-rendered-points', '0', { timeout: 30_000 });
  }
  await page.screenshot({ path: `test-results/${name}-${test.info().project.name}.png` });
}

test('in July the front page says the season has ended and leads to last season’s hunts', async ({ page }) => {
  await page.clock.setFixedTime(new Date(JULY));
  await page.goto('/hunt/georgia');
  await expect(page.getByRole('heading', { name: 'The 2026–27 season has ended' })).toBeVisible();
  await expect(page.getByText('Public-land hunting closed May 31.')).toBeVisible();
  const deer = page.getByRole('link', { name: /^Deer .*\d{3} areas/ });
  await expect(deer).toContainText('Sep 12, 2026 – Jan 31, 2027');
  // Every header button has something to show.
  await expect(page.getByRole('group', { name: 'Quick filters' }).getByRole('button')).toHaveCount(6);
  await expectAccessible(page);
  await picture(page, 'season-ended');

  await deer.click();
  await expect(page.getByRole('note').filter({ hasText: 'These are last season’s hunts.' })).toBeVisible();
  // From its start: the map's corner reads "…2026–27" and then "2 hunts" in one breath.
  await expect(page.getByText(/^\d{3} hunts\b/)).toBeVisible();
  await expect(page.getByText('Last season', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Deer', pressed: true })).toBeVisible();
  await picture(page, 'season-last-deer');

  await page.goto('/hunt/georgia?view=map');
  await expect(page.getByText('Last season’s areas, 2026–27')).toBeVisible({ timeout: 30_000 });
  await picture(page, 'season-last-map');
});

test('in August the front page says what opens first', async ({ page }) => {
  await page.clock.setFixedTime(new Date(AUGUST));
  await page.goto('/hunt/georgia');
  await expect(page.getByRole('heading', { name: 'The 2026–27 dates are in' })).toBeVisible();
  await expect(
    page.getByText('The first hunt opens Fri, Aug 14, in 4 days: alligator, at Altamaha WMA.'),
  ).toBeVisible();
  const rows = page.getByRole('link', { name: /Opens/ });
  await expect(rows).toHaveCount(6);
  await expect(rows.first()).toContainText(/Squirrel, raccoon, opossum · \d+ areas/);
  await expect(page.getByRole('link', { name: /^Deer/ })).toContainText('in 33 days');
  await expect(page.getByRole('link', { name: /^Migratory birds/ })).toContainText(/Canada goose, dove · \d+ areas/);
  // Most areas name no weapon for turkey, so none is named.
  await expect(page.getByRole('link', { name: /^Turkey/ })).toContainText(/2027\s*\d+ areas/);
  await expectAccessible(page);
  await picture(page, 'season-before');
});

test('the calendar shows the year as bars on days with nothing open', async ({ page }) => {
  await page.clock.setFixedTime(new Date(JULY));
  await page.goto('/hunt/georgia?view=calendar');
  await expect(page.getByRole('heading', { name: 'Seasons, Aug 2026 to May 2027' })).toBeVisible();
  const deer = page.getByRole('link', { name: /^Deer \d+ areas Sep 12 – Jan 31 ?, last season$/ });
  await expect(deer).toBeVisible();
  await expect(page.getByText('Nothing open this week')).toHaveCount(0);
  await expectAccessible(page);
  await picture(page, 'calendar-season-ended');

  // A week of last season's hunts, from the month rail, says whose it is.
  await page.getByRole('group', { name: 'Months' }).getByRole('button', { name: /^Nov/ }).click();
  await expect(page.getByRole('note').filter({ hasText: 'These are last season’s hunts.' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Deer' })).toBeVisible();

  await page.clock.setFixedTime(new Date('2026-08-03T12:00:00'));
  await page.goto('/hunt/georgia?view=calendar');
  await expect(page.getByRole('link', { name: /^Deer \d+ areas Opens Sat, Sep 12 ?, until Jan 31$/ })).toBeVisible();
  await expectAccessible(page);
  await picture(page, 'calendar-season-before');
});
