/**
 * A search's order and clusters worked out in memory, from facts read once for a whole hunt year (`HuntStore.huntFacts`).
 * The SQL in `infra/db/sqlite/hunt-query.ts` stays the reference: `test/services/hunt-lists.test.ts` compares the two.
 */
import { groupOfAnimal, type AnimalGroup } from './animal-groups.js';
import { closeness } from './recommend.js';
import type { HuntCluster, HuntClusterFields, HuntFacts, HuntSort, HuntSortKey } from './stores.js';

/** Default order: by distance when searching near a point, then date and names. */
export function defaultSort(hasDistance: boolean): HuntSort[] {
  const keys: HuntSortKey[] = hasDistance
    ? ['distance', 'start_date', 'location_name', 'animal', 'weapon']
    : ['start_date', 'location_name', 'animal', 'weapon'];
  return keys.map((key) => ({ key, descending: false }));
}

/** A matching hunt as one person sees it. */
export interface PlacedHunt {
  readonly facts: HuntFacts;
  /** Miles from the search point; null without one, or at no measured land. */
  readonly miles: number | null;
  /** What this person's marks multiply its scores by (`markBoost`); 1 signed out. */
  readonly boost: number;
}

/**
 * Sorts with an empty value in place, as SQLite orders NULL: before every value, so first ascending and last
 * descending. Every other sort puts hunts without a value last both ways.
 */
const EMPTY_IN_PLACE: ReadonlySet<HuntSortKey> = new Set([
  'season',
  'location_type',
  'location_name',
  'animal',
  'weapon',
  'specifications',
  'counties',
]);

type SortValue = string | number | null;

/** The hunts in the sort's order, then by id. `hasPoint`: the search has a point, so unmeasured hunts have no score. */
export function orderHunts(hunts: readonly PlacedHunt[], sort: readonly HuntSort[], hasPoint: boolean): PlacedHunt[] {
  const rows = hunts.map((hunt) => ({ hunt, values: sort.map(({ key }) => sortValue(hunt, key, hasPoint)) }));
  const rules = sort.map(({ key, descending }) => ({ descending, emptyLast: !EMPTY_IN_PLACE.has(key) }));
  rows.sort((a, b) => {
    for (const [i, { descending, emptyLast }] of rules.entries()) {
      const x = a.values[i] ?? null;
      const y = b.values[i] ?? null;
      if (x === y) continue;
      if (emptyLast && (x === null || y === null)) return x === null ? 1 : -1;
      const before = x === null || (y !== null && x < y);
      return before === descending ? 1 : -1;
    }
    return a.hunt.facts.id - b.hunt.facts.id;
  });
  return rows.map((r) => r.hunt);
}

function sortValue(hunt: PlacedHunt, key: HuntSortKey, hasPoint: boolean): SortValue {
  switch (key) {
    case 'distance':
      return hunt.miles;
    case 'recommended':
    case 'trophy':
    case 'trophy_success':
      return score(hunt, hunt.facts.scores[key], hasPoint);
    default:
      return hunt.facts.values[key];
  }
}

/** `recommendScore` and `trophyScore` over a stored quality, multiplied in the SQL's order so ties stay ties. */
function score({ facts, miles, boost }: PlacedHunt, quality: number | null, hasPoint: boolean): number | null {
  if (quality === null || (hasPoint && miles === null)) return null;
  return quality * closeness(miles, facts.small) * boost * facts.freshness;
}

/**
 * Hunts, in the search's order, folded into clusters. A cluster takes the place of its first hunt, so every sort still
 * works. The key is the group, the place (location type and name as printed), the dates, the weapon and the tags:
 * booklet rows that differ only in animal. A hunt whose animal is in no picked group (picked as a lone animal) is a
 * cluster of one.
 */
export function foldClusters(hunts: Iterable<HuntClusterFields>, groups: readonly AnimalGroup[]): HuntCluster[] {
  const byKey = new Map<string, number[]>();
  const clusters: HuntCluster[] = [];
  for (const hunt of hunts) {
    const group = groupOfAnimal(hunt.animal, groups);
    const key = group
      ? [
          group.key,
          hunt.locationType,
          hunt.locationName.toLowerCase(),
          hunt.startDate ?? '',
          hunt.endDate ?? '',
          hunt.weaponType.toLowerCase(),
          (hunt.tags ?? '').split('|').sort().join('|'),
        ].join('\u0000')
      : `#${String(hunt.id)}`;
    const huntIds = byKey.get(key);
    if (huntIds) huntIds.push(hunt.id);
    else {
      const ids = [hunt.id];
      byKey.set(key, ids);
      clusters.push({ group: group?.key ?? null, label: group?.label ?? null, huntIds: ids });
    }
  }
  return clusters;
}
