/**
 * The `land-outlines` data source's input: every land's outline and DNR's designated areas, as the
 * two committed files hold them (`seed/land-shapes.geojson`, `seed/land-areas.geojson`). A fetch
 * reads the published layers and builds this against our lands (`buildLandOutlines`); the raw layers
 * are archived beside the load. No I/O here.
 */
import { z } from 'zod';
import { LandAreasSeedSchema, type LandAreasSeed } from './land-areas.js';
import { LandOutlinesSeedSchema, type LandOutlinesSeed } from './land-outlines.js';

export const LandOutlinesLoadSchema = z.object({
  outlines: LandOutlinesSeedSchema,
  areas: LandAreasSeedSchema,
});

export interface LandOutlinesLoad {
  readonly outlines: LandOutlinesSeed;
  readonly areas: LandAreasSeed;
}

/** A land whose outline area moved by no more than this share is "unchanged" in a preview. */
export const OUTLINE_AREA_TOLERANCE = 0.05;

/** More lands than this losing their outline in one load is worth a second look. */
export const MANY_OUTLINES_LOST = 10;

/**
 * The same load without when it was fetched, so an unchanged source hashes the same. The hunting
 * map's `version` is its fetch date, so versions go too: a new version changes the shapes anyway.
 */
export function withoutFetchTimes(input: LandOutlinesLoad): unknown {
  const strip = (sources: readonly { readonly fetched_at: string; readonly version: string }[]): unknown[] =>
    sources.map(({ fetched_at: _at, version: _version, ...rest }) => rest);
  return {
    outlines: { ...input.outlines, sources: strip(input.outlines.sources) },
    areas: { ...input.areas, sources: strip(input.areas.sources) },
  };
}
