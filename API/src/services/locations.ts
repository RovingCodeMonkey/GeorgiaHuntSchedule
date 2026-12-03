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

export function buildLocationIndex(locations: readonly LocationInfo[]): LocationIndex {
  const byKey = new Map(locations.map((l) => [l.key, l]));
  const byLoose = new Map(locations.map((l) => [looseKey(l.name), l]));
  return {
    all: locations,
    find(areaName: string): LocationInfo | null {
      const base = areaName.replace(/\s*\([^)]*\)\s*$/, ''); // drop sub-area suffix
      const exact = byKey.get(areaKey(base));
      if (exact) return exact;
      const loose = looseKey(base);
      const fuzzy = byLoose.get(loose);
      if (fuzzy) return fuzzy;
      // Prefix match on word boundaries ("Chattahoochee Fall Line WMA—Almo, Ft. Perry, Hilliard" → "...—Almo").
      const candidates = locations.filter((l) => {
        const k = looseKey(l.name);
        return k.length > 4 && (loose.startsWith(`${k} `) || k.startsWith(`${loose} `));
      });
      return candidates.length === 1 ? (candidates[0] ?? null) : null;
    },
  };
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
