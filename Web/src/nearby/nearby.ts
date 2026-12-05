/**
 * Wording for harvest around an area (`HuntDto.nearby_harvest`, `PublicLandDto.nearbyHarvest`):
 * today bear, from DNR's North Georgia Black Bear Harvest Summaries. Pure, unit-tested.
 *
 * County and zone figures are counted across the whole county or zone, private land included, so
 * they always say "nearby" and carry a "County-wide" / "Zone-wide" label (DESIGN.md rule 9);
 * figures from DNR's WMA table are counted on the land itself and say "on this WMA".
 */
import type { BearRegion, HarvestLevel, NearbyHarvest, SeasonHarvestDto } from '../api/client';

export const LEVEL_LABELS: Readonly<Record<HarvestLevel, string>> = {
  high: 'High',
  moderate: 'Moderate',
  low: 'Low',
  rare: 'Rare',
};

/** What a level means, in words (the levels are fixed bears per 100 sq mi a year). */
export const LEVEL_MEANINGS: Readonly<Record<HarvestLevel, string>> = {
  high: 'Among the most bears taken in Georgia (10 or more per 100 sq mi a year)',
  moderate: 'Bears taken regularly (5 to 10 per 100 sq mi a year)',
  low: 'A few bears taken most years (1 to 5 per 100 sq mi a year)',
  rare: 'Bears seldom taken (under 1 per 100 sq mi a year)',
};

/** A level's dot colour, always beside its name (light rust to dark rust). */
export const LEVEL_COLORS: Readonly<Record<HarvestLevel, string>> = {
  high: '#7f2704',
  moderate: '#d94801',
  low: '#fd8d3c',
  rare: '#fdd0a2',
};

export const COUNTY_WIDE_NOTE =
  'Counted across the whole county, private land included, not on this public land. In some counties most of the ' +
  'harvest is on private land, and the public land may see much less. This area lies in these counties; how much ' +
  'of it is in each isn’t known.';

export const ZONE_WIDE_NOTE =
  'Counted across the whole bear zone, private land included, not on this public land. DNR doesn’t report this ' +
  'zone by county.';

export const REGION_NAMES: Readonly<Record<BearRegion, string>> = {
  north: 'Northern Zone',
  central: 'Central Zone',
  south: 'Southern Zone',
};

/** "Moderate – High", or "Low" when both ends are the same. */
export function levelRangeLabel(range: readonly [HarvestLevel, HarvestLevel]): string {
  const [low, high] = range;
  return low === high ? LEVEL_LABELS[low] : `${LEVEL_LABELS[low]} – ${LEVEL_LABELS[high]}`;
}

/** "2025", "2024–25", or "2020–25" over the seasons given (DNR skipped some years: the detail lists each). */
export function seasonsSpan(seasons: readonly SeasonHarvestDto[]): string {
  const years = seasons.map((s) => s.season);
  if (years.length === 0) return '';
  const first = Math.min(...years);
  const last = Math.max(...years);
  return first === last ? String(first) : `${String(first)}–${String(last).slice(-2)}`;
}

/** "about 24" (whole bears), "fewer than 1" below one. */
export function aboutCount(perYear: number): string {
  return perYear < 1 && perYear > 0 ? 'fewer than 1' : `about ${String(Math.round(perYear))}`;
}

/** The one line a card or table cell shows, and which label goes with it. */
export interface NearbyLine {
  /** "Bears taken on this WMA:", "Bears taken nearby:", "Southern Zone:". */
  readonly lead: string;
  /** "about 24 a year (2020–25)", "Moderate – High", "about 126 bears a year (2024–25)". */
  readonly value: string;
  /** Where it was counted: the land itself (no label), its counties, or its zone. */
  readonly scope: 'land' | 'county' | 'zone';
}

/**
 * The headline: bears on the WMA itself when DNR lists it (counted on the land), else its counties'
 * level range, else its zone's total.
 */
export function nearbyLine(n: NearbyHarvest): NearbyLine | null {
  if (n.land) {
    return {
      lead: 'Bears taken on this WMA:',
      value: `${aboutCount(n.land.per_year)} a year (${seasonsSpan(n.land.seasons)})`,
      scope: 'land',
    };
  }
  if (n.level_range) return { lead: 'Bears taken nearby:', value: levelRangeLabel(n.level_range), scope: 'county' };
  if (n.zone) {
    return {
      lead: `${REGION_NAMES[n.zone.region]}:`,
      value: `${aboutCount(n.zone.per_year)} bears a year (${seasonsSpan(n.zone.seasons)})`,
      scope: 'zone',
    };
  }
  return null;
}

/** The label beside a figure not counted on the land itself. */
export const SCOPE_LABELS: Readonly<Record<NearbyLine['scope'], string | null>> = {
  land: null,
  county: 'County-wide',
  zone: 'Zone-wide',
};

/** "20.1 bears per 100 sq mi a year" for one county. */
export function per100Label(perHundred: number): string {
  return `${perHundred.toFixed(1)} bears per 100 sq mi a year`;
}

/** "2025: 25 · 2024: 22", newest first. */
export function seasonsList(seasons: readonly SeasonHarvestDto[]): string {
  return seasons.map((s) => `${String(s.season)}: ${String(s.harvested)}`).join(' · ');
}
