import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Two days before deer archery opens on Sep 12, 2026 (a Saturday).
  await page.clock.setFixedTime(new Date('2026-09-10T12:00:00'));
});

test('shows a week of bars, steps through the season and opens a bar in place', async ({ page }) => {
  await page.goto('/hunt/georgia?view=calendar');
  // Every screen size shows a week, Monday first.
  await expect(page.getByRole('heading', { name: 'Sep 7 – 13, 2026' })).toBeVisible();

  // Deer · Archery opens at its areas on the same day: one bar, not one per area (quota hunts
  // stay hidden). Archery-only areas' state seasons count among them, and so do the Corps lakes whose rules
  // follow Georgia's archery season (Allatoona, Hartwell, Russell, W.F. George, West Point). Two areas whose archery closes
  // on Sunday, Sep 13, get a bar of their own.
  const deer = page.getByRole('region', { name: 'Deer' });
  const opening = deer.getByRole('button', {
    name: /^Archery · \d+ areas · Opens Sat · until .*; Deer, opens Saturday, Sep 12/,
  });
  await expect(opening).toBeVisible();
  await expect(page.getByRole('group', { name: 'Weapon colours' })).toContainText('Archery');
  // The hunt year's months, August to May, this one pressed.
  const rail = page.getByRole('group', { name: 'Months' });
  await expect(rail.getByRole('button')).toHaveCount(10);
  await expect(rail.getByRole('button', { name: /^Sep, September 2026, [\d,]+ hunts open/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Signed out: no My hunts (DESIGN.md rule 8).
  await expect(page.getByRole('radio', { name: 'My hunts' })).toHaveCount(0);
  await page.screenshot({ path: `test-results/calendar-${test.info().project.name}.png`, fullPage: true });

  // Next week, the same hunts keep going from Monday; then back.
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByRole('heading', { name: 'Sep 14 – 20, 2026' })).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Deer' })
      .getByRole('button', { name: /^Archery · \d+ areas · since Sep 12 · .*; Deer, open all week/ })
      .first(),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'This week' })).toBeEnabled();
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.getByRole('heading', { name: 'Sep 7 – 13, 2026' })).toBeVisible();

  // A bar opens its hunts in place, under it, ten at a time, without leaving the calendar.
  await expect(opening).toHaveAttribute('aria-expanded', 'false');
  await opening.click();
  await expect(opening).toHaveAttribute('aria-expanded', 'true');
  const hunts = page.getByRole('region', { name: 'Deer · Archery hunts' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const rows = hunts.getByRole('listitem');
  await expect(rows).toHaveCount(10);
  await expect(hunts.getByRole('button', { name: /^Plan / })).toHaveCount(0); // signed out: no mark buttons
  await expect(rows.first().getByRole('link')).toHaveAttribute('href', /^\/hunt\/georgia\/area\/\d+-[a-z]/);
  await hunts.getByRole('button', { name: /^Show 10 more of / }).click();
  await expect(rows).toHaveCount(20);
  await expect(page).toHaveURL(/view=calendar/);
  if (test.info().project.name === 'phone') {
    await opening.scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'test-results/calendar-open-bar-phone.png' });
  }
  // It closes in place too, and opens again on its first ten.
  await opening.click();
  await expect(hunts).toHaveCount(0);
  await opening.click();
  await expect(rows).toHaveCount(10);

  // "Open all in List" leaves for those hunts in the List view, on the bar's days (Saturday to the week's end).
  await hunts.getByRole('link', { name: /^Open all in List/ }).click();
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
  // The bar is still open.
  await expect(opening).toHaveAttribute('aria-expanded', 'true');
  await expect(rows).toHaveCount(10);
});

test('shows a month of days and opens a busy day by kind of hunt, in place', async ({ page }) => {
  await page.goto('/hunt/georgia?view=calendar&period=month');
  await expect(page.getByRole('heading', { name: 'September 2026' })).toBeVisible();
  // Each day says what opens and closes, never which areas.
  const opening = page.getByRole('button', { name: /^Saturday, Sep 12: [\d,]+ hunts open, \d+ opening/ });
  await expect(opening).toBeVisible();
  await page.screenshot({ path: `test-results/calendar-month-${test.info().project.name}.png`, fullPage: true });

  // Opening day is busy: the drawer lists kinds of hunt, big game first.
  await opening.click();
  const drawer = page.getByRole('dialog', { name: 'Sat, Sep 12' });
  const kinds = drawer.getByRole('region', { name: 'Hunts by kind' });
  await expect(kinds.getByRole('button').first()).toContainText(/^Deer · /);
  await kinds.getByRole('button', { name: /^Deer · Archery — / }).click();
  const hunts = drawer.getByRole('region', { name: 'Deer · Archery hunts' });
  await expect(hunts.getByText(/WMA/).first()).toBeVisible();
  await drawer.getByRole('button', { name: 'All of Sep 12' }).click();
  await expect(kinds).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(page).toHaveURL(/view=calendar/);

  // The rail jumps to another month.
  await page
    .getByRole('group', { name: 'Months' })
    .getByRole('button', { name: /^Nov, November 2026/ })
    .click();
  await expect(page.getByRole('heading', { name: 'November 2026' })).toBeVisible();
});

test("folds a picked group's animals into its own bars and opens one to the group's hunts", async ({ page }) => {
  await page.goto('/hunt/georgia?view=calendar&animal_group=%5B%22small-game%22%5D');
  const group = page.getByRole('region', { name: 'Small game' });
  const bar = group.getByRole('button', { name: /; Small game, / }).first();
  await expect(bar).toBeVisible();
  await expect(page.getByRole('region', { name: 'Squirrel' })).toHaveCount(0);
  await bar.click();
  await page
    .getByRole('region', { name: / hunts$/ })
    .getByRole('link', { name: /^Open all in List/ })
    .click();
  await expect(page).toHaveURL(/view=list/);
  await expect(page).toHaveURL(/animal_group=%5B%22small-game%22%5D/);
});

test('shows only the bars that open, on the Statewide side', async ({ page }) => {
  await page.goto('/hunt/georgia?view=calendar&events=open&scope=statewide&on=2026-09-01');
  await expect(page.getByRole('radio', { name: 'Opens' })).toBeChecked();
  const bars = page.getByRole('button', { name: / opens / });
  await expect(bars.first()).toBeVisible();
  // Nothing that was already open before the week.
  await expect(page.getByRole('button', { name: /open all week|, since / })).toHaveCount(0);
});
