import AxeBuilder from '@axe-core/playwright';
import { writeFile } from 'node:fs/promises';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ADMIN_E2E_URL } from './support/admin-env';

/**
 * Accessibility checks with axe on the main pages, phone and desktop, light and dark. Unit tests run in jsdom,
 * which can't measure colour, so contrast and other rendered problems are caught here. A "serious" or
 * "critical" finding fails the test; lesser ones are left to review.
 */

/** A seeded public land's id, from the filter options. */
async function landId(request: APIRequestContext, name = 'Allatoona WMA'): Promise<number> {
  const res = await request.get('/api/hunts/filters?season=2026');
  const body = (await res.json()) as { publicLands: { id: number; name: string }[] };
  const land = body.publicLands.find((l) => l.name === name);
  if (!land) throw new Error(`${name} is not in the seeded data`);
  return land.id;
}

async function expectNoSeriousProblems(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  const serious = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({
      rule: v.id,
      impact: v.impact,
      help: v.help,
      where: v.nodes
        .slice(0, 5)
        .map((n) => `${n.target.join(' ')}: ${n.failureSummary ?? ''}\n${n.html.slice(0, 300)}`),
    }));
  // The whole list, beside the test's failure output, for when the message is cut short.
  if (serious.length > 0) await writeFile(test.info().outputPath('axe.json'), JSON.stringify(serious, null, 2));
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} mode`, () => {
    // Mantine ends its transitions at once with reduced motion, so axe never reads a colour mid-fade.
    test.use({ colorScheme, reducedMotion: 'reduce' });

    test('search results', async ({ page }) => {
      await page.goto('/?view=list&when=any&animal=%5B%22Deer%22%5D');
      await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
      await expectNoSeriousProblems(page);
    });

    test('statewide hunts', async ({ page }) => {
      await page.goto('/?view=list&scope=statewide&when=any');
      await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
      await expectNoSeriousProblems(page);
    });

    test('calendar', async ({ page }) => {
      await page.goto('/?view=calendar&on=2026-09-10&when=any');
      await expect(page.getByRole('group', { name: 'Months' })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Sep, September 2026/ })).toBeVisible();
      await expectNoSeriousProblems(page);
    });

    test('harvest results', async ({ page }) => {
      await page.goto('/harvest');
      await expect(page.getByText(/results? in 2025–2026$/)).toBeVisible();
      await expectNoSeriousProblems(page);
    });

    test('area page', async ({ page, request }) => {
      await page.goto(`/area/${String(await landId(request))}?season=2026`);
      await expect(page.getByRole('heading', { level: 1, name: 'Allatoona WMA' })).toBeVisible();
      await expectNoSeriousProblems(page);
    });

    test.describe('sign-in pages', () => {
      // The staff server has sign-in on; the public one has it off.
      test.use({ baseURL: ADMIN_E2E_URL });

      test('sign in', async ({ page }) => {
        await page.goto('/login');
        await expect(page.getByRole('main')).toBeVisible();
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expectNoSeriousProblems(page);
      });

      test('register', async ({ page }) => {
        await page.goto('/register');
        await expect(page.getByRole('main')).toBeVisible();
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expectNoSeriousProblems(page);
      });
    });
  });
}
