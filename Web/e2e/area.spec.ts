import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;
const LAND = 'Allatoona WMA';

/** A seeded public land's id, from the filter options. */
async function landId(request: APIRequestContext, name = LAND): Promise<number> {
  const res = await request.get('/api/hunts/filters?season=2026');
  const body = (await res.json()) as { publicLands: { id: number; name: string }[] };
  const land = body.publicLands.find((l) => l.name === name);
  if (!land) throw new Error(`${name} is not in the seeded data`);
  return land.id;
}

test('opens an area from a hunt: seasons, map, harvest and back to the search', async ({ page, request }) => {
  await page.clock.setFixedTime(new Date('2026-12-04T10:00:00'));
  const id = await landId(request);
  await page.goto(`/hunt/georgia?view=list&when=any&public_land=%5B${String(id)}%5D`);
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();

  if (isPhone(page)) await page.getByRole('link', { name: 'Area page' }).first().click();
  else await page.getByRole('table').getByRole('link', { name: LAND }).first().click();
  await expect(page).toHaveURL(new RegExp(`/hunt/georgia/area/${String(id)}-allatoona-wma\\?season=2026`));
  await expect(page.getByRole('heading', { level: 1, name: LAND })).toBeVisible();
  await expect(page.getByText(/^\d+ seasons? in 2026–2027 · Booklet page/)).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Seasons', selected: true })).toBeVisible();
  await expect(page.getByRole('region', { name: /^Open now · Fri Dec 4$/ })).toBeVisible();
  // The season timeline, on phones too (each row's name above its bar).
  const timeline = page.getByRole('region', { name: /^Seasons, Aug 2026 to / });
  await expect(timeline).toBeVisible();
  // Every bar is a button whose dates show in a tooltip: on a tap on phones, on keyboard focus on PCs.
  const bar = timeline.getByRole('button', { name: /: / }).first();
  await expect(bar).toBeVisible();
  const barName = (await bar.getAttribute('aria-label')) ?? '';
  if (isPhone(page)) await bar.tap();
  else await bar.focus();
  await expect(page.getByRole('tooltip')).toHaveText(barName);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toBeHidden();
  if (isPhone(page)) {
    // A phone shows the first six rows until Show all.
    await timeline.getByRole('button', { name: /^Show all \d+ rows$/ }).click();
    await timeline.screenshot({ path: 'test-results/area-timeline-phone.png' });
  }
  // DNR's property layer (seed/wma-info.json): facilities and links.
  const dnr = page.getByRole('group', { name: 'Georgia DNR lists:' });
  await expect(dnr.getByText('Camping', { exact: true })).toBeVisible();
  await expect(dnr.getByText('ADA access', { exact: true })).toBeVisible();
  await expect(dnr.getByText('Boat ramp', { exact: true })).toBeVisible();
  await expect(dnr.getByRole('link', { name: 'DNR page' })).toHaveAttribute(
    'href',
    'https://georgiawildlife.com/allatoona-wma',
  );
  // DNR's 2026 acorn survey (seed/mast-ga.json): Allatoona's own route, hickory left blank.
  const acorns = page.getByRole('table', { name: 'Acorns this fall' });
  await expect(acorns.getByRole('row', { name: /^Allatoona/ })).toContainText('PoorPoorPoorPoor–'); // total oak first;
  await expect(acorns.getByRole('rowheader', { name: 'North Georgia' })).toBeVisible();
  await page
    .getByRole('region', { name: 'Acorns this fall' })
    .screenshot({ path: `test-results/area-acorns-${test.info().project.name}.png` });
  // The committed rut map: Bartow peaks Nov 3, Cherokee Nov 10 (two parts, never averaged).
  const rut = page.getByRole('region', { name: 'Deer rut' });
  await expect(rut.getByRole('row', { name: /Peak breeding/ })).toContainText('Nov 3–16');
  await expect(rut.getByRole('row', { name: /Peak breeding/ })).toContainText('Nov 10–23');
  await expect(rut.getByRole('button', { name: 'Cherokee Co., Post-rut: Nov 24 – Dec 7' })).toBeVisible();
  await rut.screenshot({ path: `test-results/area-rut-${test.info().project.name}.png` });
  await expect(page.locator('[data-map-idle="true"]')).toBeVisible({ timeout: 30_000 }); // lazy map + WebGL
  await page.screenshot({ path: `test-results/area-${test.info().project.name}.png` });

  await page.getByRole('tab', { name: 'Harvest' }).click();
  await expect(page).toHaveURL(/tab=harvest/);
  await expect(page.getByRole('heading', { name: 'Deer harvest by season' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '2025–26 hunts' })).toBeVisible();

  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page).toHaveURL(/\/hunt\/georgia\?.*public_land=/);
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
});

test("shows the booklet's listing, and opens the area's hunts in the search", async ({ page, request }) => {
  const id = await landId(request);
  await page.goto(`/hunt/georgia/area/${String(id)}?tab=notes`);
  await expect(page.getByRole('heading', { level: 1, name: LAND })).toBeVisible();
  await expect(page).toHaveTitle(`${LAND} · Georgia Hunting Seasons`);
  await expect(page.getByRole('tab', { name: 'Notes', selected: true })).toBeVisible();
  // seed/booklet-2026.json: Allatoona's listing, whole, directions in place.
  await expect(page.getByText(/^As printed in the 2026–2027 booklet of hunting regulations, page/)).toBeVisible();
  await expect(page.getByText('ALLATOONA WMA', { exact: true })).toBeVisible();
  await expect(page.getByText('DIRECTIONS', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Hunts in the search' }).click();
  await expect(page).toHaveURL(new RegExp(`/hunt/georgia\\?.*public_land=%5B${String(id)}%5D`));
  await expect(page).toHaveURL(/when=any/);
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
});

test('adds the area’s season openings to a calendar file made in the browser', async ({ page, request }) => {
  await page.clock.setFixedTime(new Date('2026-12-04T10:00:00'));
  await page.goto(`/hunt/georgia/area/${String(await landId(request))}?season=2026`);
  await expect(page.getByRole('heading', { level: 1, name: LAND })).toBeVisible();
  const button = page.getByRole('button', { name: 'Add to my calendar' });
  await expect(button).toBeVisible();
  await expect(page.getByText(/^\d+ openings?/)).toBeVisible();

  const saving = page.waitForEvent('download');
  await button.click();
  const download = await saving;
  expect(download.suggestedFilename()).toBe('allatoona-wma-2026-27.ics');
  const file = await download.createReadStream().then(
    (stream) =>
      new Promise<string>((resolve, reject) => {
        const chunks: Buffer[] = [];
        stream.on('data', (chunk: Buffer) => chunks.push(chunk));
        stream.on('end', () => {
          resolve(Buffer.concat(chunks).toString('utf8'));
        });
        stream.on('error', reject);
      }),
  );
  // RFC 5545: CRLF lines, one all-day event per opening, each naming its booklet page.
  expect(file.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
  expect(file.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  expect(file).toMatch(/SUMMARY:Deer · Archery opens: Allatoona WMA\r\n/);
  expect(file).toMatch(/DTSTART;VALUE=DATE:2026\d{4}\r\n/);
  const unfolded = file.replace(/\r\n /g, '');
  const events = unfolded.split('BEGIN:VEVENT').length - 1;
  expect(events).toBeGreaterThan(0);
  expect(unfolded.split('PDF page').length - 1).toBe(events);
});

test('draws the published boundary, and says when it is the parent WMA’s', async ({ page, request }) => {
  // seed/land-shapes.geojson: Allatoona's own outline from DNR's hunting map; DNR doesn't outline
  // Redlands' Watsons Springs Area, so it borrows Redlands WMA's.
  await page.goto(`/hunt/georgia/area/${String(await landId(request))}?tab=notes`);
  await expect(page.getByText('Boundary: Georgia DNR', { exact: true })).toBeVisible();
  await expect(page.locator('[data-outline-shapes="1"]')).toBeVisible({ timeout: 30_000 });

  const tract = 'Redlands WMA— Watsons Springs Area';
  await page.goto(`/hunt/georgia/area/${String(await landId(request, tract))}?tab=notes`);
  await expect(page.getByRole('heading', { level: 1, name: tract })).toBeVisible();
  await expect(
    page.getByText("The outline shows all of Redlands WMA (Georgia DNR); this area's own boundary isn't published."),
  ).toBeVisible();
  // A guessed outline never carries the parent's marked areas.
  await expect(page.getByRole('region', { name: 'Marked areas on the map' })).toHaveCount(0);
  await expect(page.locator('[data-outline-shapes="1"][data-map-idle="true"]')).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: `test-results/area-outline-${test.info().project.name}.png` });
});

test('draws the areas DNR marks inside a land, named in a legend', async ({ page, request }) => {
  // seed/land-areas.geojson: Cedar Creek WMA's no-hunting zones and other areas from DNR's hunting map.
  await page.goto(`/hunt/georgia/area/${String(await landId(request, 'Cedar Creek WMA'))}?tab=notes`);
  const legend = page.getByRole('region', { name: 'Marked areas on the map' });
  await expect(legend).toBeVisible();
  await expect(legend.getByText(/booklet’s rules for this area apply/)).toBeVisible();
  await expect(page.locator('[data-map-idle="true"]')).toHaveAttribute('data-area-shapes', /^[1-9]\d*$/, {
    timeout: 30_000,
  });
  await page.screenshot({ path: `test-results/area-marked-${test.info().project.name}.png` });
});

test("gives an area without a survey route its ecoregion's acorn rating", async ({ page, request }) => {
  // Cochrans Creek WMA (Dawson County) has no DNR route. Its point lies in EPA's Level IV 45a (Upper Piedmont),
  // but most of its DNR outline lies in the Blue Ridge (66), and the outline decides.
  const id = await landId(request, 'Cochrans Creek WMA');
  await page.goto(`/hunt/georgia/area/${String(id)}?season=2026`);
  await expect(page.getByRole('heading', { level: 1, name: 'Cochrans Creek WMA' })).toBeVisible();
  const panel = page.getByRole('region', { name: 'Acorns this fall' });
  await expect(panel.getByText("No DNR survey route on this area: DNR's rating for its ecoregion.")).toBeVisible();
  const table = panel.getByRole('table', { name: 'Acorns this fall' });
  await expect(table.getByRole('rowheader').first()).toHaveText(/^Blue Ridge.*This area's region$/);
  await panel.screenshot({ path: `test-results/area-acorns-region-${test.info().project.name}.png` });
});

test('opens an area from the map popup, drawn as its outline', async ({ page, request }) => {
  // One land: the map fits its outline, zoomed in past clustering, so the outline is drawn instead of
  // a dot. Blanton Creek's outline is compact: the canvas centre (its bounds' centre) lies inside it.
  const name = 'Blanton Creek WMA';
  const id = await landId(request, name);
  await page.goto(`/hunt/georgia?view=map&when=any&public_land=%5B${String(id)}%5D`);
  const canvas = page.locator('canvas.maplibregl-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  const map = page.locator('[data-rendered-outlines]');
  await expect(map).toHaveAttribute('data-rendered-outlines', '1');
  await expect(map).toHaveAttribute('data-rendered-points', '0');
  if (isPhone(page)) await page.getByRole('button', { name: 'Legend' }).click();
  await expect(page.getByLabel('Map legend')).toContainText('Area boundary');
  await expect(async () => {
    const box = await canvas.boundingBox();
    if (!box) throw new Error('no canvas');
    await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
    await expect(page.getByRole('link', { name: 'Area page' })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 }); // a fit animation may still be moving the outline
  await page.screenshot({ path: `test-results/map-outline-${test.info().project.name}.png` });

  await page.getByRole('link', { name: 'Area page' }).click();
  await expect(page).toHaveURL(new RegExp(`/hunt/georgia/area/${String(id)}-[a-z-]+$`));
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
});

test('the area map expands to fill the window on any screen, and Escape shrinks it back', async ({ page, request }) => {
  const id = await landId(request);
  await page.goto(`/hunt/georgia/area/${String(id)}?season=2026`);
  await expect(page.locator('[data-map-idle="true"]')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Expand map' }).click();
  const dialog = page.getByRole('dialog', { name: `${LAND} map` });
  await expect(dialog).toBeVisible();
  const viewport = page.viewportSize();
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      return box && viewport ? [Math.round(box.width), Math.round(box.height)] : null;
    })
    .toEqual([viewport?.width, viewport?.height]);
  // The map itself resizes to the window, and draws there.
  const canvas = page.locator('canvas.maplibregl-canvas');
  await expect.poll(async () => Math.round((await canvas.boundingBox())?.width ?? 0)).toBe(viewport?.width);
  await expect(page.locator('[data-map-idle="true"]')).toBeVisible({ timeout: 30_000 }); // drawn at the new size
  if (!isPhone(page)) await page.screenshot({ path: 'test-results/area-map-expanded-desktop.png' });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Expand map' })).toBeFocused();
});

test('marks a land with feral hogs and lists its hog hunts, kept out of the search until Feral Hog is picked', async ({
  page,
  request,
}) => {
  const land = 'Big Hammock WMA'; // on the owner's list (seed/feral-hogs.json)
  const id = await landId(request, land);
  await page.goto(`/hunt/georgia/area/${String(id)}?season=2026`);
  await expect(page.getByRole('heading', { level: 1, name: land })).toBeVisible();
  await expect(page.getByText('Feral hogs', { exact: true })).toBeVisible(); // the summary's badge
  const hogs = page.getByRole('region', { name: /^Feral hogs · \d+ hunts?$/ });
  const toggle = hogs.getByRole('button', { name: /^Feral hogs · / });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(hogs.getByText(/^During .+ seasons?$/).first()).toBeVisible();
  if (!isPhone(page)) {
    // The desktop content scrolls inside its own panel: bring the section to the top of it.
    await hogs.evaluate((el) => {
      el.scrollIntoView({ block: 'start' });
    });
    await page.screenshot({ path: 'test-results/area-feral-hogs-desktop.png' });
  }

  // The search leaves rule-made hog hunts out unless Feral Hog is picked.
  const search = async (animal?: string): Promise<{ hog_rule: unknown }[]> => {
    const res = await request.post('/api/hunts/search', {
      data: { season: ['2026'], public_land: [String(id)], limit: 1000, ...(animal ? { animal: [animal] } : {}) },
    });
    return ((await res.json()) as { hunts: { hog_rule: unknown }[] }).hunts;
  };
  expect((await search()).some((h) => h.hog_rule !== null)).toBe(false);
  expect((await search('Feral Hog')).some((h) => h.hog_rule !== null)).toBe(true);

  await hogs.getByRole('link', { name: 'Feral hog hunts here in the search' }).click();
  await expect(page).toHaveURL(/animal=/);
  await expect(page.getByText(/^During .+ seasons?$/).first()).toBeVisible();
});

test('an unknown area says so', async ({ page }) => {
  await page.goto('/hunt/georgia/area/999999');
  await expect(page.getByText("We don't know this area")).toBeVisible();
});
