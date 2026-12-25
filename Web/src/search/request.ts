import type { SeasonPhase } from '@ga-hunts/api/season-phase';
import type { LATEST_SEASON } from '@ga-hunts/api/vocabulary';
import type { HuntSearchBody } from '../api/client';
import type { MarkView } from '../marks/marks';
import { LIST_FILTERS, roundPoint, scopeOf, type LatLon, type PAGE_SIZES, type SearchState } from './schema';
import {
  defaultSort,
  formatSort,
  parseSort,
  recommendAvailable,
  trophyAvailable,
  TROPHY_KEYS,
  type RecommendOptions,
  type SortRule,
} from './sort';
import { dateWindow, hasWindow, resolveWhen } from './when';
import { rutFilterAvailable } from '../rut/rut';

export const DEFAULT_PAGE_SIZE: (typeof PAGE_SIZES)[number] = 25;

/** Body for POST /api/hunts/search and /api/hunts/locations/search (and the export query), typed by the API. */
export type ApiSearchBody = HuntSearchBody;

export interface RequestContext {
  /** The hunt year to search (the URL's), or `LATEST_SEASON` for the newest one the API has. */
  readonly season: number | typeof LATEST_SEASON;
  /** The search point, exact: the user's location, or a shared link's `near`. `toApiBody` rounds it. */
  readonly location: LatLon | null;
  /** The user's local date (YYYY-MM-DD), for "open now", "this weekend"… */
  readonly today: string;
  /** Whether `season` is (or stands for) the latest hunt year (the default date mode depends on it). */
  readonly isLatestSeason: boolean;
  /** Whether a season is open on public land (`useSeasonPhase`): the default date mode depends on it too. */
  readonly phase?: SeasonPhase | null | undefined;
  /** The signed-in user's "My marks" choice (absent = every hunt: signed out). From the account, never the URL. */
  readonly marks?: readonly MarkView[] | undefined;
  /** What the Recommended sort needs to know (the all-years filter options); absent = it doesn't apply. */
  readonly recommend?: RecommendOptions | undefined;
}

/**
 * The effective sort: the URL's, else the default (Recommended when it applies). Distance is dropped
 * when there is no search point, Recommended when it doesn't apply.
 */
export function effectiveSort(search: SearchState, hasLocation: boolean, recommend?: RecommendOptions): SortRule[] {
  const recommendOk = recommendAvailable(search, recommend);
  const trophyOk = trophyAvailable(search, recommend);
  const fallback = defaultSort(hasLocation, recommendOk);
  const rules = search.sort?.length ? parseSort(search.sort) : fallback;
  const usable = rules.filter(
    (r) =>
      (hasLocation || r.key !== 'distance') &&
      (recommendOk || r.key !== 'recommended') &&
      (trophyOk || !TROPHY_KEYS.has(r.key)),
  );
  return usable.length > 0 ? usable : fallback;
}

export function pageSize(search: SearchState): number {
  return search.page_size ?? DEFAULT_PAGE_SIZE;
}

/**
 * URL state → API request. Pure, so the mapping is unit-tested.
 * Empty lists are omitted (= all). Relative date choices ("open now"…) become dates here.
 * The include-undated flag only matters with a date filter.
 */
export function toApiBody(search: SearchState, ctx: RequestContext, paged = true): ApiSearchBody {
  const scope = scopeOf(search);
  const body: ApiSearchBody = { scope, season: [String(ctx.season)] };
  // Statewide hunts belong to no piece of land, so they have no distance: no search point there.
  // Rounded, so the exact position never leaves the browser.
  const location = scope === 'statewide' || !ctx.location ? null : roundPoint(ctx.location);
  for (const key of LIST_FILTERS) {
    const values = search[key];
    // Land flags are about public land: the statewide side has none.
    if (key === 'land_change' && scope === 'statewide') continue;
    if (values?.length) body[key] = [...values];
  }
  if (search.public_land?.length) body.public_land = search.public_land.map(String);
  if (search.county?.length) body.county = [...search.county];
  // Only with Deer on the public-land side: a link carrying `rut` without Deer opens unfiltered.
  // Groups aren't known here: a picked group counts as maybe Deer (the API keeps only deer hunts for
  // `rut_stage`, and the page drops a stale rut once the groups load).
  if (search.rut?.length && rutFilterAvailable(search, undefined)) body.rut_stage = [...new Set(search.rut)];
  // Specialty hunts (quota, youth…) are opt-in: only the picked ones show. The API drops deer-only
  // hunt specifics itself when Deer isn't among the animals searched.
  body.hide_specialty = true;
  // "Only these" leaves the regular hunts out too; never without a kind (that would be a 400).
  if (search.specialty_only && search.specialty?.length) body.only_specialty = true;
  const range = dateWindow(resolveWhen(search, ctx.isLatestSeason, ctx.phase), ctx.today, search);
  if (range.start) body.start_date = range.start;
  if (range.end) body.end_date = range.end;
  if (hasWindow(range) && search.include_undated) body.include_undated = true;
  if (ctx.marks) body.marks = [...ctx.marks];

  if (location) {
    body.lat = location.lat;
    body.lon = location.lon;
    // "Any distance" sends no radius: nothing is dropped, and hunts not matched to a mapped
    // public land sort after every measured one.
    if (search.radius_miles !== undefined) body.radius_miles = search.radius_miles;
  }
  body.sort = formatSort(effectiveSort(search, location !== null, ctx.recommend));
  if (paged) {
    const size = pageSize(search);
    body.limit = size;
    body.offset = ((search.page ?? 1) - 1) * size;
  }
  return body;
}
