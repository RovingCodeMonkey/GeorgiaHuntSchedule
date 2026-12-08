import { expect, test, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;

test.beforeEach(async ({ page }) => {
  // Two days before deer archery opens on Sep 12, 2026 (a Saturday).
  await page.clock.setFixedTime(new Date('2026-09-10T12:00:00'));
});

test('shows what opens and closes, steps through the season and follows a group to its hunts', async ({ page }) => {
  await page.goto('/?view=calendar');
  const phone = isPhone(page);
  await expect(page.getByRole('heading', { name: phone ? 'Sep 6 – 12, 2026' : 'September 2026' })).toBeVisible();

  // Deer · Archery opens at every one of its areas on the same day: one row, not 136 (quota hunts stay hidden).
  const day = phone
    ? page.getByRole('region', { name: 'Sat, Sep 12' })
    : page.getByRole('cell', { name: 'Sat, Sep 12' });
  const deer = day.getByRole('link', { name: /Opens\s*Deer · Archery/ });
  await expect(deer).toBeVisible();
  if (phone) await expect(deer).toContainText('at 136 areas');
  else await expect(deer).toHaveAttribute('title', 'Opens: Deer · Archery, at 136 areas');
  await page.screenshot({ path: `test-results/calendar-${test.info().project.name}.png` });

  // Step forward and back.
  await page.getByRole('button', { name: phone ? 'Next week' : 'Next month' }).click();
  await expect(page.getByRole('heading', { name: phone ? 'Sep 13 – 19, 2026' : 'October 2026' })).toBeVisible();
  await expect(page.getByRole('button', { name: phone ? 'This week' : 'Today' })).toBeEnabled();
  await page.getByRole('button', { name: phone ? 'Previous week' : 'Previous month' }).click();
  await expect(page.getByRole('heading', { name: phone ? 'Sep 6 – 12, 2026' : 'September 2026' })).toBeVisible();

  // A row opens those hunts in the List view, on that day.
  await deer.click();
  await expect(page).toHaveURL(/view=list/);
  await expect(page).toHaveURL(/start_date=2026-09-12/);
  await expect(page).toHaveURL(/animal=%5B%22Deer%22%5D/);
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
});

test('shows only openings, and the Statewide side', async ({ page }) => {
  await page.goto('/?view=calendar&events=open&scope=statewide&on=2026-09-01');
  await expect(page.getByRole('radio', { name: 'Opens' })).toBeChecked();
  await expect(page.getByText('Closes', { exact: true })).toHaveCount(1); // the toggle's label only
  await expect(page.getByRole('link', { name: /^Opens/ }).first()).toBeVisible();
});
