import { describe, expect, it } from 'vitest';
import { PdfError } from '../../../src/domain/errors.js';
import { readGeoMap } from '../../../src/infra/pdf/geo-raster.js';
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
