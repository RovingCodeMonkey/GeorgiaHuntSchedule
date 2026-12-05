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

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async query(
    q: ArcgisQuery,
    offset: number,
  ): Promise<{ features: { attributes: Record<string, unknown> }[]; exceededTransferLimit?: boolean | undefined }> {
    const params = new URLSearchParams({
      where: q.where,
      outFields: q.outFields.join(','),
      returnGeometry: 'false',
      orderByFields: q.orderBy,
      resultOffset: String(offset),
      resultRecordCount: String(PAGE_SIZE),
      f: 'json',
    });
    const url = `${q.layerUrl.replace(/\/+$/, '')}/query?${params.toString()}`;
    const log = this.opts.logger.child({ source: 'arcgis', query: q.label, offset });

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
