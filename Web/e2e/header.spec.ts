import { expect, test, type Page } from '@playwright/test';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite } from './support/accounts';

/** The narrowest phones we design for (iPhone 12–16): 390 CSS pixels. */
const PHONE = { width: 390, height: 844 };

/**
 * The header fits: nothing past the screen's right edge, nothing scrolling sideways, and the
 * title's shown text clear of the controls after it (the year picker used to cover "GA Hunts").
 */
async function expectHeaderFits(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const fit = await page.evaluate(() => {
    const header = document.querySelector('header');
    const title = header?.querySelector('h1');
    if (!header || !title) return null;
    const shown = [...title.querySelectorAll('span')].find((s) => s.getBoundingClientRect().width > 0) ?? title;
    // The title's own row: the scope switch in the row below starts at the same left edge.
    const row = [...header.children].find((child) => child.contains(title)) ?? header;
    const controls = [
      ...row.querySelectorAll('button, a[href^="/login"], input:not([type="hidden"]), [role="radiogroup"]'),
    ]
      .filter((el) => !el.closest('[inert]'))
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0);
    const titleRight = shown.getBoundingClientRect().right;
    const titleLeft = shown.getBoundingClientRect().left;
    const after = controls.filter((r) => r.left >= titleLeft);
    return {
      overflow: header.scrollWidth - header.clientWidth,
      rightmost: Math.max(...controls.map((r) => r.right)),
      gap: Math.min(...after.map((r) => r.left)) - titleRight,
      width: window.innerWidth,
    };
  });
  expect(fit).not.toBeNull();
  expect(fit?.overflow).toBeLessThanOrEqual(0);
  expect(fit?.rightmost).toBeLessThanOrEqual(fit?.width ?? 0);
  expect(fit?.gap).toBeGreaterThanOrEqual(0);
}

/** Counts for every quick filter, so the header holds its widest row. */
async function showEveryAnimal(page: Page): Promise<void> {
  const animals = [
    ['deer', 'Deer'],
    ['bear', 'Bear'],
    ['feral-hog', 'Feral hog'],
    ['turkey', 'Turkey'],
    ['migratory-birds', 'Migratory birds'],
    ['small-game', 'Small game'],
  ];
  await page.route('**/api/hunts/quick-filters/search', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { quick_filters: { hunt_count: number }[] };
    expect(body.quick_filters).toHaveLength(animals.length);
    await route.fulfill({
      response,
      json: { quick_filters: body.quick_filters.map((entry) => ({ ...entry, hunt_count: 1 })) },
    });
  });
}

/** Filters, the animals and the year picker sit in that order without overlapping, names or icons. */
async function expectDesktopRowFits(page: Page): Promise<void> {
  const bar = page.getByRole('group', { name: 'Quick filters' });
  await expect(bar.getByRole('button')).toHaveCount(6);
  const filters = page.getByRole('button', { name: 'Filters', exact: true });
  await expect(filters).toHaveText(/Filters/);
  // The row settles on names or icons once it has measured itself.
  await expect(async () => {
    const title = await page.getByRole('heading', { level: 1 }).boundingBox();
    const button = await filters.boundingBox();
    const row = await bar.boundingBox();
    const year = await page.getByRole('combobox', { name: 'Hunt year' }).boundingBox();
    if (!title || !button || !row || !year) throw new Error('header not laid out');
    expect(button.x).toBeGreaterThanOrEqual(title.x + title.width);
    expect(row.x).toBeGreaterThanOrEqual(button.x + button.width);
    expect(year.x).toBeGreaterThanOrEqual(row.x + row.width);
    // The row clips what overflows it, so the last animal must end inside it.
    const last = await bar.getByRole('button').last().boundingBox();
    if (!last) throw new Error('animals not laid out');
    expect(last.x + last.width).toBeLessThanOrEqual(row.x + row.width + 0.5);
  }).toPass();
  await expectHeaderFits(page);
}

async function expectDesktopHeaderFits(page: Page): Promise<void> {
  await showEveryAnimal(page);
  for (const width of [1200, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/hunt/georgia?when=any');
    await expectDesktopRowFits(page);
  }
}

test('the desktop header fits at 1200 and 1440px with every animal', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'the desktop header');
  await expectDesktopHeaderFits(page);
});

test('Filters stays in view while the phone row of animals scrolls', async ({ page }) => {
  await showEveryAnimal(page);
  await page.setViewportSize(PHONE);
  await page.goto('/hunt/georgia?when=any');
  const bar = page.getByRole('group', { name: 'Quick filters' });
  const filters = page.getByRole('button', { name: 'Filters', exact: true });
  await expect(bar.getByRole('button')).toHaveCount(6);
  const before = await filters.boundingBox();
  await bar.getByRole('button', { name: 'Small game' }).scrollIntoViewIfNeeded();
  await expect(bar.getByRole('button', { name: 'Small game' })).toBeInViewport();
  await expect(filters).toBeInViewport();
  expect(await filters.boundingBox()).toEqual(before);
});

test('the phone header fits a 390px screen on every view and page', async ({ page }) => {
  await page.setViewportSize(PHONE);
  for (const url of [
    '/hunt/georgia?when=any',
    '/hunt/georgia?view=map',
    '/hunt/georgia?view=calendar',
    '/hunt/georgia/harvest',
  ]) {
    await page.goto(url);
    await expectHeaderFits(page);
  }
  await expect(page.getByRole('heading', { level: 1, name: /GA Hunts/ })).toBeVisible();
});

test.describe('signed out, while registration is open', () => {
  test.use({ baseURL: ADMIN_E2E_URL });

  test('the desktop header still fits with the Sign in button', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'phone', 'the desktop header');
    await expectDesktopHeaderFits(page);
    await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toHaveText('Sign in');
  });

  test('the phone header still fits with the Sign in button', async ({ page }) => {
    await page.setViewportSize(PHONE);
    for (const url of ['/hunt/georgia?when=any', '/hunt/georgia?view=map', '/hunt/georgia?view=calendar']) {
      await page.goto(url);
      await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible();
      await expectHeaderFits(page);
      // The site's name is whole, not cut short with "…".
      const title = page.getByRole('heading', { level: 1 }).getByText('GA Hunts');
      expect(await title.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    }
  });
});

test.describe('signed in', () => {
  test.use({ baseURL: ADMIN_E2E_URL });

  test('the desktop header still fits with the account menu', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'phone', 'the desktop header');
    const email = `header-wide-${testInfo.project.name}@example.org`;
    await acceptInviteAndSignIn(page, invite(email, 'user'), email);
    await expect(page).toHaveURL(/\/account/);
    await expectDesktopHeaderFits(page);
  });

  test('the phone header still fits with the account menu', async ({ page }, testInfo) => {
    const email = `header-${testInfo.project.name}@example.org`;
    await acceptInviteAndSignIn(page, invite(email, 'user'), email);
    await expect(page).toHaveURL(/\/account/);
    await page.setViewportSize(PHONE);
    for (const url of ['/hunt/georgia?when=any', '/hunt/georgia?view=calendar']) {
      await page.goto(url);
      await expect(page.getByRole('button', { name: /^Account menu/ })).toBeVisible();
      await expectHeaderFits(page);
    }
  });
});
