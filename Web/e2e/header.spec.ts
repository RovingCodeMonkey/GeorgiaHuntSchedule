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
    const controls = [...header.querySelectorAll('button, input:not([type="hidden"]), [role="radiogroup"]')]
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

test('the phone header fits a 390px screen on every view and page', async ({ page }) => {
  await page.setViewportSize(PHONE);
  for (const url of ['/?when=any', '/?view=map', '/?view=calendar', '/harvest']) {
    await page.goto(url);
    await expectHeaderFits(page);
  }
  await expect(page.getByRole('heading', { level: 1, name: /GA Hunts/ })).toBeVisible();
});

test.describe('signed in', () => {
  test.use({ baseURL: ADMIN_E2E_URL });

  test('the phone header still fits with the account menu', async ({ page }, testInfo) => {
    const email = `header-${testInfo.project.name}@example.org`;
    await acceptInviteAndSignIn(page, invite(email, 'user'), email);
    await expect(page).toHaveURL(/\/account/);
    await page.setViewportSize(PHONE);
    for (const url of ['/?when=any', '/?view=calendar']) {
      await page.goto(url);
      await expect(page.getByRole('button', { name: /^Account menu/ })).toBeVisible();
      await expectHeaderFits(page);
    }
  });
});
