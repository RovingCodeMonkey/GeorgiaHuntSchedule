/**
 * The daily check's requests (`SourceProbes`, domain/data-checks.ts): ArcGIS layers through the shared
 * polite `ArcgisClient`, and DNR's web pages through a conditional GET paced per host at
 * `DNR_WEB_RPM`, with jitter, a generic User-Agent, at most two retries and Retry-After honoured.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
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
const MAX_REDIRECTS = 3;
const REDIRECT_STATUS: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
const RETRY_STATUS: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504]);

export interface HttpProbesOptions {
  /** Null: ArcGIS sources are off (HARVEST_STATS_URL=off); their probes throw. */
  readonly arcgis: ArcgisClient | null;
  /** Requests per minute per web host. */
  readonly webRpm: number;
  readonly logger: Logger;
  readonly fetchFn?: typeof fetch;
  readonly lookup?: (hostname: string) => Promise<readonly string[]>;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  readonly random?: () => number;
}

export class HttpSourceProbes implements SourceProbes {
  private readonly limiter: RateLimiter;
  private readonly fetchFn: typeof fetch;
  private readonly lookup: (hostname: string) => Promise<readonly string[]>;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly opts: HttpProbesOptions) {
    this.sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.fetchFn = opts.fetchFn ?? fetch;
    this.lookup =
      opts.lookup ?? (async (hostname) => (await dnsLookup(hostname, { all: true })).map((entry) => entry.address));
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

  postForm(url: string, fields: Readonly<Record<string, string>>): Promise<string> {
    return this.queued(async () => {
      const body = new URLSearchParams(fields).toString();
      const parsed = await this.validateUrl(url);
      const log = this.opts.logger.child({ source: 'web', host: parsed.host });
      const headers = {
        Accept: 'text/html',
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded',
      };
      const response = await this.sendWithRetries(parsed, 'POST', headers, log, body);
      if (response === null || REDIRECT_STATUS.has(response.status)) {
        await response?.body?.cancel();
        throw new UpstreamError(`${parsed.host} answered the form with a redirect`);
      }
      const length = Number(response.headers.get('content-length') ?? '0');
      if (length > MAX_PAGE_BYTES) throw new UpstreamError(`${parsed.host} sent a page too large to check`);
      return readBodyCapped(response, parsed.host, MAX_PAGE_BYTES);
    });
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
    const host = new URL(response.url || url).host;
    const length = Number(response.headers.get('content-length') ?? '0');
    if (length > MAX_PAGE_BYTES) throw new UpstreamError(`${host} sent a page too large to check`);
    const body = await readBodyCapped(response, host, MAX_PAGE_BYTES);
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
   * One conditional request, paced per host, with jitter, at most two retries, Retry-After,
   * HTTPS-only SSRF protection, and manual redirect validation. Null: 304 Not Modified.
   */
  private async send(
    url: string,
    method: 'GET' | 'HEAD',
    accept: string,
    previous: ProbeState,
  ): Promise<Response | null> {
    const headers: Record<string, string> = { Accept: accept, 'User-Agent': USER_AGENT };
    if (previous.etag) headers['If-None-Match'] = previous.etag;
    if (previous.lastModified) headers['If-Modified-Since'] = previous.lastModified;

    let currentUrl = url;
    for (let hop = 0; ; hop++) {
      const parsed = await this.validateUrl(currentUrl);
      const log = this.opts.logger.child({ source: 'web', host: parsed.host });
      const response = await this.sendWithRetries(parsed, method, headers, log);
      if (response === null) return null;
      if (REDIRECT_STATUS.has(response.status)) {
        await response.body?.cancel();
        if (hop >= MAX_REDIRECTS) throw new UpstreamError(`${parsed.host} redirected too many times`);
        const location = response.headers.get('location');
        if (!location) throw new UpstreamError(`${parsed.host} redirected without a Location header`);
        currentUrl = new URL(location, parsed).toString();
        continue;
      }
      return response;
    }
  }

  private async sendWithRetries(
    parsed: URL,
    method: 'GET' | 'HEAD' | 'POST',
    headers: Record<string, string>,
    log: Logger,
    body?: string,
  ): Promise<Response | null> {
    for (let attempt = 0; ; attempt++) {
      await this.limiter.acquire(parsed.host);
      await this.sleep(Math.floor(this.random() * MAX_JITTER_MS));
      let response: Response;
      try {
        response = await this.fetchFn(parsed.toString(), {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
          redirect: 'manual',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (err) {
        if (attempt < MAX_RETRIES) {
          log.warn('page request failed; retrying', { attempt, error: String(err) });
          await this.sleep(BACKOFF_BASE_MS * 2 ** attempt);
          continue;
        }
        throw new UpstreamError(`${parsed.host} could not be reached`, { cause: err });
      }
      if (response.status === 304) return null;
      if (REDIRECT_STATUS.has(response.status)) return response;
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

  private async validateUrl(rawUrl: string): Promise<URL> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new UpstreamError('Invalid probe URL');
    }
    if (parsed.protocol !== 'https:') throw new UpstreamError('Only HTTPS web pages are checked');
    if (parsed.username !== '' || parsed.password !== '') {
      throw new UpstreamError('Probe URLs cannot include credentials');
    }
    const host = parsed.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) !== 0) {
      if (isBlockedIp(host)) throw new UpstreamError(`${parsed.host} resolves to a disallowed address`);
      return parsed;
    }
    let addresses: readonly string[];
    try {
      addresses = await this.lookup(host);
    } catch (err) {
      throw new UpstreamError(`${parsed.host} could not be resolved`, { cause: err });
    }
    if (addresses.length === 0 || addresses.some((addr) => isBlockedIp(addr))) {
      throw new UpstreamError(`${parsed.host} resolves to a disallowed address`);
    }
    return parsed;
  }
}

async function readBodyCapped(response: Response, host: string, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      const chunk = result.value;
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new UpstreamError(`${host} sent a page too large to check`);
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

/** True for loopback, private, link-local / metadata, CGNAT, multicast, or unspecified IPs. */
export function isBlockedIp(raw: string): boolean {
  const ip = raw.split('%')[0] ?? raw;
  const family = isIP(ip);
  if (family === 4) return isBlockedIpv4(ip);
  if (family === 6) return isBlockedIpv6(ip);
  return true;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isBlockedIpv6(ip: string): boolean {
  const groups = parseIpv6Groups(ip);
  if (!groups) return true;
  const isZeroPrefix = groups.slice(0, 5).every((g) => g === 0);
  // IPv4-mapped (::ffff:a.b.c.d) or IPv4-compatible (::a.b.c.d, excluding :: and ::1)
  if (isZeroPrefix && groups[5] === 0xffff) {
    return isBlockedIpv4Groups(groups[6], groups[7]);
  }
  if (isZeroPrefix && groups[5] === 0) {
    if (groups[6] === 0 && (groups[7] === 0 || groups[7] === 1)) return true; // :: and ::1
    if (groups[6] !== 0) return isBlockedIpv4Groups(groups[6], groups[7]);
  }
  const first = groups[0];
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 (ULA)
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
  if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 (site-local)
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)
  return false;
}

function isBlockedIpv4Groups(hi: number, lo: number): boolean {
  return isBlockedIpv4(`${String(hi >> 8)}.${String(hi & 0xff)}.${String(lo >> 8)}.${String(lo & 0xff)}`);
}

function parseIpv6Groups(ip: string): [number, number, number, number, number, number, number, number] | null {
  const [headPart, tailPart, extra] = ip.split('::');
  if (extra !== undefined) return null;
  const expand = (part: string): number[] | null => {
    if (part === '') return [];
    const tokens = part.split(':');
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i] ?? '';
      if (tok.includes('.')) {
        if (i !== tokens.length - 1) return null;
        const octets = tok.split('.').map(Number);
        if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
        const [b0 = 0, b1 = 0, b2 = 0, b3 = 0] = octets;
        out.push((b0 << 8) | b1, (b2 << 8) | b3);
      } else {
        const val = Number.parseInt(tok, 16);
        if (!Number.isInteger(val) || val < 0 || val > 0xffff) return null;
        out.push(val);
      }
    }
    return out;
  };
  const head = expand(headPart ?? '');
  const tail = tailPart === undefined ? [] : expand(tailPart);
  if (!head || !tail) return null;
  const missing = 8 - (head.length + tail.length);
  if (tailPart === undefined ? missing !== 0 : missing < 1) return null;
  const full = [...head, ...Array<number>(missing).fill(0), ...tail];
  return full.length === 8 ? (full as [number, number, number, number, number, number, number, number]) : null;
}

/** Retry-After in seconds or as an HTTP date; capped. */
function retryAfterMs(header: string | null): number | null {
  if (header === null || header.trim() === '') return null;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  if (!Number.isFinite(ms)) return null;
  return Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS);
}
