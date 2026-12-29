/**
 * A signed-in user's last search, kept on their account (`me.user.saved_search`) and restored on a
 * bare `/hunt/georgia`. Stored as the URL's own params, so restoring goes through `validateSearch` like any old
 * link: values the filters no longer know are dropped there. Pure, so the rules are unit-tested.
 */
import type { SavedSearch } from '@ga-hunts/api/rpc';
import { scopeOf, type SearchState } from './schema';
import { compactSearch } from './url';

/**
 * Which URL keys are saved. Typed against `SearchState`, so a key added to the search doesn't
 * compile until it is classified here. Never saved: the hunt year (every visit opens on the latest),
 * the page number, the calendar's day (relative to today), `near` (a shared location, rule 1) and what an email link says.
 */
const SAVED_KEY_TABLE = {
  scope: true,
  season: false,
  location_type: true,
  location_name: true,
  public_land: true,
  county: true,
  animal: true,
  animal_group: true,
  weapon: true,
  specification: true,
  specialty: true,
  specialty_only: true,
  land_change: true,
  rut: true,
  when: true,
  start_date: true,
  end_date: true,
  include_undated: true,
  radius_miles: true,
  sort: true,
  page: false,
  page_size: true,
  view: true,
  on: false,
  events: true,
  cal: true,
  period: true,
  mine: true,
  near: false,
  notice: false,
  error: false,
} as const satisfies Record<keyof SearchState, boolean>;

export const SAVED_KEYS = (Object.keys(SAVED_KEY_TABLE) as (keyof SearchState)[]).filter((k) => SAVED_KEY_TABLE[k]);

/** The part of a search that is saved. */
export function toSaved(search: SearchState): SavedSearch {
  const picked: Record<string, unknown> = {};
  for (const key of SAVED_KEYS) picked[key] = search[key];
  return compactSearch(picked);
}

/**
 * The search to restore. Picked dates that have fully passed fall back to the default ("Open now");
 * everything else is left to the route's `validateSearch`, as for an old link. While no season is open on public land
 * (`offSeason`), "Open now", "This weekend" and "Open soon" would find nothing there, so they go too; and "Any time" with
 * nothing else picked is the default then, so it goes and the front page opens.
 */
export function fromSaved(saved: SavedSearch, today: string, offSeason = false): SearchState {
  const passed = saved.end_date !== undefined && saved.end_date < today;
  const search = passed ? { ...saved, when: undefined, start_date: undefined, end_date: undefined } : saved;
  const state = compactSearch(search) as SearchState;
  if (!offSeason || scopeOf(state) !== 'public') return state;
  const relative = state.when === 'now' || state.when === 'weekend' || state.when === 'soon';
  const kept = relative ? compactSearch<SearchState>({ ...state, when: undefined, include_undated: undefined }) : state;
  const rest = compactSearch<SearchState>({ ...kept, when: undefined });
  return kept.when === 'any' && !hasFilterParams(rest) ? rest : kept;
}

/** Not a search: the view, and what an email link says about itself. */
const NOT_FILTERS: ReadonlySet<string> = new Set<keyof SearchState>(['view', 'notice', 'error']);

/** True when the URL asks for a search of its own (a bare `/hunt/georgia`, with or without `?view=map`, restores). */
export function hasFilterParams(search: SearchState): boolean {
  return Object.keys(compactSearch(search)).some((key) => !NOT_FILTERS.has(key));
}

/** Same saved search, whatever the key order. */
export function sameSearch(a: SavedSearch | null | undefined, b: SavedSearch | null | undefined): boolean {
  return canonical(a) === canonical(b);
}

function canonical(search: SavedSearch | null | undefined): string {
  if (!search) return 'null';
  const sorted = Object.fromEntries(Object.entries(compactSearch(search)).sort(([x], [y]) => x.localeCompare(y)));
  return JSON.stringify(sorted);
}
