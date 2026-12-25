import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** Public land with no animal picked, three days before Christmas: one card per area, its hunts opened in place. */

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;
const cards = (page: Page) =>
  page.locator('.mantine-Card-root').filter({ has: page.getByRole('link', { name: 'Area page' }) });

/** Asked for: the addresses under /api/hunts that end in "search". */
function searches(page: Page): string[] {
  const asked: string[] = [];
  page.on('request', (r) => {
    const { pathname } = new URL(r.url());
    if (/^\/api\/hunts\/(areas\/)?search$/.test(pathname)) asked.push(pathname);
  });
  return asked;
}

async function picture(page: Page, name: string): Promise<void> {
  // The map beside the cards (desktop) has to be drawn first.
  if (!isPhone(page)) {
    await expect(page.locator('[data-rendered-points]')).not.toHaveAttribute('data-rendered-points', '0', {
      timeout: 30_000,
    });
  }
  await page.screenshot({ path: `test-results/${name}-${test.info().project.name}.png` });
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-22T10:00:00'));
});

test('one card per area, and "hunts" opens them in place', async ({ page }) => {
  const asked = searches(page);
  await page.goto('/hunt/georgia');
  await expect(page.getByText(/^[\d,]+ areas · [\d,]+ hunts in 2026–2027$/)).toBeVisible();
  await expect(cards(page)).toHaveCount(25);
  const pages = await cards(page)
    .getByRole('link', { name: 'Area page' })
    .evaluateAll((links) => links.map((a) => a.getAttribute('href')));
  expect(new Set(pages).size).toBe(25);
  const first = cards(page).first();
  await expect(first.getByText(/ · until /).first()).toBeVisible();
  expect(new Set(asked)).toEqual(new Set(['/api/hunts/areas/search']));
  await picture(page, 'area-cards');

  const button = first.getByRole('button', { name: /^\d+ hunts? at / });
  const count = Number.parseInt(await button.innerText(), 10);
  await button.focus();
  await page.keyboard.press('Enter');
  const hunts = first.getByRole('region', { name: /^Hunts at / });
  await expect(hunts.getByRole('listitem')).toHaveCount(count);
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await picture(page, 'area-cards-open');

  const { violations } = await new AxeBuilder({ page })
    .include('.mantine-Card-root')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('with a location, the nearest area comes first', async ({ page }) => {
  await page.goto('/hunt/georgia?near=33.75,-84.39');
  await expect(page.getByText(/^[\d,]+ areas · [\d,]+ hunts in 2026–2027$/)).toBeVisible();
  const miles = await cards(page)
    .getByText(/^(\d+|Under 1) mi$/)
    .allInnerTexts();
  expect(miles).toHaveLength(25);
  const numbers = miles.map((m) => (m.startsWith('Under') ? 0 : Number.parseInt(m, 10)));
  expect(numbers).toEqual(numbers.toSorted((a, b) => a - b));
  await picture(page, 'area-cards-near');
});

test('picking an animal goes back to a card per hunt', async ({ page }) => {
  await page.goto('/hunt/georgia');
  await expect(
    cards(page)
      .first()
      .getByRole('button', { name: /^\d+ hunts? at / }),
  ).toBeVisible();
  await page.getByRole('group', { name: 'Quick filters' }).getByRole('button', { name: 'Deer' }).click();
  await expect(page.getByText(/^[\d,]+ hunts in 2026–2027$/)).toBeVisible();
  await expect(cards(page).first().getByRole('button', { name: 'Details' })).toBeVisible();
});

test('the wide List keeps a row per hunt', async ({ page }) => {
  test.skip(isPhone(page), 'phones have no table');
  const asked = searches(page);
  await page.goto('/hunt/georgia?view=list');
  await expect(page.getByText(/^[\d,]+ hunts in 2026–2027$/)).toBeVisible();
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(26);
  expect(new Set(asked)).toEqual(new Set(['/api/hunts/search']));
});
