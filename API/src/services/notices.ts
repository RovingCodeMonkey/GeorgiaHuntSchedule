/**
 * County-wide rule notices (CWD Management Area) on hunts and public lands (see domain/notices.ts).
 * A hunt's counties are its land's; without a land, the counties the hunt lists; without those,
 * its zone's in that hunt year's zone maps. A Statewide hunt covers every county.
 */
import { NOTICE_ANIMALS, noticesFor, type CountyNotice, type PlaceNotice } from '../domain/notices.js';
import type { StoredHunt, Stores } from '../domain/stores.js';

type NoticeHunt = Pick<
  StoredHunt,
  'id' | 'animal' | 'publicLandId' | 'counties' | 'location_type' | 'location_name' | 'seasonStartYear'
>;

const wanted = (h: NoticeHunt): boolean => Object.values(NOTICE_ANIMALS).includes(h.animal.toLowerCase());

/**
 * Each hunt's notices: empty for animals no notice applies to and for places outside every notice.
 * `given` replaces the stored notices (a data load's preview compares a new county list).
 */
export async function huntNotices(
  stores: Stores,
  hunts: readonly NoticeHunt[],
  given?: readonly CountyNotice[],
): Promise<Map<number, PlaceNotice[]>> {
  const out = new Map<number, PlaceNotice[]>(hunts.map((h) => [h.id, []]));
  const relevant = hunts.filter(wanted);
  if (relevant.length === 0) return out;
  const notices = given ?? (await stores.notices.list());
  if (notices.length === 0) return out;

  const lands = await stores.notices.landCounties(
    relevant.flatMap((h) => (h.publicLandId === null ? [] : [h.publicLandId])),
  );
  const zoneNames = new Map<number, Set<string>>();
  for (const h of relevant) {
    if (h.publicLandId !== null || h.counties.length > 0 || h.location_type === 'Statewide') continue;
    zoneNames.set(h.seasonStartYear, (zoneNames.get(h.seasonStartYear) ?? new Set()).add(h.location_name));
  }
  const zones = new Map<number, Map<string, string[]>>();
  for (const [season, names] of zoneNames) zones.set(season, await stores.notices.zoneCounties(season, [...names]));

  const everyCounty = notices.map((n) => n.county);
  for (const h of relevant) {
    const landCounties = h.publicLandId === null ? undefined : lands.get(h.publicLandId);
    const counties =
      h.location_type === 'Statewide'
        ? everyCounty
        : landCounties && landCounties.length > 0
          ? landCounties
          : h.counties.length > 0
            ? h.counties
            : (zones.get(h.seasonStartYear)?.get(h.location_name) ?? []);
    out.set(h.id, noticesFor(counties, notices, h.animal));
  }
  return out;
}

/** Each land's notices, every kind (the area page shows them for the animals they apply to). */
export async function landNotices(stores: Stores, landIds: readonly number[]): Promise<Map<number, PlaceNotice[]>> {
  const notices = await stores.notices.list();
  const lands = notices.length === 0 ? new Map<number, string[]>() : await stores.notices.landCounties(landIds);
  return new Map(landIds.map((id) => [id, noticesFor(lands.get(id) ?? [], notices)]));
}
