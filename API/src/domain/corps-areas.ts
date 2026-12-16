/**
 * The Corps of Engineers projects' hunting areas, read off their hunting maps and map layers by
 * `npm run import-corps-maps` (sources in `seed/corps-map-sources.json`, `domain/corps-map-sources.ts`)
 * and committed as `seed/corps-hunting-areas.geojson`.
 *
 * The land outline build (`services/land-outline-build.ts`) uses them two ways:
 *  - `outline` areas (where hunting is allowed only inside the project's designated areas) become the
 *    land's outline, in place of the one worked out from federal maps: `basis: 'corps-areas'`, or
 *    `'corps-approx'` when any was fitted by hand to a map without coordinates (`approximate`);
 *  - every area becomes one of the land's named areas; on a land without `outline` areas (Russell,
 *    whose whole rim is open) they are only the exceptions its map marks, clipped to the worked-out
 *    outline.
 */
import { z } from 'zod';
import { MAX_POSITIONS, MultiPolygonGeometrySchema } from './geojson.js';
import { LandOutlineSourceSchema, positionCount } from './land-outlines.js';
import type { FilledShape, PlacedWord } from './zone-map.js';

export const CORPS_AREAS_FORMAT = 'ga-hunts/corps-hunting-areas/v1';

/** A plain hunting area's designation; a map's own note ("Archery only: deer, Dec 1–31") replaces it. */
export const HUNTING_AREA_DESIGNATION = 'Hunting area';

export const CorpsAreaFeatureSchema = z.object({
  type: z.literal('Feature'),
  properties: z.object({
    /** Our public land's name, exactly ("Allatoona Lake (USACE)"). */
    land: z.string().min(1),
    /** The area's name on its map ("Webster's Overlook"). */
    name: z.string().min(1),
    /** "Hunting area", or what the map says applies there ("Archery only: deer, Dec 1–31"). */
    designation: z.string().min(1),
    /** The project's hunting page, where the map is linked, or the map layer's viewer. */
    source_url: z.url({ protocol: /^https?$/ }),
    /** The map file's SHA-256, to tell a new map from the one read; null for a map layer. */
    map_sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .nullable(),
    /** Part of the land's outline: hunting is allowed only inside such areas. */
    outline: z.boolean(),
    /** Fitted by hand to a map without coordinates: close, not exact. */
    approximate: z.boolean(),
  }),
  geometry: MultiPolygonGeometrySchema,
});
export type CorpsAreaFeature = z.infer<typeof CorpsAreaFeatureSchema>;

export const CorpsAreasSeedSchema = z
  .object({
    type: z.literal('FeatureCollection'),
    format: z.literal(CORPS_AREAS_FORMAT),
    /** Credited as the outline's source (key `usace`). */
    source: LandOutlineSourceSchema,
    features: z.array(CorpsAreaFeatureSchema),
  })
  .superRefine((seed, ctx) => {
    const seen = new Set<string>();
    seed.features.forEach((f, i) => {
      const key = `${f.properties.land}\u0000${f.properties.name}`.toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({ code: 'custom', path: ['features', i], message: `${f.properties.name} is in the file twice` });
      }
      seen.add(key);
      if (positionCount(f.geometry) > MAX_POSITIONS) {
        ctx.addIssue({ code: 'custom', path: ['features', i], message: 'An area is too detailed' });
      }
    });
    if (seed.source.key !== 'usace') {
      ctx.addIssue({
        code: 'custom',
        path: ['source', 'key'],
        message: 'The hunting maps are the Corps of Engineers’',
      });
    }
  });

/** The land's outline from its Corps areas: what hunting is allowed in, when the areas say so. */
export function corpsOutlineBasis(
  features: readonly Pick<CorpsAreaFeature, 'properties'>[],
): 'corps-areas' | 'corps-approx' | null {
  const outline = features.filter((f) => f.properties.outline);
  if (outline.length === 0) return null;
  return outline.some((f) => f.properties.approximate) ? 'corps-approx' : 'corps-areas';
}
export type CorpsAreasSeed = z.infer<typeof CorpsAreasSeedSchema>;

/** A map's pixels (`infra/pdf/geo-raster.ts`). */
export interface MapImage {
  /** Pixels across and down; one pixel per image pixel. */
  readonly width: number;
  readonly height: number;
  /** RGB, row by row from the top. */
  readonly rgb: Uint8Array;
}

/** A map's pixels on the ground. */
export interface GeoRaster extends MapImage {
  /** A pixel corner (x right, y down, from the top-left) as [longitude, latitude]. */
  readonly toLonLat: (x: number, y: number) => [number, number];
}

/** One page of a georeferenced map. */
export interface GeoMapPage {
  readonly raster: GeoRaster;
  /** The map frame on the page, in points (PDF space: y up). */
  readonly frame: { readonly left: number; readonly right: number; readonly bottom: number; readonly top: number };
  readonly words: PlacedWord[];
  /** Filled vector shapes on the page: the legend's swatches. */
  readonly swatches: FilledShape[];
}
