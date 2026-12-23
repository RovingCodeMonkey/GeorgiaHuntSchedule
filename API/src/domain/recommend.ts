/**
 * The "Recommended" sort (docs/history/2026-12-recommended-sort.md): every hunt gets
 * `score = quality × closeness × boost × freshness`, higher first (freshness: the land's New or
 * Expanded flag, `freshness` in domain/land-changes.ts). Pure; the SQL in `hunt-query.ts` uses the
 * same constants, and a store test checks the two agree.
 *
 * Bear and turkey quality come from harvest *around* an area (DESIGN.md rule 9): they rank hunts,
 * and are never shown or described as a chance of success.
 */
import type { AreaBearHarvest, AreaTurkeyHarvest, HarvestLevel } from './county-harvest.js';
import { TURKEY_LEVELS } from './county-harvest.js';
import type { HuntMark } from './marks.js';

/** A hunt this far away counts `RECOMMEND_REFERENCE_CLOSENESS` as much as one on the doorstep (owner, Dec 14). */
export const RECOMMEND_REFERENCE_MILES = 40;
export const RECOMMEND_REFERENCE_CLOSENESS = 0.6;
/** Deer hunts with fewer hunters than this last season use the steeper curve: 40 miles cost them 60%. */
export const SMALL_HUNT_HUNTERS = 35;
export const SMALL_HUNT_CLOSENESS = 0.4;

/** Deer quality is the hunt's average success over the typical rate for its weapon, clamped to this range. */
export const LIFT_RANGE = { min: 1 / 3, max: 3 } as const;

/** Bear and turkey: the highest harvest level among the land's counties (no figure = 1). */
export const LEVEL_FACTORS: Readonly<Record<HarvestLevel, number>> = { high: 1.6, moderate: 1.3, low: 1, rare: 0.7 };
/** Bears checked in on the land a season at which its land factor is full (1.5). */
export const BEAR_LAND_FULL = 10;
/** Gobblers per sq mi on the WMA at which its land factor is full: the county "High" threshold. */
export const TURKEY_LAND_FULL = TURKEY_LEVELS[0]?.from ?? 0.3;
/** The most a land's own figures add to its level factor (× 1.5 at full). */
export const LAND_FACTOR_MAX = 0.5;

/** The signed-in user's marks: the largest that applies (never the product). */
export const MARK_BOOSTS = { going: 2, interested: 1.5, land: 1.25, none: 1 } as const;

/** Distance (miles) at which closeness halves relative to the doorstep: `miles / scale` in the curve. */
export function closenessScale(closenessAtReference: number): number {
  return (RECOMMEND_REFERENCE_MILES * closenessAtReference) / (1 - closenessAtReference);
}

/** The usual curve's scale (60 miles) and the small hunts' (about 26.7 miles). */
export const CLOSENESS_SCALE = closenessScale(RECOMMEND_REFERENCE_CLOSENESS);
export const SMALL_HUNT_SCALE = closenessScale(SMALL_HUNT_CLOSENESS);

/** Whether a hunt gets the steeper distance curve: a Deer hunt with fewer than 35 hunters last season. */
export function isSmallHunt(animal: string, lastHunters: number | null): boolean {
  return animal.toLowerCase() === 'deer' && lastHunters !== null && lastHunters < SMALL_HUNT_HUNTERS;
}

/** 1 on the doorstep, 0.6 at 40 miles (0.4 for a small hunt); 1 without a search point (`miles` null). */
export function closeness(miles: number | null, small = false): number {
  if (miles === null) return 1;
  return 1 / (1 + miles / (small ? SMALL_HUNT_SCALE : CLOSENESS_SCALE));
}

/** Deer: average success over the typical rate, clamped; 1 ("typical") without both. */
export function deerQuality(avgSuccess: number | null, typicalSuccess: number | null): number {
  if (avgSuccess === null || typicalSuccess === null || typicalSuccess <= 0) return 1;
  return Math.min(LIFT_RANGE.max, Math.max(LIFT_RANGE.min, avgSuccess / typicalSuccess));
}

const levelFactor = (range: readonly [HarvestLevel, HarvestLevel] | null): number =>
  range ? LEVEL_FACTORS[range[1]] : 1;

const landFactor = (value: number | null, full: number): number =>
  value === null ? 1 : 1 + LAND_FACTOR_MAX * Math.min(1, value / full);

/** Bear: where bears are taken (the land's counties' top level, bears on the land a season). */
export function bearQuality(area: Pick<AreaBearHarvest, 'levelRange' | 'land'> | null): number {
  if (!area) return 1;
  return levelFactor(area.levelRange) * landFactor(area.land?.perYear ?? null, BEAR_LAND_FULL);
}

/**
 * Turkey: where gobblers are taken (the land's counties' top level, and gobblers per sq mi on the
 * WMA only where that figure is shown: 10+ a spring on 5+ sq mi).
 */
export function turkeyQuality(area: Pick<AreaTurkeyHarvest, 'levelRange' | 'land'> | null): number {
  if (!area) return 1;
  return levelFactor(area.levelRange) * landFactor(area.land?.perSqMi ?? null, TURKEY_LAND_FULL);
}

/**
 * This hunt's own mark, else the user's history with its land (another hunt marked Interested or
 * Going there, any year). An Ignored hunt gets no boost at all.
 */
export function markBoost(own: HuntMark | null, markedLand: boolean): number {
  if (own === 'going') return MARK_BOOSTS.going;
  if (own === 'interested') return MARK_BOOSTS.interested;
  if (own === 'ignored') return MARK_BOOSTS.none;
  return markedLand ? MARK_BOOSTS.land : MARK_BOOSTS.none;
}

export interface RecommendInput {
  readonly quality: number;
  /** Miles to the hunt's land, null without a search point. */
  readonly miles: number | null;
  readonly small?: boolean;
  readonly boost?: number;
  /** The land's New or Expanded factor (`freshness`); 1 without a flag. */
  readonly freshness?: number;
}

export function recommendScore(input: RecommendInput): number {
  return input.quality * closeness(input.miles, input.small ?? false) * (input.boost ?? 1) * (input.freshness ?? 1);
}

/**
 * The trophy sorts (trophy plan section 3): the antler factor (`antlerFactor`, 0 for an Antlerless
 * Only hunt) takes the place of Recommended's quality, with the same distance curves, mark boost and
 * freshness. `buckQuality` (`deerQuality` over the buck history) is the "+ success" sort's.
 */
export function trophyScore(
  input: Omit<RecommendInput, 'quality'> & { readonly antlers: number; readonly buckQuality?: number },
): number {
  return recommendScore({ ...input, quality: input.antlers * (input.buckQuality ?? 1) });
}
