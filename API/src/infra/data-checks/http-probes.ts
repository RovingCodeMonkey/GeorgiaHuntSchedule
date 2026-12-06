/**
 * The daily check's requests (`SourceProbes`, domain/data-checks.ts): ArcGIS layers through the shared
 * polite `ArcgisClient`, and DNR's web pages through a conditional GET paced per host at
 * `DNR_WEB_RPM`, with jitter, a generic User-Agent, at most two retries and Retry-After honoured.
 */
import type { FileProbe, GroupFigures, PageProbe, ProbeState, SourceProbes } from '../../domain/data-checks.js';
import { UpstreamError } from '../../domain/errors.js';
import type { Logger } from '../../lib/logger.js';
import type { ArcgisClient } from '../harvest/arcgis-client.js';
import { RateLimiter } from '../rate-limiter.js';

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RETRIES = 2;
const BACKOFF_BASE_MS = 30_000;
const MAX_RETRY_AFTER_MS = 5 * 60_000;
const MAX_JITTER_MS = 3_000;
/** Pages larger than this are refused (DNR's CWD page is about 100 KB). */
const MAX_PAGE_BYTES = 2_000_000;
/** Generic, with nothing about who runs it. */
const USER_AGENT = 'ga-hunts-data-check/1.0';
const RETRY_STATUS: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504]);

export interface HttpProbesOptions {
  /** Null: ArcGIS sources are off (HARVEST_STATS_URL=off); their probes throw. */
  readonly arcgis: ArcgisClient | null;
  /** Requests per minute per web host. */
  readonly webRpm: number;
  readonly logger: Logger;
  readonly fetchFn?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  readonly random?: () => number;
}

export class HttpSourceProbes implements SourceProbes {
  private readonly limiter: RateLimiter;
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly opts: HttpProbesOptions) {
    this.sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.fetchFn = opts.fetchFn ?? fetch;
    this.random = opts.random ?? Math.random;
    // Every host gets the same pace: the limiter reads a key's rate from this proxy.
    const rates = new Proxy<Record<string, number>>({}, { get: () => opts.webRpm });
    this.limiter = new RateLimiter(rates, opts.now, this.sleep);
  }

  async layerEdited(layerUrl: string): Promise<number | null> {
    return this.arcgis().layerEdited(layerUrl, 'Layer last edit');
  }

  async groupFigures(
    layerUrl: string,
    groupBy: string,
    sumFields: readonly string[],
  ): Promise<Map<string, GroupFigures>> {
    return this.arcgis().groupFigures(layerUrl, groupBy, sumFields, `Figures per ${groupBy}`);
  }

  page(url: string, previous: ProbeState): Promise<PageProbe> {
    return this.queued(() => this.getPage(url, previous));
  }

  file(url: string, previous: ProbeState): Promise<FileProbe> {
    return this.queued(() => this.getHead(url, previous));
  }

  /** One web request at a time. */
  private queued<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private arcgis(): ArcgisClient {
    if (!this.opts.arcgis) throw new UpstreamError('ArcGIS sources are turned off on this server');
    return this.opts.arcgis;
  }

  private async getPage(url: string, previous: ProbeState): Promise<PageProbe> {
    const response = await this.send(url, 'GET', 'text/html', previous);
    if (response === null) return { notModified: true };
    const host = new URL(url).host;
    const length = Number(response.headers.get('content-length') ?? '0');
    if (length > MAX_PAGE_BYTES) throw new UpstreamError(`${host} sent a page too large to check`);
    const body = await response.text();
    if (body.length > MAX_PAGE_BYTES) throw new UpstreamError(`${host} sent a page too large to check`);
    return {
      notModified: false,
      body,
      etag: response.headers.get('etag'),
      lastModified: response.headers.get('last-modified'),
    };
  }

  private async getHead(url: string, previous: ProbeState): Promise<FileProbe> {
    const response = await this.send(url, 'HEAD', '*/*', previous);
    if (response === null) return { notModified: true };
    const length = response.headers.get('content-length');
    return {
      notModified: false,
      etag: response.headers.get('etag'),
      lastModified: response.headers.get('last-modified'),
      length: length === null || !/^\d+$/.test(length) ? null : Number(length),
    };
  }

  /**
   * One conditional request, paced per host, with jitter, at most two retries and Retry-After.
   * Null: 304 Not Modified.
   */
  private async send(
    url: string,
    method: 'GET' | 'HEAD',
    accept: string,
    previous: ProbeState,
  ): Promise<Response | null> {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
      throw new UpstreamError('Only web pages are checked');
    const log = this.opts.logger.child({ source: 'web', host: parsed.host });
    const headers: Record<string, string> = { Accept: accept, 'User-Agent': USER_AGENT };
    if (previous.etag) headers['If-None-Match'] = previous.etag;
    if (previous.lastModified) headers['If-Modified-Since'] = previous.lastModified;

    for (let attempt = 0; ; attempt++) {
      await this.limiter.acquire(parsed.host);
      await this.sleep(Math.floor(this.random() * MAX_JITTER_MS));
      let response: Response;
      try {
        response = await this.fetchFn(url, { method, headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      } catch (err) {
        if (attempt < MAX_RETRIES) {
          log.warn('page request failed; retrying', { attempt, error: String(err) });
          await this.sleep(BACKOFF_BASE_MS * 2 ** attempt);
          continue;
        }
        throw new UpstreamError(`${parsed.host} could not be reached`, { cause: err });
      }
      if (response.status === 304) return null;
      if (!response.ok) {
        if (RETRY_STATUS.has(response.status) && attempt < MAX_RETRIES) {
          const wait = retryAfterMs(response.headers.get('retry-after')) ?? BACKOFF_BASE_MS * 2 ** attempt;
          log.warn('page busy; waiting', { status: response.status, attempt, waitMs: wait });
          await this.sleep(wait);
          continue;
        }
        throw new UpstreamError(`${parsed.host} answered HTTP ${String(response.status)}`);
      }
      return response;
    }
  }
}

/** Retry-After in seconds or as an HTTP date; capped. */
function retryAfterMs(header: string | null): number | null {
  if (header === null || header.trim() === '') return null;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  if (!Number.isFinite(ms)) return null;
  return Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS);
}
