import { expect, test, type Page } from '@playwright/test';
import { E2E_STATS_URL } from './support/public-env';

/** Visit counts with a real beacon under the page's own CSP. What each control counts is in test/stats/. */
const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;

/** Answers for the counter, and lists what reached it. */
async function counter(page: Page): Promise<URLSearchParams[]> {
  const counts: URLSearchParams[] = [];
  await page.route(`${E2E_STATS_URL}/**`, (route) => {
    counts.push(new URL(route.request().url()).searchParams);
    return route.fulfill({ status: 200 });
  });
  return counts;
}

const paths = (counts: readonly URLSearchParams[]): (string | null)[] => counts.map((c) => c.get('p'));

test('a shared link counts its page only, and then what the visitor picks', async ({ page }) => {
  const counts = await counter(page);
  await page.goto('/hunt/georgia?view=list&when=any&near=33.75,-84.39&radius_miles=50&utm_source=gon');
  await expect.poll(() => paths(counts)).toEqual(['/hunt/georgia']);
  expect(counts[0]?.toString()).toBe('p=%2Fhunt%2Fgeorgia&q=utm_source%3Dgon');

  if (isPhone(page)) await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByRole('combobox', { name: 'Animal' }).click();
  await page.getByRole('option', { name: 'Deer', exact: true }).first().click();
  await expect.poll(() => paths(counts)).toEqual(['/hunt/georgia', 'Animal: Deer']);
  expect(counts[1]?.toString()).toBe('p=Animal%3A+Deer&e=true');
});

test('a browser that asks not to be tracked sends nothing', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true });
  });
  const counts = await counter(page);
  await page.goto('/hunt/georgia?view=list&when=any');
  await expect(page.getByText(/ hunts in 2026–2027$/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Share and settings' }).click();
  // Leaving sends what still waits.
  await page.goto('/hunt/georgia/harvest');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForTimeout(3500);
  expect(counts).toEqual([]);
});
