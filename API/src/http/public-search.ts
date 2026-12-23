import type { Context } from 'hono';
import type { HuntSearchInput } from '../domain/hunt-search.js';
import { sortsByMarks } from '../services/hunt-search.js';
import { optionalSessionUser } from './middleware/auth.js';
import { stableJson } from '../lib/stable-json.js';
import type { CacheEntry } from './response-cache.js';
import type { AppEnv } from './types.js';

/** What every public search has, whatever it answers with (hunts, map points, a calendar…). */
type AnySearch = Pick<HuntSearchInput, 'filter' | 'latestSeason' | 'near' | 'marks' | 'animalGroups'> &
  Partial<Pick<HuntSearchInput, 'sort'>>;

export interface PreparedSearch<T> {
  /** The search to run: the same one for every spelling of it, with its hunt year, without `marks` that change nothing. */
  readonly input: T;
  /** The signed-in user, only when the answer depends on their marks. */
  readonly viewer: string | null;
  /**
   * Where the answer is kept. `kind` names the endpoint and `parts` what the answer depends on besides the filters
   * (sort, page, days shown). Null when it may not be kept: it depends on a location or on who asks.
   */
  readonly entry: (kind: string, parts?: Readonly<Record<string, unknown>>) => CacheEntry | null;
}

/**
 * Readies a public search (groups already applied) for its service and the cache.
 *
 * A search with `marks`, or one sorted by a score that marks raise, is personal: its response is never stored by a
 * browser (signed out too, as the same request signed in may get another answer). For most people it equals the public
 * one, though: when nothing of theirs is hidden `marks` is dropped, and without Interested or Going hunts there is
 * nothing to raise. Such a search is then worked out, and kept, as signed out.
 */
export async function prepareSearch<T extends AnySearch>(c: Context<AppEnv>, search: T): Promise<PreparedSearch<T>> {
  const input = { ...search, filter: canonicalFilter(await withLatestSeason(c, search)) };
  const ranked = sortsByMarks(input);
  if (!input.marks && !ranked) return prepared(input, null);
  c.header('Cache-Control', 'private, no-store');
  const viewer = await optionalSessionUser(c);
  // Signed out, `marks` is refused by the service (401).
  if (viewer === null) return prepared(input, null);

  const held = await c.var.deps.stores.marks.statuses(viewer);
  const { marks } = input;
  const shownToAll = marks === undefined || (marks.includes('none') && held.every((status) => marks.includes(status)));
  const raised = ranked && held.some((status) => status !== 'ignored');
  return prepared(shownToAll ? { ...input, marks: undefined } : input, shownToAll && !raised ? null : viewer);
}

/**
 * For an answer without distances (counts, names, calendars): a point without a radius drops no hunt, so it is left
 * out, and the answer is the same as everyone's.
 */
export function withoutIdlePoint<T extends AnySearch>(search: T): T {
  return search.near && search.near.radiusMiles === undefined ? { ...search, near: null } : search;
}

/** The filter with the newest hunt year for a search of `season: "latest"` (without hunts: no year, and no matches). */
async function withLatestSeason(c: Context<AppEnv>, search: AnySearch): Promise<HuntSearchInput['filter']> {
  if (!search.latestSeason) return search.filter;
  const latest = await c.var.deps.stores.hunts.latestSeason();
  return { ...search.filter, seasonStartYears: latest === null ? [] : [latest] };
}

function prepared<T extends AnySearch>(input: T, viewer: string | null): PreparedSearch<T> {
  // `marks` left here belong to someone (or are about to be refused).
  const shared = viewer === null && !input.marks && input.near === null;
  return {
    input,
    viewer,
    entry: (kind, parts = {}) =>
      shared ? { part: 'searches', key: stableJson({ kind, filter: input.filter, ...parts }) } : null,
  };
}

/** The filter with each list sorted and without repeats: every list in it means "any of these" or "all of these". */
function canonicalFilter(filter: HuntSearchInput['filter']): HuntSearchInput['filter'] {
  const { specialty } = filter;
  return {
    ...(Object.fromEntries(
      Object.entries(filter).map(([field, value]) => [field, isPlainList(value) ? sortedSet<Plain>(value) : value]),
    ) as HuntSearchInput['filter']),
    ...(specialty ? { specialty: { ...specialty, except: sortedSet(specialty.except) } } : {}),
  };
}

type Plain = string | number;

/** A list of names, ids or years (not `clusterGroups`, objects already in the profile's order). */
const isPlainList = (value: unknown): value is readonly Plain[] =>
  Array.isArray(value) && value.every((v) => typeof v === 'string' || typeof v === 'number');

const sortedSet = <V extends Plain>(values: readonly V[]): V[] =>
  [...new Set(values)].sort((a, b) =>
    typeof a === 'number' && typeof b === 'number' ? a - b : String(a) < String(b) ? -1 : 1,
  );
