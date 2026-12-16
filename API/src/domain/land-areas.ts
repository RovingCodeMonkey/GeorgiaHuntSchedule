/**
 * Areas inside a public land as Georgia DNR's hunting map draws them (`WRD_WMA_Public`'s
 * Designated_Areas: archery-only blocks, no-hunting zones, out areas, dog training areas…), and a
 * Corps project's hunting areas as its maps draw them (`domain/corps-areas.ts`), committed as
 * `seed/land-areas.geojson` by `npm run import-land-shapes` and drawn on the area page.
 *
 * They are the publisher's map, not our rules: each keeps its own designation, and the Web says the
 * booklet's (or the project's) rules apply. `kind` only picks the colour.
 */
import type { MultiPolygon, Polygon } from 'geojson';
import { z } from 'zod';
import { MAX_POSITIONS, MultiPolygonGeometrySchema } from './geojson.js';
import { LandOutlineSourceSchema, positionCount } from './land-outlines.js';

export const LAND_AREAS_FORMAT = 'ga-hunts/land-areas/v1';

/** `seed_files.key` of `seed/land-areas.geojson`. */
export const LAND_AREAS_SEED_KEY = 'land-areas';

/** How the area page colours a designation (`hunting`: a Corps project's designated hunting area). */
export const AREA_KINDS = ['no-hunting', 'restricted', 'archery', 'hunting', 'other'] as const;
export type AreaKind = (typeof AREA_KINDS)[number];

const KIND_OF: Readonly<Record<string, AreaKind>> = {
  'no hunting zone': 'no-hunting',
  'out area': 'no-hunting',
  'golf course': 'no-hunting',
  'recreation area': 'no-hunting',
  'restricted area': 'restricted',
  'restricted hunting': 'restricted',
  'waterfowl refuge': 'restricted',
  archery: 'archery',
  'archery deer': 'archery',
  'archery small game': 'archery',
  'hunting area': 'hunting',
};

/** A Corps map's designations with its own words after them ("Hunting area: bows, …"). */
const PREFIX_KINDS: readonly (readonly [string, AreaKind])[] = [
  ['archery only', 'archery'],
  ['hunting area', 'hunting'],
  ['no hunting', 'no-hunting'],
];

/**
 * A designation's colour group; a Corps map's "Archery only…", "Hunting area…" and "No hunting…" go
 * by their first words; designations DNR adds later are `other`.
 */
export function areaKindOf(designation: string): AreaKind {
  const key = designation.trim().toLowerCase();
  const known = KIND_OF[key];
  if (known) return known;
  const prefix = PREFIX_KINDS.find(([p]) => key.startsWith(p));
  return prefix?.[1] ?? 'other';
}

/** At most this many areas per land (Altamaha has 15): a guard against a misread layer. */
export const MAX_AREAS_PER_LAND = 100;

export const LandAreaFeatureSchema = z.object({
  type: z.literal('Feature'),
  properties: z.object({
    /** Our public land's name, exactly. */
    land: z.string().min(1),
    /** DNR's name for the area ("Dixie Creek Area"), when it has one. */
    name: z.string().min(1).nullable(),
    /** DNR's designation ("No Hunting Zone", "Archery Deer"). */
    designation: z.string().min(1),
  }),
  geometry: MultiPolygonGeometrySchema,
});
export type LandAreaFeature = z.infer<typeof LandAreaFeatureSchema>;

export const LandAreasSeedSchema = z
  .object({
    type: z.literal('FeatureCollection'),
    format: z.literal(LAND_AREAS_FORMAT),
    sources: z.array(LandOutlineSourceSchema).min(1),
    features: z.array(LandAreaFeatureSchema),
  })
  .superRefine((seed, ctx) => {
    const perLand = new Map<string, number>();
    seed.features.forEach((f, i) => {
      const n = (perLand.get(f.properties.land) ?? 0) + 1;
      perLand.set(f.properties.land, n);
      if (n === MAX_AREAS_PER_LAND + 1) {
        ctx.addIssue({ code: 'custom', path: ['features', i], message: `${f.properties.land} has too many areas` });
      }
      if (positionCount(f.geometry) > MAX_POSITIONS) {
        ctx.addIssue({ code: 'custom', path: ['features', i], message: 'An area is too detailed' });
      }
    });
  });
export type LandAreasSeed = z.infer<typeof LandAreasSeedSchema>;

/** One designated area as DNR publishes it, under its property's name. */
export interface PublishedArea {
  /** DNR's property ("WEST POINT WMA"). */
  readonly property: string;
  readonly name: string | null;
  readonly designation: string;
  readonly geometry: Polygon | MultiPolygon;
}

/** One land's area from the seed file, ready to store. */
export interface SeedLandArea {
  readonly landId: number;
  readonly name: string | null;
  readonly designation: string;
  readonly geometry: MultiPolygon;
}

/** An area as the area page draws it (`PublicLandDto.areas`). */
export interface LandAreaDto {
  readonly name: string | null;
  readonly designation: string;
  readonly kind: AreaKind;
  readonly geometry: MultiPolygon;
}
