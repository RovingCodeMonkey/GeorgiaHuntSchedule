import type { LocationType } from '../domain/hunt.js';
import type { LocationIndex, LocationInfo } from '../domain/location.js';
import { areaKey } from '../parser/text.js';

export type { LocationIndex, LocationInfo };

/** Words that vary between the booklet and the locations file ("Di-Lane Plantation WMA" vs "Di-Lane WMA"). */
const NOISE_WORDS = /\b(PLANTATION|AREA|TRACTS?|THE|AND|OF|WMA|VPA|PFA|NWR)\b/g;

export function looseKey(name: string): string {
  return areaKey(name).replace(NOISE_WORDS, ' ').replace(/\s+/g, ' ').trim();
}

/** Parses a CSV with header columns Name, Zone, County and optional Co-ordinates (others ignored). */
export function parseLocationsCsv(text: string): LocationInfo[] {
  const rows = parseCsv(text);
  const header = rows[0]?.map((h) => h.trim().toLowerCase()) ?? [];
  const nameIdx = header.indexOf('name');
  const zoneIdx = header.indexOf('zone');
  const countyIdx = header.indexOf('county');
  const positionIdx = header.findIndex((h) => /^co-?ordinates$/.test(h));
  if (nameIdx < 0) return [];

  const locations: LocationInfo[] = [];
  for (const row of rows.slice(1)) {
    const name = row[nameIdx]?.trim();
    if (!name) continue;
    locations.push({
      name,
      key: areaKey(name),
      zones: splitList(row[zoneIdx] ?? '', '/'),
      counties: splitList(row[countyIdx] ?? '', ',').filter((c) => !/^multiple/i.test(c)),
      position: parsePosition(row[positionIdx] ?? ''),
    });
  }
  return locations;
}

/** "32.543551, -84.527152" → { lat, lon } */
function parsePosition(text: string): LocationInfo['position'] {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  return match ? { lat: Number(match[1]), lon: Number(match[2]) } : null;
}

export interface LocationIndexOptions {
  /** `areaKey` of a booklet listing → the land it names (the profile's `landLinks.aliases`). */
  readonly aliases?: Readonly<Record<string, string>>;
}

/**
 * A dash that starts a sub-area after its land's name: an em or en dash, or a hyphen with spaces
 * ("Cedar Creek— Little River Area"); never a hyphen inside a word ("Di-Lane", "I-75").
 */
const SUB_AREA_DASH = /\s*[—–]\s*|\s+-\s+/;

/**
 * Booklet listing → public land. Tried in order, on the whole name and then without each trailing
 * bracket ("… (Outside of WMAS) (East of I-75)" → "… (Outside of WMAS)" → "…"): a profile alias, the
 * exact key, the loose key (`looseKey`: "Di-Lane WMA" = "Di-Lane Plantation WMA"). Last, a sub-area
 * listed under its land's name before a dash ("Cedar Creek— Little River Area" → Cedar Creek WMA),
 * only when that land is of the listing's type.
 *
 * There is no word-prefix match any more: it linked "Oconee National Forest" to Oconee WMA and
 * "Chattahoochee Fall Line WMA—Satellite Tracts" to Chattahoochee WMA. A listing no rule finds is
 * left without a land, and a real case gets an alias.
 */
export function buildLocationIndex(
  locations: readonly LocationInfo[],
  options: LocationIndexOptions = {},
): LocationIndex {
  const byKey = new Map(locations.map((l) => [l.key, l]));
  const byLoose = new Map(locations.map((l) => [looseKey(l.name), l]));
  const aliases = new Map(Object.entries(options.aliases ?? {}).map(([from, to]) => [areaKey(from), to]));
  const lookup = (name: string): LocationInfo | null => byKey.get(areaKey(name)) ?? byLoose.get(looseKey(name)) ?? null;
  return {
    all: locations,
    find(areaName: string, locationType?: LocationType): LocationInfo | null {
      const names = listingNames(areaName);
      for (const name of names) {
        const aliased = aliases.get(areaKey(name));
        if (aliased !== undefined) return lookup(aliased);
        const hit = lookup(name);
        if (hit) return hit;
      }
      const base = names[names.length - 1] ?? areaName;
      const head = base.split(SUB_AREA_DASH)[0]?.trim() ?? '';
      if (head === '' || head === base) return null;
      const land = lookup(head);
      return land && sameType(land, locationType) ? land : null;
    },
  };
}

/** The listing's own type and its land's agree, or one isn't known. */
function sameType(land: LocationInfo, locationType: LocationType | undefined): boolean {
  return locationType === undefined || land.locationType == null || land.locationType === locationType;
}

/**
 * The names to try for a booklet listing, longest first: the whole name, then without each trailing
 * bracket in turn. Brackets may nest ("Clarks Hill WMA – East (Field 1 (McDuffie))").
 */
export function listingNames(name: string): string[] {
  const out = [name.trim()];
  for (let cut = withoutTrailingBracket(name.trim()); cut !== null && cut !== ''; cut = withoutTrailingBracket(cut)) {
    out.push(cut);
  }
  return out;
}

/** The name without its last bracket group, or null when it doesn't end in one. */
function withoutTrailingBracket(name: string): string | null {
  if (!name.endsWith(')')) return null;
  let depth = 0;
  for (let i = name.length - 1; i >= 0; i--) {
    const ch = name.charAt(i);
    if (ch === ')') depth++;
    else if (ch === '(') {
      depth--;
      if (depth === 0) return name.slice(0, i).trim();
    }
  }
  return null;
}

function splitList(text: string, separator: string): string[] {
  return text
    .split(separator)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}
