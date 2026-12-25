import { expect, test, type APIRequestContext } from '@playwright/test';
import { E2E_STATS_URL, PUBLIC_E2E_SITE } from './support/public-env';

const LAND = 'Allatoona WMA';

/** The area page's address, from the sitemap. */
async function areaAddress(request: APIRequestContext): Promise<string> {
  const sitemap = await (await request.get('/sitemap.xml')).text();
  const path = /<loc>https:\/\/[^/]+(\/hunt\/georgia\/area\/\d+-allatoona-wma)<\/loc>/.exec(sitemap)?.[1];
  if (path === undefined) throw new Error(`${LAND} is not in the sitemap`);
  return path;
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('an area page shows its name and dates', async ({ page, request }) => {
    await page.goto(await areaAddress(request));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${LAND} hunting seasons 2026–27`);
    await expect(page.getByText('In Bartow and Cherokee counties, Georgia.')).toBeVisible();
    await expect(page.getByRole('row', { name: /^Deer · Archery Sep 12 – / }).first()).toBeVisible();
    await page.screenshot({ path: `test-results/page-text-area-${test.info().project.name}.png` });

    await page.getByRole('link', { name: 'Georgia hunting seasons' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Georgia hunting seasons 2026–27');
    await page.screenshot({ path: `test-results/page-text-search-${test.info().project.name}.png` });

    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain(`<loc>${PUBLIC_E2E_SITE}/ai-assistant</loc>`);
    await page.goto('/ai-assistant');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Plan your season with an AI assistant');
  });
});

test('the app takes the text’s place, with no complaint in the console', async ({ page, request }) => {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
  await page.route(`${E2E_STATS_URL}/**`, (route) => route.fulfill({ status: 200 }));
  const path = await areaAddress(request);
  await page.goto(path);
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1, name: LAND, exact: true })).toBeVisible();
  await expect(page.locator('.boot-page')).toHaveCount(0);
  await expect(page).toHaveTitle(`${LAND} Hunting Seasons 2026–27`);
  expect(problems).toEqual([]);

  // For search engines only: a browser's Share button would send it in place of the address with the filters.
  const canonical = page.locator('link[rel="canonical"]');
  await expect(canonical).toHaveAttribute('href', `${PUBLIC_E2E_SITE}${path}`);
  await page.keyboard.press('Tab');
  await expect(canonical).toHaveCount(0);
});

test('a shared link’s picture is drawn', async ({ page, request }) => {
  await page.goto(await areaAddress(request));
  const address = (await page.locator('meta[property="og:image"]').getAttribute('content')) ?? '';
  const res = await request.get(address.replace(PUBLIC_E2E_SITE, ''));
  expect(res.headers()['content-type']).toBe('image/png');
  await test.info().attach('picture', { body: await res.body(), contentType: 'image/png' });
});
