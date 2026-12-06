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

/**
 * Each land's info from DNR's rows (`lands`: row index → public land id). When several rows land on
 * one land, a flag is on if any row has it and the first row's links are kept.
 */
export function dnrInfoByLand(seed: WmaInfoSeed, lands: ReadonlyMap<number, number>): Map<number, DnrInfo> {
  const byLand = new Map<number, DnrInfo & { source_names: string[] }>();
  seed.rows.forEach((row, index) => {
    const landId = lands.get(index);
    if (landId === undefined) return;
    const entry = byLand.get(landId);
    if (!entry) {
      byLand.set(landId, {
        camping: row.camping,
        ada: row.ada,
        boat_ramp: row.boat_ramp,
        dnr_url: row.dnr_url,
        lodging_url: row.lodging_url,
        source_names: [row.name],
      });
      return;
    }
    byLand.set(landId, {
      camping: entry.camping || row.camping,
      ada: entry.ada || row.ada,
      boat_ramp: entry.boat_ramp || row.boat_ramp,
      dnr_url: entry.dnr_url ?? row.dnr_url,
      lodging_url: entry.lodging_url ?? row.lodging_url,
      source_names: [...entry.source_names, row.name],
    });
  });
  return new Map([...byLand].map(([id, info]) => [id, { ...info, source_names: [...info.source_names].sort() }]));
}

/**
 * Staff's own values for a land's amenities (the admin land page's "Set by staff"). They replace
 * DNR's for that land, and a re-fetch never changes them.
 */
export const StaffAmenitiesSchema = z.object({
  camping: z.boolean(),
  ada: z.boolean(),
  boat_ramp: z.boolean(),
  dnr_url: webUrl.nullable(),
  lodging_url: webUrl.nullable(),
});
export type StaffAmenities = z.infer<typeof StaffAmenitiesSchema>;

/** Staff's values with who set them and when. */
export interface StoredStaffAmenities extends StaffAmenities {
  readonly updated_at: string;
  readonly updated_by: string | null;
}

/** A land's amenities as the admin land page shows them: DNR's, and staff's when they set them. */
export interface LandAmenities {
  /** The land's version (staff's writes send it back). */
  readonly version: number;
  readonly dnr: DnrInfo | null;
  readonly staff: StoredStaffAmenities | null;
}

/** Where DNR's property info comes from (its ArcGIS layer in production, a fake in tests). */
export interface WmaInfoSource {
  fetch(): Promise<WmaInfoSeed>;
}
