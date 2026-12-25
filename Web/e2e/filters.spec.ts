import { expect, test, type Page } from '@playwright/test';

/**
 * Animal groups (clustered results), Specialty hunts (hidden unless picked; "Only these") and Hunt specifics, against
 * the committed 2026 hunts at Alapaha River WMA.
 */
const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;
const list = (...values: string[]): string => encodeURIComponent(JSON.stringify(values));
const ALAPAHA = `/hunt/georgia?view=list&when=any&location_name=${list('Alapaha River WMA')}`;

/** Without an animal: the desktop table counts hunts, the phone's area cards "1 area · 15 hunts". */
const ANY_COUNT = /^(1 area · )?\d+ hunts in 2026–2027$/;

/**
 * Opens the filters (drawer on phones, always visible on desktop). With reduced motion, so a section opens at once: while
 * it slides open, what is in it moves away between the press and the release of a tap.
 */
async function openFilters(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (isPhone(page)) await page.getByRole('button', { name: 'Filters' }).click();
}

/** Closes the phone drawer to see the results. */
async function closeFilters(page: Page): Promise<void> {
  if (isPhone(page)) await page.getByRole('button', { name: /^Show / }).click();
}

async function pickAnimal(page: Page, option: string): Promise<void> {
  await page.getByRole('combobox', { name: 'Animal' }).click();
  await page.getByRole('option', { name: option, exact: true }).first().click();
  await page.keyboard.press('Escape');
}

test('a whole animal group clusters its hunts; unticking one animal splits them', async ({ page }) => {
  await page.goto(ALAPAHA);
  await expect(page.getByText(ANY_COUNT)).toBeVisible();
  await openFilters(page);
  await pickAnimal(page, 'Small game (all)');
  await expect(page).toHaveURL(/animal_group=%5B%22small-game%22%5D/);
  await closeFilters(page);

  // Squirrel, Raccoon and Opossum share dates and weapon: one result. Eight hunts in four results.
  await expect(page.getByText('4 results · 8 hunts in 2026–2027')).toBeVisible();
  // Cards carry the whole title; the desktop table's cluster row names the group and animals in its expand button.
  await expect(
    isPhone(page)
      ? page.getByText('Small game: Squirrel, Raccoon, Opossum · Small Game Weapons')
      : page.getByRole('button', { name: 'Small game: Squirrel, Raccoon, Opossum' }),
  ).toBeVisible();
  await page.screenshot({ path: `test-results/animal-groups-${test.info().project.name}.png` });

  // Unticking Opossum leaves single animals: no group, no clusters.
  await openFilters(page);
  await pickAnimal(page, 'Opossum');
  await expect(page).not.toHaveURL(/animal_group/);
  await expect(page).toHaveURL(/animal=/);
  await closeFilters(page);
  await expect(page.getByText('7 hunts in 2026–2027')).toBeVisible();
});

test('specialty hunts are hidden unless picked', async ({ page }) => {
  await page.goto(`${ALAPAHA}&animal=${list('Dove')}`);
  // Eight dove days, one of them a quota hunt.
  await expect(page.getByText('7 hunts in 2026–2027')).toBeVisible();
  await openFilters(page);
  await page.getByRole('button', { name: 'Specialty hunts, Hidden' }).click();
  const specialty = page.getByRole('group', { name: 'Specialty hunts' });
  await expect(specialty).toBeVisible();
  if (isPhone(page)) await page.screenshot({ path: `test-results/specialty-filters-${test.info().project.name}.png` });
  await specialty.getByText('Quota', { exact: true }).click();
  await expect(page).toHaveURL(/specialty=%5B%22Quota%22%5D/);
  await closeFilters(page);
  await expect(page.getByText('8 hunts in 2026–2027')).toBeVisible();
  await expect(page.getByLabel('Active filters').getByText('Also: Quota')).toBeVisible();
});

test('"Only these" shows just the picked specialty kind, and its link opens the same search', async ({ page }) => {
  await page.goto(`${ALAPAHA}&animal=${list('Dove')}`);
  await expect(page.getByText('7 hunts in 2026–2027')).toBeVisible();
  await openFilters(page);
  await page.getByRole('button', { name: 'Specialty hunts, Hidden' }).click();
  const specialty = page.getByRole('group', { name: 'Specialty hunts' });
  await specialty.getByText('Quota', { exact: true }).click();
  await specialty.getByText('Only these', { exact: true }).click();
  await expect(page).toHaveURL(/specialty_only=true/);
  await expect(page.getByRole('button', { name: 'Specialty hunts, Only quota' })).toBeVisible();
  if (isPhone(page)) await page.screenshot({ path: `test-results/specialty-only-${test.info().project.name}.png` });
  await closeFilters(page);

  // The one quota dove day, and every hunt shown carries the Quota badge.
  await expect(page.getByText('1 hunt in 2026–2027')).toBeVisible();
  await expect(page.getByLabel('Active filters').getByText('Only: Quota')).toBeVisible();
  await expect(page.locator('.mantine-Badge-root', { hasText: /^Quota$/ })).toHaveCount(1);

  await page.goto(page.url());
  await expect(page.getByText('1 hunt in 2026–2027')).toBeVisible();
  await expect(page.getByLabel('Active filters').getByText('Only: Quota')).toBeVisible();
});

test('an old link’s specialty specification opens as a Specialty pick', async ({ page }) => {
  await page.goto(`${ALAPAHA}&animal=${list('Dove')}&specification=${list('Quota')}`);
  await expect(page).toHaveURL(/specialty=%5B%22Quota%22%5D/);
  await expect(page).not.toHaveURL(/specification=/);
  await expect(page.getByText('8 hunts in 2026–2027')).toBeVisible();
});

test('"New area" finds a land first open this hunt year, with its badge', async ({ page }) => {
  // Rayonier Corridor Lands WMA is in the 2026 booklet and none before it.
  await page.goto(`/hunt/georgia?view=list&when=any&location_name=${list('Rayonier Corridor Lands WMA')}`);
  await expect(page.getByText(ANY_COUNT)).toBeVisible();
  const total = await page.getByText(ANY_COUNT).innerText();
  await openFilters(page);
  await page.getByRole('button', { name: /^Hunt specifics, / }).click();
  await page.getByRole('group', { name: 'Hunt specifics' }).getByText('New area', { exact: true }).click();
  await expect(page).toHaveURL(/land_change=%5B%22new%22%5D/);
  await closeFilters(page);
  await expect(page.getByText(total)).toBeVisible();
  await expect(page.getByLabel('Active filters').getByText('New area')).toBeVisible();
  const badge = page.getByRole('button', { name: 'New: First open to hunting in 2026–27.' }).first();
  await expect(badge).toBeVisible();
  await badge.click();
  await expect(page.getByRole('dialog').getByText('First open to hunting in 2026–27.')).toBeVisible();
  await page.screenshot({ path: `test-results/land-change-badge-${test.info().project.name}.png` });

  // Allatoona WMA grew for 2026: not New.
  await page.goto(`/hunt/georgia?view=list&when=any&location_name=${list('Allatoona WMA')}&land_change=${list('new')}`);
  await expect(page.getByText('No hunts match')).toBeVisible();
});

test('deer-only hunt specifics narrow deer hunts, and go when Deer does', async ({ page }) => {
  await page.goto(`${ALAPAHA}&animal=${list('Deer')}`);
  await expect(page.getByText('5 hunts in 2026–2027')).toBeVisible();
  await openFilters(page);
  await page.getByRole('button', { name: /^Hunt specifics, / }).click();
  await page.getByRole('group', { name: 'Hunt specifics' }).getByText('Bonus', { exact: true }).click();
  await expect(page).toHaveURL(/specification=%5B%22Bonus%22%5D/);
  await closeFilters(page);
  await expect(page.getByText('1 hunt in 2026–2027')).toBeVisible();

  // Removing Deer drops Bonus too (it only means something for deer).
  // Mantine hides a pill's remove button from the accessibility tree, so find it by its label.
  await page.getByLabel('Active filters').locator('[aria-label="Remove Deer"]').click();
  await expect(page).not.toHaveURL(/specification=/);
  await expect(page.getByLabel('Active filters').getByText('Bonus')).toHaveCount(0);
});

test('the deer bag rules come first on a card, filled, with their own text', async ({ page }) => {
  // Cohutta WMA has 2026 deer hunts that are both Buck only and Bonus.
  await page.goto(
    `/hunt/georgia?view=list&when=any&location_name=${list('Cohutta WMA')}&animal=${list('Deer')}&specification=${list('Buck Only', 'Bonus')}`,
  );
  await expect(page.getByText(/^\d+ hunts? in 2026–2027$/)).toBeVisible();
  const row = isPhone(page) ? page.locator('.mantine-Card-root').first() : page.getByRole('row').nth(1);
  // The bag rules lead the tags (after the location's own badges), in the API's order.
  const texts = await row.locator('.mantine-Badge-root').allTextContents();
  expect(texts.indexOf('Bonus')).toBeGreaterThanOrEqual(0);
  expect(texts.indexOf('Buck Only')).toBe(texts.indexOf('Bonus') + 1);
  await expect(row.locator('.mantine-Badge-root[data-variant="filled"]', { hasText: 'Buck Only' })).toBeVisible();
  if (isPhone(page)) await page.screenshot({ path: `test-results/bag-rule-badges-${test.info().project.name}.png` });
});
