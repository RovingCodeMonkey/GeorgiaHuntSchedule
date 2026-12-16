import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;

// Each zoom step waits for the software-WebGL map to settle (and the base map's tiles to load).
test.describe.configure({ timeout: 150_000 });

/** A seeded public land's id and its outline's fit zoom (the zoom its name has faded by). */
async function landWithOutline(request: APIRequestContext, name: string): Promise<{ id: number; fitZoom: number }> {
  const filters = (await (await request.get('/api/hunts/filters?season=2026')).json()) as {
    publicLands: { id: number; name: string }[];
  };
  const id = filters.publicLands.find((l) => l.name === name)?.id;
  if (id === undefined) throw new Error(`${name} is not in the seeded data`);
  const outlines = (await (await request.get('/api/public-lands/outlines')).json()) as {
    features: { id: number; properties: { fit_zoom: number | null } }[];
  };
  const fitZoom = outlines.features.find((f) => f.id === id)?.properties.fit_zoom;
  if (fitZoom === undefined || fitZoom === null) throw new Error(`${name} has no outline`);
  return { id, fitZoom };
}

/** The map's labels as the Web buckets them (`fadeBucket` in src/map/labels.ts). */
const fadeBucket = (fitZoom: number): number => Math.min(16, Math.max(10.5, Math.round(fitZoom * 2) / 2));

/** Presses the map's Zoom in (one step each) until the map has settled at `zoom` or closer. */
async function zoomTo(page: Page, map: Locator, zoom: number): Promise<void> {
  const zoomIn = page.getByRole('button', { name: 'Zoom in' });
  for (let i = 0; i < 10; i++) {
    const now = await map.getAttribute('data-map-zoom');
    if (Number(now) >= zoom) return;
    await zoomIn.click();
    await expect(map).not.toHaveAttribute('data-map-zoom', now ?? '', { timeout: 10_000 });
  }
}

const labelsOf = async (map: Locator): Promise<number[]> =>
  ((await map.getAttribute('data-visible-labels')) ?? '').split(',').filter(Boolean).map(Number);

test('names an area inside its outline and fades the name as the area fills the map', async ({ page, request }) => {
  const name = 'Blanton Creek WMA';
  const { id, fitZoom } = await landWithOutline(request, name);
  await page.goto(`/?view=map&when=any&public_land=%5B${String(id)}%5D`);
  const canvas = page.locator('canvas.maplibregl-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  const map = page.locator('[data-visible-labels]');
  await expect(map).toHaveAttribute('data-rendered-outlines', '1', { timeout: 60_000 });
  // The fit lands past the clusters and short of the land's fit zoom: its name shows.
  await expect.poll(() => labelsOf(map), { timeout: 20_000 }).toContain(id);
  if (isPhone(page)) await page.screenshot({ path: 'test-results/map-labels-phone.png' });

  // The name takes no clicks: a click on the area (its name is near the middle) opens the popup.
  await expect(async () => {
    const box = await canvas.boundingBox();
    if (!box) throw new Error('no canvas');
    await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
    await expect(page.getByRole('link', { name: 'Area page' })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await page.locator('.maplibregl-popup-close-button').click();
  // Off the map, so the area isn't hovered (a hovered name lasts a step longer).
  await page.mouse.move(1, 1);

  await zoomTo(page, map, fadeBucket(fitZoom));
  await expect.poll(() => labelsOf(map), { timeout: 20_000 }).not.toContain(id);
  await page.screenshot({ path: `test-results/map-label-faded-${test.info().project.name}.png` });
});

test('names several north Georgia areas at once', async ({ page }) => {
  // The WMAs within 15 miles of Ellijay, seen from zoom 10.
  await page.goto('/?view=map&when=any&near=34.7,-84.4&radius_miles=15&location_type=%5B%22WMA%22%5D');
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible({ timeout: 30_000 });
  const map = page.locator('[data-visible-labels]');
  await expect(map).not.toHaveAttribute('data-rendered-outlines', '0', { timeout: 60_000 });
  await zoomTo(page, map, 10);
  await expect.poll(async () => (await labelsOf(map)).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(3);
  if (!isPhone(page)) await page.screenshot({ path: 'test-results/map-labels-desktop.png' });
});
