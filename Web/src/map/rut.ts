/**
 * The Statewide county map's "Peak rut week" layer: counties filled by display zone (R1–R6, from
 * the API's `rutZone`), low-sample counties hatched, so colour is never the only signal. Pure.
 */
import { RUT_ZONES, rutPeak, rutZone, type RutZone } from '@ga-hunts/api/rut';
import dayjs from 'dayjs';
import type { LayerProps } from 'react-map-gl/maplibre';
import type { RutResponse } from '../api/client';
import { daysLabel } from '../search/format';
import { LABEL_FONT } from './basemaps';
import { NO_ZONE_COLOR, ZONE_FILL_LAYER, ZONE_HIGHLIGHT_LAYER, ZONES_SOURCE } from './zones';

/** The "Map shows" value of the rut layer (zone layers use their own ids, which are numbers). */
export const RUT_MAP_CHOICE = 'rut';

/** The hatch image drawn over low-sample counties (registered on the map by `hatchImage`). */
export const RUT_HATCH_IMAGE = 'rut-hatch';

/** Zone colours, cream (mid October) to dark rust (December), as in the plan's mockup. */
export const RUT_ZONE_COLORS: Readonly<Record<RutZone['key'], string>> = {
  R1: '#fde8c4',
  R2: '#f9c784',
  R3: '#ee9a4d',
  R4: '#cf6a2f',
  R5: '#9c4223',
  R6: '#5c2418',
};

export type RutCountyInfo = RutResponse['counties'][number];

/** A legend row: a zone, the weeks its counties peak in, and how many counties. */
export interface RutZoneLegend {
  readonly zone: RutZone;
  readonly color: string;
  /** "MM-DD" of its earliest and latest peak week starts. */
  readonly first: string;
  readonly last: string;
  readonly counties: number;
}

/** The zones that have counties, in order. */
export function rutZoneLegend(counties: readonly RutCountyInfo[]): RutZoneLegend[] {
  return RUT_ZONES.flatMap((zone) => {
    const weeks = counties
      .filter((c) => rutZone(c.peak_start).key === zone.key)
      .map((c) => c.peak_start)
      .sort();
    const first = weeks[0];
    const last = weeks.at(-1);
    return first === undefined || last === undefined
      ? []
      : [{ zone, color: RUT_ZONE_COLORS[zone.key], first, last, counties: weeks.length }];
  });
}

/** "Oct 13–26": a zone's weeks, from its first week's first day to its last week's last day. */
export function weeksLabel(first: string, last: string, season: number): string {
  const end = dayjs(rutPeak(last, season)).add(6, 'day').format('YYYY-MM-DD');
  return daysLabel(rutPeak(first, season), end);
}

/**
 * County fills by rut zone, a hatch over low-sample counties, county lines, an outline for the
 * `highlighted` counties and names when zoomed in. The fill keeps the zone map's layer id, so the
 * map's hover and click work the same on every layer.
 */
export function rutMapLayers(counties: readonly RutCountyInfo[], highlighted: readonly string[]): LayerProps[] {
  const byZone = new Map<string, string[]>();
  for (const c of counties) {
    const key = rutZone(c.peak_start).key;
    byZone.set(key, [...(byZone.get(key) ?? []), c.county]);
  }
  const color: unknown[] = ['match', ['get', 'name']];
  for (const [key, names] of byZone) color.push(names, RUT_ZONE_COLORS[key as RutZone['key']]);
  color.push(NO_ZONE_COLOR);
  const lowSample = counties.filter((c) => c.low_sample).map((c) => c.county);

  return [
    {
      id: ZONE_FILL_LAYER,
      type: 'fill',
      source: ZONES_SOURCE,
      // A match with no cases is invalid, so a map without counties gets a plain value.
      paint: { 'fill-color': (byZone.size > 0 ? color : NO_ZONE_COLOR) as never, 'fill-opacity': 0.75 },
    },
    {
      id: 'rut-low-sample',
      type: 'fill',
      source: ZONES_SOURCE,
      filter: ['in', ['get', 'name'], ['literal', lowSample]],
      paint: { 'fill-pattern': RUT_HATCH_IMAGE },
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

/** The hatch: dark diagonal lines on transparent, 8×8 pixels, for MapLibre's `addImage`. */
export function hatchImage(): { width: number; height: number; data: Uint8Array } {
  const size = 8;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if ((x + y) % size === 0 || (x + y + 1) % size === 0) {
        const i = (y * size + x) * 4;
        data.set([26, 27, 30, 200], i);
      }
    }
  }
  return { width: size, height: size, data };
}
