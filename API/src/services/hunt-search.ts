import { withAnimalGroups, type AnimalGroup } from '../domain/animal-groups.js';
import { UnauthorizedError } from '../domain/errors.js';
import type { CalendarMonth, RangeCount } from '../domain/calendar-month.js';
import type {
  CalendarMonthsSearchInput,
  CalendarRangesSearchInput,
  CalendarSearchInput,
  HuntSearchInput,
} from '../domain/hunt-search.js';
import type { LocationType } from '../domain/hunt.js';
import { quickFilterSelection, type QuickFilter } from '../domain/quick-filters.js';
import type { LandRut } from '../domain/rut.js';
import { orderSpans } from '../domain/calendar.js';
import type {
  CalendarDays,
  CalendarSpans,
  HuntAreaResult,
  HuntClusterResult,
  HuntFilter,
  HuntSearchResult,
  LocationNameCount,
  LocationSummary,
  Stores,
  HuntSortKey,
  TrophySortData,
} from '../domain/stores.js';
import { antlerFactor, type TrophyRule } from '../domain/antlers.js';
import { landAntlerScores } from './antlers.js';
import { landRuts } from './rut.js';
import { huntLandChanges, type LandChangeDto } from './land-changes.js';

/**
 * Runs a hunt search. A distance search first asks the public-land store how far each land is
 * (spatial index + exact distance; only lands within the radius when one is given), then the
 * hunt store sorts by those distances (and, with a radius, keeps only those lands' hunts), so
 * geometry code never leaves the public-land store.
 *
 * `viewer` is the signed-in user's id (from the session), needed when the search asks for their
 * marked hunts (`marked`); without one such a search is refused (401). It also boosts their marked
 * hunts in the `recommended` and trophy sorts (no boost without one). `trophy` is the profile's
 * rule, which the `antlers` and trophy sorts need.
 */
export async function searchHunts(
  stores: Stores,
  input: HuntSearchInput,
  page: { readonly limit: number; readonly offset: number } = input,
  viewer: string | null = null,
  trophy?: TrophyRule,
): Promise<HuntSearchResult> {
  const [filter, trophyData] = await Promise.all([
    resolveFilter(stores, input, viewer),
    trophySortData(stores, input, trophy),
  ]);
  return stores.hunts.searchHunts(filter, {
    sort: input.sort,
    limit: page.limit,
    offset: page.offset,
    viewerId: viewer,
    trophy: trophyData,
  });
}

/** The search clustered by its picked animal groups (`filter.clusterGroups`); paging counts clusters. */
export async function searchHuntClusters(
  stores: Stores,
  input: HuntSearchInput,
  viewer: string | null = null,
  trophy?: TrophyRule,
): Promise<HuntClusterResult> {
  const [filter, trophyData] = await Promise.all([
    resolveFilter(stores, input, viewer),
    trophySortData(stores, input, trophy),
  ]);
  return stores.hunts.searchClusters(filter, {
    sort: input.sort,
    limit: input.limit,
    offset: input.offset,
    viewerId: viewer,
    trophy: trophyData,
  });
}

/** The search folded into areas (`domain/hunt-areas.ts`), whatever animals are picked; paging counts areas. */
export async function searchHuntAreas(
  stores: Stores,
  input: HuntSearchInput,
  viewer: string | null = null,
  trophy?: TrophyRule,
): Promise<HuntAreaResult> {
  const [filter, trophyData] = await Promise.all([
    resolveFilter(stores, input, viewer),
    trophySortData(stores, input, trophy),
  ]);
  return stores.hunts.searchAreas(filter, {
    sort: input.sort,
    limit: input.limit,
    offset: input.offset,
    viewerId: viewer,
    trophy: trophyData,
  });
}

const ANTLER_SORTS: ReadonlySet<HuntSortKey> = new Set(['antlers', 'trophy', 'trophy_success']);

/** Every land's score and antler factor, when the search sorts by them. */
async function trophySortData(
  stores: Stores,
  input: Partial<Pick<HuntSearchInput, 'sort'>>,
  rule: TrophyRule | undefined,
): Promise<TrophySortData | undefined> {
  if (!rule || !input.sort?.some((s) => ANTLER_SORTS.has(s.key))) return undefined;
  return antlerSortData(stores, rule);
}

/** Every land's score and antler factor by the profile's rule. */
export async function antlerSortData(stores: Stores, rule: TrophyRule): Promise<TrophySortData> {
  const scores = await landAntlerScores(stores);
  return {
    animals: rule.animals,
    scores: new Map([...scores].map(([id, a]) => [id, a.score_eighths])),
    factors: new Map([...scores].map(([id, a]) => [id, antlerFactor(a, false, rule)])),
    missingFactor: rule.missingFactor,
  };
}

/** The sorts that boost the signed-in user's marked hunts. */
const MARK_BOOSTED_SORTS: ReadonlySet<HuntSortKey> = new Set(['recommended', 'trophy', 'trophy_success']);

/** Whether a search's order depends on who is signed in (`recommended` and the trophy sorts). */
export function sortsByMarks(input: Partial<Pick<HuntSearchInput, 'sort'>>): boolean {
  return input.sort?.some((s) => MARK_BOOSTED_SORTS.has(s.key)) ?? false;
}

/**
 * How many specialty hunts the search would add with every specialty tag picked (for the "Include
 * specialty hunts" fix when nothing matched); 0 when the search doesn't hide them, or shows only
 * the picked kinds (without the clause it would count regular hunts).
 */
export async function hiddenSpecialtyCount(
  stores: Stores,
  input: HuntSearchInput,
  shown: number,
  viewer: string | null = null,
): Promise<number> {
  if (!input.filter.specialty || input.filter.specialty.only) return 0;
  const { specialty: _specialty, ...filter } = input.filter;
  // A count: no sort needed.
  const all = await searchHunts(stores, { ...input, filter, sort: [] }, { limit: 1, offset: 0 }, viewer);
  return Math.max(0, all.total - shown);
}

/**
 * A public search's input with its animal groups applied (`withAnimalGroups`: the groups' animals
 * join the Animal filter, `clusterGroups` is set, deer-only specifics need Deer). Unknown group keys
 * are a ValidationError (400). Generated feral hog rows stay out unless the Animal filter, after the
 * groups, names the hog animal (`hideHogRule`).
 */
export function withProfileGroups<T extends Pick<HuntSearchInput, 'filter' | 'animalGroups'>>(
  input: T,
  groups: readonly AnimalGroup[],
  hogAnimal: string,
): T {
  const filter = withAnimalGroups(input.filter, input.animalGroups ?? [], groups);
  const hogs = (filter.animals ?? []).some((a) => a.trim().toLowerCase() === hogAnimal.toLowerCase());
  return { ...input, filter: hogs ? filter : { ...filter, hideHogRule: true } };
}

/** Counts the hunts matching a filter, with the search's own point and marks. */
export async function countsForSearch(
  stores: Stores,
  { near, marks }: Pick<HuntSearchInput, 'near' | 'marks'>,
  viewer: string | null = null,
): Promise<(filter: HuntSearchInput['filter']) => Promise<number>> {
  // Marks and distances once, for every filter counted.
  const personal = await resolveFilter(stores, { filter: {}, near, ...(marks ? { marks } : {}) }, viewer);
  return (filter) => stores.hunts.countHunts({ ...filter, ...personal });
}

/** A quick filter with the hunts its search would find. */
export interface QuickFilterCount {
  readonly entry: QuickFilter;
  readonly huntCount: number;
}

/**
 * What each quick filter's search would find: the given filter (its season, side, dates, specialty rule) with the
 * entry's animal or group in place of the search's own animals. `count` counts a filter's hunts for the person asking,
 * through the search's own code, so a count of 1 or more means the button opens to results.
 */
export async function quickFilterCounts(
  filter: HuntSearchInput['filter'],
  entries: readonly QuickFilter[],
  groups: readonly AnimalGroup[],
  hogAnimal: string,
  count: (filter: HuntSearchInput['filter']) => Promise<number>,
): Promise<QuickFilterCount[]> {
  const { animals: _animals, ...base } = filter;
  return Promise.all(
    entries.map(async (entry) => {
      const { animals, animalGroups } = quickFilterSelection(entry);
      const one = withProfileGroups(
        { filter: animals.length > 0 ? { ...base, animals } : base, animalGroups },
        groups,
        hogAnimal,
      );
      return { entry, huntCount: await count(one.filter) };
    }),
  );
}

/** Properties of one map point (a public land with matching hunts). */
export interface HuntLocationProperties {
  readonly public_land_id: number;
  readonly name: string;
  readonly location_type: LocationType | null;
  readonly hunt_count: number;
  readonly animals: readonly string[];
  readonly distance_miles: number | null;
  /** The land's deer rut when it has matching Deer hunts (null otherwise, or without rut data). */
  readonly rut: LandRut | null;
  /** The land's New or Expanded flag in the hunt year searched (one year only; null otherwise). */
  readonly land_change: LandChangeDto | null;
  /** Some matching hunt there is in an archery-only area (tagged "Archery Only Area"). */
  readonly archery_only: boolean;
}

export interface HuntLocationFeature {
  readonly type: 'Feature';
  readonly id: number;
  readonly geometry: { readonly type: 'Point'; readonly coordinates: readonly [number, number] };
  readonly properties: HuntLocationProperties;
}

/** GeoJSON FeatureCollection plus the number of matching hunts that can't be placed on a map. */
export interface HuntLocations {
  readonly type: 'FeatureCollection';
  readonly features: readonly HuntLocationFeature[];
  readonly unmapped: number;
}

/**
 * Every public land with hunts matching the search (all of them, not one page), as map
 * points. Hunts without a public land, or at a land with no known position, are counted
 * in `unmapped`.
 */
export async function locationsForSearch(
  stores: Stores,
  input: HuntSearchInput,
  viewer: string | null = null,
): Promise<HuntLocations> {
  const filter = await resolveFilter(stores, input, viewer);
  return landsAsPoints(stores, input.filter, await stores.hunts.locationSummary(filter), filter.landDistances ?? null);
}

/** Map points of the lands a search found, nearest first (by name without a search point). */
export async function landsAsPoints(
  stores: Stores,
  filter: HuntSearchInput['filter'],
  summary: LocationSummary,
  distances: ReadonlyMap<number, number> | null,
  rutsOf: (landIds: readonly number[]) => Promise<ReadonlyMap<number, LandRut | null>> = (ids) => landRuts(stores, ids),
): Promise<HuntLocations> {
  const points = await stores.publicLands.points(summary.lands.map((l) => l.publicLandId));
  const deerLands = summary.lands.filter((l) => l.animals.some((a) => a.toLowerCase() === 'deer'));
  const ruts = await rutsOf(deerLands.map((l) => l.publicLandId));

  const season = filter.seasonStartYears?.length === 1 ? filter.seasonStartYears[0] : undefined;
  const changes =
    season === undefined
      ? new Map<number, LandChangeDto>()
      : await huntLandChanges(
          stores,
          summary.lands.map((l) => ({ id: l.publicLandId, publicLandId: l.publicLandId, seasonStartYear: season })),
        );

  let unmapped = summary.unmapped;
  const features: HuntLocationFeature[] = [];
  for (const land of summary.lands) {
    const point = points.get(land.publicLandId);
    if (!point) {
      unmapped += land.huntCount;
      continue;
    }
    features.push({
      type: 'Feature',
      id: point.id,
      geometry: { type: 'Point', coordinates: [point.lon, point.lat] },
      properties: {
        public_land_id: point.id,
        name: point.name,
        location_type: point.locationType,
        hunt_count: land.huntCount,
        animals: land.animals,
        distance_miles: distances?.get(point.id) ?? null,
        rut: ruts.get(point.id) ?? null,
        land_change: changes.get(point.id) ?? null,
        archery_only: land.archeryOnly,
      },
    });
  }
  features.sort(
    (a, b) =>
      (a.properties.distance_miles ?? 0) - (b.properties.distance_miles ?? 0) ||
      a.properties.name.localeCompare(b.properties.name),
  );
  return { type: 'FeatureCollection', features, unmapped };
}

/**
 * The store's filter for a search: the viewer's marks when `marks` asks for them, and distances for a
 * search near a point (a radius also limits results to the lands within it).
 */
async function resolveFilter(
  stores: Stores,
  input: Pick<HuntSearchInput, 'filter' | 'near' | 'marks'>,
  viewer: string | null,
): Promise<HuntFilter> {
  let filter: HuntFilter = input.filter;
  if (input.marks) {
    if (viewer === null) throw new UnauthorizedError('Sign in to see your marked hunts');
    filter = { ...filter, markedBy: { userId: viewer, show: input.marks } };
  }
  if (!input.near) return filter;
  const landDistances = await stores.publicLands.landDistances(input.near);
  return { ...filter, landDistances, restrictToLands: input.near.radiusMiles !== undefined };
}

/** Matching hunts per location name (every match, not one page), for the zone map. */
export async function namesForSearch(
  stores: Stores,
  input: HuntSearchInput,
  viewer: string | null = null,
): Promise<LocationNameCount[]> {
  return stores.hunts.countByLocationName(await resolveFilter(stores, input, viewer));
}

/**
 * Matching hunts open in the calendar's week, as spans by animal, weapon and the days they cover,
 * ordered by `orderSpans` with the booklet's weapon order.
 */
export async function calendarForSearch(
  stores: Stores,
  input: CalendarSearchInput,
  weaponOrder: readonly string[],
  viewer: string | null = null,
): Promise<CalendarSpans> {
  const result = await stores.hunts.calendarSpans(await resolveFilter(stores, input, viewer), input.window);
  return { ...result, spans: orderSpans(result.spans, weaponOrder) };
}

/** Matching hunts counted per day of the month grid's window (open, opening, closing). */
export async function calendarDaysForSearch(
  stores: Stores,
  input: CalendarSearchInput,
  viewer: string | null = null,
): Promise<CalendarDays> {
  return stores.hunts.calendarDays(await resolveFilter(stores, input, viewer), input.window);
}

/** Matching hunts counted per month of the hunt year asked for (the month rail). */
export async function calendarMonthsForSearch(
  stores: Stores,
  input: CalendarMonthsSearchInput,
  viewer: string | null = null,
): Promise<CalendarMonth[]> {
  return stores.hunts.calendarMonths(await resolveFilter(stores, input, viewer), input.months);
}

/** Matching hunts counted per run of days, as the List would count them (the Availability tab). */
export async function calendarRangesForSearch(
  stores: Stores,
  input: CalendarRangesSearchInput,
  viewer: string | null = null,
): Promise<RangeCount[]> {
  return stores.hunts.calendarRanges(await resolveFilter(stores, input, viewer), input.ranges);
}
