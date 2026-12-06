/**
 * One spring of Georgia DNR's Game Check turkey figures: the county layer, the WMA layer and that
 * summer's brood survey, read with the polite `ArcgisClient` (three requests a spring). Only the
 * aggregate fields are asked for; no harvest records.
 */
import { z } from 'zod';
import { TURKEY_BROOD_URL, TURKEY_DASHBOARD_URL, TURKEY_HARVEST_URL } from '../../config/defaults.js';
import {
  TURKEY_HARVEST_FORMAT,
  TURKEY_SOURCE_KEY,
  TurkeySpringSchema,
  type TurkeySource,
  type TurkeySpring,
} from '../../domain/county-harvest.js';
import { UpstreamError } from '../../domain/errors.js';
import { ArcgisClient, type ArcgisClientOptions } from './arcgis-client.js';

const REGION = z.enum(['1', '2', '3', '4', '5']);
const num = z.number().nullable().optional();
const CountySchema = z.object({
  County: z.string(),
  Gobblers: num,
  Physio_Region: z.string().nullable().optional(),
});
const WmaSchema = z.object({
  PropName: z.string(),
  Tract_Name: z.string().nullable().optional(),
  Gobblers: num,
  AreaSqMi: num,
});
const BroodSchema = z.object({
  PhysioRegion: z.string(),
  SUM_hen_total: num,
  SUM_NumPoults: num,
});

export interface TurkeySourceOptions extends ArcgisClientOptions {
  readonly harvestUrl?: string;
  readonly broodUrl?: string;
  /** A client shared with other DNR fetches and the daily check, so all keep to one pace; else its own. */
  readonly client?: ArcgisClient;
}

export class ArcgisTurkeySource implements TurkeySource {
  private readonly client: ArcgisClient;
  private readonly harvestUrl: string;
  private readonly broodUrl: string;

  constructor(opts: TurkeySourceOptions) {
    this.client = opts.client ?? new ArcgisClient(opts);
    this.harvestUrl = (opts.harvestUrl ?? TURKEY_HARVEST_URL).replace(/\/+$/, '');
    this.broodUrl = opts.broodUrl ?? TURKEY_BROOD_URL;
  }

  async fetchSpring(spring: number): Promise<TurkeySpring> {
    const year = String(spring);
    const counties = parseAll(
      CountySchema,
      await this.client.queryAll({
        layerUrl: `${this.harvestUrl}/0`,
        where: `Year=${year}`,
        outFields: ['OBJECTID', 'County', 'Gobblers', 'Physio_Region'],
        orderBy: 'OBJECTID',
        label: `Turkey counties for spring ${year}`,
      }),
    );
    const wmas = parseAll(
      WmaSchema,
      await this.client.queryAll({
        layerUrl: `${this.harvestUrl}/1`,
        where: `SeasonYear=${year}`,
        outFields: ['OBJECTID', 'PropName', 'Tract_Name', 'Gobblers', 'AreaSqMi'],
        orderBy: 'OBJECTID',
        label: `Turkey WMAs for spring ${year}`,
      }),
    );
    const brood = parseAll(
      BroodSchema,
      await this.client.queryAll({
        layerUrl: this.broodUrl,
        where: `survey_year='${year}'`,
        outFields: ['OBJECTID_1', 'PhysioRegion', 'SUM_hen_total', 'SUM_NumPoults'],
        orderBy: 'OBJECTID_1',
        label: `Turkey brood survey for ${year}`,
      }),
    );
    if (counties.length === 0) throw new UpstreamError(`DNR has no turkey figures for spring ${year} yet`);

    return TurkeySpringSchema.parse({
      format: TURKEY_HARVEST_FORMAT,
      source: {
        key: TURKEY_SOURCE_KEY,
        name: 'Georgia DNR Turkey Harvest Map (Game Check)',
        url: TURKEY_DASHBOARD_URL,
      },
      spring,
      season: spring - 1,
      fetched_at: new Date().toISOString(),
      counties: counties
        .map((c) => ({
          county: c.County.trim(),
          gobblers: Math.max(0, Math.round(c.Gobblers ?? 0)),
          physio_region: REGION.safeParse(c.Physio_Region?.trim()).data ?? null,
        }))
        .sort((a, b) => a.county.localeCompare(b.county)),
      wmas: wmas
        .map((w) => ({
          name: w.PropName.replace(/\s+/g, ' ').trim(),
          tract: blankToNull(w.Tract_Name?.replace(/\s+/g, ' ').trim()),
          gobblers: Math.max(0, Math.round(w.Gobblers ?? 0)),
          area_sq_mi: w.AreaSqMi === null || w.AreaSqMi === undefined ? null : Math.round(w.AreaSqMi * 100) / 100,
        }))
        .sort((a, b) => a.name.localeCompare(b.name) || (a.tract ?? '').localeCompare(b.tract ?? '')),
      brood: brood
        .flatMap((b) => {
          const region = REGION.safeParse(b.PhysioRegion.trim()).data;
          return region
            ? [{ region, hens: Math.round(b.SUM_hen_total ?? 0), poults: Math.round(b.SUM_NumPoults ?? 0) }]
            : [];
        })
        .sort((a, b) => a.region.localeCompare(b.region)),
    });
  }
}

function blankToNull(text: string | undefined): string | null {
  return text === undefined || text === '' ? null : text;
}

function parseAll<T>(schema: z.ZodType<T>, rows: readonly Record<string, unknown>[]): T[] {
  return rows.map((r) => {
    const parsed = schema.safeParse(r);
    if (!parsed.success) throw new UpstreamError('The turkey data service sent an unexpected response');
    return parsed.data;
  });
}
