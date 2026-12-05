/**
 * Small geometry helpers for distance search (pure, no database).
 * Coordinates follow GeoJSON: [longitude, latitude], WGS84 degrees.
 */
import turfBbox from '@turf/bbox';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import turfDistance from '@turf/distance';
import { point } from '@turf/helpers';
import { pointToPolygonDistance } from '@turf/point-to-polygon-distance';
import type { LandGeometry } from '../domain/stores.js';

/** Statute miles per degree of latitude (and of longitude at the equator). */
const MILES_PER_DEGREE = 69.0;

export interface Bounds {
  readonly minLon: number;
  readonly minLat: number;
  readonly maxLon: number;
  readonly maxLat: number;
}

/**
 * Lat/lon box that contains every point within `radiusMiles` of (lat, lon).
 * Longitude degrees shrink with latitude, so the box widens east–west.
 */
export function searchBox(lat: number, lon: number, radiusMiles: number): Bounds {
  const dLat = radiusMiles / MILES_PER_DEGREE;
  const cosLat = Math.max(Math.cos((lat * Math.PI) / 180), 0.01); // avoid blow-up near the poles
  const dLon = radiusMiles / (MILES_PER_DEGREE * cosLat);
  return { minLat: lat - dLat, maxLat: lat + dLat, minLon: lon - dLon, maxLon: lon + dLon };
}

/** Bounding box of a geometry. */
export function geometryBounds(geometry: LandGeometry): Bounds {
  const [minLon = 0, minLat = 0, maxLon = 0, maxLat = 0] = turfBbox(geometry);
  return { minLon, minLat, maxLon, maxLat };
}

/** Great-circle miles from a point to a geometry: 0 inside a polygon, else to the nearest edge or point. */
export function distanceMiles(lat: number, lon: number, geometry: LandGeometry): number {
  const from = point([lon, lat]);
  switch (geometry.type) {
    case 'Point':
      return turfDistance(from, geometry.coordinates, { units: 'miles' });
    case 'MultiPoint':
      return Math.min(...geometry.coordinates.map((c) => turfDistance(from, c, { units: 'miles' })));
    case 'Polygon':
    case 'MultiPolygon':
      // Negative inside the polygon (signed distance); inside means 0 miles away.
      return Math.max(0, pointToPolygonDistance(from, geometry, { units: 'miles' }));
  }
}

type Ring = readonly (readonly number[])[];

/** Planar area of a ring in square degrees (shoelace): enough to rank a land's polygons. */
function ringArea(ring: Ring): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1 = 0, y1 = 0] = ring[i] ?? [];
    const [x2 = 0, y2 = 0] = ring[i + 1] ?? [];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

/** Samples per side when the box centre falls outside the polygon. */
const INTERIOR_GRID = 24;

/**
 * A point inside a land's polygons, for its map pin: the centre of the largest polygon's box when it
 * lies inside, else the grid sample nearest that centre that does (a crescent's or a river
 * corridor's centre can fall outside). Null without polygons.
 */
export function interiorPoint(polygons: readonly (readonly Ring[])[]): { lat: number; lon: number } | null {
  let largest: readonly Ring[] | null = null;
  let largestArea = -1;
  for (const p of polygons) {
    const area = p[0] ? ringArea(p[0]) : 0;
    if (area > largestArea) [largest, largestArea] = [p, area];
  }
  const outer = largest?.[0];
  if (!largest || !outer || outer.length === 0) return null;
  const shape = { type: 'Polygon' as const, coordinates: largest.map((r) => r.map(([x = 0, y = 0]) => [x, y])) };
  const lons = outer.map(([x = 0]) => x);
  const lats = outer.map(([, y = 0]) => y);
  const [west, east, south, north] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  const [cx, cy] = [(west + east) / 2, (south + north) / 2];
  if (booleanPointInPolygon([cx, cy], shape)) return { lat: cy, lon: cx };
  let best: { lat: number; lon: number; d: number } | null = null;
  for (let i = 0; i <= INTERIOR_GRID; i++) {
    for (let j = 0; j <= INTERIOR_GRID; j++) {
      const lon = west + ((east - west) * i) / INTERIOR_GRID;
      const lat = south + ((north - south) * j) / INTERIOR_GRID;
      const d = (lon - cx) ** 2 + (lat - cy) ** 2;
      if ((!best || d < best.d) && booleanPointInPolygon([lon, lat], shape)) best = { lat, lon, d };
    }
  }
  if (best) return { lat: best.lat, lon: best.lon };
  const [lon = cx, lat = cy] = outer[0] ?? [];
  return { lat, lon };
}
