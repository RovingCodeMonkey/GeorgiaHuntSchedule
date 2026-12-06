/**
 * Harvest summaries from the Georgia DNR "WMA Hunt Summaries" ArcGIS feature layer, read through
 * its public REST query endpoint with the polite `ArcgisClient` (the dashboard itself is never
 * scraped). A season (about 450 rows) is a single request.
 */
import { z } from 'zod';
import { UpstreamError } from '../../domain/errors.js';
import type { HarvestSource, HarvestSourceRow } from '../../domain/harvest.js';
import { ArcgisClient, type ArcgisClientOptions } from './arcgis-client.js';

const OUT_FIELDS = ['objectid', 'wmaname', 'hunt', 'num_hunters', 'num_bucks', 'num_does', 'total_deer', 'total_bears'];

const count = z.number().nullable().optional();
const AttributesSchema = z.object({
  objectid: z.number().int(),
  wmaname: z.string().nullable().optional(),
  hunt: z.string().nullable().optional(),
  num_hunters: count,
  num_bucks: count,
  num_does: count,
  total_deer: count,
  total_bears: count,
});

export interface ArcgisHarvestOptions extends ArcgisClientOptions {
  /** The feature layer URL (…/FeatureServer/0). */
  readonly url: string;
  /** A client shared with the daily check, so both keep to one pace; else its own. */
  readonly client?: ArcgisClient;
}

export class ArcgisHarvestSource implements HarvestSource {
  private readonly client: ArcgisClient;

  constructor(private readonly opts: ArcgisHarvestOptions) {
    this.client = opts.client ?? new ArcgisClient(opts);
  }

  async fetchSeason(seasonStartYear: number): Promise<HarvestSourceRow[]> {
    const rows = await this.client.queryAll({
      layerUrl: this.opts.url,
      where: `Season='${String(seasonStartYear)}'`,
      outFields: OUT_FIELDS,
      orderBy: 'objectid',
      label: `Harvest data for ${String(seasonStartYear)}`,
    });
    return rows.map((r) => {
      const parsed = AttributesSchema.safeParse(r);
      if (!parsed.success) throw new UpstreamError('The harvest data service sent an unexpected response');
      return toRow(parsed.data);
    });
  }
}

function toRow(a: z.infer<typeof AttributesSchema>): HarvestSourceRow {
  return {
    objectId: a.objectid,
    wmaName: (a.wmaname ?? '').trim(),
    hunt: (a.hunt ?? '').replace(/\s+/g, ' ').trim(),
    numHunters: a.num_hunters ?? null,
    numBucks: a.num_bucks ?? null,
    numDoes: a.num_does ?? null,
    totalDeer: a.total_deer ?? null,
    totalBears: a.total_bears ?? null,
  };
}
