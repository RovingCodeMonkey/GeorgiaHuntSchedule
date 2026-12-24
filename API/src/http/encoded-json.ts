import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, constants, gunzip, gzip, gzipSync } from 'node:zlib';
import type { Context, TypedResponse } from 'hono';
import { parseAccept } from 'hono/utils/accept';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { JSONParsed } from 'hono/utils/types';
import type { AppEnv } from './types.js';

/**
 * Up to this many characters an answer is compressed right away, in the request: 1 to 2 ms for a page of hunts, 5 ms at
 * the limit. An exception to "CPU-heavy work runs in a worker thread" (API/AGENTS.md): on a server with one busy core,
 * a small answer handed to Node's threads waited 200 ms or more for its turn. Those are for the outlines.
 */
const SMALL_TEXT = 256 * 1024;

const toGzip = promisify(gzip);
const fromGzip = promisify(gunzip);
const toBrotli = promisify(brotliCompress);

/** The Brotli copies being made, one after another, so they never fill Node's few threads. */
let brotliQueue: Promise<void> = Promise.resolve();

/** A response typed as `c.json(value)` types it, for the RPC client. */
export type JsonResponse<T> = Response & TypedResponse<JSONParsed<T>, ContentfulStatusCode, 'json'>;

/**
 * One finished JSON answer (or page, `html`): serialized once, compressed once, sent many times. Holds the text until
 * it is `packed`, then only the gzip copy (unpacked for the rare client that doesn't take gzip).
 */
export class EncodedJson {
  /** Weak: the gzip, Brotli and plain bodies share it. */
  readonly etag: string;
  private gzipped: Promise<Buffer<ArrayBuffer>> | null = null;
  private brotli: Buffer<ArrayBuffer> | null = null;
  private brotliStarted = false;

  private constructor(
    private text: string | null,
    private readonly contentType = 'application/json',
  ) {
    this.etag = `W/"${createHash('sha1')
      .update(text ?? '')
      .digest('hex')}"`;
  }

  static of(value: unknown): EncodedJson {
    return new EncodedJson(JSON.stringify(value));
  }

  static ofText(json: string): EncodedJson {
    return new EncodedJson(json);
  }

  /** A page of the site. */
  static html(page: string): EncodedJson {
    return new EncodedJson(page, 'text/html; charset=utf-8');
  }

  /** Keeps the gzip copy alone and returns its size in bytes. */
  async pack(): Promise<number> {
    const { length } = await this.gzip();
    this.text = null;
    return length;
  }

  /** Starts making the Brotli copy (best quality: seconds of work for the outlines); gzip is sent until it is ready. */
  prepareBrotli(onError: (err: unknown) => void): void {
    if (this.brotliStarted) return;
    this.brotliStarted = true;
    brotliQueue = brotliQueue
      // After the gzip copy, which someone is waiting for.
      .then(() => this.gzip())
      .then(() => this.plain())
      .then((text) => toBrotli(text, { params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY } }))
      .then((body) => {
        this.brotli = body;
      })
      .catch(onError);
  }

  /**
   * The answer in the best encoding the client takes. With `revalidate`: an ETag and `Cache-Control: no-cache`, and an
   * empty 304 when the client already holds this body.
   */
  async send<T>(c: Context<AppEnv>, options: { readonly revalidate: boolean }): Promise<JsonResponse<T>> {
    c.header('Vary', 'Accept-Encoding', { append: true });
    if (options.revalidate) {
      c.header('ETag', this.etag);
      c.header('Cache-Control', 'no-cache');
      if (etagMatches(c.req.header('If-None-Match'), this.etag)) return c.body(null, 304) as unknown as JsonResponse<T>;
    }
    c.header('Content-Type', this.contentType);
    const accepted = acceptedEncodings(c.req.header('Accept-Encoding'));
    if (this.brotli && accepted.has('br')) {
      c.header('Content-Encoding', 'br');
      return c.body(this.brotli) as unknown as JsonResponse<T>;
    }
    if (accepted.has('gzip')) {
      c.header('Content-Encoding', 'gzip');
      return c.body(await this.gzip()) as unknown as JsonResponse<T>;
    }
    return c.body(await this.plain()) as unknown as JsonResponse<T>;
  }

  private gzip(): Promise<Buffer<ArrayBuffer>> {
    const text = this.text ?? '';
    this.gzipped ??= text.length <= SMALL_TEXT ? Promise.resolve(gzipSync(text)) : toGzip(text);
    return this.gzipped;
  }

  private async plain(): Promise<string> {
    return this.text ?? (await fromGzip(await this.gzip())).toString('utf8');
  }
}

/** The encodings a client takes, lower case (`q=0` refuses one). */
function acceptedEncodings(header: string | undefined): ReadonlySet<string> {
  if (!header) return new Set();
  return new Set(
    parseAccept(header)
      .filter((a) => a.q > 0)
      .map((a) => a.type.toLowerCase()),
  );
}

/** Whether `If-None-Match` names this tag (compared weakly, as a GET does) or is `*`. */
function etagMatches(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  if (header.trim() === '*') return true;
  const opaque = (tag: string): string => tag.trim().replace(/^W\//i, '');
  return header.split(',').some((tag) => opaque(tag) === opaque(etag));
}
