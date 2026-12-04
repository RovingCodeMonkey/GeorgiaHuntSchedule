import turfCircle from '@turf/circle';
import type { Feature, FeatureCollection, Point, Polygon } from 'geojson';
import type { LayerProps } from 'react-map-gl/maplibre';
import type { HuntLocationFeature } from '../api/client';
import type { LatLon } from '../search/schema';
import { LABEL_FONT } from './basemaps';

export const LOCATIONS_SOURCE = 'hunt-locations';
export const CLUSTER_LAYER = 'hunt-clusters';
export const POINT_LAYER = 'hunt-points';

/** Marker colours by location type (also used by the legend). */
export const LOCATION_TYPE_COLORS: Readonly<Record<string, string>> = {
  WMA: '#2f9e44',
  PFA: '#1c7ed6',
  VPA: '#f08c00',
  'State Park': '#ae3ec9',
  'Federal Land': '#e03131',
};
export const OTHER_COLOR = '#495057';

export function colorFor(locationType: string | null): string {
  return (locationType && LOCATION_TYPE_COLORS[locationType]) ?? OTHER_COLOR;
}

/** Clustered circles (size and colour by count), cluster counts, and single points coloured by type. */
export function locationLayers(): LayerProps[] {
  const typeColor: unknown[] = ['match', ['get', 'location_type']];
  for (const [type, color] of Object.entries(LOCATION_TYPE_COLORS)) typeColor.push(type, color);
  typeColor.push(OTHER_COLOR);

  return [
    {
      id: CLUSTER_LAYER,
      type: 'circle',
      source: LOCATIONS_SOURCE,
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': ['step', ['get', 'point_count'], '#51cf66', 10, '#fab005', 30, '#fd7e14'],
        'circle-radius': ['step', ['get', 'point_count'], 16, 10, 22, 30, 28],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#ffffff',
      },
    },
    {
      id: `${CLUSTER_LAYER}-count`,
      type: 'symbol',
      source: LOCATIONS_SOURCE,
      filter: ['has', 'point_count'],
      layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': LABEL_FONT, 'text-size': 13 },
      paint: { 'text-color': '#1a1b1e' },
    },
    {
      id: POINT_LAYER,
      type: 'circle',
      source: LOCATIONS_SOURCE,
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': typeColor as never,
        'circle-radius': 9,
        'circle-stroke-width': 2,
        'circle-stroke-color': '#ffffff',
      },
    },
  ];
}

export type Bounds = [[number, number], [number, number]];

/** Bounding box of the points (and the search point, so "me" stays in view), or null if empty. */
export function boundsOf(features: readonly HuntLocationFeature[], extra: LatLon | null = null): Bounds | null {
  const geometries: AnyGeometry[] = features.map((f) => f.geometry);
  if (extra) geometries.push({ type: 'Point', coordinates: [extra.lon, extra.lat] });
  return geometryBounds(geometries);
}

/** A GeoJSON geometry of any type (except a collection): only its positions matter here. */
interface AnyGeometry {
  readonly type: string;
  readonly coordinates: unknown;
}

/**
 * Bounding box of every position in GeoJSON geometries of any type (points, lines, polygons and
 * their multi- forms), or null when there are none. Positions are [lon, lat, …].
 */
export function geometryBounds(geometries: readonly AnyGeometry[]): Bounds | null {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  const visit = (value: unknown): void => {
    if (!Array.isArray(value)) return;
    const [lon, lat] = value as unknown[];
    if (typeof lon === 'number' && typeof lat === 'number') {
      minLon = Math.min(minLon, lon);
      maxLon = Math.max(maxLon, lon);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
      return;
    }
    for (const item of value) visit(item);
  };
  for (const g of geometries) visit(g.coordinates);
  if (!Number.isFinite(minLon)) return null;
  return [
    [minLon, minLat],
    [maxLon, maxLat],
  ];
}

/** API points → a GeoJSON source (feature ids = public land ids, for click lookups). */
export function toFeatureCollection(features: readonly HuntLocationFeature[]): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: features.map((f) => ({
      type: 'Feature',
      id: f.id,
      geometry: { type: 'Point', coordinates: [f.geometry.coordinates[0], f.geometry.coordinates[1]] },
      properties: { ...f.properties, animals: [...f.properties.animals] },
    })),
  };
}

/** The search radius as a polygon around the search point. */
export function radiusRing(center: LatLon, miles: number): Feature<Polygon> {
  return turfCircle([center.lon, center.lat], miles, { units: 'miles', steps: 96 });
}
