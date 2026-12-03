import type { DraftHunt } from '../domain/hunt.js';
import type { ParsedArea } from '../parser/listings.js';
import { areaKey } from '../parser/text.js';

export interface CoverageReport {
  /** Areas expected from listing headers plus the property index. */
  readonly expectedAreas: number;
  readonly coveredAreas: number;
  /** Areas with no rows and no explicit "no hunts" statement. */
  readonly missing: readonly string[];
  /** Areas the booklet says have no hunts this year. */
  readonly noHunts: readonly string[];
  /** Index entries that matched no listing header. */
  readonly unmatchedIndexEntries: readonly string[];
}

const NOISE = new Set([
  'WMA',
  'WMAS',
  'PFA',
  'VPA',
  'NWR',
  'AREA',
  'TRACT',
  'TRACTS',
  'THE',
  'AND',
  'OF',
  'STATE',
  'PARK',
]);

function tokens(name: string): Set<string> {
  return new Set(
    areaKey(name)
      .split(' ')
      .filter((t) => t.length > 1 && !NOISE.has(t)),
  );
}

/** Share of the smaller name's tokens found in the other (handles combined/abbreviated names). */
function containment(a: Set<string>, b: Set<string>): number {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  if (small.size === 0) return 0;
  let hits = 0;
  for (const t of small) if (large.has(t)) hits++;
  return hits / small.size;
}

const MATCH_THRESHOLD = 0.6;

/**
 * Coverage of the area sections: every listing header must yield rows (or an
 * explicit "no hunts this year"), and every property-index entry should match
 * a listing header.
 */
export function computeCoverage(
  areas: readonly ParsedArea[],
  hunts: readonly DraftHunt[],
  indexNames: readonly string[],
): CoverageReport {
  const huntKeys = new Set(hunts.map((h) => h.area_key));
  const areaTokens = areas.map((a) => ({ area: a, tokens: tokens(a.name) }));

  const missing: string[] = [];
  const noHunts: string[] = [];
  let covered = 0;
  for (const area of areas) {
    if (huntKeys.has(area.key)) covered++;
    else if (area.noHuntsReason) {
      covered++;
      noHunts.push(area.name);
    } else missing.push(area.name);
  }

  const unmatchedIndexEntries = indexNames.filter((name) => {
    const t = tokens(name);
    return t.size > 0 && !areaTokens.some((a) => containment(t, a.tokens) >= MATCH_THRESHOLD);
  });

  return {
    expectedAreas: areas.length + unmatchedIndexEntries.length,
    coveredAreas: covered,
    missing: [...missing, ...unmatchedIndexEntries],
    noHunts,
    unmatchedIndexEntries,
  };
}
