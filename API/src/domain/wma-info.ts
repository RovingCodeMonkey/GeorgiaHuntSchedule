/**
 * What DNR says about each property it manages for hunting (its `WMA_HuntingOpportunities` layer):
 * camping, ADA access, a boat ramp, and DNR's own page for it. Committed as `seed/wma-info.json`
 * (written by `npm run import-wma-info`), matched to public lands by DNR's `Crosswalk` name, which
 * follows the booklet's spelling. The layer's free-text season summaries are never loaded: the
 * booklet is our source for seasons.
 */
import { z } from 'zod';

export const WMA_INFO_FORMAT = 'ga-hunts/wma-info/v1';
/** The source's key in `harvest_sources` (it keeps the stored copy of the seed). */
export const WMA_INFO_SOURCE_KEY = 'ga-dnr-wma-info';

/** Only web links: a stored link is rendered as an anchor. */
const webUrl = z
  .url()
  .refine((u) => /^https?:\/\//i.test(u), 'must be an http(s) link')
  .transform((u) => u.replace(/^http:\/\/(www\.)?georgiawildlife\.com\//i, 'https://georgiawildlife.com/'));

export const WmaInfoRowSchema = z.object({
  /** DNR's property name ("CEDAR CREEK WMA"). */
  name: z.string().trim().min(1),
  /** DNR's name in the booklet's spelling ("Cedar Creek WMA"); matched first. */
  crosswalk: z.string().trim().min(1).nullable(),
  /** WMA, VPA, State Park, PFA, Other. */
  category: z.string().trim().min(1).nullable(),
  camping: z.boolean(),
  ada: z.boolean(),
  boat_ramp: z.boolean(),
  dnr_url: webUrl.nullable(),
  lodging_url: webUrl.nullable(),
});
export type WmaInfoRow = z.infer<typeof WmaInfoRowSchema>;

export const WmaInfoSeedSchema = z.object({
  format: z.literal(WMA_INFO_FORMAT),
  source: z.object({ key: z.literal(WMA_INFO_SOURCE_KEY), name: z.string().min(1), url: z.url() }),
  fetched_at: z.string().min(1),
  rows: z.array(WmaInfoRowSchema),
});
export type WmaInfoSeed = z.infer<typeof WmaInfoSeedSchema>;

/** DNR's "Y" / "N" (anything else, or nothing, is no). */
export const yes = (flag: string | null | undefined): boolean => flag?.trim().toUpperCase() === 'Y';

/** What DNR says about one public land (`PublicLandDto.dnrInfo`). */
export interface DnrInfo {
  readonly camping: boolean;
  readonly ada: boolean;
  readonly boat_ramp: boolean;
  /** DNR's page for the property. */
  readonly dnr_url: string | null;
  /** The "Nearby accommodations" part of that page. */
  readonly lodging_url: string | null;
  /** DNR's name(s) for it. */
  readonly source_names: readonly string[];
}
