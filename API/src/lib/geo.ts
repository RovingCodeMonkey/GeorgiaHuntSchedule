/**
 * Small geometry helpers for distance search (pure, no database).
 * Coordinates follow GeoJSON: [longitude, latitude], WGS84 degrees.
 */
import turfArea from '@turf/area';
import turfBbox from '@turf/bbox';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import turfDistance from '@turf/distance';
import { point } from '@turf/helpers';
import { pointToPolygonDistance } from '@turf/point-to-polygon-distance';
import type { MultiPolygon, Position } from 'geojson';
import polylabel from 'polylabel';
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

/** A MultiPolygon's part with the largest area (`@turf/area`, square metres), or null without parts. */
function largestPart(shape: MultiPolygon): Position[][] | null {
  let largest: Position[][] | null = null;
  let largestArea = -1;
  for (const part of shape.coordinates) {
    const area = turfArea({ type: 'Polygon', coordinates: part });
    if (area > largestArea) [largest, largestArea] = [part, area];
  }
  return largest;
}

/** Degrees of `polylabel` precision: about 50 m, finer than a label's width at any zoom it shows. */
const LABEL_PRECISION = 0.0005;

/**
 * Where a land's name goes on the map: the point deepest inside its largest part (polylabel's pole of
 * inaccessibility), always inside the shape, unlike a centroid. Longitudes are scaled by the cosine of
 * the part's middle latitude first, so "deepest" is measured on the ground, not in degrees. [lon, lat],
 * rounded to 5 decimals (about 1 m); null without parts.
 */
export function labelPoint(shape: MultiPolygon): [number, number] | null {
  const part = largestPart(shape);
  const outer = part?.[0];
  if (!part || !outer || outer.length === 0) return null;
  const lats = outer.map(([, y = 0]) => y);
  const cos = Math.cos((((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI) / 180);
  const rings = part.map((ring) => ring.map(([x = 0, y = 0]): [number, number] => [x * cos, y]));
  const [x, y] = polylabel(rings, LABEL_PRECISION);
  return [round5(x / cos), round5(y)];
}

function round5(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}

/** A map's world width in pixels at zoom 0 (MapLibre's 512 px tiles). */
const WORLD_PIXELS = 512;
/** How wide (or tall) a land's largest part is on screen when its name has faded away. */
export const FIT_PIXELS = 400;

/** Web Mercator y of a latitude, in fractions of the world's height (0 at the equator). */
function mercatorY(lat: number): number {
  const phi = (lat * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + phi / 2)) / (2 * Math.PI);
}

/**
 * The zoom at which a land's largest part spans `FIT_PIXELS` across (its box's larger side, in Web
 * Mercator), to one decimal: the Web fades the land's name out as the zoom reaches it. Null without
 * parts.
 */
export function fitZoom(shape: MultiPolygon): number | null {
  const part = largestPart(shape);
  if (!part) return null;
  const [west = 0, south = 0, east = 0, north = 0] = turfBbox({ type: 'Polygon', coordinates: part });
  const span = Math.max((east - west) / 360, mercatorY(north) - mercatorY(south));
  if (!(span > 0)) return null;
  return Math.round(Math.log2(FIT_PIXELS / (span * WORLD_PIXELS)) * 10) / 10;
}
