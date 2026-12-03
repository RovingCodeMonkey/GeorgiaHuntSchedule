import { describe, expect, it } from 'vitest';
import type { FilledShape } from '../../src/domain/zone-map.js';
import { isZoneMapPage, readZoneMap } from '../../src/parser/zone-map.js';

const square = (fill: string, x: number, y: number, size: number): FilledShape => ({
  fill,
  rings: [
    [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
    ],
  ],
});

const spec = { legend: ['Cyan', 'Green'], counties: ['Fannin', 'Bibb', 'McIntosh', 'Lost'], locationName: 'Zone $1' };

describe('readZoneMap', () => {
  it('gives each county the legend colour nearest its fill, from the smallest shape under its name', () => {
    const shapes = [
      square('#0a0a0a', 0, 0, 1000), // page background
      square('#5a99d1', 10, 10, 20), // Cyan swatch
      square('#627a30', 10, 40, 20), // Green swatch
      square('#5b98d0', 100, 100, 50), // Fannin, a slightly different cyan
      square('#7c8331', 200, 100, 50), // Bibb, a lighter green than its swatch
      square('#7c8331', 300, 100, 50), // McIntosh
    ];
    const words = [
      { text: 'Cyan', x: 20, y: 20 },
      { text: 'Green', x: 20, y: 50 },
      { text: 'Fannin', x: 125, y: 125 },
      { text: 'Bibb', x: 225, y: 125 },
      { text: 'Mcintosh', x: 325, y: 125 }, // booklet spelling
    ];
    const result = readZoneMap(shapes, words, spec);
    expect(result.zones).toEqual([
      { name: 'Cyan', color: '#5a99d1', locationName: 'Zone Cyan', counties: ['Fannin'] },
      { name: 'Green', color: '#627a30', locationName: 'Zone Green', counties: ['Bibb', 'McIntosh'] },
    ]);
    expect(result.missing).toEqual(['Lost']);
    expect(result.doubtful).toEqual([]);
  });

  it('reports a county whose colour is far from every legend colour', () => {
    const shapes = [square('#5a99d1', 0, 0, 10), square('#627a30', 0, 20, 10), square('#ff0000', 50, 50, 10)];
    const words = [
      { text: 'Cyan', x: 5, y: 5 },
      { text: 'Green', x: 5, y: 25 },
      { text: 'Bibb', x: 55, y: 55 },
    ];
    expect(readZoneMap(shapes, words, spec).doubtful).toEqual(['Bibb']);
  });

  it('recognises the map page by its legend and county names', () => {
    expect(isZoneMapPage(['Cyan', 'Green', 'Fannin', 'Bibb', 'Mcintosh', 'Lost'], spec)).toBe(true);
    expect(isZoneMapPage(['Cyan', 'Fannin', 'Bibb', 'Mcintosh', 'Lost'], spec)).toBe(false);
    expect(isZoneMapPage(['Cyan', 'Green', 'Fannin'], spec)).toBe(false);
  });
});
