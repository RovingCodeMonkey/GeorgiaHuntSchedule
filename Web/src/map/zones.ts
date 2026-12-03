import type { LayerProps } from 'react-map-gl/maplibre';
import type { ZoneMapResponse } from '../api/client';
import type { ApiSearchBody } from '../search/request';
import { LABEL_FONT } from './basemaps';

export const ZONES_SOURCE = 'zone-counties';
export const ZONE_FILL_LAYER = 'zone-fill';
export const ZONE_HIGHLIGHT_LAYER = 'zone-highlight';

/** Counties outside every area of the layer shown. */
export const NO_ZONE_COLOR = '#adb5bd';

/** One way of colouring the counties: deer zones, bear zones, or a county-list hunt name. */
export type MapLayerInfo = ZoneMapResponse['layers'][number];
/** A zone, or a county-list hunt name, and its counties. */
export type AreaInfo = MapLayerInfo['areas'][number];

/** Hunts matching the search per location name (lower-cased), 0 when none match. */
export function huntCountsByName(
  names: readonly { location_name: string; hunt_count: number }[],
): ReadonlyMap<string, number> {
  return new Map(names.map((n) => [n.location_name.toLowerCase(), n.hunt_count]));
}

/** An area's hunts matching the search (all of its counties together). */
export function areaCount(counts: ReadonlyMap<string, number>, area: AreaInfo): number {
  return counts.get(area.locationName.toLowerCase()) ?? 0;
}

/** The search without its Location and County filters (for counting every area's hunts). */
export function withoutLocationNames(body: ApiSearchBody | null): ApiSearchBody | null {
  if (!body) return null;
  const { location_name: _names, county: _counties, ...rest } = body;
  return rest;
}

/** The area of a layer that a county belongs to. */
export function areaOf(layer: MapLayerInfo | undefined, county: string): AreaInfo | null {
  return layer?.areas.find((a) => a.counties.includes(county)) ?? null;
}

/** The first layer with an area the Location filter picks (so a picked bear zone shows the bear zones). */
export function layerFor(
  layers: readonly MapLayerInfo[],
  locationNames: readonly string[] | undefined,
): MapLayerInfo | undefined {
  const wanted = new Set((locationNames ?? []).map((n) => n.toLowerCase()));
  return layers.find((l) => l.areas.some((a) => wanted.has(a.locationName.toLowerCase())));
}

/**
 * Counties to outline for the search: those of the areas the Location filter picks, narrowed to
 * the County filter when there is one.
 */
export function selectedCounties(
  layer: MapLayerInfo | undefined,
  locationNames: readonly string[] | undefined,
  counties: readonly string[] | undefined,
): string[] {
  const wanted = new Set((locationNames ?? []).map((n) => n.toLowerCase()));
  const picked = (layer?.areas ?? []).filter((a) => wanted.has(a.locationName.toLowerCase()));
  const inAreas = picked.flatMap((a) => a.counties);
  if (!counties?.length) return inAreas;
  const only = new Set(counties.map((c) => c.toLowerCase()));
  return inAreas.filter((c) => only.has(c.toLowerCase()));
}

/**
 * County fills for one layer, in its areas' colours (fixed: they carry meaning). Areas with no
 * hunt matching the search are faded and counties outside every area barely tinted; outlines
 * show county lines, and a thicker outline marks the `highlighted` counties (hovered or selected).
 */
export function zoneLayers(
  layer: MapLayerInfo | undefined,
  counts: ReadonlyMap<string, number>,
  highlighted: readonly string[],
): LayerProps[] {
  const areas = (layer?.areas ?? []).filter((a) => a.counties.length > 0);
  const color: unknown[] = ['match', ['get', 'name']];
  const opacity: unknown[] = ['match', ['get', 'name']];
  // A match case can label several values at once: an area's county names.
  for (const area of areas) {
    color.push([...area.counties], area.color);
    opacity.push([...area.counties], areaCount(counts, area) > 0 ? 0.6 : 0.15);
  }
  color.push(NO_ZONE_COLOR);
  opacity.push(0.06);
  return [
    {
      id: ZONE_FILL_LAYER,
      type: 'fill',
      source: ZONES_SOURCE,
      // A match with no cases is invalid, so a year without areas gets plain values.
      paint: {
        'fill-color': (areas.length > 0 ? color : NO_ZONE_COLOR) as never,
        'fill-opacity': (areas.length > 0 ? opacity : 0.06) as never,
      },
    },
    {
      id: 'zone-county-lines',
      type: 'line',
      source: ZONES_SOURCE,
      paint: { 'line-color': '#ffffff', 'line-width': 0.6, 'line-opacity': 0.8 },
    },
    {
      id: ZONE_HIGHLIGHT_LAYER,
      type: 'line',
      source: ZONES_SOURCE,
      filter: ['in', ['get', 'name'], ['literal', [...new Set(highlighted)]]],
      paint: { 'line-color': '#1a1b1e', 'line-width': 2.2 },
    },
    {
      id: 'zone-county-names',
      type: 'symbol',
      source: ZONES_SOURCE,
      minzoom: 7,
      layout: { 'text-field': ['get', 'name'], 'text-font': LABEL_FONT, 'text-size': 11 },
      paint: { 'text-color': '#1a1b1e', 'text-halo-color': '#ffffff', 'text-halo-width': 1.2 },
    },
  ];
}
