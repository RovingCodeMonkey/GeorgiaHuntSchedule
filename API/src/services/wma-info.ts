/**
 * What DNR says about each property (domain/wma-info.ts): matching its rows to public lands and
 * storing them. Loaded through the `wma-info` data source (services/data-sources/wma-info.ts).
 */
import type { BookletProfile } from '../config/profile.js';
import type { LooseMatch } from '../domain/data-sources.js';
import type { Stores } from '../domain/stores.js';
import type { WmaInfoSeed } from '../domain/wma-info.js';
import { matchWmaNames } from './area-harvest.js';
import { areaAliasesOf } from './place-aliases.js';

/** Each row's public land (row index → land id) and what matching found. */
export interface WmaInfoMatches {
  readonly lands: Map<number, number>;
  /** Rows that matched no land, by their crosswalk or property name. */
  readonly unmatched: string[];
  readonly loose: LooseMatch[];
  /** Rows staff marked "not one of ours". */
  readonly ignored: string[];
}

/**
 * Each row's public land: DNR's `Crosswalk` name (the booklet's spelling) first, then its property
 * name, through staff's place aliases and the profile's.
 */
export async function matchWmaInfo(
  stores: Stores,
  seed: WmaInfoSeed,
  profile: BookletProfile,
): Promise<WmaInfoMatches> {
  const names = seed.rows.flatMap((r) => (r.crosswalk ? [r.crosswalk, r.name] : [r.name]));
  const found = await matchWmaNames(stores, names, profile, () => null, await areaAliasesOf(stores, profile));
  const ignored = new Set(found.ignored);
  const lands = new Map<number, number>();
  const unmatched = new Set<string>();
  const loose = new Map<string, LooseMatch>();
  const ignoredRows = new Set<string>();
  const looseByName = new Map(found.loose.map((l) => [l.sourceName, l]));
  seed.rows.forEach((row, index) => {
    const tried = row.crosswalk ? [row.crosswalk, row.name] : [row.name];
    const name = tried.find((n) => found.lands.has(n));
    if (name !== undefined) {
      lands.set(index, found.lands.get(name) ?? 0);
      const match = looseByName.get(name);
      if (match) loose.set(name, match);
    } else if (tried.some((n) => ignored.has(n))) {
      ignoredRows.add(tried[0] ?? row.name);
    } else {
      unmatched.add(tried[0] ?? row.name);
    }
  });
  return {
    lands,
    unmatched: [...unmatched].sort(),
    loose: [...loose.values()],
    ignored: [...ignoredRows].sort(),
  };
}

/** Stores the property info, matched to public lands. */
export async function importWmaInfo(
  stores: Stores,
  seed: WmaInfoSeed,
  profile: BookletProfile,
): Promise<{ matched: number; unmatched: string[] }> {
  const { lands, unmatched } = await matchWmaInfo(stores, seed, profile);
  await stores.dnrInfo.replace(seed, lands);
  return { matched: new Set(lands.values()).size, unmatched };
}
