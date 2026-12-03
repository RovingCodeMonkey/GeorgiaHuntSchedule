/**
 * Zone maps: which county belongs to which zone in a hunt year, read from the booklet by
 * `npm run extract-zones` and committed as seed files. Deer zones (`seed/deer-zones-YYYY.json`)
 * come from the colour-coded county map; bear zones (`seed/bear-zones-YYYY.json`) from their
 * county lists. The county outlines are `seed/ga-counties.geojson` (U.S. Census Bureau
 * cartographic boundaries, 1:5,000,000, public domain).
 */
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { z } from 'zod';

/** A filled area on a PDF page, in page coordinates, with its fill colour ("#rrggbb"). */
export interface FilledShape {
  readonly fill: string;
  readonly rings: readonly (readonly (readonly [number, number])[])[];
}

/** A piece of text on a PDF page, by its centre. */
export interface PlacedWord {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

export const ZONE_MAP_FORMAT = 1;

export const ZoneSchema = z.object({
  /** Legend colour name ("Cyan"). */
  name: z.string().min(1),
  /** The booklet's colour for it ("#5a99d1"). */
  color: z.string().regex(/^#[0-9a-f]{6}$/),
  /** The hunts' location name ("Zone Cyan"). */
  locationName: z.string().min(1),
  counties: z.array(z.string().min(1)),
});
export type Zone = z.infer<typeof ZoneSchema>;

export const ZoneMapSeedSchema = z.object({
  format: z.literal(ZONE_MAP_FORMAT),
  seasonStartYear: z.number().int(),
  source: z.object({ file: z.string(), page: z.number().int().min(1) }),
  zones: z.array(ZoneSchema),
});
export type ZoneMapSeed = z.infer<typeof ZoneMapSeedSchema>;

export interface CountyProperties {
  /** County name without "County" ("McIntosh"), as in the Census outlines. */
  readonly name: string;
}
export type CountyFeature = Feature<Polygon | MultiPolygon, CountyProperties>;

/**
 * How a map layer's hunts relate to its counties:
 *  - `zones`: every hunt of an area applies in all of its counties (deer and bear zones);
 *  - `counties`: each hunt lists its own counties (Extended Archery, Dog-Deer Permit), so
 *    the search's `county` filter finds the hunts of one county.
 */
export type MapLayerKind = 'zones' | 'counties';

/** One way of colouring the counties: deer zones, bear zones, or one county-list hunt name. */
export interface MapLayer {
  /** Stable id ("deer-zones", "bear-zones", "county-list:Extended Archery Counties"). */
  readonly id: string;
  readonly label: string;
  readonly kind: MapLayerKind;
  /** Areas never share a county (names as in the Census outlines). */
  readonly areas: readonly Zone[];
}

/** A seed file of zones read from a booklet (`deer-zones-YYYY.json`, `bear-zones-YYYY.json`). */
export interface ZoneMapKind {
  /** Layer id and seed file prefix ("deer-zones"). */
  readonly id: string;
  readonly label: string;
}

/**
 * GET /api/statewide/zones: every county outline and a hunt year's map layers, in order (deer
 * zones, bear zones, then county lists). A year with no zone maps or county lists has no layers.
 */
export interface ZoneMapResponse {
  readonly seasonStartYear: number;
  readonly layers: readonly MapLayer[];
  readonly counties: FeatureCollection<Polygon | MultiPolygon, CountyProperties>;
}
