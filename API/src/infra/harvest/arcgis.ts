/**
 * Harvest summaries from the Georgia DNR "WMA Hunt Summaries" ArcGIS feature layer, read through
 * its public REST query endpoint (the dashboard itself is never scraped).
 *
 * The client is deliberately slow and polite so it is never mistaken for a bot: one request at a
 * time, spaced by a requests-per-minute limit plus random jitter, only the fields we use, and few,
 * long-backoff retries that honour Retry-After. A season (about 450 rows) is a single request.
 */
import { z } from 'zod';
import { UpstreamError } from '../../domain/errors.js';
import type { HarvestSource, HarvestSourceRow } from '../../domain/harvest.js';
import type { Logger } from '../../lib/logger.js';
import { RateLimiter } from '../rate-limiter.js';

const OUT_FIELDS = ['objectid', 'wmaname', 'hunt', 'num_hunters', 'num_bucks', 'num_does', 'total_deer', 'total_bears'];
/** The layer's maxRecordCount. */
const PAGE_SIZE = 1000;
/** A safety stop: a season has about 500 rows. */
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

const count = z.number().nullable().optional();
const FeatureSchema = z.object({
  attributes: z.object({
    objectid: z.number().int(),
    wmaname: z.string().nullable().optional(),
    hunt: z.string().nullable().optional(),
    num_hunters: count,
    num_bucks: count,
    num_does: count,
    total_deer: count,
    total_bears: count,
  }),
});
const QueryResponseSchema = z.union([
  z.object({ error: z.object({ code: z.number().optional(), message: z.string().optional() }) }),
  z.object({ features: z.array(FeatureSchema), exceededTransferLimit: z.boolean().optional() }),
]);

export interface ArcgisHarvestOptions {
  /** The feature layer URL (…/FeatureServer/0). */
  readonly url: string;
  /** Requests per minute. */
  readonly rpm: number;
  readonly logger: Logger;
  readonly fetchFn?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  /** 0 ≤ n < 1, for jitter. */
  readonly random?: () => number;
}

export class ArcgisHarvestSource implements HarvestSource {
  private readonly limiter: RateLimiter;
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  /** Requests never overlap, even when two imports are asked for at once. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly opts: ArcgisHarvestOptions) {
    this.sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.limiter = new RateLimiter({ [LIMITER_KEY]: opts.rpm }, opts.now, this.sleep);
    this.fetchFn = opts.fetchFn ?? fetch;
    this.random = opts.random ?? Math.random;
  }

  async fetchSeason(seasonStartYear: number): Promise<HarvestSourceRow[]> {
    const rows: HarvestSourceRow[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await this.serial(() => this.query(seasonStartYear, page * PAGE_SIZE));
      rows.push(...body.features.map((f) => toRow(f.attributes)));
      if (body.exceededTransferLimit !== true || body.features.length === 0) return rows;
    }
    throw new UpstreamError(`Harvest data for ${String(seasonStartYear)} ran past ${String(MAX_PAGES)} pages`);
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async query(
    seasonStartYear: number,
    offset: number,
  ): Promise<{ features: z.infer<typeof FeatureSchema>[]; exceededTransferLimit?: boolean | undefined }> {
    const params = new URLSearchParams({
      where: `Season='${String(seasonStartYear)}'`,
      outFields: OUT_FIELDS.join(','),
      returnGeometry: 'false',
      orderByFields: 'objectid',
      resultOffset: String(offset),
      resultRecordCount: String(PAGE_SIZE),
      f: 'json',
    });
    const url = `${this.opts.url.replace(/\/+$/, '')}/query?${params.toString()}`;
    const log = this.opts.logger.child({ source: 'arcgis', season: seasonStartYear, offset });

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

      const parsed = QueryResponseSchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success) throw new UpstreamError('The harvest data service sent an unexpected response');
      if ('error' in parsed.data) {
        throw new UpstreamError(
          `The harvest data service refused the query: ${parsed.data.error.message ?? 'unknown error'}`,
        );
      }
      return parsed.data;
    }
  }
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

function toRow(a: z.infer<typeof FeatureSchema>['attributes']): HarvestSourceRow {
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
