import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;

/**
 * Opens the filters (drawer on phones, always visible on desktop). With reduced motion, so a section opens at once: while
 * it slides open, what is in it moves away between the press and the release of a tap.
 */
async function openFilters(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (isPhone(page)) await page.getByRole('button', { name: 'Filters' }).click();
}

/** The hunts counted by "1,234 hunts in 2026–2027", or by "152 areas · 1,234 hunts in 2026–2027". */
async function huntCount(page: Page): Promise<number> {
  const text = await page.getByText(/hunts? in 2026–2027$/).innerText();
  return Number(/([\d,]+) hunts?/.exec(text)?.[1]?.replaceAll(',', '') ?? Number.NaN);
}

test('defaults to the latest hunt year, showing hunts open today', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-14T10:00:00')); // a Wednesday in bow season
  await page.goto('/hunt/georgia');
  await expect(page.getByRole('combobox', { name: 'Hunt year' })).toHaveValue(/^2026–(2027|27)$/);
  await expect(page.getByText(/^[\d,]+ areas · [\d,]+ hunts in 2026–2027$/)).toBeVisible();
  await expect(page.getByLabel('Active filters').getByText('Open now')).toBeVisible();
  await page.screenshot({ path: `test-results/home-${test.info().project.name}.png`, fullPage: false });
});

test('filters from a link, and switching the year updates results', async ({ page }) => {
  await page.goto('/hunt/georgia?when=any&animal=%5B%22Bear%22%5D');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  await expect(page.getByText(/Bear · /).first()).toBeVisible();
  await expect(page.getByText(/Deer · /)).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Hunt year' }).click();
  await page.getByRole('option', { name: /^2024–(2025|25)$/ }).click();
  await expect(page).toHaveURL(/season=2024/);
  await expect(page.getByText(/hunts? in 2024–2025$/)).toBeVisible();
});

test('a hunt card links to Google Maps directions and to onX, in new tabs', async ({ page }) => {
  // Cards show in the phone's list and in the desktop "Both" view (the desktop list is a table).
  const view = isPhone(page) ? 'list' : 'split';
  await page.goto(`/hunt/georgia?view=${view}&when=any&animal=%5B%22Bear%22%5D&location_type=%5B%22WMA%22%5D`);
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  const card = page.locator('.mantine-Card-root').filter({ has: page.getByRole('link', { name: 'Area page' }) });
  const google = card.first().getByRole('link', { name: 'Directions in Google Maps' });
  const onx = card.first().getByRole('link', { name: 'Open in onX Hunt' });
  await expect(google).toHaveAttribute(
    'href',
    /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=-?\d+\.\d{5},-?\d+\.\d{5}$/,
  );
  await expect(onx).toHaveAttribute(
    'href',
    /webmap\.onxmaps\.com\/hunt\/map\/query\/-?\d+\.\d{6},-?\d+\.\d{6},\d+\.\d{2}\/overview/,
  );
  for (const link of [google, onx]) {
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noreferrer');
  }
  if (isPhone(page)) {
    await card.first().scrollIntoViewIfNeeded();
    await card.first().screenshot({ path: 'test-results/hunt-card-map-links-phone.png' });
  }
});

test('export downloads the filtered hunts, with the filters in the request body, not the URL', async ({ page }) => {
  await page.goto('/hunt/georgia?when=any&animal=%5B%22Bear%22%5D&weapon=%5B%22Archery%22%5D');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  await page.getByRole('button', { name: 'Export or ask AI' }).click();
  const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/hunts/export'));
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'CSV' }).click();
  expect((await request).postDataJSON()).toMatchObject({ animal: ['Bear'], weapon: ['Archery'], format: 'csv' });
  const file = await download;
  expect(file.suggestedFilename()).toBe('hunts.csv');
  const csv = await readFile(await file.path(), 'utf8');
  expect(csv).toMatch(/^Location Type,Location Name,/);
  expect(csv).toContain('Bear');
});

test('Ask an AI: the hunts as a file and a prompt about them', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // The narrowest phone: the button keeps its words, and nothing makes the page scroll sideways.
  if (isPhone(page)) await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(
    '/hunt/georgia?view=list&start_date=2026-11-07&end_date=2026-11-15&animal=%5B%22Deer%22%5D&weapon=%5B%22Archery%22%5D',
  );
  const count = page.getByText(/^[\d,]+ hunts? in 2026–2027$/);
  await expect(count).toBeVisible();
  const hunts = /^[\d,]+/.exec((await count.textContent()) ?? '')?.[0] ?? '';
  const open = page.getByRole('button', { name: 'Export or ask AI' });
  await expect(open).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await page.screenshot({ path: `test-results/ask-ai-button-${test.info().project.name}.png` });
  await open.click();
  await page.getByRole('menuitem', { name: 'Ask an AI about these hunts' }).click();

  const panel = page.getByRole('dialog', { name: 'Ask an AI about these hunts' });
  await expect(panel.getByRole('link', { name: 'How to plan with an AI assistant' })).toBeVisible();
  await panel.getByRole('button', { name: 'Copy prompt' }).click();
  await expect(panel.getByRole('button', { name: 'Copied. Paste it in your chat' })).toBeVisible();
  const connectedPrompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(connectedPrompt).toContain(
    'Use Georgia Hunting Seasons to look at public land deer hunts open November 7 to 15, 2026.',
  );
  expect(connectedPrompt).toContain('Weapon: Archery');

  await panel.getByText('No, or not sure').click();
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download spreadsheet' }).click();
  const csv = await readFile(await (await download).path(), 'utf8');
  expect(csv.split('\n')[0]).toMatch(/,Peak rut \(est\.\),Notices,Area page\r?$/);
  expect(csv).toMatch(/\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2} \([A-Z]/);
  await panel.getByRole('button', { name: 'Copy prompt' }).click();
  await expect(panel.getByRole('button', { name: 'Copied. Paste it in your chat' })).toBeVisible();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(prompt).toContain(`lists ${hunts} public land deer hunts open November 7 to 15, 2026.`);
  expect(prompt).toContain('Weapon: Archery');
  await page.screenshot({ path: `test-results/ask-ai-${test.info().project.name}.png` });
});

test('map shows the matching locations', async ({ page }) => {
  await page.goto('/hunt/georgia?view=map&when=any&animal=%5B%22Bear%22%5D');
  const canvas = page.locator('canvas.maplibregl-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 }); // lazy map chunk + WebGL start-up
  await page.getByRole('button', { name: 'Legend' }).click();
  await expect(page.getByLabel('Map legend')).toContainText('WMA');
  // The map reports how many markers/clusters it drew once idle: the points really render.
  await expect(page.locator('[data-rendered-points]')).not.toHaveAttribute('data-rendered-points', '0');
  if (isPhone(page)) {
    const scaleBox = await page.locator('.maplibregl-ctrl-scale').boundingBox();
    const viewportHeight = await page.evaluate(() => window.innerHeight);
    expect(scaleBox).not.toBeNull();
    expect((scaleBox?.y ?? 0) + (scaleBox?.height ?? 0)).toBeLessThanOrEqual(viewportHeight);
  }
  await page.screenshot({ path: `test-results/map-${test.info().project.name}.png` });
});

test('device location gives nearest-first results without putting the location in the URL', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['geolocation']);
  await page.goto('/hunt/georgia?when=any&animal=%5B%22Bear%22%5D');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  const everywhere = await huntCount(page);

  await openFilters(page);
  // With permission granted the page may already have found the location, so the line's summary varies.
  await page.getByRole('button', { name: /^Distance from me, / }).click();
  await page.getByRole('button', { name: 'Use my location' }).click();
  await expect(page.getByText('Using your device location')).toBeVisible();
  if (isPhone(page)) await page.getByRole('button', { name: /^Show / }).click();

  // Bear has a Recommended sort, the default; Nearest is one pick away.
  const sortBy = page.getByRole('combobox', { name: 'Sort by' });
  await expect(sortBy).toHaveValue('Recommended');
  await sortBy.click();
  await page.getByRole('option', { name: 'Nearest' }).click();
  await expect(sortBy).toHaveValue('Nearest');
  // Paulding Forest WMA is the closest bear area to Atlanta (~34 mi).
  await expect(page.getByText(/Paulding Forest WMA/).first()).toBeVisible();
  await expect(page.getByText(/\b3[34] mi\b/).first()).toBeVisible();
  expect(page.url()).not.toMatch(/near=|lat=|33\.7/);
  // "Any distance" only orders results: statewide and zone hunts (no public land) are still there.
  expect(await huntCount(page)).toBe(everywhere);
  await page.screenshot({ path: `test-results/nearest-${test.info().project.name}.png` });
});

test('Recommended is the default sort for deer, bear and turkey, and only for them', async ({ page }) => {
  await page.goto('/hunt/georgia?when=any&animal=%5B%22Deer%22%5D');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  const sortBy = page.getByRole('combobox', { name: 'Sort by' });
  await expect(sortBy).toHaveValue('Recommended');
  expect(page.url()).not.toMatch(/sort=/);

  // Rabbit has no model: the sort falls back to Soonest (no location here) and Recommended isn't offered.
  await page.goto('/hunt/georgia?when=any&animal=%5B%22Rabbit%22%5D');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  await expect(sortBy).toHaveValue('Soonest');
  await sortBy.click();
  await expect(page.getByRole('option', { name: 'Soonest', exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Recommended' })).toHaveCount(0);
});

test.describe('themes', () => {
  // The device is set to dark mode; the app follows it by default ("System").
  test.use({ colorScheme: 'dark' });

  const primaryFilled = (page: Page): Promise<string> =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--mantine-primary-color-filled').trim(),
    );

  test('follows a dark device, with a dark street map', async ({ page }) => {
    const darkStyle = page.waitForRequest(/tiles\.openfreemap\.org\/styles\/dark/, { timeout: 30_000 });
    await page.goto('/hunt/georgia?view=map&when=any&animal=%5B%22Bear%22%5D');
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark');
    await darkStyle;
    await expect(page.locator('[data-rendered-points]')).not.toHaveAttribute('data-rendered-points', '0', {
      timeout: 30_000,
    });
    const name = test.info().project.name;
    await page.screenshot({ path: `test-results/dark-map-${name}.png` });

    await page.goto('/hunt/georgia?when=any&animal=%5B%22Bear%22%5D');
    await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
    await page.screenshot({ path: `test-results/dark-list-${name}.png` });
    if (isPhone(page)) {
      await openFilters(page);
      await page.getByRole('button', { name: /^Distance from me, / }).click();
      await expect(page.getByRole('button', { name: 'Use my location' })).toBeVisible();
      await page.screenshot({ path: `test-results/dark-filters-${name}.png`, animations: 'disabled' });
    }
  });

  test('light mode and the accent colour are chosen from the menu and remembered', async ({ page }) => {
    await page.goto('/hunt/georgia');
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark');
    const forest = await primaryFilled(page);

    await page.getByRole('button', { name: 'Share and settings' }).click();
    const menu = page.getByRole('menu');
    await menu.getByText('Light', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'light');

    await menu.getByRole('button', { name: 'Blaze orange' }).click();
    await expect(menu.getByRole('button', { name: 'Blaze orange' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => primaryFilled(page)).not.toBe(forest);
    const blaze = await primaryFilled(page);

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'light');
    expect(await primaryFilled(page)).toBe(blaze);
    await page.screenshot({ path: `test-results/light-blaze-${test.info().project.name}.png` });
  });
});

test('quick date choices, a start date on its own, and separate start/end sorting', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-14T10:00:00')); // Wednesday
  await page.goto('/hunt/georgia?animal=%5B%22Bear%22%5D');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  const openNow = await huntCount(page);

  await openFilters(page);
  await page.getByText('This weekend', { exact: true }).click();
  await expect(page).toHaveURL(/when=weekend/);
  await expect(page.getByText('Sat, Oct 17 – Sun, Oct 18')).toBeVisible();
  await page.getByText('Open soon', { exact: true }).click();
  await expect(page).toHaveURL(/when=soon/);
  await expect(page.getByText('Wed, Oct 14 – Wed, Oct 28')).toBeVisible();
  await page.getByText('Any time', { exact: true }).click();
  await expect(page).toHaveURL(/when=any/);
  if (isPhone(page)) await page.getByRole('button', { name: /^Show / }).click();
  await expect.poll(() => huntCount(page)).toBeGreaterThan(openNow);

  // A start date with no end date: hunts open on or after it.
  await page.goto('/hunt/georgia?animal=%5B%22Bear%22%5D&when=dates&start_date=2026-12-01');
  await expect(page.getByLabel('Active filters').getByText('Open from Dec 1, 2026')).toBeVisible();
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();

  if (!isPhone(page)) {
    await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Bear%22%5D'); // the table is the desktop List view
    const table = page.getByRole('table');
    // One Dates column, sorting by the first day.
    await expect(table.getByRole('columnheader', { name: 'Start' })).toHaveCount(0);
    await table.getByRole('columnheader', { name: 'Dates' }).getByRole('button').click();
    await expect(page).toHaveURL(/sort=.*start_date/);
    await page.screenshot({ path: `test-results/dates-table-${test.info().project.name}.png` });
  } else {
    await page.screenshot({ path: `test-results/dates-${test.info().project.name}.png` });
  }
});

test("a map area's hunts include the sub-areas it is linked to", async ({ page, request }) => {
  const options = (await (await request.get('/api/hunts/filters?season=2026')).json()) as {
    publicLands: { id: number; name: string }[];
  };
  const grant = options.publicLands.find((l) => l.name === 'B. F. Grant WMA');
  expect(grant).toBeDefined();
  await page.goto(`/hunt/georgia?when=any&public_land=%5B${String(grant?.id)}%5D`);
  await expect(page.getByLabel('Active filters').getByText('B. F. Grant WMA')).toBeVisible();
  // Hunts the booklet lists under sub-area names, linked to the same land: in its one card.
  await page.getByRole('button', { name: /^\d+ hunts at B\. F\. Grant WMA$/ }).click();
  await expect(page.getByText(/MARSH Pond/).first()).toBeVisible();
  await expect(page.getByText(/Not among .* hunts, so removed/)).toHaveCount(0);
});

test('the filters button counts results in the map view too', async ({ page }) => {
  test.skip(!isPhone(page), 'the filters drawer is the phone and tablet layout');
  await page.goto('/hunt/georgia?view=map&when=any');
  await openFilters(page);
  const show = page.getByRole('button', { name: /^Show [\d,]+ hunts?$/ });
  await expect(show).toBeVisible({ timeout: 30_000 });
  const before = await show.innerText();
  await page.getByText('Open now', { exact: true }).click();
  await expect(show).not.toHaveText(before);
});

test('changing page in the desktop "Both" view returns the list to the top', async ({ page }) => {
  test.skip(isPhone(page), '"Both" is the desktop layout');
  await page.goto('/hunt/georgia?view=split&when=any');
  // The results panel (the sidebar is a scroll area too).
  const list = page.locator('.mantine-ScrollArea-viewport').filter({ hasText: 'in 2026–2027' });
  await expect(list).toBeVisible();
  await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await page.getByRole('button', { name: '2', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(0);
});

test('in the desktop "Both" view, a card marks its area on the map and brings it into view', async ({ page }) => {
  test.skip(isPhone(page), '"Both" is the desktop layout');
  // The WMAs within 15 miles of Ellijay, so the first card's area is in view.
  await page.goto('/hunt/georgia?view=split&when=any&near=34.7,-84.4&radius_miles=15&location_type=%5B%22WMA%22%5D');
  const map = page.locator('[data-rendered-points]');
  await expect(map).not.toHaveAttribute('data-rendered-points', '0', { timeout: 30_000 });
  await expect(map).toHaveAttribute('data-focused-land', '');

  // The first card on the map: its area page link carries the land's id.
  const card = page.locator('.mantine-Card-root').filter({ has: page.getByRole('button', { name: 'Show on map' }) });
  const href = await card.first().getByRole('link', { name: 'Area page' }).getAttribute('href');
  const landId = /\/area\/(\d+)/.exec(href ?? '')?.[1];
  expect(landId).toBeDefined();

  // A card under the mouse marks its area where it is, without moving the map; leaving clears it.
  const zoom = await map.getAttribute('data-map-zoom');
  await card.first().hover();
  await expect(map).toHaveAttribute('data-previewed-land', landId ?? '');
  await page.screenshot({ path: 'test-results/map-card-preview-desktop.png' });
  await expect(map).toHaveAttribute('data-map-zoom', zoom ?? '');
  await page.mouse.move(1, 1);
  await expect(map).toHaveAttribute('data-previewed-land', '');

  await card.first().getByRole('button', { name: 'Show on map' }).click();
  await expect(map).toHaveAttribute('data-focused-land', landId ?? '');
});

test('the statewide side is separate, with a county map of zones and county-list hunts', async ({ page }) => {
  await page.goto('/hunt/georgia?when=any');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  await page.getByText('Statewide', { exact: true }).first().click();
  await expect(page).toHaveURL(/scope=statewide/);
  await expect(page.getByText('COUNTY ZONE').or(page.getByText('STATEWIDE')).first()).toBeVisible();
  await expect(page.getByText(/^WMA$/)).toHaveCount(0);

  // Only the statewide location types are offered.
  await openFilters(page);
  await page.getByRole('button', { name: /^Location type, / }).click();
  await page.getByRole('combobox', { name: 'Location type' }).click();
  await expect(page.getByRole('option', { name: 'County Zone' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'WMA' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  if (isPhone(page)) await page.getByRole('button', { name: /^Show / }).click();

  // The zone map draws every county; its legend counts each zone's hunts.
  await page.getByRole('radiogroup', { name: 'View' }).locator('label').filter({ hasText: 'Map' }).click();
  await expect(page.locator('[data-zone-counties="159"]')).toBeVisible();
  if (isPhone(page)) await page.getByRole('button', { name: 'Legend' }).click();
  await expect(page.getByLabel('Deer zones').getByText(/^Cyan · \d+ hunts?$/)).toBeVisible();
  await expect(page.locator('[data-map-idle="true"]')).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: `test-results/zones-${test.info().project.name}.png` });

  // The other layers: bear zones, and hunt names that list their counties.
  const mapShows = page.getByRole('combobox', { name: 'Map shows' });
  await mapShows.selectOption({ label: 'Bear zones' });
  await expect(page.getByLabel('Bear zones').getByText(/^Northern · \d+ hunts?$/)).toBeVisible();
  await mapShows.selectOption({ label: 'Dog-Deer Permit Counties' });
  await expect(
    page.getByLabel('Dog-Deer Permit Counties').getByText(/^Dog-Deer Permit Counties · \d+ hunts?$/),
  ).toBeVisible();
});

test('a quick filter starts a fresh search for its animals, open soon, on public land', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-14T10:00:00')); // a Monday: duck season, no turkey
  await page.goto('/hunt/georgia?when=any&weapon=%5B%22Archery%22%5D&scope=statewide');
  const bar = page.getByRole('group', { name: 'Quick filters' });
  await expect(bar.getByRole('button', { name: 'Migratory birds' })).toBeVisible();
  // Turkey opens in the spring: nothing to find in the next 2 weeks, so no button.
  await expect(bar.getByRole('button', { name: 'Turkey' })).toHaveCount(0);

  await bar.getByRole('button', { name: 'Migratory birds' }).click();
  await expect(bar.getByRole('button', { name: 'Migratory birds' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/when=soon/);
  const search = new URL(page.url()).searchParams;
  expect(search.get('animal_group')).toBe('["migratory-birds"]');
  expect(search.has('scope')).toBe(false);
  expect(search.has('weapon')).toBe(false);
  const chips = page.getByRole('group', { name: 'Active filters' });
  await expect(chips.getByText('Migratory birds')).toBeVisible();
  await expect(chips.getByText('Open in the next 14 days')).toBeVisible();
  await expect(page.getByText(/^[\d,]+ results? · [\d,]+ hunts?/)).toBeVisible();
  await expect(page.getByText(/^Deer · /)).toHaveCount(0);
  await page.screenshot({ path: `test-results/quick-filters-${test.info().project.name}.png` });

  if (!isPhone(page)) {
    const header = page.locator('.mantine-AppShell-header');
    // With room for them (here 1440 px) every button has its label, and the header still fits.
    await expect(bar.getByRole('button', { name: 'Migratory birds' })).toHaveText('Migratory birds');
    expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    // Without room the buttons show their icon only (named by aria-label), so the header fits at 1200 px.
    await page.setViewportSize({ width: 1200, height: 900 });
    await expect(bar.getByRole('button', { name: 'Migratory birds' })).toHaveText('');
    expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }

  // Back undoes the quick filter.
  await page.goBack();
  await expect(page).toHaveURL(/scope=statewide/);

  // Clicking an active quick filter toggles it off.
  await bar.getByRole('button', { name: 'Migratory birds' }).click();
  await expect(bar.getByRole('button', { name: 'Migratory birds' })).toHaveAttribute('aria-pressed', 'true');
  await bar.getByRole('button', { name: 'Migratory birds' }).click();
  await expect(bar.getByRole('button', { name: 'Migratory birds' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page).not.toHaveURL(/animal_group=/);
});

test('the Feral hog quick filter lists hog hunts, those made by the hog rule included', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-14T10:00:00'));
  await page.goto('/hunt/georgia?view=list');
  const bar = page.getByRole('group', { name: 'Quick filters' });
  const hog = bar.getByRole('button', { name: 'Feral hog' });
  await expect(hog).toBeVisible();
  // Right after Bear (or Deer, when no bear season opens soon).
  const names = await bar
    .getByRole('button')
    .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') ?? el.textContent));
  const before = names.includes('Bear') ? 'Bear' : 'Deer';
  expect(names.indexOf('Feral hog')).toBe(names.indexOf(before) + 1);

  await hog.click();
  await expect(hog).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).searchParams.get('animal')).toBe('["Feral Hog"]');
  // The seed's lands with hogs make rule hunts during their deer seasons.
  await expect(page.getByText(/^During .+ seasons?$/).first()).toBeVisible();
});

test('the desktop table fits a 1280px screen, and its header row stays in view as the page scrolls', async ({
  page,
}) => {
  test.skip(isPhone(page), 'the table is the desktop List view');
  await page.setViewportSize({ width: 1280, height: 800 });
  // Deer fills every data column: rut, hunters, harvest, success and average.
  await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Deer%22%5D');
  const table = page.getByRole('table');
  for (const name of [/^Rut/, /^Hunters/, /^Avg success/]) {
    await expect(table.getByRole('columnheader', { name })).toBeVisible();
  }
  // Arial's widths (Liberation Sans on Linux) are wider than Segoe UI's: measure with them everywhere.
  await page.addStyleTag({ content: '* { font-family: Arial, sans-serif !important; }' });
  await expect(page.locator('[data-overflowing]')).toHaveAttribute('data-overflowing', 'false');
  const rightmost = await table
    .getByRole('columnheader')
    .evaluateAll((cells) => Math.max(...cells.map((c) => c.getBoundingClientRect().right)));
  expect(rightmost).toBeLessThanOrEqual(1280);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);

  // Scrolled down, the header row sits under the app's header (60px title row + 48px switch).
  await page.mouse.wheel(0, 1500);
  await expect
    .poll(() => table.locator('thead').evaluate((el) => Math.round(el.getBoundingClientRect().top)))
    .toBe(108);
  await expect(table.getByRole('columnheader', { name: /^Location/ })).toBeInViewport();
  await page.screenshot({ path: 'test-results/table-desktop.png' });
});

test('desktop users can hide and show the filters sidebar and keep the choice across reloads', async ({ page }) => {
  test.skip(isPhone(page), 'hiding the desktop sidebar is the desktop layout');
  await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Bear%22%5D&weapon=%5B%22Archery%22%5D');

  const table = page.getByRole('table');
  const sidebar = page.getByRole('navigation', { name: 'Filters' });
  const toggle = page.getByRole('button', { name: 'Filters', exact: true });
  await expect(table).toBeVisible();
  await expect(sidebar).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  const beforeBox = await table.boundingBox();
  expect(beforeBox).not.toBeNull();

  await toggle.click();
  await expect(sidebar).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const chips = page.getByRole('group', { name: 'Active filters' });
  await expect(chips.getByText('Bear')).toBeVisible();
  await expect(chips.getByText('Archery')).toBeVisible();
  const afterBox = await table.boundingBox();
  expect(afterBox).not.toBeNull();
  expect(afterBox?.width ?? 0).toBeGreaterThan(beforeBox?.width ?? 0);

  await page.mouse.move(720, 450);

  await page.screenshot({ path: 'test-results/filters-hidden-desktop.png', fullPage: false });

  await page.reload();
  await expect(sidebar).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Filters', exact: true })).toHaveAttribute('aria-expanded', 'false');

  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(sidebar).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filters', exact: true })).toHaveAttribute('aria-expanded', 'true');

  // The panel's own Hide does the same, and hands focus to the header's button.
  await sidebar.getByRole('button', { name: 'Hide filters' }).click();
  await expect(sidebar).toHaveCount(0);
  await expect(toggle).toBeFocused();
});

function overlaps(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

test('map controls and overlays do not overlap on phone statewide or 1200 px desktop split', async ({ page }) => {
  if (isPhone(page)) {
    await page.goto('/hunt/georgia?scope=statewide&view=map&when=any');
    await expect(page.locator('[data-map-idle="true"]')).toBeVisible({ timeout: 20_000 });
    const basemap = await page.getByRole('radiogroup', { name: 'Base map' }).boundingBox();
    const mapShows = await page.getByRole('combobox', { name: 'Map shows' }).boundingBox();
    expect(basemap).not.toBeNull();
    expect(mapShows).not.toBeNull();
    if (basemap && mapShows) expect(overlaps(basemap, mapShows)).toBe(false);
    return;
  }

  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('/hunt/georgia?view=split&when=any&animal=%5B%22Bear%22%5D');
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-rendered-points]')).not.toHaveAttribute('data-rendered-points', '0', {
    timeout: 30_000,
  });
  const basemap = await page.getByRole('radiogroup', { name: 'Base map' }).boundingBox();
  const fit = await page.getByRole('button', { name: 'Fit results' }).boundingBox();
  const locate = await page.getByRole('button', { name: 'Locate me' }).boundingBox();
  // The cards fit their column: nothing is cut off at its edge (UX review, December 2026).
  const cards = page.locator('.mantine-Card-root');
  await expect(cards.first()).toBeVisible();
  const cutOff = await cards.evaluateAll((all) => all.filter((c) => c.scrollWidth > c.clientWidth + 1).length);
  expect(cutOff).toBe(0);
  // Closed until asked for; it must keep clear of the rest when open too.
  await page.getByRole('button', { name: 'Legend' }).click();
  const legend = await page.getByLabel('Map legend').boundingBox();
  expect(basemap).not.toBeNull();
  expect(fit).not.toBeNull();
  expect(locate).not.toBeNull();
  expect(legend).not.toBeNull();
  if (basemap && fit && locate && legend) {
    expect(overlaps(basemap, fit)).toBe(false);
    expect(overlaps(fit, locate)).toBe(false);
    expect(overlaps(basemap, legend)).toBe(false);
    expect(overlaps(locate, legend)).toBe(false);
  }
});
