/**
 * A small GeoPDF like the Corps of Engineers' hunting maps: a raster map in a georeferenced viewport
 * (ArcMap's `/VP` with a `/Measure` of corner points), a title, a legend swatch beside "Hunting Area"
 * and a note under the frame.
 */
import { deflateSync } from 'node:zlib';
import { PDFDocument, PDFName, StandardFonts, rgb } from 'pdf-lib';

export const TAN = [0xfc, 0xed, 0xcc] as const;
/** The frame on the page: x 100–500, y 300–600 points. */
export const FRAME = { left: 100, right: 500, bottom: 300, top: 600 } as const;
/** The frame's corners: longitude −85.0 to −84.9, latitude 33.0 to 33.1. */
export const CORNERS = { west: -85.0, east: -84.9, south: 33.0, north: 33.1 } as const;
/** The image: 40 × 30 pixels (10 points a pixel). */
export const IMAGE = { width: 40, height: 30 } as const;

/**
 * The map: white, a tan block over columns 10–29 and rows 5–19, crossed by a black line one pixel
 * wide on row 12 (a road), and a tan speck at column 35, row 25.
 */
export async function geoPdf(options: { note?: string } = {}): Promise<Uint8Array> {
  const pixels = new Uint8Array(IMAGE.width * IMAGE.height * 3).fill(255);
  const paint = (x: number, y: number, color: readonly [number, number, number]): void => {
    const o = (y * IMAGE.width + x) * 3;
    pixels.set(color, o);
  };
  for (let y = 5; y < 20; y++) for (let x = 10; x < 30; x++) paint(x, y, TAN);
  for (let x = 10; x < 30; x++) paint(x, 12, [0, 0, 0]);
  paint(35, 25, TAN);

  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const image = await doc.embedPng(png(IMAGE.width, IMAGE.height, pixels));
  page.drawImage(image, {
    x: FRAME.left,
    y: FRAME.bottom,
    width: FRAME.right - FRAME.left,
    height: FRAME.top - FRAME.bottom,
  });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Test Point Hunting Area', { x: 200, y: 700, size: 20, font });
  page.drawText('Legend', { x: 120, y: 250, size: 12, font });
  page.drawRectangle({ x: 120, y: 200, width: 30, height: 12, color: rgb(0, 0, 0) });
  page.drawRectangle({ x: 120, y: 180, width: 30, height: 12, color: rgb(TAN[0] / 255, TAN[1] / 255, TAN[2] / 255) });
  page.drawText('Hunting Area', { x: 160, y: 182, size: 10, font });
  page.drawText('1,000 500 0 1,000 Feet', { x: 120, y: 120, size: 8, font });
  if (options.note) page.drawText(options.note, { x: 400, y: 220, size: 10, font });
  // ArcMap's viewport: BBox from the top-left corner to the bottom-right; LPTS fractions of it.
  const { west, east, south, north } = CORNERS;
  page.node.set(
    PDFName.of('VP'),
    doc.context.obj([
      {
        Type: 'Viewport',
        BBox: [FRAME.left, FRAME.top, FRAME.right, FRAME.bottom],
        Measure: {
          Type: 'Measure',
          Subtype: 'GEO',
          Bounds: [0, 1, 0, 0, 1, 0, 1, 1],
          GPTS: [south, west, north, west, north, east, south, east],
          LPTS: [0, 1, 0, 0, 1, 0, 1, 1],
        },
      },
    ]),
  );
  return doc.save();
}

/** A PDF without a viewport. */
export async function plainPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  return doc.save();
}

function png(width: number, height: number, data: Uint8Array): Uint8Array {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes: Buffer): number => {
    let c = 0xffffffff;
    for (const b of bytes) c = (table[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, body: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length);
    const typed = Buffer.concat([Buffer.from(type, 'ascii'), body]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(typed));
    return Buffer.concat([length, typed, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per channel
  header[9] = 2; // RGB
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    Buffer.from(data.buffer, data.byteOffset + y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
