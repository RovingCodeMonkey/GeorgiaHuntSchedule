import { expect, test, type Page } from '@playwright/test';

/**
 * Takes the Help page's pictures (`public/help/`), always the same way: `npm run help:shots` from the root, after a change
 * to a screen they show. Then look at each, and correct its size in `src/help/pictures.ts` (a unit test says when it is off).
 */
test.skip(process.env.npm_lifecycle_event !== 'help:shots', 'Only for `npm run help:shots`');
test.skip(({ isMobile }) => !isMobile, 'Pictures of a phone');
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1.5, colorScheme: 'light' });

const list = (values: string[]): string => encodeURIComponent(JSON.stringify(values));

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.clock.setFixedTime(new Date('2026-10-20T12:00:00'));
});

async function shoot(page: Page, name: string, height: number): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: `public/help/${name}.png`,
    clip: { x: 0, y: 0, width: 390, height },
    animations: 'disabled',
  });
}

test('filters', async ({ page }) => {
  await page.goto(`/hunt/georgia?view=list&animal=${list(['Deer'])}`);
  await expect(page.getByText(/hunts? in 2026–2027/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Filters' }).click();
  await expect(page.getByRole('dialog').getByText('Hunt specifics')).toBeVisible();
  await shoot(page, 'filters', 844);
});

test('a hunt card', async ({ page }) => {
  await page.goto(
    `/hunt/georgia?view=list&when=any&location_name=${list(['Allatoona WMA'])}&animal=${list(['Deer'])}&weapon=${list(['Archery'])}`,
  );
  // Opened, the button has another name: hold on to the card itself.
  const card = page.locator('.mantine-Card-root').filter({ hasText: 'Deer · Archery' }).first();
  await card.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(card.getByRole('group', { name: 'From the booklet' })).toBeVisible();
  // The card's top just under the header.
  await card.evaluate((el) => {
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 116);
  });
  await shoot(page, 'hunt-card', 844);
});

test('a week of the calendar', async ({ page }) => {
  await page.goto('/hunt/georgia?view=calendar');
  await expect(page.getByRole('region', { name: 'Deer' })).toBeVisible();
  await shoot(page, 'calendar-week', 844);
});

test.describe('with a map, whose colours make a large file', () => {
  test.use({ deviceScaleFactor: 1.2 });

  test('an area’s page', async ({ page, request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    const path = /<loc>https:\/\/[^/]+(\/hunt\/georgia\/area\/\d+-allatoona-wma)<\/loc>/.exec(sitemap)?.[1] ?? '';
    await page.goto(path);
    await expect(page.locator('[data-map-idle="true"]')).toBeVisible({ timeout: 30_000 });
    await shoot(page, 'area-page', 600);
  });
});
