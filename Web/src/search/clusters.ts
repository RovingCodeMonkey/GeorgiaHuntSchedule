/**
 * Clustered results: with an animal group picked, the API returns one result per place, group,
 * dates, weapon and tags (`clusters`), each naming its hunts. These helpers turn a page into cards or
 * rows and word them. Pure.
 */
import type { HuntClusterDto, HuntDto, HuntSearchResponse } from '../api/client';
import type { HuntMark } from '../marks/marks';
import { countLabel, isUnspecifiedWeapon } from './format';

/** One result: a hunt on its own, or a cluster of hunts shown together. */
export type ResultEntry =
  | { readonly kind: 'hunt'; readonly key: string; readonly hunt: HuntDto }
  | {
      readonly kind: 'cluster';
      readonly key: string;
      readonly cluster: HuntClusterDto & { readonly label: string };
      /** Its hunts in the search's order (two or more). */
      readonly hunts: readonly [HuntDto, ...HuntDto[]];
    };

/**
 * A page's results in order. Without clusters every hunt is its own; a cluster of one (or of an
 * animal picked alone) is shown as a plain hunt.
 */
export function resultEntries(page: Pick<HuntSearchResponse, 'clusters' | 'hunts'>): ResultEntry[] {
  if (page.clusters === null) return page.hunts.map((hunt) => ({ kind: 'hunt', key: `h${String(hunt.id)}`, hunt }));
  const byId = new Map(page.hunts.map((h) => [h.id, h]));
  const entries: ResultEntry[] = [];
  for (const cluster of page.clusters) {
    const hunts = cluster.hunt_ids.flatMap((id) => {
      const hunt = byId.get(id);
      return hunt ? [hunt] : [];
    });
    const [first, ...rest] = hunts;
    if (first === undefined) continue;
    if (rest.length === 0 || cluster.label === null) {
      for (const hunt of hunts) entries.push({ kind: 'hunt', key: `h${String(hunt.id)}`, hunt });
    } else {
      entries.push({
        kind: 'cluster',
        key: `c${cluster.hunt_ids.join('-')}`,
        cluster: { ...cluster, label: cluster.label },
        hunts: [first, ...rest],
      });
    }
  }
  return entries;
}

/** "Squirrel, Raccoon, Opossum": a cluster's animals in order, once each. */
export function clusterAnimals(hunts: readonly Pick<HuntDto, 'animal'>[]): string {
  return [...new Set(hunts.map((h) => h.animal))].join(', ');
}

/** "Small game: Squirrel, Raccoon, Opossum · Small Game Weapons" (omits `"Not Specified"`). */
export function clusterTitle(
  label: string,
  hunts: readonly [Pick<HuntDto, 'animal' | 'weapon_type'>, ...Pick<HuntDto, 'animal' | 'weapon_type'>[]],
): string {
  const base = `${label}: ${clusterAnimals(hunts)}`;
  return isUnspecifiedWeapon(hunts[0].weapon_type) ? base : `${base} · ${hunts[0].weapon_type}`;
}

/** "12 results · 31 hunts" when clustered, else "31 hunts". */
export function resultsCountLabel(page: Pick<HuntSearchResponse, 'total' | 'hunt_total' | 'clusters'>): string {
  if (page.clusters === null) return countLabel(page.total, 'hunt');
  return `${countLabel(page.total, 'result')} · ${countLabel(page.hunt_total, 'hunt')}`;
}

/** The one value every member has, or `mixed` when they differ (a cluster's mark). */
export function sharedStatus(statuses: readonly (HuntMark | null)[]): HuntMark | null | 'mixed' {
  const first = statuses[0] ?? null;
  return statuses.every((s) => s === first) ? first : 'mixed';
}

/** The one value of `pick` every member has, else null (a cluster card's shared data lines). */
export function sharedValue<T>(hunts: readonly HuntDto[], pick: (hunt: HuntDto) => T | null): T | null {
  const first = hunts[0];
  if (first === undefined) return null;
  const value = pick(first);
  return value !== null && hunts.every((h) => pick(h) === value) ? value : null;
}
