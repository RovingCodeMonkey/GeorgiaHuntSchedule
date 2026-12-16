import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PdfError } from '../../../src/domain/errors.js';
import { readGeoMap, readMapImage } from '../../../src/infra/pdf/geo-raster.js';
import { filledPolygons, legendColor, mapAreaName, mapNote } from '../../../src/services/corps-maps.js';
import { CORNERS, FRAME, IMAGE, geoPdf, plainPdf } from '../../helpers/geo-pdf.js';

describe('readGeoMap', () => {
  it('reads the raster over the frame and its corner coordinates', async () => {
    const page = await readGeoMap(await geoPdf());
    expect(page.frame).toEqual(FRAME);
    expect([page.raster.width, page.raster.height]).toEqual([IMAGE.width, IMAGE.height]);
    expect(page.raster.toLonLat(0, 0)).toEqual([expect.closeTo(CORNERS.west, 9), expect.closeTo(CORNERS.north, 9)]);
    expect(page.raster.toLonLat(IMAGE.width, IMAGE.height)).toEqual([
      expect.closeTo(CORNERS.east, 9),
      expect.closeTo(CORNERS.south, 9),
    ]);
    // Pixel (10, 5) is the tan block's top-left; (0, 0) is white.
    expect([...page.raster.rgb.slice(0, 3)]).toEqual([255, 255, 255]);
    const k = (5 * IMAGE.width + 10) * 3;
    expect([...page.raster.rgb.slice(k, k + 3)]).toEqual([0xfc, 0xed, 0xcc]);
  });

  it('refuses a PDF without a georeferenced viewport', async () => {
    await expect(readGeoMap(await plainPdf())).rejects.toBeInstanceOf(PdfError);
  });
});

describe('readMapImage', () => {
  it('reads a PDF page’s image as pixels, without coordinates', async () => {
    const image = await readMapImage(await geoPdf());
    expect([image.width, image.height]).toEqual([IMAGE.width, IMAGE.height]);
    const k = (5 * IMAGE.width + 10) * 3;
    expect([...image.rgb.slice(k, k + 3)]).toEqual([0xfc, 0xed, 0xcc]);
  });

  it('reads a PNG file as it is', async () => {
    // 3 × 2: red, green, blue / white, black, grey.
    const pixels = [
      [255, 0, 0, 0, 255, 0, 0, 0, 255],
      [255, 255, 255, 0, 0, 0, 128, 128, 128],
    ];
    const image = await readMapImage(png(3, pixels));
    expect([image.width, image.height]).toEqual([3, 2]);
    expect([...image.rgb]).toEqual(pixels.flat());
  });

  it('refuses a file that is no map', async () => {
    await expect(readMapImage(new TextEncoder().encode('hello'))).rejects.toBeInstanceOf(PdfError);
  });
});

/** A minimal RGB PNG. */
function png(width: number, rows: readonly (readonly number[])[]): Uint8Array {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes: Buffer): number => {
    let c = 0xffffffff;
    for (const b of bytes) c = (crcTable[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(rows.length, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const raw = Buffer.concat(rows.map((row) => Buffer.from([0, ...row])));
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

describe('a Corps hunting map', () => {
  it('names the area from the title and finds the legend’s colour', async () => {
    const page = await readGeoMap(await geoPdf());
    expect(mapAreaName(page.words)).toBe('Test Point');
    // The black box above is nearer the legend's word line than nothing, but greys are never swatches.
    expect(legendColor(page.swatches, page.words)).toBe('#fcedcc');
    expect(mapNote(page)).toBeNull();
  });

  it('reads a note printed under the frame', async () => {
    const page = await readGeoMap(await geoPdf({ note: 'Deer Hunting Archery Only' }));
    expect(mapNote(page)).toBe('Deer Hunting Archery Only');
  });

  it('traces the area in the legend’s colour, closing the road across it', async () => {
    const page = await readGeoMap(await geoPdf());
    const polygons = filledPolygons(page.raster, '#fcedcc');
    // The block, then the one-pixel speck (a pixel is a large piece at this scale).
    expect(polygons).toHaveLength(2);
    const [block] = polygons;
    expect(block).toHaveLength(1); // no hole where the road was
    const ring = block?.[0] ?? [];
    const lons = ring.map((p) => p[0]);
    const lats = ring.map((p) => p[1]);
    const lonAt = (col: number): number => CORNERS.west + ((CORNERS.east - CORNERS.west) * col) / IMAGE.width;
    const latAt = (row: number): number => CORNERS.north - ((CORNERS.north - CORNERS.south) * row) / IMAGE.height;
    expect(Math.min(...lons)).toBeCloseTo(lonAt(10), 6);
    expect(Math.max(...lons)).toBeCloseTo(lonAt(30), 6);
    expect(Math.max(...lats)).toBeCloseTo(latAt(5), 6);
    expect(Math.min(...lats)).toBeCloseTo(latAt(20), 6);
    // Closed, and anticlockwise as GeoJSON wants an outer ring.
    expect(ring[0]).toEqual(ring.at(-1));
    let twice = 0;
    for (let i = 0; i + 1 < ring.length; i++) {
      const [x1 = 0, y1 = 0] = ring[i] ?? [];
      const [x2 = 0, y2 = 0] = ring[i + 1] ?? [];
      twice += x1 * y2 - x2 * y1;
    }
    expect(twice).toBeGreaterThan(0);
  });

  it('finds nothing in a colour the map doesn’t use', async () => {
    const page = await readGeoMap(await geoPdf());
    expect(filledPolygons(page.raster, '#123456')).toEqual([]);
  });
});
