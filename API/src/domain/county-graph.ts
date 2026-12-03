/**
 * County geometry for zones defined in words: "Carroll, Fulton, …, Hart and all counties north".
 * The listed counties form the zone's southern edge; the counties north of it are the ones
 * reached from the state's northernmost county without crossing a listed county.
 */
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';

export type CountyOutlines = FeatureCollection<Polygon | MultiPolygon, { readonly name: string }>;

/** Case- and space-insensitive county key ("DeKalb" = "Dekalb"). */
export function countyKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Counties that share a border, by Census name. Neighbours share at least one outline edge
 * (the same two consecutive points): the outlines come from one topology, so shared borders
 * have identical points, and counties meeting only at a corner are not neighbours.
 */
export function countyNeighbours(outlines: CountyOutlines): Map<string, Set<string>> {
  const neighbours = new Map<string, Set<string>>();
  const edgeOwner = new Map<string, string>();
  for (const feature of outlines.features) {
    const name = feature.properties.name;
    neighbours.set(name, neighbours.get(name) ?? new Set());
    for (const ring of rings(feature.geometry)) {
      for (let i = 1; i < ring.length; i++) {
        const a = String(ring[i - 1]);
        const b = String(ring[i]);
        const edge = a < b ? `${a}|${b}` : `${b}|${a}`;
        const owner = edgeOwner.get(edge);
        if (owner === undefined) edgeOwner.set(edge, name);
        else if (owner !== name) {
          neighbours.get(name)?.add(owner);
          neighbours.get(owner)?.add(name);
        }
      }
    }
  }
  return neighbours;
}

export interface CountiesNorth {
  /** The listed counties and every county north of them (Census names, sorted). */
  readonly counties: string[];
  /** Listed names that aren't counties. */
  readonly unknown: string[];
}

/** The listed counties plus every county north of them. */
export function withCountiesNorth(listed: readonly string[], outlines: CountyOutlines): CountiesNorth {
  const byKey = new Map(outlines.features.map((f) => [countyKey(f.properties.name), f.properties.name]));
  const edge = new Set<string>();
  const unknown: string[] = [];
  for (const name of listed) {
    const census = byKey.get(countyKey(name));
    if (census === undefined) unknown.push(name);
    else edge.add(census);
  }

  const top = new Map(outlines.features.map((f) => [f.properties.name, northernmost(f.geometry)]));
  const start = [...top].filter(([name]) => !edge.has(name)).sort((a, b) => b[1] - a[1])[0]?.[0];
  const neighbours = countyNeighbours(outlines);
  const north = new Set<string>(start === undefined ? [] : [start]);
  const queue = [...north];
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    for (const next of neighbours.get(name) ?? []) {
      if (edge.has(next) || north.has(next)) continue;
      north.add(next);
      queue.push(next);
    }
  }
  return { counties: [...edge, ...north].sort((a, b) => a.localeCompare(b)), unknown };
}

function rings(geometry: Polygon | MultiPolygon): number[][][] {
  return geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat();
}

function northernmost(geometry: Polygon | MultiPolygon): number {
  let max = -Infinity;
  for (const ring of rings(geometry)) for (const point of ring) max = Math.max(max, point[1] ?? -Infinity);
  return max;
}
