/**
 * Small map sums for trips (pure): which of the trip's areas holds a point, and the box around a trip's places.
 * Only the areas already loaded for the trip's map are asked: the API stores the real answer when a pin is saved.
 */
import type { Geometry, Position } from 'geojson';

function inRing(ring: readonly Position[], lon: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi = 0, yi = 0] = ring[i] ?? [];
    const [xj = 0, yj = 0] = ring[j] ?? [];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inPolygon(rings: readonly (readonly Position[])[], lon: number, lat: number): boolean {
  const [outer, ...holes] = rings;
  return outer !== undefined && inRing(outer, lon, lat) && !holes.some((h) => inRing(h, lon, lat));
}

/** Whether a polygon or multipolygon holds the point (a hole is outside). Other geometries hold nothing. */
export function holds(geometry: Geometry, lon: number, lat: number): boolean {
  if (geometry.type === 'Polygon') return inPolygon(geometry.coordinates, lon, lat);
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates.some((p) => inPolygon(p, lon, lat));
  }
  return false;
}

/** The name of the first area whose outline holds the point, else null. */
export function areaAt(
  areas: readonly { readonly name: string; readonly outline: readonly Geometry[] }[],
  lon: number,
  lat: number,
): string | null {
  return areas.find((a) => a.outline.some((g) => holds(g, lon, lat)))?.name ?? null;
}

export type Box = [number, number, number, number];

/** The box around some points, padded so a single point still makes a box; null for none. */
export function boxAround(points: readonly (readonly [number, number])[], pad = 0.01): Box | null {
  if (points.length === 0) return null;
  let [west, south, east, north] = [180, 90, -180, -90];
  for (const [lon, lat] of points) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return [west - pad, south - pad, east + pad, north + pad];
}

/** Two boxes as one; either may be missing. */
export function joinBoxes(a: Box | null, b: Box | null): Box | null {
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** Metres per screen pixel at a latitude and zoom (MapLibre's 512 px tiles). */
export function metresPerPixel(lat: number, zoom: number): number {
  return (40_075_016.686 * Math.cos(lat * (Math.PI / 180))) / (512 * 2 ** zoom);
}
