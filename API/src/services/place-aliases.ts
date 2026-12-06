/**
 * Place aliases: how a source spells a place → which of ours it is. The profile's
 * `harvest.areaAliases` are the committed ones (fresh clones); staff add theirs in the admin area
 * (`place_aliases`), often straight from a preview's "Not matched" list, and a staff alias wins.
 *
 * Read today by the WMA hunt summaries. Each source that moves onto the data-sources framework reads
 * them through `areaAliasesOf` too.
 */
import type { BookletProfile } from '../config/profile.js';
import type { PlaceAliasInput } from '../domain/data-sources.js';
import type { PlaceAliasWrite, Stores } from '../domain/stores.js';
import { areaKey } from '../parser/text.js';

export interface AreaAliases {
  /** `areaKey(source name)` → our public land or hunt location name (what `createAreaResolver` takes). */
  readonly aliases: Readonly<Record<string, string>>;
  /** `areaKey`s staff marked "not one of ours". */
  readonly ignored: ReadonlySet<string>;
}

/** The profile's aliases with staff's on top. */
export async function areaAliasesOf(stores: Stores, profile: BookletProfile): Promise<AreaAliases> {
  const byKey = new Map(Object.entries(profile.harvest.areaAliases));
  const ignored = new Set<string>();
  for (const alias of await stores.aliases.list()) {
    const key = areaKey(alias.sourceName);
    if (alias.ignore) {
      ignored.add(key);
      byKey.delete(key);
      continue;
    }
    const name = alias.publicLandName ?? alias.locationName;
    if (name !== null) byKey.set(key, name);
  }
  return { aliases: Object.fromEntries(byKey), ignored };
}

/** A validated request body as the store writes it. */
export function toAliasWrite(input: PlaceAliasInput): PlaceAliasWrite {
  return {
    sourceKey: areaKey(input.source_name),
    sourceName: input.source_name,
    publicLandId: input.public_land_id,
    locationName: input.location_name,
    ignore: input.ignore,
  };
}
