import turfCircle from '@turf/circle';
import type { Feature, FeatureCollection, Point, Polygon } from 'geojson';
import type { LayerProps } from 'react-map-gl/maplibre';
import type { HuntLocationFeature } from '../api/client';
import { roundPoint, type LatLon } from '../search/schema';
import { LABEL_FONT } from './basemaps';

export const LOCATIONS_SOURCE = 'hunt-locations';
export const CLUSTER_LAYER = 'hunt-clusters';
/** Every unclustered land, up to `OUTLINE_ZOOM`. */
export const POINT_LAYER = 'hunt-points';
/** From `OUTLINE_ZOOM` on, only the lands without a drawn outline. */
export const BARE_POINT_LAYER = 'hunt-points-bare';
/** Invisible wider circles under each dot layer: the dots are small, their tap target isn't. */
export const POINT_HIT_LAYER = 'hunt-points-hit';
export const BARE_POINT_HIT_LAYER = 'hunt-points-bare-hit';
/** A dot's tap target radius (px): 28 px across, as the old 9 px dots with their stroke and more. */
export const POINT_HIT_RADIUS = 14;

export const OUTLINES_SOURCE = 'land-outlines';
export const OUTLINE_FILL_LAYER = 'land-outline-fill';
export const OUTLINE_LINE_LAYER = 'land-outline-line';
export const OUTLINE_HOVER_LAYER = 'land-outline-hover';

/** Points cluster up to this zoom. */
export const CLUSTER_MAX_ZOOM = 9;
/** Past clustering, a land with a drawn outline shows only its outline (no dot on top of it). */
export const OUTLINE_ZOOM = CLUSTER_MAX_ZOOM + 1;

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

/** A `location_type` property → its colour, as a MapLibre expression (points and outlines). */
function typeColorExpression(): never {
  const typeColor: unknown[] = ['match', ['get', 'location_type']];
  for (const [type, color] of Object.entries(LOCATION_TYPE_COLORS)) typeColor.push(type, color);
  typeColor.push(OTHER_COLOR);
  return typeColor as never;
}

/** Features whose `public_land_id` is one of these lands. */
export function landIn(ids: readonly number[]): unknown[] {
  return ['in', ['get', 'public_land_id'], ['literal', [...ids]]];
}

/** A dot's radius (px) by zoom: small statewide, a little bigger as the clusters break up. */
export const POINT_RADIUS = ['interpolate', ['linear'], ['zoom'], 6, 5, 9, 7] as const;
/** A dot without an outline, zoomed in: shrinks so it doesn't cover the roads and water it marks. */
export const BARE_POINT_RADIUS = ['interpolate', ['linear'], ['zoom'], OUTLINE_ZOOM, 7, 14, 5] as const;

/**
 * Clustered circles (size and colour by count), cluster counts, and single points coloured by type.
 * `outlined` lands (their outline is drawn) lose their dot from `OUTLINE_ZOOM` on. Each dot layer has
 * an invisible, wider hit layer under it (`POINT_HIT_RADIUS`), so small dots stay easy to tap.
 */
export function locationLayers(outlined: readonly number[] = []): LayerProps[] {
  const typeColor = typeColorExpression();
  const point = (radius: unknown) =>
    ({
      type: 'circle',
      source: LOCATIONS_SOURCE,
      paint: {
        'circle-color': typeColor,
        'circle-radius': radius as never,
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#ffffff',
      },
    }) as const;
  const hit = {
    type: 'circle',
    source: LOCATIONS_SOURCE,
    paint: { 'circle-radius': POINT_HIT_RADIUS, 'circle-opacity': 0 },
  } as const;
  const single = ['!', ['has', 'point_count']];
  const bare = ['all', single, ['!', landIn(outlined)]] as never;

  return [
    {
      id: CLUSTER_LAYER,
      type: 'circle',
      source: LOCATIONS_SOURCE,
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': ['step', ['get', 'point_count'], '#51cf66', 10, '#fab005', 30, '#fd7e14'],
        'circle-radius': ['step', ['get', 'point_count'], 14, 10, 18, 30, 22],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#ffffff',
      },
    },
    {
      id: `${CLUSTER_LAYER}-count`,
      type: 'symbol',
      source: LOCATIONS_SOURCE,
      filter: ['has', 'point_count'],
      layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': LABEL_FONT, 'text-size': 12 },
      paint: { 'text-color': '#1a1b1e' },
    },
    { ...hit, id: POINT_HIT_LAYER, maxzoom: OUTLINE_ZOOM, filter: single as never },
    { ...point(POINT_RADIUS), id: POINT_LAYER, maxzoom: OUTLINE_ZOOM, filter: single as never },
    { ...hit, id: BARE_POINT_HIT_LAYER, minzoom: OUTLINE_ZOOM, filter: bare },
    { ...point(BARE_POINT_RADIUS), id: BARE_POINT_LAYER, minzoom: OUTLINE_ZOOM, filter: bare },
  ];
}

/** The feature state (`setFeatureState`) of the outline whose edge is drawn thick: hovered, previewed or focused. */
export const EDGED_STATE = 'edged';

/**
 * The results' land outlines, coloured by type like their dots: a light fill, an edge, and a thicker edge on the land
 * in `EDGED_STATE`. A state only repaints; a filter would cut every outline into tiles again for each land the pointer
 * crosses. Only `shown` lands (the current results) are drawn.
 */
export function outlineLayers(shown: readonly number[]): LayerProps[] {
  const typeColor = typeColorExpression();
  const filter = landIn(shown) as never;
  return [
    {
      id: OUTLINE_FILL_LAYER,
      type: 'fill',
      source: OUTLINES_SOURCE,
      filter,
      paint: { 'fill-color': typeColor, 'fill-opacity': 0.18 },
    },
    {
      id: OUTLINE_LINE_LAYER,
      type: 'line',
      source: OUTLINES_SOURCE,
      filter,
      paint: { 'line-color': typeColor, 'line-width': 1.5 },
    },
    {
      id: OUTLINE_HOVER_LAYER,
      type: 'line',
      source: OUTLINES_SOURCE,
      filter,
      paint: {
        'line-color': typeColor,
        'line-width': 3.5,
        'line-opacity': ['case', ['boolean', ['feature-state', EDGED_STATE], false], 1, 0],
      },
    },
  ];
}

export type Bounds = [[number, number], [number, number]];

/**
 * Bounding box of the points, any `shapes` (the results' outlines) and the search point (so "me"
 * stays in view), or null if empty.
 */
export function boundsOf(
  features: readonly HuntLocationFeature[],
  extra: LatLon | null = null,
  shapes: readonly AnyGeometry[] = [],
): Bounds | null {
  const geometries: AnyGeometry[] = [...features.map((f) => f.geometry), ...shapes];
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

/** "Show on map" zooms a land without an outline to here: past clustering, so its own dot shows. */
export const FOCUS_ZOOM = OUTLINE_ZOOM + 1;

/** Where the map goes to show one land: its outline's box when it has one, else its point. */
export type FocusTarget = { readonly bounds: Bounds } | { readonly center: [number, number]; readonly zoom: number };

export function focusTarget(land: HuntLocationFeature, outline: AnyGeometry | null): FocusTarget {
  const bounds = outline ? geometryBounds([outline]) : null;
  if (bounds) return { bounds };
  const [lon, lat] = land.geometry.coordinates;
  return { center: [lon, lat], zoom: FOCUS_ZOOM };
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

/** The search radius as a polygon around the rounded search point, where the API measures from. */
export function radiusRing(point: LatLon, miles: number): Feature<Polygon> {
  const center = roundPoint(point);
  return turfCircle([center.lon, center.lat], miles, { units: 'miles', steps: 96 });
}
