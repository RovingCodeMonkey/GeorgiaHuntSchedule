import type { CalendarSearchInput, HuntSearchInput } from '../domain/hunt-search.js';
import type { LocationType } from '../domain/hunt.js';
import type { CalendarEvents, HuntFilter, HuntSearchResult, LocationNameCount, Stores } from '../domain/stores.js';

/**
 * Runs a hunt search. A distance search first asks the public-land store how far each land is
 * (spatial index + exact distance; only lands within the radius when one is given), then the
 * hunt store sorts by those distances (and, with a radius, keeps only those lands' hunts), so
 * geometry code never leaves the public-land store.
 */
export async function searchHunts(
  stores: Stores,
  input: HuntSearchInput,
  page: { readonly limit: number; readonly offset: number } = input,
): Promise<HuntSearchResult> {
  const filter = await withDistances(stores, input);
  return stores.hunts.searchHunts(filter, { sort: input.sort, limit: page.limit, offset: page.offset });
}

/** Properties of one map point (a public land with matching hunts). */
export interface HuntLocationProperties {
  readonly public_land_id: number;
  readonly name: string;
  readonly location_type: LocationType | null;
  readonly hunt_count: number;
  readonly animals: readonly string[];
  readonly distance_miles: number | null;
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
export async function locationsForSearch(stores: Stores, input: HuntSearchInput): Promise<HuntLocations> {
  const filter = await withDistances(stores, input);
  const summary = await stores.hunts.locationSummary(filter);
  const points = await stores.publicLands.points(summary.lands.map((l) => l.publicLandId));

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
        distance_miles: filter.landDistances?.get(point.id) ?? null,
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

/** Adds distances for a search near a point; a radius also limits results to the lands within it. */
async function withDistances(stores: Stores, input: Pick<HuntSearchInput, 'filter' | 'near'>): Promise<HuntFilter> {
  if (!input.near) return input.filter;
  const landDistances = await stores.publicLands.landDistances(input.near);
  return { ...input.filter, landDistances, restrictToLands: input.near.radiusMiles !== undefined };
}

/** Matching hunts per location name (every match, not one page), for the zone map. */
export async function namesForSearch(stores: Stores, input: HuntSearchInput): Promise<LocationNameCount[]> {
  return stores.hunts.countByLocationName(await withDistances(stores, input));
}

/** Matching hunts that open or close in the calendar's window, grouped by day, animal and weapon. */
export async function calendarForSearch(stores: Stores, input: CalendarSearchInput): Promise<CalendarEvents> {
  return stores.hunts.calendarEvents(await withDistances(stores, input), input.window);
}
