/** The area page's harvest: one land's DNR figures season by season, as reported. Pure. */
import type { HarvestStatDto } from '../api/client';
import { summarise, type HarvestTotals } from '../harvest/rows';
import { HARVEST_ANIMALS, type HarvestAnimal } from '../harvest/schema';

/** The animals the land has figures for, deer first. */
export function areaAnimals(stats: readonly HarvestStatDto[]): HarvestAnimal[] {
  return HARVEST_ANIMALS.filter((a) => stats.some((s) => s.animal === a));
}

export interface TrendPoint {
  readonly season: number;
  /** Pooled totals, or null when DNR reported nothing for the land that season. */
  readonly totals: HarvestTotals | null;
}

/** Every season (ascending), with the land's pooled totals for the animal. */
export function areaTrend(
  stats: readonly HarvestStatDto[],
  animal: HarvestAnimal,
  seasons: readonly number[],
): TrendPoint[] {
  return [...seasons]
    .sort((a, b) => a - b)
    .map((season) => {
      const rows = stats.filter((s) => s.seasonStartYear === season && s.animal === animal);
      return { season, totals: rows.length > 0 ? summarise(rows) : null };
    });
}

/** The latest season with figures for the animal, and its rows (dated first, then by start). */
export function latestRows(
  stats: readonly HarvestStatDto[],
  animal: HarvestAnimal,
): { readonly season: number; readonly rows: HarvestStatDto[] } | null {
  const ofAnimal = stats.filter((s) => s.animal === animal);
  const season = Math.max(...ofAnimal.map((s) => s.seasonStartYear));
  if (!Number.isFinite(season)) return null;
  const rows = ofAnimal
    .filter((s) => s.seasonStartYear === season)
    .sort(
      (a, b) =>
        Number(a.startDate === null) - Number(b.startDate === null) ||
        (a.startDate ?? '').localeCompare(b.startDate ?? '') ||
        a.weaponType.localeCompare(b.weaponType) ||
        a.id - b.id,
    );
  return { season, rows };
}
