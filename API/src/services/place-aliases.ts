/**
 * Place aliases: how a source spells a place → which of ours it is. The profile's
 * `harvest.areaAliases` are the committed ones (fresh clones); staff add theirs in the admin area
 * (`place_aliases`), often straight from a preview's "Not matched" list, and a staff alias wins.
 *
 * Read today by the WMA hunt summaries. Each source that moves onto the data-sources framework reads
 * them through `areaAliasesOf` too.
 */
import type { BookletProfile } from '../config/profile.js';
import type { PlaceAlias, PlaceAliasInput } from '../domain/data-sources.js';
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

export const PLACE_ALIASES_FILE = 'place-aliases.json';

/**
 * Staff's aliases as a file for git (`API/seed/place-aliases.json`), one per line. A record of what they
 * decided: nothing loads it, and lands are named because their ids differ between databases.
 */
export function placeAliasText(aliases: readonly PlaceAlias[]): string {
  const lines = aliases.map(
    (a) =>
      `    ${JSON.stringify({
        source_name: a.sourceName,
        public_land: a.publicLandName,
        location_name: a.locationName,
        ignore: a.ignore,
      })}`,
  );
  const list = lines.length > 0 ? `[\n${lines.join(',\n')}\n  ]` : '[]';
  return `{\n  "format": "ga-place-aliases/1",\n  "aliases": ${list}\n}\n`;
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
