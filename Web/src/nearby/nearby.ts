/**
 * Wording for harvest around an area (`HuntDto.nearby_harvest`, `PublicLandDto.nearbyHarvest`):
 * bear, from DNR's North Georgia Black Bear Harvest Summaries, and turkey, from DNR's Game Check
 * figures and brood survey. Pure, unit-tested.
 *
 * County, zone and region figures are counted across the whole county, zone or region, private
 * land included, so they always say "nearby" and carry a "County-wide" / "Zone-wide" /
 * "Region-wide" label (DESIGN.md rule 9); figures counted on the land itself (DNR's WMA table, Game
 * Check's WMA rows) say "on this WMA".
 */
import type {
  BearRegion,
  HarvestLevel,
  NearbyBearHarvest,
  NearbyHarvest,
  NearbyTurkeyHarvest,
  SeasonHarvestDto,
  SpringHarvestDto,
} from '../api/client';

export const LEVEL_LABELS: Readonly<Record<HarvestLevel, string>> = {
  high: 'High',
  moderate: 'Moderate',
  low: 'Low',
  rare: 'Rare',
};

/** What a bear level means, in words (the levels are fixed bears per 100 sq mi per year). */
export const BEAR_LEVEL_MEANINGS: Readonly<Record<HarvestLevel, string>> = {
  high: 'Among the most bears taken in Georgia (10 or more per 100 sq mi per year)',
  moderate: 'Bears taken regularly (5 to 10 per 100 sq mi per year)',
  low: 'A few bears taken most years (1 to 5 per 100 sq mi per year)',
  rare: 'Bears seldom taken (under 1 per 100 sq mi per year)',
};

/** What a turkey level means, in words (the levels are fixed gobblers per sq mi per spring). */
export const TURKEY_LEVEL_MEANINGS: Readonly<Record<HarvestLevel, string>> = {
  high: 'Among the most gobblers reported in Georgia (0.30 or more per sq mi per spring)',
  moderate: 'About as many gobblers as a typical Georgia county (0.17 to 0.30 per sq mi per spring)',
  low: 'Fewer gobblers than most counties (0.08 to 0.17 per sq mi per spring)',
  rare: 'Few gobblers reported (under 0.08 per sq mi per spring)',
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

export const REGION_WIDE_NOTE =
  'Counted across DNR’s whole physiographic region, private land included, not on this public land. DNR reads a ' +
  'summer’s poults per hen as an outlook for gobblers two springs later.';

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
  return yearsSpan(seasons.map((s) => s.season));
}

/** "spring 2026", or "springs 2022–26". */
export function springsSpan(springs: readonly SpringHarvestDto[]): string {
  const span = yearsSpan(springs.map((s) => s.spring));
  return springs.length > 1 ? `springs ${span}` : `spring ${span}`;
}

function yearsSpan(years: readonly number[]): string {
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

/** The headline for either animal (`bearLine`, `turkeyLine`). */
export function nearbyLine(n: NearbyHarvest): NearbyLine | null {
  return n.animal === 'Bear' ? bearLine(n) : turkeyLine(n);
}

/**
 * Bear's headline: bears on the WMA itself when DNR lists it (counted on the land), else its
 * counties' level range, else its zone's total.
 */
export function bearLine(n: NearbyBearHarvest): NearbyLine | null {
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

/**
 * Turkey's headline (the plan's decision 10): a number when Game Check counts at least five gobblers
 * a spring on the WMA; "a few" below that, then the counties' level; else the counties' level.
 */
export function turkeyLine(n: NearbyTurkeyHarvest): NearbyLine | null {
  if (n.land?.kind === 'count') {
    return {
      lead: 'Gobblers reported on this WMA:',
      value: `${aboutCount(n.land.per_year)} a spring (${springsSpan(n.land.springs)})`,
      scope: 'land',
    };
  }
  const few = n.land?.kind === 'few';
  if (n.level_range) {
    return {
      lead: few ? 'A few gobblers reported on this WMA; nearby:' : 'Gobblers taken nearby:',
      value: levelRangeLabel(n.level_range),
      scope: 'county',
    };
  }
  if (few) return { lead: 'A few gobblers reported on this WMA', value: '', scope: 'land' };
  return null;
}

/** "Bear" or "Turkey" harvest, for accessible names. */
export function animalNoun(n: NearbyHarvest): string {
  return n.animal === 'Bear' ? 'Bear' : 'Turkey';
}

/** The label beside a figure not counted on the land itself. */
export const SCOPE_LABELS: Readonly<Record<NearbyLine['scope'], string | null>> = {
  land: null,
  county: 'County-wide',
  zone: 'Zone-wide',
};

/** "20.1 bears per 100 sq mi per year" for one county. */
export function per100Label(perHundred: number): string {
  return `${perHundred.toFixed(1)} bears per 100 sq mi per year`;
}

/** "0.40 gobblers per sq mi per spring" for one county or WMA. */
export function perSqMiLabel(perSqMi: number): string {
  return `${perSqMi.toFixed(2)} gobblers per sq mi per spring`;
}

/** "2025: 25 · 2024: 22", newest first. */
export function seasonsList(seasons: readonly SeasonHarvestDto[]): string {
  return seasons.map((s) => `${String(s.season)}: ${String(s.harvested)}`).join(' · ');
}

/** "2026: 12 · 2025: 8", newest first (springs). */
export function springsList(springs: readonly SpringHarvestDto[]): string {
  return springs.map((s) => `${String(s.spring)}: ${String(s.harvested)}`).join(' · ');
}

/** "Blue Ridge, 2026: 1.7 poults per hen (5-year average 1.6)" (under a "Brood survey" heading). */
export function broodLine(b: NearbyTurkeyHarvest['brood'][number]): string {
  const average =
    b.average_per_hen === null ? '' : ` (${String(b.average_years)}-year average ${b.average_per_hen.toFixed(1)})`;
  return `${b.region_name}, ${String(b.survey_year)}: ${b.poults_per_hen.toFixed(1)} poults per hen${average}`;
}

/** The results table's column for harvest around an area: its header and hint. */
export interface NearbyColumn {
  readonly label: string;
  readonly hint: string;
}

const BEAR_HINT = 'bears DNR reports taken on the WMA, else in its counties';
const TURKEY_HINT = 'gobblers reported through Game Check on the WMA, else in its counties';

/**
 * The column, when the Animal filter has Bear or Turkey on the public-land side (statewide hunts
 * have no area); null otherwise.
 */
export function nearbyColumn(animals: readonly string[] | undefined, publicSide: boolean): NearbyColumn | null {
  if (!publicSide) return null;
  const bear = animals?.includes('Bear') ?? false;
  const turkey = animals?.includes('Turkey') ?? false;
  const wide = ' (county-wide, private land included)';
  if (bear && turkey) {
    return { label: 'Harvest nearby', hint: `Bear hunts: ${BEAR_HINT}. Turkey hunts: ${TURKEY_HINT}${wide}` };
  }
  if (bear) return { label: 'Bears nearby', hint: `Bear hunts: ${BEAR_HINT}${wide}` };
  if (turkey) return { label: 'Gobblers nearby', hint: `Turkey hunts: ${TURKEY_HINT}${wide}` };
  return null;
}
