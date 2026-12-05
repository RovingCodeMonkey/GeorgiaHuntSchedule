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
  counties: z.array(sexes.extend({ county: z.string().trim().min(1) })),
  /** Every WMA the table lists, as DNR spells it. */
  wmas: z.array(sexes.extend({ wma: z.string().trim().min(1) })),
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
  const seasons = latestSeasons(rows);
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
  const zone = input.zone && zoneAverage && counties.some((c) => !c.figure) ? { ...zoneAverage, region: input.zone.region } : null;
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
export interface NearbyHarvest {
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
  readonly zone: { readonly region: BearRegion; readonly per_year: number; readonly seasons: readonly SeasonHarvestDto[] } | null;
  readonly source: { readonly name: string; readonly url: string };
}

const tenth = (n: number): number => Math.round(n * 10) / 10;
const seasonsDto = (rows: readonly SeasonHarvest[]): SeasonHarvestDto[] =>
  rows.map((r) => ({ season: r.season, harvested: r.harvested }));

export function toNearbyHarvest(area: AreaBearHarvest, source: { name: string; url: string }): NearbyHarvest {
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
      ? { per_year: tenth(area.land.perYear), seasons: seasonsDto(area.land.seasons), source_names: area.land.sourceNames }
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
