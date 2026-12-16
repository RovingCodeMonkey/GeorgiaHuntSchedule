/**
 * Public land outlines from published GIS data, committed as `seed/land-shapes.geojson` (written by
 * `npm run import-land-shapes`) and loaded at start-up as each land's `seed` shapes.
 *
 * Sources, in order: Georgia DNR's hunting map (`WRD_WMA_Public`: properties and their tracts, plus
 * dove fields for properties it doesn't outline), DNR's older managed lands layer (2018), the US Fish and
 * Wildlife Service's refuge land (realty tracts), the Department of Defense's installations (MIRTA), then
 * USGS PAD-US (public domain) for lands none of them names (Corps of Engineers lakes, the national
 * forests, Cumberland Island). A sub-area none names takes its parent's outline (`basis: 'parent'`), and
 * the national forest's two halves are the forest clipped at I-75 (`split`): both are guesses for staff
 * to check. A staff-uploaded shape always wins over the seed; staff can also hide a seed outline and
 * restore it.
 */
import type { MultiPolygon, Polygon } from 'geojson';
import { z } from 'zod';
import { MAX_POSITIONS, MultiPolygonGeometrySchema } from './geojson.js';
import type { PublishedArea } from './land-areas.js';

export const LAND_OUTLINES_FORMAT = 'ga-hunts/land-outlines/v1';

/** `public_land_geometries.source` of seeded outlines; staff can't upload under it (nor `csv`). */
export const SEED_GEOMETRY_SOURCE = 'seed';
/** Geometry sources only the system writes. */
export const RESERVED_GEOMETRY_SOURCES: readonly string[] = ['csv', SEED_GEOMETRY_SOURCE];

/** Where an outline was published, with the name the Web credits. */
export const OUTLINE_SOURCES = {
  'ga-dnr-wma': 'Georgia DNR',
  'ga-dnr': 'Georgia DNR',
  fws: 'US Fish and Wildlife Service',
  dod: 'US Department of Defense',
  'pad-us': 'USGS PAD-US',
  usace: 'US Army Corps of Engineers',
} as const;
export type OutlineSource = keyof typeof OUTLINE_SOURCES;
const OUTLINE_SOURCE_KEYS = Object.keys(OUTLINE_SOURCES) as [OutlineSource, ...OutlineSource[]];

/**
 * The land's own published outline, its parent WMA's (a guess), a published outline clipped (a guess), a
 * Corps lake's land worked out from federal maps (the project's land minus the lake, its parks and DNR's
 * WMAs: only the project's designated hunting areas are open), or a national forest outside the lands
 * inside it (`outside`: the forest's published outline minus every other land's own, the WMAs with
 * their own rules; `outlines.outside`), or a Corps project's designated hunting areas read off its
 * hunting maps or map layers (`corps-areas`, `domain/corps-areas.ts`: hunting is allowed only inside
 * them), or the same with some fitted by hand to a map without coordinates (`corps-approx`: close, not
 * exact).
 */
export const OUTLINE_BASES = ['own', 'parent', 'split', 'corps', 'outside', 'corps-areas', 'corps-approx'] as const;
export type OutlineBasis = (typeof OUTLINE_BASES)[number];

const MultiPolygon = MultiPolygonGeometrySchema;
/** A checked outline: closed rings of [lon, lat]. */
export type OutlineGeometry = z.infer<typeof MultiPolygon>;
type MultiPolygonGeometry = OutlineGeometry;

export const LandOutlineFeatureSchema = z.object({
  type: z.literal('Feature'),
  properties: z.object({
    /** Our public land's name, exactly. */
    land: z.string().min(1),
    source: z.enum(OUTLINE_SOURCE_KEYS),
    /** The source's own name(s) for the shapes ("COHUTTA WMA"). */
    source_name: z.string().min(1),
    basis: z.enum(OUTLINE_BASES),
    /** For `parent` and `split`: what the outline really shows ("Townsend WMA"). */
    parent: z.string().min(1).nullable(),
  }),
  geometry: MultiPolygon,
});
export type LandOutlineFeature = z.infer<typeof LandOutlineFeatureSchema>;

export const LandOutlineSourceSchema = z.object({
  key: z.enum(OUTLINE_SOURCE_KEYS),
  name: z.string().min(1),
  url: z.url(),
  /** The source's own version ("dnr18b", "PAD-US 4.1"). */
  version: z.string().min(1),
  /** How the source asks to be cited, when it does. */
  citation: z.string().min(1).nullable(),
  fetched_at: z.string().min(1),
});

export type LandOutlineSourceInfo = z.infer<typeof LandOutlineSourceSchema>;

/** One named shape as a source publishes it (several may share a name). */
export interface PublishedPolygon {
  readonly name: string;
  readonly geometry: Polygon | MultiPolygon;
}

/** One source's shapes and how to credit it. Implemented by `infra/harvest/land-outlines-arcgis.ts`. */
export interface PublishedOutlines {
  readonly source: LandOutlineSourceInfo;
  readonly polygons: readonly PublishedPolygon[];
}

/** The Corps of Engineers' shapes a Corps land's outline is cut by: its lakes and recreation areas. */
export interface CorpsCuts {
  readonly source: LandOutlineSourceInfo;
  /** USACE reservoirs, under their `NAME`. */
  readonly reservoirs: readonly PublishedPolygon[];
  /** USACE recreation areas, under their project's `RECPROJECTSITENAME`. */
  readonly recreation: readonly PublishedPolygon[];
}

/** Every outline source, most trusted first, and DNR's designated areas: what one fetch reads. */
export interface PublishedLandShapes {
  readonly outlines: readonly PublishedOutlines[];
  readonly areas: readonly PublishedArea[];
  /** Null when not fetched (tests, an older cache file). */
  readonly corps?: CorpsCuts | null;
}

/** Fetches every published outline and area (`infra/harvest/land-outlines-arcgis.ts`). */
export interface LandOutlineSource {
  fetch(): Promise<PublishedLandShapes>;
}

export const LandOutlinesSeedSchema = z
  .object({
    type: z.literal('FeatureCollection'),
    format: z.literal(LAND_OUTLINES_FORMAT),
    sources: z.array(LandOutlineSourceSchema).min(1),
    features: z.array(LandOutlineFeatureSchema),
  })
  .superRefine((seed, ctx) => {
    const seen = new Set<string>();
    seed.features.forEach((f, i) => {
      if (seen.has(f.properties.land)) {
        ctx.addIssue({ code: 'custom', path: ['features', i], message: `${f.properties.land} has two outlines` });
      }
      seen.add(f.properties.land);
      const guess = f.properties.basis === 'parent' || f.properties.basis === 'split';
      if (guess === (f.properties.parent === null)) {
        ctx.addIssue({
          code: 'custom',
          path: ['features', i],
          message: 'Only a parent or split outline names a parent',
        });
      }
      if (positionCount(f.geometry) > MAX_POSITIONS) {
        ctx.addIssue({
          code: 'custom',
          path: ['features', i],
          message: `${f.properties.land}'s outline is too detailed`,
        });
      }
    });
    const keys = new Set(seed.sources.map((s) => s.key));
    seed.features.forEach((f, i) => {
      if (!keys.has(f.properties.source)) {
        ctx.addIssue({ code: 'custom', path: ['features', i], message: `Unknown source ${f.properties.source}` });
      }
    });
  });
export type LandOutlinesSeed = z.infer<typeof LandOutlinesSeedSchema>;

export function positionCount(geometry: MultiPolygonGeometry): number {
  return geometry.coordinates.reduce((n, poly) => n + poly.reduce((m, ring) => m + ring.length, 0), 0);
}

/** A land's seeded outline as stored (`public_land_outlines`), also when staff hid or replaced it. */
export interface StoredLandOutline {
  readonly landId: number;
  readonly source: OutlineSource;
  readonly sourceName: string;
  readonly basis: OutlineBasis;
  readonly parent: string | null;
  /** Staff removed it: the land shows its point (or a staff shape) and reloads don't bring it back. */
  readonly hiddenByStaff: boolean;
  /** The land shows it now (its `seed` shapes): not hidden and no staff shape replaces it. */
  readonly shown: boolean;
}

/** One land's outline from the seed file, ready to store. */
export interface SeedLandOutline {
  readonly landId: number;
  readonly source: OutlineSource;
  readonly sourceName: string;
  readonly basis: OutlineBasis;
  readonly parent: string | null;
  readonly geometry: OutlineGeometry;
}

/** What a seed load did: outlines shown, held back by staff (a staff shape or hidden), and dropped. */
export interface SeedOutlinesResult {
  readonly shown: number;
  readonly held: number;
  readonly dropped: number;
}

/** `seed_files.key` of `seed/land-shapes.geojson`. */
export const LAND_SHAPES_SEED_KEY = 'land-shapes';

/** Where a land's shown outline came from (`PublicLandDto.outline_source`). */
export interface LandOutlineDto {
  readonly source: OutlineSource;
  /** "Georgia DNR" or "USGS PAD-US", for the credit. */
  readonly source_label: string;
  readonly basis: OutlineBasis;
  /** For `parent` and `split`: what the outline really shows. */
  readonly parent: string | null;
}

/**
 * The public credit for a land's outline, or null when it shows none of ours: no seed outline, staff
 * hid it, or a staff shape replaced it.
 */
export function toLandOutlineDto(stored: StoredLandOutline | null | undefined): LandOutlineDto | null {
  if (!stored?.shown) return null;
  return {
    source: stored.source,
    source_label: OUTLINE_SOURCES[stored.source],
    basis: stored.basis,
    parent: stored.parent,
  };
}
