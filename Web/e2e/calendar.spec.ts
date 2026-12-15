import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Two days before deer archery opens on Sep 12, 2026 (a Saturday).
  await page.clock.setFixedTime(new Date('2026-09-10T12:00:00'));
});

test('shows a week of bars, steps through the season and follows a bar to its hunts', async ({ page }) => {
  await page.goto('/?view=calendar');
  // Every screen size shows a week, Monday first.
  await expect(page.getByRole('heading', { name: 'Sep 7 – 13, 2026' })).toBeVisible();

  // Deer · Archery opens at its areas on the same day: one bar, not one per area (quota hunts
  // stay hidden). Archery-only areas' state seasons count among them, and so do the Corps lakes whose rules
  // follow Georgia's archery season (Allatoona, Hartwell, Russell, W.F. George). Two areas whose archery closes
  // on Sunday, Sep 13, get a bar of their own.
  const deer = page.getByRole('region', { name: 'Deer' });
  const opening = deer.getByRole('link', { name: /^Deer · Archery at 141 areas, opens Saturday, Sep 12/ });
  await expect(opening).toBeVisible();
  await expect(page.getByRole('group', { name: 'Weapon colours' })).toContainText('Archery');
  await page.screenshot({ path: `test-results/calendar-${test.info().project.name}.png`, fullPage: true });

  // Under the bar, its areas one per line: the first five, then the rest on demand.
  const areas = deer.getByRole('list', { name: 'Deer · Archery areas' }).first();
  await expect(areas.getByRole('link')).toHaveCount(5);
  const more = deer.getByRole('button', { name: '136 more areas' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect(deer.getByRole('button', { name: 'Fewer areas' })).toHaveAttribute('aria-expanded', 'true');
  await expect(areas.getByRole('link')).toHaveCount(141);
  await deer.getByRole('button', { name: 'Fewer areas' }).click();

  // Next week, the same hunts keep going from Monday; then back.
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByRole('heading', { name: 'Sep 14 – 20, 2026' })).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Deer' })
      .getByRole('link', { name: /^Deer · Archery at \d+ areas, open all week, since Sep 12/ })
      .first(),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'This week' })).toBeEnabled();
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.getByRole('heading', { name: 'Sep 7 – 13, 2026' })).toBeVisible();

  // A bar opens those hunts in the List view, on its days.
  await opening.click();
  await expect(page).toHaveURL(/view=list/);
  await expect(page).toHaveURL(/start_date=2026-09-12/);
  await expect(page).toHaveURL(/end_date=2026-09-13/);
  await expect(page).toHaveURL(/animal=%5B%22Deer%22%5D/);
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();

  // The List leads back to the week it came from.
  await page.getByRole('link', { name: 'Back to calendar · Sep 7 – 13, 2026' }).click();
  await expect(page).toHaveURL(/view=calendar/);
  await expect(page.getByRole('heading', { name: 'Sep 7 – 13, 2026' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Back to calendar/ })).toHaveCount(0);

  // An area line opens that area's hunts alone.
  const area = areas.getByRole('link').first();
  const name = (await area.textContent()) ?? '';
  await area.click();
  await expect(page).toHaveURL(/view=list/);
  await expect.poll(() => new URL(page.url()).searchParams.get('location_name')).toBe(JSON.stringify([name]));
  await expect(page.getByRole('link', { name: /^Back to calendar/ })).toBeVisible();
});

test("folds a picked group's animals into its own bars and follows one to the group's hunts", async ({ page }) => {
  await page.goto('/?view=calendar&animal_group=%5B%22small-game%22%5D');
  const group = page.getByRole('region', { name: 'Small game' });
  const bar = group.getByRole('link', { name: /^Small game · / }).first();
  await expect(bar).toBeVisible();
  await expect(page.getByRole('region', { name: 'Squirrel' })).toHaveCount(0);
  await bar.click();
  await expect(page).toHaveURL(/view=list/);
  await expect(page).toHaveURL(/animal_group=%5B%22small-game%22%5D/);
});

test('shows only the bars that open, on the Statewide side', async ({ page }) => {
  await page.goto('/?view=calendar&events=open&scope=statewide&on=2026-09-01');
  await expect(page.getByRole('radio', { name: 'Opens' })).toBeChecked();
  const links = page.getByRole('link', { name: / opens / });
  await expect(links.first()).toBeVisible();
  // Nothing that was already open before the week.
  await expect(page.getByRole('link', { name: /open all week|, since / })).toHaveCount(0);
});
