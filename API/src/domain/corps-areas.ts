/**
 * The Corps of Engineers projects' designated hunting areas, read off their hunting maps by
 * `npm run import-corps-maps` and committed as `seed/corps-hunting-areas.geojson`. The land outline
 * build (`services/land-outline-build.ts`) makes them a Corps land's outline (`basis: 'corps-areas'`) and
 * its named areas, in place of the outline worked out from federal maps: hunting is allowed only inside
 * them.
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
    /** The project's hunting page, where the map is linked. */
    source_url: z.url({ protocol: /^https?$/ }),
    /** The map file's SHA-256, to tell a new map from the one read. */
    map_sha256: z.string().regex(/^[0-9a-f]{64}$/),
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
export type CorpsAreasSeed = z.infer<typeof CorpsAreasSeedSchema>;

/** A georeferenced map's raster (`infra/pdf/geo-raster.ts`). */
export interface GeoRaster {
  /** Pixels across and down; one pixel per image pixel. */
  readonly width: number;
  readonly height: number;
  /** RGB, row by row from the top. */
  readonly rgb: Uint8Array;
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
