/**
 * Harvest around an area: what DNR reports by county (and by WMA) for animals our check-in history
 * doesn't cover well. Today bear, from DNR's yearly North Georgia Black Bear Harvest Summary PDFs,
 * transcribed by hand into `seed/bear-harvest-ga.json`.
 *
 * County figures are never a chance of success (DNR gives no hunter counts by county) and never
 * about the land itself: they are bears taken per 100 square miles of a whole county, shown as a
 * level (`BEAR_LEVELS`). An area's figure is the set of its counties' levels, never an average.
 */
import type { MultiPolygon, Polygon, Position } from 'geojson';
import { z } from 'zod';

export const BEAR_HARVEST_FORMAT = 'ga-hunts/bear-harvest/v1';

/** How many of the latest seasons with figures an average covers. */
export const AVERAGE_SEASONS = 5;

const count = z.number().int().min(0);
const sexes = z.object({ female: count, male: count });

export const BearSeasonSchema = z.object({
  /** The hunt year (the fall season's start year). */
  season: z.number().int().min(2000).max(2100),
  pdf: z.url(),
  /**
   * `all`: the county table counts every legal bear (WMAs included); `outside-wmas`: it leaves
   * out bears taken on WMAs (DNR's tables before 2020), so its rows aren't county totals.
   */
  county_table: z.enum(['all', 'outside-wmas']),
  county_subtotal: sexes,
  wma_subtotal: sexes,
  /** Every county the table lists (a listed county with no bears is 0, not missing). */
  counties: z.array(z.object({ county: z.string().trim().min(1), female: count, male: count })),
  /** Every WMA the table lists, as DNR spells it. */
  wmas: z.array(z.object({ wma: z.string().trim().min(1), female: count, male: count })),
});
export type BearSeason = z.infer<typeof BearSeasonSchema>;

export const BearHarvestSeedSchema = z
  .object({
    format: z.literal(BEAR_HARVEST_FORMAT),
    source: z.object({
      key: z.string().min(1),
      name: z.string().min(1),
      url: z.url(),
      note: z.string().optional(),
    }),
    /** Where the zone totals come from (the latest chart: later charts revise earlier years). */
    zones_source: z.url(),
    /** Legal harvest per bear zone and hunt year (DNR reports Central and South only as totals). */
    zones: z.array(z.object({ season: z.number().int(), north: count, central: count, south: count })),
    seasons: z.array(BearSeasonSchema),
  })
  .superRefine((seed, ctx) => {
    const seen = new Set<number>();
    for (const s of seed.seasons) {
      if (seen.has(s.season)) ctx.addIssue({ code: 'custom', message: `season ${String(s.season)} is listed twice` });
      seen.add(s.season);
      // The transcription must add up to the PDF's subtotal rows.
      for (const [rows, total, what] of [
        [s.counties, s.county_subtotal, 'county'],
        [s.wmas, s.wma_subtotal, 'WMA'],
      ] as const) {
        const female = rows.reduce((n, r) => n + r.female, 0);
        const male = rows.reduce((n, r) => n + r.male, 0);
        if (female !== total.female || male !== total.male) {
          ctx.addIssue({
            code: 'custom',
            message: `${String(s.season)}: ${what} rows add up to ${String(female)} + ${String(male)}, the PDF's subtotal is ${String(total.female)} + ${String(total.male)}`,
          });
        }
      }
    }
  });
export type BearHarvestSeed = z.infer<typeof BearHarvestSeedSchema>;

/** The source as the seed file names it, for a database that holds no bear summary yet. */
export const BEAR_SOURCE = {
  key: 'ga-bear-pdf',
  name: 'Georgia DNR North Georgia Black Bear Harvest Summary',
  url: 'https://georgiawildlife.com/harvest-summaries',
} as const;

/** The first season the seed file's zone totals start at (earlier chart years aren't kept). */
export const BEAR_ZONES_FROM = 2019;

/** A cell staff still have to type (the PDF reader couldn't place it with certainty). */
const typed = count.nullable();
const typedSexes = z.object({ female: typed, male: typed });
const zoneRow = z.object({ season: z.number().int().min(1970).max(2100), north: count, central: count, south: count });

/**
 * One season of the `bear` data source: the seed file's season, with cells that may still be blank
 * (null: read from a PDF without certainty, or not typed yet), and optionally the summary's chart of
 * legal harvest per zone and year (`zones`; a newer summary's chart revises earlier years).
 */
export const BearLoadSchema = z
  .object({
    season: z.number().int().min(2000).max(2100),
    pdf: z.url(),
    county_table: z.enum(['all', 'outside-wmas']),
    county_subtotal: typedSexes,
    wma_subtotal: typedSexes,
    counties: z.array(z.object({ county: z.string().trim().min(1).max(100), female: typed, male: typed })).max(200),
    wmas: z.array(z.object({ wma: z.string().trim().min(1).max(100), female: typed, male: typed })).max(200),
    zones: z.array(zoneRow).max(100).optional(),
  })
  .refine((s) => new Set(s.counties.map((c) => c.county.toLowerCase())).size === s.counties.length, {
    error: 'a county is listed twice',
  })
  .refine((s) => new Set(s.wmas.map((w) => w.wma.toLowerCase())).size === s.wmas.length, {
    error: 'a WMA is listed twice',
  })
  .refine((s) => new Set((s.zones ?? []).map((z) => z.season)).size === (s.zones ?? []).length, {
    error: 'a zone year is listed twice',
  });
export type BearLoad = z.infer<typeof BearLoadSchema>;

export const HARVEST_LEVELS = ['high', 'moderate', 'low', 'rare'] as const;
export type HarvestLevel = (typeof HARVEST_LEVELS)[number];

/**
 * Bears taken per 100 square miles of county a year (average): the lower bound of each level.
 * Fixed, so a county's level doesn't move because another county changed.
 */
export const BEAR_LEVELS: readonly { level: HarvestLevel; from: number }[] = [
  { level: 'high', from: 10 },
  { level: 'moderate', from: 5 },
  { level: 'low', from: 1 },
  { level: 'rare', from: 0 },
];

export function bearLevel(per100SqMi: number): HarvestLevel {
  return BEAR_LEVELS.find((l) => per100SqMi >= l.from)?.level ?? 'rare';
}

/** One season's legal harvest in one place. */
export interface SeasonHarvest {
  readonly season: number;
  readonly harvested: number;
}

/** The latest `AVERAGE_SEASONS` seasons, newest first. */
export function latestSeasons(rows: readonly SeasonHarvest[]): SeasonHarvest[] {
  return [...rows].sort((a, b) => b.season - a.season).slice(0, AVERAGE_SEASONS);
}

export interface CountyBearFigure {
  readonly county: string;
  /** Seasons averaged, newest first. */
  readonly seasons: readonly SeasonHarvest[];
  readonly perYear: number;
  readonly per100SqMi: number;
  readonly level: HarvestLevel;
}

/** A county's average over its latest seasons with figures, per 100 square miles; null without either. */
export function countyBearFigure(
  county: string,
  rows: readonly SeasonHarvest[],
  areaSqMi: number | undefined,
): CountyBearFigure | null {
  const seasons = latestSeasons(rows);
  if (seasons.length === 0 || !areaSqMi) return null;
  const perYear = seasons.reduce((n, s) => n + s.harvested, 0) / seasons.length;
  const per100SqMi = (perYear / areaSqMi) * 100;
  return { county, seasons, perYear, per100SqMi, level: bearLevel(per100SqMi) };
}

/** The lowest and highest of some levels ("Moderate – High"), or null when there are none. */
export function levelRange(levels: readonly HarvestLevel[]): [HarvestLevel, HarvestLevel] | null {
  if (levels.length === 0) return null;
  const rank = (l: HarvestLevel): number => HARVEST_LEVELS.indexOf(l);
  const sorted = [...levels].sort((a, b) => rank(b) - rank(a));
  const low = sorted[0];
  const high = sorted.at(-1);
  return low && high ? [low, high] : null;
}

// ----- one area's figures ---------------------------------------------------------

/** The bear source's key in `harvest_sources` (and the seed file's `source.key`). */
export const BEAR_SOURCE_KEY = 'ga-bear-pdf';

/** The Statewide map layer whose zones are DNR's bear zones (the profile's `bear-zones`). */
export const BEAR_ZONE_LAYER = 'bear-zones';

/** DNR's bear zones, as `region_harvest.region`; a zone named "Northern" is `north`. */
export const BEAR_REGIONS = ['north', 'central', 'south'] as const;
export type BearRegion = (typeof BEAR_REGIONS)[number];

/** One of an area's counties: its figure, or null when DNR doesn't report it by county. */
export interface AreaCounty {
  readonly county: string;
  readonly figure: CountyBearFigure | null;
}

/** An average over the latest seasons (a WMA's own table rows, or a zone's total). */
export interface AverageHarvest {
  readonly seasons: readonly SeasonHarvest[];
  readonly perYear: number;
}

/** Bear harvest around one public land: what DNR reports on it, in its counties, and in its zone. */
export interface AreaBearHarvest {
  /** The lowest and highest level of its counties with figures. */
  readonly levelRange: [HarvestLevel, HarvestLevel] | null;
  readonly counties: readonly AreaCounty[];
  /** DNR's WMA table for this land; null when DNR doesn't list it. */
  readonly land: (AverageHarvest & { readonly sourceNames: readonly string[] }) | null;
  /** The zone's total, for counties DNR reports only as a zone (Central, Southern); else null. */
  readonly zone: (AverageHarvest & { readonly region: BearRegion }) | null;
}

export function averageOf(rows: readonly SeasonHarvest[]): AverageHarvest | null {
  const seasons = latestSeasons(rows).map((s) => ({ season: s.season, harvested: s.harvested }));
  if (seasons.length === 0) return null;
  return { seasons, perYear: seasons.reduce((n, s) => n + s.harvested, 0) / seasons.length };
}

/**
 * An area's bear figures from its counties' figures (null for a county outside DNR's county
 * table), the land's own WMA rows and, when a county has no figure, its zone's totals. Null when
 * there is nothing to show.
 */
export function areaBearHarvest(input: {
  readonly counties: readonly AreaCounty[];
  readonly landRows: readonly SeasonHarvest[];
  readonly sourceNames: readonly string[];
  /** The zone of the first county without a figure, and that zone's totals. */
  readonly zone: { readonly region: BearRegion; readonly rows: readonly SeasonHarvest[] } | null;
}): AreaBearHarvest | null {
  const counties = [...input.counties].sort((a, b) => a.county.localeCompare(b.county));
  const land = averageOf(input.landRows);
  const zoneAverage = input.zone ? averageOf(input.zone.rows) : null;
  const zone =
    input.zone && zoneAverage && counties.some((c) => !c.figure) ? { ...zoneAverage, region: input.zone.region } : null;
  const levelRangeOf = levelRange(counties.flatMap((c) => (c.figure ? [c.figure.level] : [])));
  if (!levelRangeOf && !land && !zone) return null;
  return {
    levelRange: levelRangeOf,
    counties,
    land: land ? { ...land, sourceNames: [...input.sourceNames] } : null,
    zone,
  };
}

/**
 * The search's `nearby_harvest` sort value: the highest county level first, then bears taken on
 * the land itself a year. Higher is more bears.
 */
export function bearSortValue(area: AreaBearHarvest): number {
  const top = area.levelRange?.[1];
  const levelRank = top ? HARVEST_LEVELS.length - HARVEST_LEVELS.indexOf(top) : 0;
  return levelRank * 1000 + Math.min(999, Math.round(area.land?.perYear ?? 0));
}

// ----- as the API sends it ---------------------------------------------------------

export interface SeasonHarvestDto {
  readonly season: number;
  readonly harvested: number;
}

/**
 * Bear harvest around a public land (`HuntDto.nearby_harvest`, `PublicLandDto.nearby_harvest`).
 * County and zone figures are never about the land itself and never a chance of success.
 */
export interface NearbyBearHarvest {
  readonly animal: 'Bear';
  /** The lowest and highest level of the land's counties with figures; null when none has any. */
  readonly level_range: readonly [HarvestLevel, HarvestLevel] | null;
  /** Every county of the land; `level` null when DNR doesn't report it by county. Rounded to 0.1. */
  readonly counties: readonly {
    readonly name: string;
    readonly level: HarvestLevel | null;
    readonly per_year: number | null;
    readonly per_100_sq_mi: number | null;
    /** Newest first. */
    readonly seasons: readonly SeasonHarvestDto[];
  }[];
  /** DNR's WMA table for the land itself; null when DNR doesn't list it. */
  readonly land: {
    readonly per_year: number;
    readonly seasons: readonly SeasonHarvestDto[];
    /** DNR's names for it ("Coosawattee", "Coosawattee - Carter's Lake"). */
    readonly source_names: readonly string[];
  } | null;
  /** The zone's total, when a county has no figure of its own (Central and Southern zones). */
  readonly zone: {
    readonly region: BearRegion;
    readonly per_year: number;
    readonly seasons: readonly SeasonHarvestDto[];
  } | null;
  readonly source: { readonly name: string; readonly url: string };
}

const tenth = (n: number): number => Math.round(n * 10) / 10;
const seasonsDto = (rows: readonly SeasonHarvest[]): SeasonHarvestDto[] =>
  rows.map((r) => ({ season: r.season, harvested: r.harvested }));

export function toNearbyBearHarvest(area: AreaBearHarvest, source: { name: string; url: string }): NearbyBearHarvest {
  return {
    animal: 'Bear',
    level_range: area.levelRange,
    counties: area.counties.map((c) => ({
      name: c.county,
      level: c.figure?.level ?? null,
      per_year: c.figure ? tenth(c.figure.perYear) : null,
      per_100_sq_mi: c.figure ? tenth(c.figure.per100SqMi) : null,
      seasons: seasonsDto(c.figure?.seasons ?? []),
    })),
    land: area.land
      ? {
          per_year: tenth(area.land.perYear),
          seasons: seasonsDto(area.land.seasons),
          source_names: area.land.sourceNames,
        }
      : null,
    zone: area.zone
      ? { region: area.zone.region, per_year: tenth(area.zone.perYear), seasons: seasonsDto(area.zone.seasons) }
      : null,
    source,
  };
}

// ----- county areas -------------------------------------------------------------

/** WGS84 equatorial radius in metres, as Turf's `area` uses. */
const EARTH_RADIUS_M = 6378137;
const SQ_M_PER_SQ_MI = 2_589_988.110336;

/** A ring's area in square metres on a sphere (Chamberlain and Duquette), always positive. */
function ringArea(ring: readonly Position[]): number {
  const n = ring.length;
  if (n < 3) return 0;
  const rad = (d: number): number => (d * Math.PI) / 180;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const lower = ring[i];
    const middle = ring[(i + 1) % n];
    const upper = ring[(i + 2) % n];
    if (!lower || !middle || !upper) continue;
    total += (rad(upper[0] ?? 0) - rad(lower[0] ?? 0)) * Math.sin(rad(middle[1] ?? 0));
  }
  return Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

/** A polygon's area in square miles (holes subtracted). */
export function areaSqMi(geometry: Polygon | MultiPolygon): number {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let m2 = 0;
  for (const rings of polygons) {
    rings.forEach((ring, i) => {
      m2 += (i === 0 ? 1 : -1) * ringArea(ring);
    });
  }
  return m2 / SQ_M_PER_SQ_MI;
}

// ----- turkey (Game Check, spring) --------------------------------------------------

export const TURKEY_HARVEST_FORMAT = 'ga-hunts/turkey-harvest/v1';
/** The turkey source's key in `harvest_sources`. */
export const TURKEY_SOURCE_KEY = 'ga-gamecheck-turkey';

/** DNR's physiographic regions (the brood survey's and the county layer's `Physio_Region` codes). */
export const PHYSIO_REGIONS = {
  '1': 'Ridge and Valley',
  '2': 'Blue Ridge',
  '3': 'Piedmont',
  '4': 'Upper Coastal Plain',
  '5': 'Lower Coastal Plain',
} as const;
export type PhysioRegion = keyof typeof PHYSIO_REGIONS;
const PhysioRegionSchema = z.enum(['1', '2', '3', '4', '5']);

/**
 * One spring's turkey figures as DNR's Game Check layers report them (`seed/turkey-spring-YYYY.json`,
 * written by `npm run import-turkey`). `season` is the hunt year: spring 2026 belongs to 2025.
 */
export const TurkeySpringSchema = z
  .object({
    format: z.literal(TURKEY_HARVEST_FORMAT),
    source: z.object({ key: z.string().min(1), name: z.string().min(1), url: z.url() }),
    spring: z.number().int().min(2000).max(2100),
    season: z.number().int().min(1999).max(2099),
    fetched_at: z.string().min(1),
    /** Every county's reported gobblers (a county DNR lists with none is 0). */
    counties: z.array(
      z.object({ county: z.string().trim().min(1), gobblers: count, physio_region: PhysioRegionSchema.nullable() }),
    ),
    /** Every WMA row, as DNR names it; `gobblers` 0 when nothing was reported. */
    wmas: z.array(
      z.object({
        name: z.string().trim().min(1),
        tract: z.string().trim().min(1).nullable(),
        gobblers: count,
        area_sq_mi: z.number().min(0).nullable(),
      }),
    ),
    /** That summer's brood survey per physiographic region (DNR's outlook for the spring two years on). */
    brood: z.array(z.object({ region: PhysioRegionSchema, hens: count, poults: count })),
  })
  .superRefine((s, ctx) => {
    if (s.season !== s.spring - 1) ctx.addIssue({ code: 'custom', message: 'season must be the spring minus one' });
    const seen = new Set<string>();
    for (const c of s.counties) {
      const key = c.county.toLowerCase();
      if (seen.has(key)) ctx.addIssue({ code: 'custom', message: `${c.county} is listed twice` });
      seen.add(key);
    }
  });
export type TurkeySpring = z.infer<typeof TurkeySpringSchema>;

/** Where turkey springs come from (DNR's Game Check layers in production, a fake in tests). */
export interface TurkeySource {
  /** One spring's figures (spring 2026 belongs to hunt year 2025). */
  fetchSpring(spring: number): Promise<TurkeySpring>;
}

/** Game Check fills a spring in until its season ends: a spring is final from June 1. */
export function springOver(spring: number, today: string): boolean {
  return today >= `${String(spring)}-06-01`;
}

/** DNR's name for a WMA row: "Altamaha WMA - WEST" when the row is a tract. */
export function turkeyWmaName(w: Pick<TurkeySpring['wmas'][number], 'name' | 'tract'>): string {
  return w.tract ? `${w.name} - ${w.tract}` : w.name;
}

/**
 * Gobblers reported per square mile of county a spring (five-spring average): the lower bound of
 * each level. Provisional from spring 2025's spread (median 0.17, 75th percentile 0.24, 90th 0.40).
 */
export const TURKEY_LEVELS: readonly { level: HarvestLevel; from: number }[] = [
  { level: 'high', from: 0.3 },
  { level: 'moderate', from: 0.17 },
  { level: 'low', from: 0.08 },
  { level: 'rare', from: 0 },
];

export function turkeyLevel(perSqMi: number): HarvestLevel {
  return TURKEY_LEVELS.find((l) => perSqMi >= l.from)?.level ?? 'rare';
}

export interface CountyTurkeyFigure {
  readonly county: string;
  /** Springs averaged (as hunt years), newest first. */
  readonly seasons: readonly SeasonHarvest[];
  readonly perYear: number;
  readonly perSqMi: number;
  readonly level: HarvestLevel;
}

/** A county's average over its latest springs, per square mile; null without either. */
export function countyTurkeyFigure(
  county: string,
  rows: readonly SeasonHarvest[],
  areaSqMi: number | undefined,
): CountyTurkeyFigure | null {
  const average = averageOf(rows);
  if (!average || !areaSqMi) return null;
  const perSqMi = average.perYear / areaSqMi;
  return { county, seasons: average.seasons, perYear: average.perYear, perSqMi, level: turkeyLevel(perSqMi) };
}

/** A WMA shows a number only with at least this many gobblers a spring on average. */
export const TURKEY_WMA_MIN_AVERAGE = 5;
/** …and a rate per square mile only with at least this many, on at least this much land. */
export const TURKEY_WMA_RATE_MIN_AVERAGE = 10;
export const TURKEY_WMA_RATE_MIN_SQ_MI = 5;

/**
 * How sure a WMA's own figure is (the plan's decision 10): `count` (show "about N a spring", and
 * `perSqMi` when there are enough birds on enough land), `few` ("a few gobblers reported", then the
 * county level), or `none` (nothing reported: the county level alone).
 */
export interface TurkeyWmaFigure {
  readonly kind: 'count' | 'few' | 'none';
  readonly seasons: readonly SeasonHarvest[];
  readonly perYear: number;
  readonly perSqMi: number | null;
}

export function turkeyWmaFigure(
  rows: readonly (SeasonHarvest & { readonly areaSqMi: number | null })[],
): TurkeyWmaFigure {
  const average = averageOf(rows);
  if (!average || average.perYear === 0) {
    return { kind: 'none', seasons: average?.seasons ?? [], perYear: 0, perSqMi: null };
  }
  if (average.perYear < TURKEY_WMA_MIN_AVERAGE) {
    return { kind: 'few', seasons: average.seasons, perYear: average.perYear, perSqMi: null };
  }
  // The rate uses the latest spring's area (DNR's boundary can change).
  const latest = rows.find((r) => r.season === average.seasons[0]?.season);
  const area = latest?.areaSqMi ?? null;
  const rate =
    average.perYear >= TURKEY_WMA_RATE_MIN_AVERAGE && area !== null && area >= TURKEY_WMA_RATE_MIN_SQ_MI
      ? average.perYear / area
      : null;
  return { kind: 'count', seasons: average.seasons, perYear: average.perYear, perSqMi: rate };
}

// ----- turkey around one area -------------------------------------------------------

/** One of an area's counties for turkey: its region and figure (null without one). */
export interface AreaTurkeyCounty {
  readonly county: string;
  readonly region: PhysioRegion | null;
  readonly figure: CountyTurkeyFigure | null;
}

/** One region's latest brood survey, beside its average over the latest surveys. */
export interface BroodFigure {
  readonly region: PhysioRegion;
  readonly surveyYear: number;
  readonly hens: number;
  readonly poultsPerHen: number;
  /** Poults per hen over the latest `AVERAGE_SEASONS` surveys (this one included); null with only one. */
  readonly averagePerHen: number | null;
  readonly averageYears: number;
}

/** Turkey harvest around one public land: Game Check on it, in its counties, and its regions' broods. */
export interface AreaTurkeyHarvest {
  readonly levelRange: [HarvestLevel, HarvestLevel] | null;
  readonly counties: readonly AreaTurkeyCounty[];
  /** Game Check's WMA rows for this land; null when DNR's WMA layer doesn't list it. */
  readonly land: (TurkeyWmaFigure & { readonly sourceNames: readonly string[] }) | null;
  /** The latest brood survey of each region its counties lie in. */
  readonly brood: readonly BroodFigure[];
}

export interface BroodSurvey {
  readonly region: string;
  readonly surveyYear: number;
  readonly hens: number;
  readonly poults: number;
}

export function isPhysioRegion(region: string): region is PhysioRegion {
  return PhysioRegionSchema.safeParse(region).success;
}

/** Each region's latest survey (regions in code order); surveys without hens are skipped. */
export function broodFigures(regions: readonly PhysioRegion[], surveys: readonly BroodSurvey[]): BroodFigure[] {
  return [...new Set(regions)].sort().flatMap((region) => {
    const rows = surveys
      .filter((s) => s.region === region && s.hens > 0)
      .sort((a, b) => b.surveyYear - a.surveyYear)
      .slice(0, AVERAGE_SEASONS);
    const latest = rows[0];
    if (!latest) return [];
    const hens = rows.reduce((n, r) => n + r.hens, 0);
    const poults = rows.reduce((n, r) => n + r.poults, 0);
    return [
      {
        region,
        surveyYear: latest.surveyYear,
        hens: latest.hens,
        poultsPerHen: latest.poults / latest.hens,
        averagePerHen: rows.length > 1 ? poults / hens : null,
        averageYears: rows.length,
      },
    ];
  });
}

/**
 * An area's turkey figures from its counties' figures, the land's own Game Check rows (with DNR's
 * area each spring) and the brood surveys. Null when there is nothing to show.
 */
export function areaTurkeyHarvest(input: {
  readonly counties: readonly AreaTurkeyCounty[];
  /** Empty when Game Check's WMA layer doesn't list the land. */
  readonly landRows: readonly (SeasonHarvest & { readonly areaSqMi: number | null })[];
  readonly sourceNames: readonly string[];
  readonly surveys: readonly BroodSurvey[];
}): AreaTurkeyHarvest | null {
  const counties = [...input.counties].sort((a, b) => a.county.localeCompare(b.county));
  const range = levelRange(counties.flatMap((c) => (c.figure ? [c.figure.level] : [])));
  const land =
    input.landRows.length > 0 ? { ...turkeyWmaFigure(input.landRows), sourceNames: [...input.sourceNames] } : null;
  if (!range && !land) return null;
  const regions = counties.flatMap((c) => (c.region ? [c.region] : []));
  return { levelRange: range, counties, land, brood: broodFigures(regions, input.surveys) };
}

/**
 * The search's `nearby_harvest` sort value for a Turkey hunt: the highest county level first, then
 * gobblers reported on the land itself a spring. Higher is more birds.
 */
export function turkeySortValue(area: AreaTurkeyHarvest): number {
  const top = area.levelRange?.[1];
  const levelRank = top ? HARVEST_LEVELS.length - HARVEST_LEVELS.indexOf(top) : 0;
  return levelRank * 1000 + Math.min(999, Math.round(area.land?.perYear ?? 0));
}

// ----- turkey as the API sends it -------------------------------------------------------

/** One spring's gobblers (the spring's calendar year: hunt year + 1). */
export interface SpringHarvestDto {
  readonly spring: number;
  readonly harvested: number;
}

/**
 * Turkey harvest around a public land (`HuntDto.nearby_harvest` on Turkey hunts,
 * `PublicLandDto.nearbyHarvest.turkey`). County figures and the brood survey are never about the
 * land itself and never a chance of success.
 */
export interface NearbyTurkeyHarvest {
  readonly animal: 'Turkey';
  readonly level_range: readonly [HarvestLevel, HarvestLevel] | null;
  /** Every county of the land; `level` null without a figure. Per sq mi to 0.01, per year to 0.1. */
  readonly counties: readonly {
    readonly name: string;
    readonly level: HarvestLevel | null;
    readonly per_year: number | null;
    readonly per_sq_mi: number | null;
    /** Newest first. */
    readonly springs: readonly SpringHarvestDto[];
  }[];
  /**
   * Game Check's WMA rows for the land itself (decision 10): `count` shows a number (`per_sq_mi`
   * only with enough birds on enough land), `few` a phrase, `none` nothing reported. Null when the
   * WMA layer doesn't list the land.
   */
  readonly land: {
    readonly kind: TurkeyWmaFigure['kind'];
    readonly per_year: number;
    readonly per_sq_mi: number | null;
    readonly springs: readonly SpringHarvestDto[];
    readonly source_names: readonly string[];
  } | null;
  /** The latest brood survey of each physiographic region the land's counties lie in. */
  readonly brood: readonly {
    readonly region: PhysioRegion;
    readonly region_name: string;
    readonly survey_year: number;
    readonly poults_per_hen: number;
    readonly average_per_hen: number | null;
    readonly average_years: number;
  }[];
  readonly source: { readonly name: string; readonly url: string };
}

const hundredth = (n: number): number => Math.round(n * 100) / 100;
const springsDto = (rows: readonly SeasonHarvest[]): SpringHarvestDto[] =>
  rows.map((r) => ({ spring: r.season + 1, harvested: r.harvested }));

export function toNearbyTurkeyHarvest(
  area: AreaTurkeyHarvest,
  source: { name: string; url: string },
): NearbyTurkeyHarvest {
  return {
    animal: 'Turkey',
    level_range: area.levelRange,
    counties: area.counties.map((c) => ({
      name: c.county,
      level: c.figure?.level ?? null,
      per_year: c.figure ? tenth(c.figure.perYear) : null,
      per_sq_mi: c.figure ? hundredth(c.figure.perSqMi) : null,
      springs: springsDto(c.figure?.seasons ?? []),
    })),
    land: area.land
      ? {
          kind: area.land.kind,
          per_year: tenth(area.land.perYear),
          per_sq_mi: area.land.perSqMi === null ? null : hundredth(area.land.perSqMi),
          springs: springsDto(area.land.seasons),
          source_names: area.land.sourceNames,
        }
      : null,
    brood: area.brood.map((b) => ({
      region: b.region,
      region_name: PHYSIO_REGIONS[b.region],
      survey_year: b.surveyYear,
      poults_per_hen: tenth(b.poultsPerHen),
      average_per_hen: b.averagePerHen === null ? null : tenth(b.averagePerHen),
      average_years: b.averageYears,
    })),
    source,
  };
}

/** Harvest around an area as a hunt carries it: bear or turkey, by the hunt's animal. */
export type NearbyHarvest = NearbyBearHarvest | NearbyTurkeyHarvest;

// ----- every county, for the Statewide map -------------------------------------------

/** The animals DNR reports harvest by county for. */
export const COUNTY_HARVEST_ANIMALS = ['Bear', 'Turkey'] as const;
export type CountyHarvestAnimal = (typeof COUNTY_HARVEST_ANIMALS)[number];

/** One county's average and level, for the Statewide map (bear: per 100 sq mi; turkey: per sq mi). */
export interface CountyHarvestFigure {
  readonly county: string;
  /** Newest first, as hunt years. */
  readonly seasons: readonly SeasonHarvest[];
  readonly perYear: number;
  /** Bears per 100 sq mi, or gobblers per sq mi. */
  readonly rate: number;
  readonly level: HarvestLevel;
}

/** A county's figure for an animal (the bear or turkey rule); null without seasons or an area. */
export function countyHarvestFigure(
  animal: CountyHarvestAnimal,
  county: string,
  rows: readonly SeasonHarvest[],
  areaSqMi: number | undefined,
): CountyHarvestFigure | null {
  if (animal === 'Bear') {
    const f = countyBearFigure(county, rows, areaSqMi);
    return f && { county, seasons: f.seasons, perYear: f.perYear, rate: f.per100SqMi, level: f.level };
  }
  const f = countyTurkeyFigure(county, rows, areaSqMi);
  return f && { county, seasons: f.seasons, perYear: f.perYear, rate: f.perSqMi, level: f.level };
}

/** `GET /api/county-harvest?animal=`: every county DNR reports for the animal, for the Statewide map. */
export interface CountyHarvestResponse {
  readonly animal: CountyHarvestAnimal;
  /** What `rate` counts: bears per 100 sq mi a year, or gobblers per sq mi a spring. */
  readonly unit: 'bears_per_100_sq_mi' | 'gobblers_per_sq_mi';
  /** Each level's lower bound in that unit, highest first. */
  readonly levels: readonly { readonly level: HarvestLevel; readonly from: number }[];
  /** Null when the source isn't stored (no counties then). */
  readonly source: { readonly name: string; readonly url: string } | null;
  /** Sorted by name. `years` are hunt years (bear) or springs (turkey), newest first. */
  readonly counties: readonly {
    readonly county: string;
    readonly level: HarvestLevel;
    readonly rate: number;
    readonly per_year: number;
    readonly years: readonly { readonly year: number; readonly harvested: number }[];
  }[];
}

export function toCountyHarvestResponse(
  animal: CountyHarvestAnimal,
  figures: readonly CountyHarvestFigure[],
  source: { name: string; url: string } | null,
): CountyHarvestResponse {
  const bear = animal === 'Bear';
  return {
    animal,
    unit: bear ? 'bears_per_100_sq_mi' : 'gobblers_per_sq_mi',
    levels: bear ? BEAR_LEVELS : TURKEY_LEVELS,
    source,
    counties: [...figures]
      .sort((a, b) => a.county.localeCompare(b.county))
      .map((f) => ({
        county: f.county,
        level: f.level,
        rate: bear ? tenth(f.rate) : hundredth(f.rate),
        per_year: tenth(f.perYear),
        years: f.seasons.map((s) => ({ year: bear ? s.season : s.season + 1, harvested: s.harvested })),
      })),
  };
}
