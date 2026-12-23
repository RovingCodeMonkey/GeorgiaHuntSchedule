import { createHash } from 'node:crypto';
import type { Context } from 'hono';
import { EncodedJson, type JsonResponse } from './encoded-json.js';
import type { AppEnv } from './types.js';

/** How long the searches part remembers: an answer nobody asks for, and that a search was asked for once. */
export const UNUSED_MS = 24 * 60 * 60 * 1000;
/** Searches remembered as asked for once (a fingerprint each, never an answer). */
export const MAX_FINGERPRINTS = 10_000;
/** Counted for each stored search on top of its body: the key and the map entry. */
const ENTRY_OVERHEAD_BYTES = 300;

/** How a request was answered, for the request log: `skip` when the answer may not be kept. */
export type CacheState = 'hit' | 'miss' | 'skip';

/** Which answer this is. Two requests with the same `key` must get the same answer, whoever asks. */
export interface CacheEntry {
  /**
   * `long`: one of a fixed, small list of answers (filter options, rut map…), kept until the data changes.
   * `searches`: anything people can vary, kept when it is asked for again and dropped when unused.
   */
  readonly part: 'long' | 'searches';
  /** Says everything the answer depends on. Never a place, a user or a mark. */
  readonly key: string;
  /** Long part only: whether the key is on its fixed list (a hunt year we hold). If not, it counts as a search. */
  readonly known?: () => Promise<boolean>;
}

interface StoredSearch {
  readonly body: EncodedJson;
  readonly bytes: number;
  lastUsed: number;
}

interface Running {
  readonly body: Promise<EncodedJson>;
  /** Asked for again (now or in the last day), so worth keeping. */
  wanted: boolean;
}

export interface ResponseCacheOptions {
  /** The public data's token (`Stores.dataVersion`): every other token empties the cache. */
  readonly version: () => Promise<string>;
  /** Room for the searches part; 0 turns it off. */
  readonly searchBytes: number;
  readonly now?: () => number;
}

/**
 * Finished, compressed public answers in this process's memory, so a hit runs no query, builds no JSON and compresses
 * nothing. Emptied when the public data changes. Holds nothing about who asked: callers leave out searches with a
 * location and answers that depend on the signed-in user (`docs/architecture/api-search-and-ranking.md`).
 */
export class ResponseCache {
  private token: string | null = null;
  private readonly long = new Map<string, EncodedJson>();
  /** Least recently used first. */
  private readonly searches = new Map<string, StoredSearch>();
  private searchBytes = 0;
  /** When each search was last asked for, oldest first; kept when the data changes, as what is popular stays so. */
  private readonly asked = new Map<string, number>();
  private running = new Map<string, Running>();
  private readonly now: () => number;

  constructor(private readonly options: ResponseCacheOptions) {
    this.now = options.now ?? Date.now;
  }

  /** What the searches part holds now (tests). */
  get size(): { readonly long: number; readonly searches: number; readonly searchBytes: number } {
    return { long: this.long.size, searches: this.searches.size, searchBytes: this.searchBytes };
  }

  /**
   * The stored answer, the one being worked out for the same key right now, or a new one from `build`. An answer is
   * stored only if the data didn't change while it was worked out.
   */
  async answer(
    entry: CacheEntry,
    build: () => Promise<unknown>,
  ): Promise<{ readonly body: EncodedJson; readonly state: CacheState }> {
    let token = await this.current();
    let { part } = entry;
    if (part === 'long' && !this.long.has(entry.key) && entry.known && !(await entry.known())) part = 'searches';
    if (part === 'searches' && this.options.searchBytes === 0) {
      return { body: EncodedJson.of(await build()), state: 'skip' };
    }
    // Hashed: a search may be up to 64 kB long.
    const key = part === 'long' ? entry.key : createHash('sha256').update(entry.key).digest('hex');
    const wanted = part === 'long' || this.askedBefore(key);
    const stored = part === 'long' ? this.long.get(key) : this.useSearch(key);
    if (stored) return { body: stored, state: 'hit' };

    const joined = this.running.get(key);
    if (joined) {
      joined.wanted = true;
      return { body: await joined.body, state: 'hit' };
    }
    // `known` may have taken a moment: start from the token the cache is filled under now.
    token = this.token ?? token;
    const running: Running = { wanted, body: this.work(part, key, token, build, () => running.wanted) };
    this.running.set(key, running);
    try {
      return { body: await running.body, state: 'miss' };
    } finally {
      if (this.running.get(key) === running) this.running.delete(key);
    }
  }

  private async work(
    part: CacheEntry['part'],
    key: string,
    token: string,
    build: () => Promise<unknown>,
    wanted: () => boolean,
  ): Promise<EncodedJson> {
    const body = EncodedJson.of(await build());
    // The data changed meanwhile: this answer may be the old one.
    if ((await this.options.version()) !== token || !wanted()) return body;
    const bytes = (await body.pack()) + ENTRY_OVERHEAD_BYTES;
    if (this.token !== token) return body;
    if (part === 'long') this.long.set(key, body);
    else this.storeSearch(key, body, bytes);
    return body;
  }

  /** The token now; the cache is emptied first when it was filled under another one. */
  private async current(): Promise<string> {
    const token = await this.options.version();
    if (token !== this.token) {
      this.token = token;
      this.long.clear();
      this.searches.clear();
      this.searchBytes = 0;
      // Work in progress may give the old answer: nobody new waits for it.
      this.running = new Map();
    }
    return token;
  }

  /** Whether this search was asked for in the last 24 hours; remembers that it was asked for now. */
  private askedBefore(key: string): boolean {
    const fingerprint = key.slice(0, 16);
    const now = this.now();
    const last = this.asked.get(fingerprint);
    this.asked.delete(fingerprint);
    this.asked.set(fingerprint, now);
    if (this.asked.size > MAX_FINGERPRINTS) {
      const [oldest] = this.asked.keys();
      if (oldest !== undefined) this.asked.delete(oldest);
    }
    return last !== undefined && now - last < UNUSED_MS;
  }

  private useSearch(key: string): EncodedJson | undefined {
    this.dropUnused();
    const entry = this.searches.get(key);
    if (!entry) return undefined;
    entry.lastUsed = this.now();
    this.searches.delete(key);
    this.searches.set(key, entry);
    return entry.body;
  }

  private storeSearch(key: string, body: EncodedJson, bytes: number): void {
    if (bytes > this.options.searchBytes) return;
    this.drop(key);
    for (const oldest of this.searches.keys()) {
      if (this.searchBytes + bytes <= this.options.searchBytes) break;
      this.drop(oldest);
    }
    this.searches.set(key, { body, bytes, lastUsed: this.now() });
    this.searchBytes += bytes;
  }

  private dropUnused(): void {
    const before = this.now() - UNUSED_MS;
    for (const [key, entry] of this.searches) {
      if (entry.lastUsed > before) return;
      this.drop(key);
    }
  }

  private drop(key: string): void {
    const entry = this.searches.get(key);
    if (!entry) return;
    this.searches.delete(key);
    this.searchBytes -= entry.bytes;
  }
}

/**
 * Sends `build`'s answer from the cache, working it out first when it isn't there. `entry` null: the answer may not be
 * kept (it depends on a location or on who asks), so it is worked out and sent as it is. `revalidate` (GET): an ETag,
 * `Cache-Control: no-cache`, and a 304 for a client that already holds it.
 */
export async function cachedJson<T extends object>(
  c: Context<AppEnv>,
  entry: CacheEntry | null,
  build: () => Promise<T>,
  options: { readonly revalidate: boolean } = { revalidate: false },
): Promise<JsonResponse<T>> {
  if (!entry) {
    c.set('cacheState', 'skip');
    return c.json(await build()) as JsonResponse<T>;
  }
  const { body, state } = await c.var.responseCache.answer(entry, build);
  c.set('cacheState', state);
  return body.send<T>(c, options);
}

/** One text for a value, whatever order its objects' keys were set in. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
}
