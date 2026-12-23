import { expect, test } from '@playwright/test';

/** The page before the app: index.html's own first paint, which React replaces (Web/index.html, src/main.tsx). */
const STATIC_PAGE = '.boot';

for (const [name, url, ready] of [
  ['search', '/hunt/georgia', / in 2026–2027$/],
  ['a lazy page', '/hunt/georgia/harvest', /^[\d,]+ results in /],
] as const) {
  test(`${name}: the site's name shows while the code is still on its way, until the page is ready`, async ({
    page,
  }) => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/assets/*.js', async (route) => {
      await held;
      await route.continue();
    });
    // The empty page a visitor must not see between the first paint and the app.
    await page.addInitScript(() => {
      const seen: boolean[] = [];
      Object.assign(window, { emptyFrames: seen });
      const look = (): void => {
        const root = document.getElementById('root');
        if (root?.innerText.trim() === '') seen.push(true);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });

    await page.goto(url, { waitUntil: 'commit' });
    const first = page.locator(STATIC_PAGE);
    await expect(first.getByText('Loading…')).toBeVisible();
    await expect(first.getByText(/^(Georgia Hunting Seasons|GA Hunts)$/).filter({ visible: true })).toHaveCount(1);

    release();
    await expect(page.getByText(ready).first()).toBeVisible();
    await expect(first).toHaveCount(0);
    // A frame or two while React draws is not seen as a blink.
    expect(
      await page.evaluate(() => (window as unknown as { emptyFrames: boolean[] }).emptyFrames.length),
    ).toBeLessThan(5);
  });
}

test("a calendar whose code doesn't arrive says so, and leaves the rest of the page working", async ({ page }) => {
  await page.route('**/assets/CalendarPane-*.js', (route) => route.abort());
  await page.goto('/hunt/georgia?when=any');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  const views = page.getByRole('radiogroup', { name: 'View' });
  await views.locator('label').filter({ hasText: 'Calendar' }).click();
  await expect(page.getByText('Could not load the calendar')).toBeVisible();
  await views.locator('label').filter({ hasText: 'List' }).click();
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the page says that it needs it', async ({ page }) => {
    await page.goto('/hunt/georgia');
    // By element: Playwright's text search never looks inside <noscript>.
    await expect(page.locator('noscript p')).toHaveText(/This site needs JavaScript\./);
    await expect(page.locator('noscript p')).toBeVisible();
    await expect(page.getByText('Loading…')).toBeHidden();
  });
});
