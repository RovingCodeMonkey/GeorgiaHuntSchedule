/**
 * The header's quick filters (Deer, Bear, Turkey, Migratory birds, Small game): one tap starts a fresh
 * search for that animal or group, open soon, on public land, in the latest hunt year. The entries come
 * from the API's profile (`FilterOptions.quickFilters`); their counts from
 * POST /api/hunts/quick-filters/search. Pure, so the rules are unit-tested.
 */
import { isOffSeason, type SeasonPhase } from '@ga-hunts/api/season-phase';
import type { QuickFilterDto, QuickFilterEntryDto } from '../api/client';
import type { MarkView } from '../marks/marks';
import { toApiBody, type ApiSearchBody } from './request';
import { scopeOf, type SearchState, type When } from './schema';
import { compactSearch } from './url';
import { resolveWhen } from './when';

/** What a quick filter's button needs: its entry, and its count when known. */
export type QuickFilterEntry = QuickFilterEntryDto;

/**
 * The search a quick filter opens: like "Clear all" (only the view is kept, and the calendar's week
 * and events with the calendar view), then the entry's animal or group, Open soon (any time while no season is open:
 * `phase`), the public side and the latest hunt year.
 */
export function quickFilterSearch(
  entry: QuickFilterEntry,
  prev: SearchState,
  phase: SeasonPhase | null = 'in',
): SearchState {
  return compactSearch<SearchState>({
    ...freshSearch(prev, phase),
    animal: entry.group === null && entry.animal !== null ? [entry.animal] : undefined,
    animal_group: entry.group === null ? undefined : [entry.group],
  });
}

/** Toggles off a pressed quick filter while preserving the view and other search state. */
export function clearQuickFilterSearch(prev: SearchState, phase: SeasonPhase | null = 'in'): SearchState {
  return compactSearch<SearchState>({
    ...prev,
    animal: undefined,
    animal_group: undefined,
    when: prev.when === quickFilterWhen(phase) ? undefined : prev.when,
    page: undefined,
  });
}

/** Nothing opens soon while no season is open, so the buttons then look at the whole year. */
const quickFilterWhen = (phase: SeasonPhase | null): When => (isOffSeason(phase) ? 'any' : 'soon');

/** Every quick filter's search before its animal: Open soon (or any time), the view kept, nothing else. */
function freshSearch(prev: SearchState, phase: SeasonPhase | null): SearchState {
  const calendar = prev.view === 'calendar';
  return compactSearch<SearchState>({
    view: prev.view,
    on: calendar ? prev.on : undefined,
    events: calendar ? prev.events : undefined,
    cal: calendar ? prev.cal : undefined,
    period: calendar ? prev.period : undefined,
    mine: calendar ? prev.mine : undefined,
    when: quickFilterWhen(phase),
  });
}

/**
 * The entry whose search the URL shows (its button is pressed): exactly its animal (no group) or its
 * group (no animal), Open soon, on the public side. Other filters added since don't unpress it. While no season is
 * open it is any time instead, which is also the default then, in the latest hunt year (no year in the URL).
 */
export function activeQuickFilter<T extends QuickFilterEntry>(
  search: SearchState,
  entries: readonly T[],
  phase: SeasonPhase | null = 'in',
): T | null {
  if (scopeOf(search) !== 'public') return null;
  if (isOffSeason(phase)) {
    if (search.season !== undefined || resolveWhen(search, true, phase) !== 'any') return null;
  } else if (search.when !== 'soon') return null;
  const animals = search.animal ?? [];
  const groups = search.animal_group ?? [];
  if (animals.length + groups.length !== 1) return null;
  return entries.find((e) => (e.group === null ? e.animal === animals[0] : e.group === groups[0])) ?? null;
}

/**
 * The counts request: the body the quick filters' searches send, without an animal (the API counts each
 * entry's in turn), sort or paging. No search point: without a radius it never narrows the results.
 */
export function quickFilterBody(
  today: string,
  latestSeason: number,
  marks: readonly MarkView[] | undefined,
  phase: SeasonPhase | null = 'in',
): ApiSearchBody {
  const { sort: _sort, ...body } = toApiBody(
    freshSearch({}, phase),
    { season: latestSeason, location: null, today, isLatestSeason: true, marks },
    false,
  );
  return body;
}

/**
 * The buttons to show: the entries whose search finds a hunt, plus the pressed one whatever its count,
 * so it never vanishes under the user. Without counts (they failed), every entry.
 */
export function shownQuickFilters(
  entries: readonly QuickFilterEntry[],
  counts: readonly QuickFilterDto[] | null,
  active: QuickFilterEntry | null,
): QuickFilterEntry[] {
  if (counts === null) return [...entries];
  const found = new Set(counts.filter((c) => c.hunt_count > 0).map((c) => c.key));
  return entries.filter((e) => found.has(e.key) || e.key === active?.key);
}
