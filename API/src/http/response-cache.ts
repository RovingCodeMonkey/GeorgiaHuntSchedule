import { createHash } from 'node:crypto';
import type { Context } from 'hono';
import type { SharedMemory } from '../services/hunt-lists.js';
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
  /** Searches part only: one of a limited number of answers (an area page), so worth its room the first time. */
  readonly keepFirst?: boolean;
}

interface StoredSearch {
  readonly value: unknown;
  readonly bytes: number;
  lastUsed: number;
}

interface Running {
  readonly value: Promise<unknown>;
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
 * location and answers that depend on the signed-in user (`docs/architecture/api-search-and-ranking.md`). For those it
 * keeps what they share with everyone else's instead (`SharedMemory`), in the same two parts.
 */
export class ResponseCache implements SharedMemory {
  private token: string | null = null;
  private readonly long = new Map<string, unknown>();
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
    await this.current();
    let { part } = entry;
    if (part === 'long' && !this.long.has(entry.key) && entry.known && !(await entry.known())) part = 'searches';
    const make = async (): Promise<EncodedJson> => EncodedJson.of(await build());
    if (part === 'searches' && this.options.searchBytes === 0) return { body: await make(), state: 'skip' };
    const key = keyOf(part, entry.key);
    const wanted = part === 'long' || entry.keepFirst === true || this.askedBefore(key);
    const { value, state } = await this.take(part, key, wanted, make, (body) => body.pack());
    return { body: value, state };
  }

  version(): Promise<string> {
    return this.options.version();
  }

  async keep<T>(key: string, build: () => Promise<T>): Promise<T> {
    await this.current();
    return (await this.take('long', key, true, build, () => 0)).value;
  }

  /** Stored the first time, unlike an answer: a value that many searches share is worth its (little) room at once. */
  async keepWhileUsed<T>(
    key: string,
    build: () => Promise<T>,
    bytes: (value: T) => number | Promise<number>,
  ): Promise<T> {
    if (this.options.searchBytes === 0) return build();
    await this.current();
    return (await this.take('searches', keyOf('searches', key), true, build, bytes)).value;
  }

  /**
   * The stored value, the one being made right now, or a new one. A key always holds the same type of value: each kind
   * has its own name in it. Call `current` first.
   */
  private async take<T>(
    part: CacheEntry['part'],
    key: string,
    wanted: boolean,
    build: () => Promise<T>,
    bytes: (value: T) => number | Promise<number>,
  ): Promise<{ readonly value: T; readonly state: CacheState }> {
    const stored = part === 'long' ? this.long.get(key) : this.useSearch(key);
    if (stored !== undefined) return { value: stored as T, state: 'hit' };

    const joined = this.running.get(key);
    if (joined) {
      joined.wanted = true;
      return { value: (await joined.value) as T, state: 'hit' };
    }
    const work = this.work(part, key, build, bytes, () => running.wanted);
    const running: Running = { wanted, value: work };
    this.running.set(key, running);
    try {
      return { value: await work, state: 'miss' };
    } finally {
      if (this.running.get(key) === running) this.running.delete(key);
    }
  }

  private async work<T>(
    part: CacheEntry['part'],
    key: string,
    build: () => Promise<T>,
    bytes: (value: T) => number | Promise<number>,
    wanted: () => boolean,
  ): Promise<T> {
    // The token the cache is filled under now.
    const { token } = this;
    const value = await build();
    // The data changed meanwhile: this value may be the old one.
    if ((await this.options.version()) !== token || !wanted()) return value;
    const size = (await bytes(value)) + ENTRY_OVERHEAD_BYTES;
    if (this.token !== token) return value;
    if (part === 'long') this.long.set(key, value);
    else this.storeSearch(key, value, size);
    return value;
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

  private useSearch(key: string): unknown {
    this.dropUnused();
    const entry = this.searches.get(key);
    if (!entry) return undefined;
    entry.lastUsed = this.now();
    this.searches.delete(key);
    this.searches.set(key, entry);
    return entry.value;
  }

  private storeSearch(key: string, value: unknown, bytes: number): void {
    if (bytes > this.options.searchBytes) return;
    this.drop(key);
    for (const oldest of this.searches.keys()) {
      if (this.searchBytes + bytes <= this.options.searchBytes) break;
      this.drop(oldest);
    }
    this.searches.set(key, { value, bytes, lastUsed: this.now() });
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

/** Searches by a hash: one may be up to 64 kB long. */
const keyOf = (part: CacheEntry['part'], key: string): string =>
  part === 'long' ? key : createHash('sha256').update(key).digest('hex');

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
