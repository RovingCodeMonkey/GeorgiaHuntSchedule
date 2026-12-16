import { describe, expect, it } from 'vitest';
import { closeMask, signedArea, traceMask, type Mask } from '../../src/lib/trace.js';

/** A mask from rows of `#` (inside) and `.` (outside). */
function mask(rows: readonly string[]): Mask {
  const width = rows[0]?.length ?? 0;
  const data = new Uint8Array(width * rows.length);
  rows.forEach((row, y) => {
    row.split('').forEach((c, x) => {
      data[y * width + x] = c === '#' ? 1 : 0;
    });
  });
  return { width, height: rows.length, data };
}

function area(rings: readonly (readonly [number, number])[][]): number {
  return rings.reduce((sum, r) => sum + Math.abs(signedArea(r as [number, number][])), 0);
}

describe('traceMask', () => {
  it('traces a block as one clockwise ring of its four corners', () => {
    const polygons = traceMask(mask(['....', '.##.', '.##.', '....']));
    expect(polygons).toHaveLength(1);
    expect(polygons[0]?.outer).toEqual([
      [1, 1],
      [3, 1],
      [3, 3],
      [1, 3],
    ]);
    expect(polygons[0]?.holes).toEqual([]);
  });

  it('keeps a hole with its region', () => {
    const polygons = traceMask(mask(['#####', '#...#', '#...#', '#####']));
    expect(polygons).toHaveLength(1);
    const [p] = polygons;
    expect(p?.holes).toHaveLength(1);
    expect(area([p?.outer ?? []])).toBe(20);
    expect(area(p?.holes ?? [])).toBe(6);
    expect(signedArea(p?.holes[0] ?? [])).toBeLessThan(0);
  });

  it('keeps cells touching only at a corner apart', () => {
    const polygons = traceMask(mask(['#.', '.#']));
    expect(polygons).toHaveLength(2);
    expect(polygons.every((p) => area([p.outer]) === 1)).toBe(true);
  });

  it('traces an L shape and an island inside a hole', () => {
    const polygons = traceMask(mask(['#######', '#.....#', '#..#..#', '#.....#', '#######', '##.....', '##.....']));
    expect(polygons).toHaveLength(2);
    const big = polygons.find((p) => p.holes.length === 1);
    expect(area([big?.outer ?? []]) - area(big?.holes ?? [])).toBe(35 - 15 + 4);
    expect(polygons.find((p) => p.holes.length === 0 && area([p.outer]) === 1)).toBeDefined();
  });

  it('traces a cell on the mask edge', () => {
    expect(traceMask(mask(['#']))[0]?.outer).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]);
  });
});

describe('closeMask', () => {
  it('fills a line one cell wide across a region and keeps its edge', () => {
    const closed = closeMask(mask(['.....', '.#.#.', '.#.#.', '.#.#.', '.....']), 1);
    expect([...closed.data].join('')).toBe([...mask(['.....', '.###.', '.###.', '.###.', '.....']).data].join(''));
  });

  it('leaves the mask alone with no radius', () => {
    const m = mask(['#.', '.#']);
    expect(closeMask(m, 0)).toBe(m);
  });
});
