import { createCanvas, loadImage } from '@napi-rs/canvas';
import { PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_PIXELS, MAX_PAGE_PIXELS, pdfPageRenderer } from '../../../src/infra/pdf/page-pictures.js';

const SIDE = 100;

/** Adds a page filled by one black image of this size: a few hundred bytes, however large it is once unpacked. */
function addImagePage(doc: PDFDocument, width: number, height: number): void {
  const page = doc.addPage([SIDE, SIDE]);
  const image = doc.context.flateStream(new Uint8Array(Math.ceil(width / 8) * height), {
    Type: 'XObject',
    Subtype: 'Image',
    Width: width,
    Height: height,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 1,
  });
  page.node.setXObject(PDFName.of('Big'), doc.context.register(image));
  const draw = doc.context.flateStream(`q ${String(SIDE)} 0 0 ${String(SIDE)} 0 0 cm /Big Do Q`);
  page.node.addContentStream(doc.context.register(draw));
}

/** How light the middle of each page came out (0 black, 255 white), and the errors of those not drawn. */
async function draw(doc: PDFDocument): Promise<{ light: Record<number, number>; errors: Record<number, string> }> {
  const light: Record<number, number> = {};
  const errors: Record<number, string> = {};
  await pdfPageRenderer({ scale: 1 }).drawPages(
    await doc.save(),
    async (page, { webp, width, height }) => {
      const context = createCanvas(width, height).getContext('2d');
      context.drawImage(await loadImage(Buffer.from(webp)), 0, 0);
      light[page] = context.getImageData(width / 2, height / 2, 1, 1).data[0] ?? -1;
    },
    (page, error) => {
      errors[page] = String(error);
    },
  );
  return { light, errors };
}

describe('pdfPageRenderer', () => {
  it('refuses a page too large to draw, and draws the ones around it', async () => {
    const doc = await PDFDocument.create();
    const side = Math.sqrt(MAX_PAGE_PIXELS);
    addImagePage(doc, SIDE, SIDE);
    doc.addPage([side, side + 1]);
    addImagePage(doc, SIDE, SIDE);
    const { light, errors } = await draw(doc);
    expect(errors).toEqual({ 2: 'Error: The page is too large to draw' });
    expect(Object.keys(light)).toEqual(['1', '3']);
  });

  it('leaves out an image too large to unpack, and draws the rest', async () => {
    const doc = await PDFDocument.create();
    addImagePage(doc, 1000, MAX_IMAGE_PIXELS / 1000 + 1);
    addImagePage(doc, 1000, 1000);
    const { light, errors } = await draw(doc);
    expect(errors).toEqual({});
    expect(light[1]).toBeGreaterThan(250);
    expect(light[2]).toBeLessThan(5);
  });
});
