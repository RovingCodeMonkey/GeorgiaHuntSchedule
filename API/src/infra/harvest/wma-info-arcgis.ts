/**
 * Georgia DNR's `WMA_HuntingOpportunities` layer: per property, camping, ADA access, a boat ramp and
 * DNR's page, read with the polite `ArcgisClient` (one request). Only those fields are asked for;
 * the free-text season summaries never are (the booklet is our source for seasons).
 */
import { z } from 'zod';
import { WMA_INFO_URL } from '../../config/defaults.js';
import { UpstreamError } from '../../domain/errors.js';
import {
  WMA_INFO_FORMAT,
  WMA_INFO_SOURCE_KEY,
  WmaInfoSeedSchema,
  yes,
  type WmaInfoSeed,
  type WmaInfoSource,
} from '../../domain/wma-info.js';
import { ArcgisClient, type ArcgisClientOptions } from './arcgis-client.js';

const text = z.string().nullable().optional();
const RowSchema = z.object({
  PropName: z.string(),
  Crosswalk: text,
  PropCategory: text,
  Camping: text,
  ADA: text,
  BoatRamp: text,
  ShowcaseUR: text,
  Accomodations: text,
});

/** DNR's property page for a land, or null (only web links are kept). */
const link = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? '';
  return /^https?:\/\/\S+$/i.test(trimmed) ? trimmed : null;
};
const blankToNull = (value: string | null | undefined): string | null => {
  const trimmed = value?.replace(/\s+/g, ' ').trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

export interface WmaInfoSourceOptions extends ArcgisClientOptions {
  readonly url?: string;
  /** The shared client (one pace with every other ArcGIS request); a new one otherwise. */
  readonly client?: ArcgisClient;
}

export class ArcgisWmaInfoSource implements WmaInfoSource {
  private readonly client: ArcgisClient;
  private readonly url: string;

  constructor(opts: WmaInfoSourceOptions) {
    this.client = opts.client ?? new ArcgisClient(opts);
    this.url = opts.url ?? WMA_INFO_URL;
  }

  async fetch(): Promise<WmaInfoSeed> {
    const rows = await this.client.queryAll({
      layerUrl: this.url,
      where: '1=1',
      outFields: ['OBJECTID', ...Object.keys(RowSchema.shape)],
      orderBy: 'OBJECTID',
      label: 'DNR property info',
    });
    const parsed = rows.map((r) => {
      const row = RowSchema.safeParse(r);
      if (!row.success) throw new UpstreamError('The DNR property service sent an unexpected response');
      return row.data;
    });
    if (parsed.length === 0) throw new UpstreamError('The DNR property service listed no properties');
    return WmaInfoSeedSchema.parse({
      format: WMA_INFO_FORMAT,
      source: {
        key: WMA_INFO_SOURCE_KEY,
        name: 'Georgia DNR Wildlife Management Areas',
        url: 'https://georgiawildlife.com/',
      },
      fetched_at: new Date().toISOString(),
      rows: parsed
        .map((r) => ({
          name: r.PropName.replace(/\s+/g, ' ').trim(),
          crosswalk: blankToNull(r.Crosswalk),
          category: blankToNull(r.PropCategory),
          camping: yes(r.Camping),
          ada: yes(r.ADA),
          boat_ramp: yes(r.BoatRamp),
          dnr_url: link(r.ShowcaseUR),
          lodging_url: link(r.Accomodations),
        }))
        .sort((a, b) => (a.crosswalk ?? a.name).localeCompare(b.crosswalk ?? b.name) || a.name.localeCompare(b.name)),
    });
  }
}
