import { createCanvas, loadImage } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { canvasSharePictures } from '../../src/infra/share-pictures.js';

/** How many pixels of a band of the picture are not its green background. */
async function ink(png: Buffer, top: number, bottom: number): Promise<number> {
  const image = await loadImage(png);
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, top, image.width, bottom - top);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) if ((data[i] ?? 0) > 200) count++;
  return count;
}

describe('canvasSharePictures', () => {
  const pictures = canvasSharePictures();

  it('draws the title and the lines in the bundled font', async () => {
    const png = await pictures.draw({ title: 'Allatoona WMA', lines: ['2026–27 hunting seasons', 'Bartow County'] });
    const image = await loadImage(png);
    expect([image.width, image.height]).toEqual([1200, 630]);
    expect(await ink(png, 60, 200)).toBeGreaterThan(5000);
    expect(await ink(png, 440, 630)).toBeGreaterThan(5000);
    expect(png.byteLength).toBeLessThan(100_000);
  });

  it('keeps the longest names clear of the lines below', async () => {
    const title = 'Altamaha WMA— Buffalo Swamp, Lewis Island, and McGowan Lake Tracts and Another Long Name Beside It';
    expect(await ink(await pictures.draw({ title, lines: [] }), 420, 630)).toBe(0);
  });
});
