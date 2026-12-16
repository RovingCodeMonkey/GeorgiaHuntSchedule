/**
 * Small geometry helpers for distance search (pure, no database).
 * Coordinates follow GeoJSON: [longitude, latitude], WGS84 degrees.
 */
import turfArea from '@turf/area';
import turfBbox from '@turf/bbox';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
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
  return compiledDistanceMiles(lat, lon, compileGeometry(geometry));
}

/** Earth's mean radius in statute miles (6,371,008.8 m, the radius Turf uses). */
const EARTH_MILES = 3958.7613;
const DEG_TO_RAD = Math.PI / 180;
/** Miles per degree of latitude on that sphere: turns scaled-degree distances into rough miles. */
const MILES_PER_RADIUS_DEGREE = EARTH_MILES * DEG_TO_RAD;
/**
 * How far the flat estimate used to skip a part may run over the true distance. Over Georgia's
 * width it stays well under 1%; 2% plus a tenth of a mile keeps every part that could be closest.
 */
const SKIP_FACTOR = 1.02;
const SKIP_MILES = 0.1;
/**
 * Segments whose flat squared distance is within this factor of the nearest (1% farther) are measured
 * exactly too, plus `NEAR_TIE_DEGREES2` (about 0.07 mi) so points on an edge compare like the rest.
 */
const NEAR_TIE = 1.01 ** 2;
const NEAR_TIE_DEGREES2 = 1e-6;

/** One polygon of a compiled geometry: its box, middle latitude, and rings as flat [lon, lat, …] arrays. */
interface CompiledPart {
  readonly minLon: number;
  readonly minLat: number;
  readonly maxLon: number;
  readonly maxLat: number;
  readonly midLat: number;
  /** The outer ring first, then its holes; each closed (last vertex repeats the first). */
  readonly rings: readonly Float64Array[];
}

/**
 * A geometry prepared for repeated distance checks (`compiledDistanceMiles`): its points and polygon
 * parts as flat `Float64Array`s with each part's box, so a search measures 196 outlines in a few
 * milliseconds instead of most of a second. Build once per stored geometry (`compileGeometry`) and keep it.
 */
export interface CompiledGeometry {
  /** Points as flat [lon, lat, …] pairs (Point and MultiPoint geometries). */
  readonly points: Float64Array;
  readonly parts: readonly CompiledPart[];
}

function flatRing(ring: readonly (readonly number[])[]): Float64Array {
  const out = new Float64Array(ring.length * 2);
  ring.forEach(([x = 0, y = 0], i) => {
    out[i * 2] = x;
    out[i * 2 + 1] = y;
  });
  return out;
}

function compilePart(polygon: readonly (readonly (readonly number[])[])[]): CompiledPart | null {
  const rings = polygon.filter((r) => r.length > 0).map(flatRing);
  const outer = rings[0];
  if (!outer) return null;
  let [minLon, minLat, maxLon, maxLat] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < outer.length; i += 2) {
    const x = outer[i] ?? 0;
    const y = outer[i + 1] ?? 0;
    if (x < minLon) minLon = x;
    if (x > maxLon) maxLon = x;
    if (y < minLat) minLat = y;
    if (y > maxLat) maxLat = y;
  }
  return { minLon, minLat, maxLon, maxLat, midLat: (minLat + maxLat) / 2, rings };
}

/** Prepares a geometry for `compiledDistanceMiles`. */
export function compileGeometry(geometry: LandGeometry): CompiledGeometry {
  switch (geometry.type) {
    case 'Point':
      return { points: flatRing([geometry.coordinates]), parts: [] };
    case 'MultiPoint':
      return { points: flatRing(geometry.coordinates), parts: [] };
    case 'Polygon':
    case 'MultiPolygon': {
      const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
      return { points: new Float64Array(0), parts: polygons.flatMap((p) => compilePart(p) ?? []) };
    }
  }
}

/** Great-circle miles between two points (haversine). */
function haversineMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_MILES * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Ray casting: whether (x, y) lies inside a closed flat ring. */
function inRing(ring: Float64Array, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i] ?? 0;
    const yi = ring[i + 1] ?? 0;
    const xj = ring[j] ?? 0;
    const yj = ring[j + 1] ?? 0;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function insidePart(part: CompiledPart, lon: number, lat: number): boolean {
  if (lon < part.minLon || lon > part.maxLon || lat < part.minLat || lat > part.maxLat) return false;
  const [outer, ...holes] = part.rings;
  return outer !== undefined && inRing(outer, lon, lat) && !holes.some((h) => inRing(h, lon, lat));
}

/** Whether (lon, lat) lies inside a compiled geometry's polygons (outside their holes). */
export function compiledContains(compiled: CompiledGeometry, lon: number, lat: number): boolean {
  return compiled.parts.some((p) => insidePart(p, lon, lat));
}

/**
 * Exact miles from (lat, lon) to the nearest point of a part's rings (outer and holes). Each
 * segment's nearest point is found in flat degrees relative to (lon, lat), longitudes scaled by
 * `cos`; a segment within `NEAR_TIE` of the flat nearest so far is measured exactly, since flat
 * degrees can rank near ties wrongly when the part is far away. Any segment within the band of the
 * final flat nearest was within the band of the nearest so far when it was scanned, so none is missed.
 */
function milesToPart(part: CompiledPart, lon: number, lat: number, cos: number): number {
  let flat = Number.POSITIVE_INFINITY;
  let best = Number.POSITIVE_INFINITY;
  for (const ring of part.rings) {
    let ax = ((ring[0] ?? 0) - lon) * cos;
    let ay = (ring[1] ?? 0) - lat;
    for (let i = 2; i < ring.length; i += 2) {
      const cx = ((ring[i] ?? 0) - lon) * cos;
      const cy = (ring[i + 1] ?? 0) - lat;
      const dx = cx - ax;
      const dy = cy - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
      const px = ax + t * dx;
      const py = ay + t * dy;
      const d2 = px * px + py * py;
      if (d2 < flat) flat = d2;
      if (d2 <= flat * NEAR_TIE + NEAR_TIE_DEGREES2) {
        best = Math.min(best, haversineMiles(lat, lon, lat + py, lon + px / cos));
      }
      ax = cx;
      ay = cy;
    }
  }
  return best;
}

/**
 * Great-circle miles from (lat, lon) to a compiled geometry: 0 inside a polygon (outside its holes),
 * else to the nearest edge (holes' edges included) or point. Parts whose box is already farther than
 * the best so far, or than `maxMiles`, are skipped; a geometry wholly beyond `maxMiles` may then
 * return Infinity rather than its distance. The nearest point is found in flat degrees, longitudes
 * scaled by the cosine of the latitude between the point and the part, and measured exactly.
 */
export function compiledDistanceMiles(
  lat: number,
  lon: number,
  compiled: CompiledGeometry,
  maxMiles = Number.POSITIVE_INFINITY,
): number {
  let best = Number.POSITIVE_INFINITY;
  const { points, parts } = compiled;
  for (let i = 0; i < points.length; i += 2) {
    best = Math.min(best, haversineMiles(lat, lon, points[i + 1] ?? 0, points[i] ?? 0));
  }
  if (compiledContains(compiled, lon, lat)) return 0;
  const limit = maxMiles * SKIP_FACTOR + SKIP_MILES;
  for (const part of parts) {
    const cos = Math.cos(((lat + part.midLat) / 2) * DEG_TO_RAD);
    const dx = Math.max(part.minLon - lon, 0, lon - part.maxLon) * cos;
    const dy = Math.max(part.minLat - lat, 0, lat - part.maxLat);
    const boxMiles = Math.sqrt(dx * dx + dy * dy) * MILES_PER_RADIUS_DEGREE;
    if (boxMiles > limit || boxMiles > best * SKIP_FACTOR + SKIP_MILES) continue;
    best = Math.min(best, milesToPart(part, lon, lat, cos));
  }
  return best;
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
