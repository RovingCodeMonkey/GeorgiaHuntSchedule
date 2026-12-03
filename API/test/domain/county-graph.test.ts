import { describe, expect, it } from 'vitest';
import { countyNeighbours, withCountiesNorth, type CountyOutlines } from '../../src/domain/county-graph.js';
import { readCountyShapes } from '../../src/infra/data/zone-map-files.js';

/** A 3×3 grid of unit squares, named by row (N, M, S) and column (W, C, E). */
function grid(): CountyOutlines {
  const rows = ['S', 'M', 'N'];
  const cols = ['W', 'C', 'E'];
  return {
    type: 'FeatureCollection',
    features: rows.flatMap((r, y) =>
      cols.map((c, x) => ({
        type: 'Feature' as const,
        properties: { name: `${r}${c}` },
        geometry: {
          type: 'Polygon' as const,
          coordinates: [
            [
              [x, y],
              [x + 1, y],
              [x + 1, y + 1],
              [x, y + 1],
              [x, y],
            ],
          ],
        },
      })),
    ),
  };
}

describe('county graph', () => {
  it('links counties that share an edge, not a corner', () => {
    const neighbours = countyNeighbours(grid());
    expect([...(neighbours.get('MC') ?? [])].sort()).toEqual(['MW', 'ME', 'NC', 'SC'].sort());
    expect(neighbours.get('NW')?.has('MC')).toBe(false);
  });

  it('adds every county north of the listed line, and reports unknown names', () => {
    expect(withCountiesNorth(['mw', 'MC', 'ME', 'Atlantis'], grid())).toEqual({
      counties: ['MC', 'ME', 'MW', 'NC', 'NE', 'NW'],
      unknown: ['Atlantis'],
    });
  });

  it('finds Georgia’s northern bear zone from the booklet’s line of counties', async () => {
    const outlines = await readCountyShapes('seed');
    if (!outlines) throw new Error('seed/ga-counties.geojson is missing');
    const line = ['Carroll', 'Fulton', 'Dekalb', 'Gwinnett', 'Walton', 'Barrow', 'Jackson', 'Madison', 'Hart'];
    const { counties, unknown } = withCountiesNorth(line, outlines);
    expect(unknown).toEqual([]);
    expect(counties).toHaveLength(39);
    expect(counties).toEqual(expect.arrayContaining(['DeKalb', 'Rabun', 'Dade', 'Cobb', 'Douglas', 'Franklin']));
    for (const south of ['Clarke', 'Elbert', 'Rockdale', 'Coweta', 'Bibb']) expect(counties).not.toContain(south);
  });
});
