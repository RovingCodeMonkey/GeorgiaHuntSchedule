import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1440) < 1200;

// Each zoom step waits for the software-WebGL map to settle (and the base map's tiles to load).
test.describe.configure({ timeout: 150_000 });

interface LabelPart {
  point: [number, number];
  fit_zoom: number;
}
interface Outlines {
  features: { id: number; properties: { labels: LabelPart[] } }[];
}

/** A seeded public land's id and its outline's last fit zoom (the zoom its last name has faded by). */
async function landWithOutline(request: APIRequestContext, name: string): Promise<{ id: number; fitZoom: number }> {
  const filters = (await (await request.get('/api/hunts/filters?season=2026')).json()) as {
    publicLands: { id: number; name: string }[];
  };
  const id = filters.publicLands.find((l) => l.name === name)?.id;
  if (id === undefined) throw new Error(`${name} is not in the seeded data`);
  const outlines = (await (await request.get('/api/public-lands/outlines')).json()) as Outlines;
  const labels = outlines.features.find((f) => f.id === id)?.properties.labels ?? [];
  if (labels.length === 0) throw new Error(`${name} has no outline`);
  return { id, fitZoom: Math.max(...labels.map((l) => l.fit_zoom)) };
}

/** The map's labels as the Web buckets them (`fadeBucket` in src/map/labels.ts). */
const fadeBucket = (fitZoom: number): number => Math.min(16, Math.max(11.5, Math.round(fitZoom * 2) / 2));

/** Web Mercator [x, y] of [lon, lat] in world pixels at `zoom` (MapLibre's 512 px tiles). */
function worldPixels([lon, lat]: readonly number[], zoom: number): [number, number] {
  const size = 512 * 2 ** zoom;
  const phi = ((lat ?? 0) * Math.PI) / 180;
  return [(((lon ?? 0) + 180) / 360) * size, ((1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2) * size];
}

/** Where [lon, lat] is on the idle map's canvas, in CSS pixels from its top-left corner. */
async function onCanvas(map: Locator, canvas: Locator, point: readonly number[]): Promise<{ x: number; y: number }> {
  const zoom = Number(await map.getAttribute('data-map-zoom'));
  const center = ((await map.getAttribute('data-map-center')) ?? '').split(',').map(Number);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no canvas');
  const [x, y] = worldPixels(point, zoom);
  const [cx, cy] = worldPixels(center, zoom);
  return { x: box.width / 2 + x - cx, y: box.height / 2 + y - cy };
}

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

const idsIn = async (map: Locator, attribute: string): Promise<number[]> =>
  ((await map.getAttribute(attribute)) ?? '').split(',').filter(Boolean).map(Number);
const labelsOf = (map: Locator): Promise<number[]> => idsIn(map, 'data-visible-labels');
const edgeLabelsOf = (map: Locator): Promise<number[]> => idsIn(map, 'data-visible-edge-labels');

test('names an area inside its outline and fades the name as the area fills the map', async ({ page, request }) => {
  const name = 'Blanton Creek WMA';
  const { id, fitZoom } = await landWithOutline(request, name);
  await page.goto(`/hunt/georgia?view=map&when=any&public_land=%5B${String(id)}%5D`);
  const canvas = page.locator('canvas.maplibregl-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  const map = page.locator('[data-visible-labels]');
  await expect(map).toHaveAttribute('data-rendered-outlines', '1', { timeout: 60_000 });
  // The fit lands past the clusters and short of the land's fit zoom: its name shows.
  await expect.poll(() => labelsOf(map), { timeout: 20_000 }).toContain(id);
  expect(await edgeLabelsOf(map)).toEqual([]);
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

test('names an area along its edge once the name inside has faded', async ({ page, request }) => {
  const { id, fitZoom } = await landWithOutline(request, 'Blanton Creek WMA');
  await page.goto(`/hunt/georgia?view=map&when=any&public_land=%5B${String(id)}%5D`);
  const canvas = page.locator('canvas.maplibregl-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  const map = page.locator('[data-visible-labels]');
  await expect(map).toHaveAttribute('data-rendered-outlines', '1', { timeout: 60_000 });

  // The middle of the outline's longest straight side, kept under the pointer while zooming in: room for the name.
  // (Between the bends of a shoreline there may be none.)
  type Rings = [number, number][][];
  const outlines = (await (await request.get('/api/public-lands/outlines')).json()) as {
    features: {
      id: number;
      geometry: { type: 'Polygon'; coordinates: Rings } | { type: 'MultiPolygon'; coordinates: Rings[] };
    }[];
  };
  const geometry = outlines.features.find((f) => f.id === id)?.geometry;
  if (!geometry) throw new Error('no outline');
  let side: [number, number] = [0, 0];
  let longest = 0;
  for (const ring of geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat()) {
    for (const [i, [lon, lat]] of ring.entries()) {
      const next = ring[i + 1];
      if (!next) continue;
      const length = Math.hypot(next[0] - lon, next[1] - lat);
      if (length <= longest) continue;
      longest = length;
      side = [(lon + next[0]) / 2, (lat + next[1]) / 2];
    }
  }
  // With straight-run edge labels (`symbol-placement: 'line-center'`), Blanton Creek's north side is named at 12.5.
  const goal = Math.max(fadeBucket(fitZoom), 12.5);
  for (let i = 0; i < 20 && Number(await map.getAttribute('data-map-zoom')) < goal; i++) {
    const { x, y } = await onCanvas(map, canvas, side);
    const box = await canvas.boundingBox();
    if (!box) throw new Error('no canvas');
    const before = await map.getAttribute('data-map-zoom');
    await page.mouse.move(box.x + x, box.y + y);
    await page.mouse.wheel(0, -300);
    await expect(map).not.toHaveAttribute('data-map-zoom', before ?? '', { timeout: 10_000 });
  }
  await page.mouse.move(1, 1);
  await expect.poll(() => edgeLabelsOf(map), { timeout: 20_000 }).toContain(id);
  await expect.poll(() => labelsOf(map), { timeout: 20_000 }).not.toContain(id);
  await page.screenshot({ path: `test-results/map-edge-label-${test.info().project.name}.png` });
});

test('names the area under the mouse in the corner', async ({ page, request }) => {
  const { id } = await landWithOutline(request, 'Blanton Creek WMA');
  await page.goto(`/hunt/georgia?view=map&when=any&public_land=%5B${String(id)}%5D`);
  const canvas = page.locator('canvas.maplibregl-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-visible-labels]')).toHaveAttribute('data-rendered-outlines', '1', {
    timeout: 60_000,
  });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no canvas');
  const middle = { x: box.width / 2, y: box.height / 2 };
  const readout = page.locator('[data-hovered-land]');
  if (isPhone(page)) {
    await page.touchscreen.tap(box.x + middle.x, box.y + middle.y);
    await expect(page.getByRole('link', { name: 'Area page' })).toBeVisible({ timeout: 10_000 });
    await page.locator('.maplibregl-popup-close-button').click();
    await expect(readout).toBeHidden();
    return;
  }
  await page.mouse.move(box.x + middle.x, box.y + middle.y, { steps: 3 });
  await expect(readout).toBeVisible();
  await expect(readout).toContainText('Blanton Creek WMA');
  // Clear of the map's own corners.
  const pill = await readout.boundingBox();
  if (!pill) throw new Error('no readout');
  for (const other of ['.maplibregl-ctrl-bottom-right', '.maplibregl-ctrl-top-right', '[aria-label="Map legend"]']) {
    const rect = await page.locator(other).boundingBox();
    if (!rect) throw new Error(`no ${other}`);
    const apart =
      pill.x + pill.width <= rect.x ||
      rect.x + rect.width <= pill.x ||
      pill.y + pill.height <= rect.y ||
      rect.y + rect.height <= pill.y;
    expect(apart, other).toBe(true);
  }
  await page.screenshot({ path: 'test-results/map-readout-desktop.png' });

  // The popup says it all: the corner is empty while it is open.
  await canvas.click({ position: middle });
  await expect(page.getByRole('link', { name: 'Area page' })).toBeVisible({ timeout: 10_000 });
  await expect(readout).toBeHidden();
  await page.locator('.maplibregl-popup-close-button').click();
  await page.mouse.move(box.x + middle.x + 5, box.y + middle.y);
  await expect(readout).toBeVisible();
  await page.mouse.move(1, 1);
  await expect(readout).toBeHidden();
});

test('thickens the edge of the area under the mouse, also after another base map', async ({ page, request }) => {
  test.skip(isPhone(page), 'a phone has no mouse');
  const { id } = await landWithOutline(request, 'Blanton Creek WMA');
  await page.goto(`/hunt/georgia?view=map&when=any&public_land=%5B${String(id)}%5D`);
  const canvas = page.locator('canvas.maplibregl-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  const map = page.locator('[data-visible-labels]');
  /** How much of the map is the WMA green of a solid edge (the fill is a faint tint of it). */
  const green = async (): Promise<number> => {
    const png = (await canvas.screenshot()).toString('base64');
    return page.evaluate(async (data) => {
      // Not `fetch` of a data address, which the site's security policy refuses.
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const picture = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const context = new OffscreenCanvas(picture.width, picture.height).getContext('2d');
      if (!context) throw new Error('no 2d canvas');
      context.drawImage(picture, 0, 0);
      const { data: px } = context.getImageData(0, 0, picture.width, picture.height);
      let count = 0;
      for (let i = 0; i < px.length; i += 4) {
        const [r = 0, g = 0, b = 0] = [px[i], px[i + 1], px[i + 2]];
        if (Math.abs(r - 47) + Math.abs(g - 158) + Math.abs(b - 68) < 24) count += 1;
      }
      return count;
    }, png);
  };
  for (const basemap of ['Streets', 'Topo']) {
    await page.getByText(basemap, { exact: true }).click();
    await page.mouse.move(1, 1);
    await expect(map).toHaveAttribute('data-rendered-outlines', '1', { timeout: 60_000 });
    await expect.poll(green, { timeout: 20_000 }).toBeGreaterThan(0);
    const thin = await green();
    const box = await canvas.boundingBox();
    if (!box) throw new Error('no canvas');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
    await expect.poll(() => canvas.evaluate((c) => c.style.cursor)).toBe('pointer');
    await expect.poll(green, { timeout: 10_000 }).toBeGreaterThan(thin * 1.5);
    await page.screenshot({ path: `test-results/map-hover-${basemap}.png` });
  }
});

test('names several north Georgia areas at once', async ({ page }) => {
  // The WMAs within 15 miles of Ellijay, seen from zoom 10.
  await page.goto('/hunt/georgia?view=map&when=any&near=34.7,-84.4&radius_miles=15&location_type=%5B%22WMA%22%5D');
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible({ timeout: 30_000 });
  const map = page.locator('[data-visible-labels]');
  await expect(map).not.toHaveAttribute('data-rendered-outlines', '0', { timeout: 60_000 });
  await zoomTo(page, map, 10);
  await expect.poll(async () => (await labelsOf(map)).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(3);
  if (!isPhone(page)) await page.screenshot({ path: 'test-results/map-labels-desktop.png' });
});

test('names a far piece of an area, and opens its popup where it was clicked, with the pin off screen', async ({
  page,
  request,
}) => {
  await page.goto('/hunt/georgia?view=map&when=any');
  const canvas = page.locator('canvas.maplibregl-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  const size = await canvas.boundingBox();
  if (!size) throw new Error('no canvas');

  // A land whose second-or-later piece, centred at a zoom that puts the land's pin and biggest piece off
  // screen, still shows its own name there (short of its fade).
  const outlines = (await (await request.get('/api/public-lands/outlines')).json()) as Outlines;
  const points = (await (await request.get('/api/hunts/locations?season=2026&when=any')).json()) as {
    features: { id: number; geometry: { coordinates: [number, number] } }[];
  };
  const pins = new Map(points.features.map((f) => [f.id, f.geometry.coordinates]));
  const offAt = (from: readonly number[], to: readonly number[]): number => {
    const [ax, ay] = worldPixels(from, 0);
    const [bx, by] = worldPixels(to, 0);
    const [dx, dy] = [Math.abs(ax - bx), Math.abs(ay - by)];
    return Math.min(Math.log2((size.width / 2 + 40) / dx), Math.log2((size.height / 2 + 40) / dy));
  };
  let best: { id: number; piece: LabelPart; others: readonly number[][]; zoom: number; margin: number } | null = null;
  for (const f of outlines.features) {
    const pin = pins.get(f.id);
    const [first, ...rest] = f.properties.labels;
    if (!pin || !first) continue;
    for (const piece of rest) {
      const zoom = Math.max(10, offAt(piece.point, pin), offAt(piece.point, first.point));
      const margin = fadeBucket(piece.fit_zoom) - 1 - zoom;
      if (margin > 0.5 && (!best || margin > best.margin))
        best = { id: f.id, piece, others: [pin, first.point], zoom, margin };
    }
  }
  if (!best) throw new Error('no seeded land has a far enough piece');
  const { id, piece, others, zoom } = best;

  await page.goto(`/hunt/georgia?view=map&when=any&public_land=%5B${String(id)}%5D`);
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  const map = page.locator('[data-visible-labels]');
  await expect(map).toHaveAttribute('data-rendered-outlines', '1', { timeout: 60_000 });

  // Wheel-zoom on the piece (MapLibre keeps the point under the pointer) until the rest is off screen.
  const offScreen = async (): Promise<boolean> => {
    for (const p of others) {
      const { x, y } = await onCanvas(map, canvas, p);
      if (x >= 0 && x <= size.width && y >= 0 && y <= size.height) return false;
    }
    return Number(await map.getAttribute('data-map-zoom')) >= zoom - 0.25;
  };
  for (let i = 0; i < 20 && !(await offScreen()); i++) {
    const { x, y } = await onCanvas(map, canvas, piece.point);
    const box = await canvas.boundingBox();
    if (!box) throw new Error('no canvas');
    const before = await map.getAttribute('data-map-zoom');
    await page.mouse.move(box.x + x, box.y + y);
    await page.mouse.wheel(0, -300);
    await expect(map).not.toHaveAttribute('data-map-zoom', before ?? '', { timeout: 10_000 });
  }
  expect(await offScreen()).toBe(true);

  // The piece names its land, though the land's pin and biggest piece are off screen.
  await page.mouse.move(1, 1);
  await expect.poll(() => labelsOf(map), { timeout: 20_000 }).toContain(id);

  // A click on the piece opens the popup there, inside the map.
  const at = await onCanvas(map, canvas, piece.point);
  await canvas.click({ position: at });
  const popup = page.locator('.maplibregl-popup');
  await expect(page.getByRole('link', { name: 'Area page' })).toBeVisible({ timeout: 10_000 });
  const [box, shown] = [await canvas.boundingBox(), await popup.boundingBox()];
  if (!box || !shown) throw new Error('no popup');
  expect(shown.x).toBeGreaterThanOrEqual(box.x - 1);
  expect(shown.y).toBeGreaterThanOrEqual(box.y - 1);
  expect(shown.x + shown.width).toBeLessThanOrEqual(box.x + box.width + 1);
  expect(shown.y + shown.height).toBeLessThanOrEqual(box.y + box.height + 1);
  // Its tip is at the click: the nearest edge of the popup is within the tip and offset (12 px) of it.
  const [cx, cy] = [box.x + at.x, box.y + at.y];
  const gap = Math.hypot(
    Math.max(shown.x - cx, 0, cx - shown.x - shown.width),
    Math.max(shown.y - cy, 0, cy - shown.y - shown.height),
  );
  expect(gap).toBeLessThan(30);
  await page.screenshot({ path: `test-results/map-piece-popup-${test.info().project.name}.png` });
});
