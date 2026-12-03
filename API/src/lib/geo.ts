/**
 * Small geometry helpers for distance search (pure, no database).
 * Coordinates follow GeoJSON: [longitude, latitude], WGS84 degrees.
 */
import turfBbox from '@turf/bbox';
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
