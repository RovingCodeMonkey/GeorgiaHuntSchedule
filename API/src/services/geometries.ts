import type { GeoJSON, Geometry } from 'geojson';
import type { LocationIndex } from '../domain/location.js';
import type { LandGeometry } from '../domain/stores.js';

export interface GeometryAssignment {
  /** Public land name key → its shapes from this file. */
  readonly byLand: ReadonlyMap<string, LandGeometry[]>;
  /** Feature names that matched no public land. */
  readonly unmatched: readonly string[];
  /** Features skipped for lacking a name or a supported geometry. */
  readonly skipped: number;
}

/**
 * Groups a GeoJSON file's features by the public land they name. Several features
 * (or a MultiPolygon) for one land are kept as separate shapes of that land.
 * Coordinates must be WGS84 longitude/latitude, as GeoJSON requires.
 */
export function assignGeometries(geojson: GeoJSON, nameProperty: string, locations: LocationIndex): GeometryAssignment {
  const features =
    geojson.type === 'FeatureCollection' ? geojson.features : geojson.type === 'Feature' ? [geojson] : [];
  const byLand = new Map<string, LandGeometry[]>();
  const unmatched: string[] = [];
  let skipped = 0;

  for (const feature of features) {
    const name: unknown = feature.properties?.[nameProperty];
    // The GeoJSON spec allows null geometry even though the type says otherwise.
    const geometry = feature.geometry as Geometry | null;
    const shapes = geometry ? landGeometries(geometry) : [];
    if (typeof name !== 'string' || name.trim() === '' || shapes.length === 0) {
      skipped++;
      continue;
    }
    const land = locations.find(name);
    if (!land) {
      unmatched.push(name);
      continue;
    }
    byLand.set(land.key, [...(byLand.get(land.key) ?? []), ...shapes]);
  }
  return { byLand, unmatched, skipped };
}

/** Supported shapes; GeometryCollections are flattened, lines are ignored. */
function landGeometries(geometry: Geometry): LandGeometry[] {
  switch (geometry.type) {
    case 'Point':
    case 'MultiPoint':
    case 'Polygon':
    case 'MultiPolygon':
      return [geometry];
    case 'GeometryCollection':
      return geometry.geometries.flatMap(landGeometries);
    default:
      return [];
  }
}
