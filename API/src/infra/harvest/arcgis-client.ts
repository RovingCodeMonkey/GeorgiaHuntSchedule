/**
 * A polite reader for Georgia DNR's public ArcGIS feature layers, through their REST query
 * endpoint (dashboards are never scraped).
 *
 * Deliberately slow so it is never mistaken for a bot: one request at a time, spaced by a
 * requests-per-minute limit plus random jitter, only the fields asked for, and few, long-backoff
 * retries that honour Retry-After.
 */
import { z } from 'zod';
import { UpstreamError } from '../../domain/errors.js';
import type { Logger } from '../../lib/logger.js';
import { RateLimiter } from '../rate-limiter.js';

/** The layers' maxRecordCount (DNR's are 1000 or 2000). */
const PAGE_SIZE = 1000;
/** A safety stop: no query we make returns more than a few thousand rows. */
const MAX_PAGES = 20;
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RETRIES = 2;
const BACKOFF_BASE_MS = 30_000;
const MAX_RETRY_AFTER_MS = 5 * 60_000;
const MAX_JITTER_MS = 3_000;
/** Generic, with nothing about who runs it. */
const USER_AGENT = 'ga-hunts-harvest-import/1.0';
const RETRY_STATUS: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504]);
const LIMITER_KEY = 'arcgis';

const QueryResponseSchema = z.union([
  z.object({ error: z.object({ code: z.number().optional(), message: z.string().optional() }) }),
  z.object({
    features: z.array(z.object({ attributes: z.record(z.string(), z.unknown()) })),
    exceededTransferLimit: z.boolean().optional(),
  }),
]);

/** A layer's description (`?f=json`): only when its data last changed. */
const LayerInfoSchema = z.union([
  z.object({ error: z.object({ code: z.number().optional(), message: z.string().optional() }) }),
  z.object({ editingInfo: z.object({ dataLastEditDate: z.number().optional() }).optional() }),
]);

/** A `f=geojson` page: features with their geometry (WGS84) and the fields asked for. */
const GeoJsonPageSchema = z.union([
  z.object({ error: z.object({ code: z.number().optional(), message: z.string().optional() }) }),
  z.object({
    type: z.literal('FeatureCollection'),
    features: z.array(
      z.object({
        type: z.literal('Feature'),
        geometry: z.object({ type: z.string(), coordinates: z.array(z.unknown()) }).nullable(),
        properties: z.record(z.string(), z.unknown()).nullable(),
      }),
    ),
    // Newer servers put the paging flag in `properties`, older ones at the top level.
    exceededTransferLimit: z.boolean().optional(),
    properties: z.object({ exceededTransferLimit: z.boolean().optional() }).loose().optional(),
  }),
]);

/** One feature of a geometry query: its GeoJSON geometry (null when the source has none) and fields. */
export interface ArcgisFeature {
  readonly geometry: { readonly type: string; readonly coordinates: readonly unknown[] } | null;
  readonly properties: Record<string, unknown>;
}

export interface ArcgisFeatureQuery extends ArcgisQuery {
  /** Simplification the server applies first, in degrees (`maxAllowableOffset`). */
  readonly maxAllowableOffset?: number;
  /** Decimal places the server keeps (`geometryPrecision`). */
  readonly precision?: number;
  /** Only features touching this box, [west, south, east, north] in WGS84 (for a layer with no state field). */
  readonly envelope?: readonly [number, number, number, number];
}

export interface ArcgisClientOptions {
  /** Requests per minute. */
  readonly rpm: number;
  readonly logger: Logger;
  readonly fetchFn?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  /** 0 ≤ n < 1, for jitter. */
  readonly random?: () => number;
}

export interface ArcgisQuery {
  /** The layer URL (…/FeatureServer/0). */
  readonly layerUrl: string;
  readonly where: string;
  readonly outFields: readonly string[];
  /** A unique field, so pages don't overlap. */
  readonly orderBy: string;
  /** For logs and errors ("harvest data for 2025"). */
  readonly label: string;
}

export class ArcgisClient {
  private readonly limiter: RateLimiter;
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  /** Requests never overlap, even when two imports are asked for at once. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly opts: ArcgisClientOptions) {
    this.sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.limiter = new RateLimiter({ [LIMITER_KEY]: opts.rpm }, opts.now, this.sleep);
    this.fetchFn = opts.fetchFn ?? fetch;
    this.random = opts.random ?? Math.random;
  }

  /** Every matching row's attributes, page by page. */
  async queryAll(q: ArcgisQuery): Promise<Record<string, unknown>[]> {
    const rows: Record<string, unknown>[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await this.serial(() => this.query(q, page * PAGE_SIZE));
      rows.push(...body.features.map((f) => f.attributes));
      if (body.exceededTransferLimit !== true || body.features.length === 0) return rows;
    }
    throw new UpstreamError(`${q.label} ran past ${String(MAX_PAGES)} pages`);
  }

  /**
   * Every matching feature with its geometry as GeoJSON in WGS84 (`f=geojson`, `outSR=4326`), page by
   * page, with the same pacing as `queryAll`.
   */
  async queryFeatures(q: ArcgisFeatureQuery): Promise<ArcgisFeature[]> {
    const out: ArcgisFeature[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const params: Record<string, string> = { returnGeometry: 'true', outSR: '4326', f: 'geojson' };
      if (q.maxAllowableOffset !== undefined) params.maxAllowableOffset = String(q.maxAllowableOffset);
      if (q.precision !== undefined) params.geometryPrecision = String(q.precision);
      if (q.envelope) {
        params.geometry = q.envelope.join(',');
        params.geometryType = 'esriGeometryEnvelope';
        params.inSR = '4326';
        params.spatialRel = 'esriSpatialRelIntersects';
      }
      const raw = await this.serial(() => this.request(q, page * PAGE_SIZE, params));
      const parsed = GeoJsonPageSchema.safeParse(raw);
      if (!parsed.success) throw new UpstreamError(`${q.label}: the map service sent an unexpected response`);
      if ('error' in parsed.data) {
        throw new UpstreamError(`${q.label}: the map service refused the query: ${parsed.data.error.message ?? '?'}`);
      }
      const body = parsed.data;
      out.push(...body.features.map((f) => ({ geometry: f.geometry, properties: f.properties ?? {} })));
      const more = body.exceededTransferLimit ?? body.properties?.exceededTransferLimit ?? false;
      if (!more || body.features.length === 0) return out;
    }
    throw new UpstreamError(`${q.label} ran past ${String(MAX_PAGES)} pages`);
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async query(
    q: ArcgisQuery,
    offset: number,
  ): Promise<{ features: { attributes: Record<string, unknown> }[]; exceededTransferLimit?: boolean | undefined }> {
    const parsed = QueryResponseSchema.safeParse(await this.request(q, offset, { returnGeometry: 'false', f: 'json' }));
    if (!parsed.success) throw new UpstreamError('The harvest data service sent an unexpected response');
    if ('error' in parsed.data) {
      throw new UpstreamError(
        `The harvest data service refused the query: ${parsed.data.error.message ?? 'unknown error'}`,
      );
    }
    return parsed.data;
  }

  /**
   * The layer's `editingInfo.dataLastEditDate` (ms since the epoch): when its rows last changed. Null
   * when the layer doesn't say (the caller then compares figures instead).
   */
  async layerEdited(layerUrl: string, label: string): Promise<number | null> {
    const url = `${trimmed(layerUrl)}?f=json`;
    const parsed = LayerInfoSchema.safeParse(await this.serial(() => this.get(url, label, {})));
    if (!parsed.success) throw new UpstreamError(`${label}: the map service sent an unexpected response`);
    if ('error' in parsed.data) {
      throw new UpstreamError(`${label}: the map service refused the request: ${parsed.data.error.message ?? '?'}`);
    }
    return parsed.data.editingInfo?.dataLastEditDate ?? null;
  }

  /**
   * Rows per value of `groupBy`, and sums of `sumFields`, in one statistics query (no rows are sent):
   * a cheap fingerprint of each group, compared before anything is downloaded.
   */
  async groupFigures(
    layerUrl: string,
    groupBy: string,
    sumFields: readonly string[],
    label: string,
  ): Promise<Map<string, { count: number; sums: Record<string, number> }>> {
    const stats = [
      { statisticType: 'count', onStatisticField: groupBy, outStatisticFieldName: 'n_rows' },
      ...sumFields.map((f) => ({ statisticType: 'sum', onStatisticField: f, outStatisticFieldName: `sum_${f}` })),
    ];
    const params = new URLSearchParams({
      where: '1=1',
      groupByFieldsForStatistics: groupBy,
      outStatistics: JSON.stringify(stats),
      returnGeometry: 'false',
      f: 'json',
    });
    const url = `${trimmed(layerUrl)}/query?${params.toString()}`;
    const parsed = QueryResponseSchema.safeParse(await this.serial(() => this.get(url, label, {})));
    if (!parsed.success) throw new UpstreamError(`${label}: the map service sent an unexpected response`);
    if ('error' in parsed.data) {
      throw new UpstreamError(`${label}: the map service refused the query: ${parsed.data.error.message ?? '?'}`);
    }
    const out = new Map<string, { count: number; sums: Record<string, number> }>();
    for (const { attributes: a } of parsed.data.features) {
      const group = a[groupBy];
      // Season fields are text ('2025') or numbers; other values aren't groups we compare.
      if (typeof group !== 'string' && typeof group !== 'number') continue;
      const sums: Record<string, number> = {};
      for (const f of sumFields) sums[f] = numberOr0(a[`sum_${f}`]);
      out.set(String(group), { count: numberOr0(a.n_rows), sums });
    }
    return out;
  }

  /** One page's parsed JSON (null when the body isn't JSON), with pacing, jitter and retries. */
  private request(q: ArcgisQuery, offset: number, extra: Record<string, string>): Promise<unknown> {
    const params = new URLSearchParams({
      where: q.where,
      outFields: q.outFields.join(','),
      orderByFields: q.orderBy,
      resultOffset: String(offset),
      resultRecordCount: String(PAGE_SIZE),
      ...extra,
    });
    return this.get(`${trimmed(q.layerUrl)}/query?${params.toString()}`, q.label, { offset });
  }

  private async get(url: string, label: string, context: Record<string, unknown>): Promise<unknown> {
    const log = this.opts.logger.child({ source: 'arcgis', query: label, ...context });

    for (let attempt = 0; ; attempt++) {
      await this.limiter.acquire(LIMITER_KEY);
      await this.sleep(Math.floor(this.random() * MAX_JITTER_MS));
      let response: Response;
      try {
        response = await this.fetchFn(url, {
          headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (err) {
        if (attempt < MAX_RETRIES) {
          log.warn('harvest source request failed; retrying', { attempt, error: String(err) });
          await this.sleep(backoff(attempt));
          continue;
        }
        throw new UpstreamError('The harvest data service could not be reached', { cause: err });
      }

      if (!response.ok) {
        if (RETRY_STATUS.has(response.status) && attempt < MAX_RETRIES) {
          const wait = retryAfterMs(response.headers.get('retry-after')) ?? backoff(attempt);
          log.warn('harvest source busy; waiting', { status: response.status, attempt, waitMs: wait });
          await this.sleep(wait);
          continue;
        }
        throw new UpstreamError(`The harvest data service answered HTTP ${String(response.status)}`);
      }

      return await response.json().catch((): unknown => null);
    }
  }
}

function trimmed(layerUrl: string): string {
  return layerUrl.replace(/\/+$/, '');
}

function numberOr0(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function backoff(attempt: number): number {
  return BACKOFF_BASE_MS * 2 ** attempt;
}

/** Retry-After in seconds or as an HTTP date; capped. */
function retryAfterMs(header: string | null): number | null {
  if (header === null || header.trim() === '') return null;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  if (!Number.isFinite(ms)) return null;
  return Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS);
}
