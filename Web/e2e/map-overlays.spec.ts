import { expect, test, type Locator, type Page } from '@playwright/test';

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('not on screen');
  return box;
}

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The scale, the attribution and the legend: none covers another, and the legend stays off the map's top half. */
async function expectCornersClear(page: Page, legend: Locator): Promise<void> {
  const canvas = await boxOf(page.locator('canvas.maplibregl-canvas'));
  const scale = await boxOf(page.locator('.maplibregl-ctrl-scale'));
  const attribution = await boxOf(page.locator('.maplibregl-ctrl-attrib'));
  const key = await boxOf(legend);
  expect(overlaps(scale, attribution)).toBe(false);
  expect(overlaps(key, attribution)).toBe(false);
  expect(overlaps(key, scale)).toBe(false);
  // North Georgia is the top of the map: the legend sits in the bottom half.
  expect(key.y).toBeGreaterThan(canvas.y + canvas.height / 2);
}

test.describe('on a 390px phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the hunt map keeps its scale, attribution and legend apart, below North Georgia', async ({ page }) => {
    await page.goto('/hunt/georgia?view=map&when=any');
    await expect(page.locator('[data-rendered-points]')).not.toHaveAttribute('data-rendered-points', '0', {
      timeout: 30_000,
    });
    await page.getByRole('button', { name: 'Legend', exact: true }).click();
    await expectCornersClear(page, page.getByLabel('Map legend'));
    await page.screenshot({ path: 'test-results/map-corners-phone.png' });
  });

  test('the county map keeps its corners apart, and a popup near the top edge opens inside the map', async ({
    page,
  }) => {
    await page.goto('/hunt/georgia?scope=statewide&view=map&when=any');
    const map = page.locator('[data-map-idle="true"]');
    await expect(map).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Legend', exact: true }).click();
    await expectCornersClear(
      page,
      page.getByRole('combobox', { name: 'Map shows' }).locator('xpath=ancestor::*[contains(@class, "legend")][1]'),
    );
    await page.getByRole('button', { name: 'Hide legend' }).click();

    // Dragged up 150px, North Georgia's counties reach the top edge: a popup there opens downward. Where
    // the state's edge lands varies a little, so walk down from the top (right of the base map switch,
    // left of the zoom buttons) to the first county.
    const canvas = page.locator('canvas.maplibregl-canvas');
    const frame = await boxOf(canvas);
    await page.mouse.move(frame.x + 200, frame.y + 400);
    await page.mouse.down();
    await page.mouse.move(frame.x + 200, frame.y + 250, { steps: 15 });
    await page.mouse.up();
    const popup = page.locator('.maplibregl-popup');
    const firstCounty = async (): Promise<number | null> => {
      for (let y = 20; y <= 110; y += 15) {
        await canvas.click({ position: { x: 200, y } });
        const opened = await popup.waitFor({ state: 'visible', timeout: 1_000 }).then(
          () => true,
          () => false,
        );
        if (opened) return y;
      }
      return null;
    };
    let clickedAt = 0;
    await expect(async () => {
      const y = await firstCounty();
      expect(y).not.toBeNull();
      clickedAt = y ?? 0;
    }).toPass({ timeout: 40_000 });
    const box = await boxOf(popup);
    // Opening upward, it would have left the map: the test means something.
    expect(box.height + 8).toBeGreaterThan(clickedAt);
    expect(box.y).toBeGreaterThanOrEqual(frame.y);
    expect(box.y + box.height).toBeLessThanOrEqual(frame.y + frame.height);
    await page.screenshot({ path: 'test-results/map-popup-top-phone.png' });
  });
});
