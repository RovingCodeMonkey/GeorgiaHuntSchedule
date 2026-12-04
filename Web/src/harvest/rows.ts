/**
 * Harvest results: filtering, sorting and totals over DNR check-in statistics, as reported (no
 * averaging or prior here: DESIGN.md rule 9). A season is a few hundred rows, so this all runs in
 * the browser. Pure.
 */
import type { HarvestStatDto } from '../api/client';
import { animalOf, type HarvestSort, type HarvestState } from './schema';

/** The area as people know it: the public land's name, else the location name. */
export function placeName(row: Pick<HarvestStatDto, 'publicLandName' | 'locationName'>): string {
  return row.publicLandName ?? row.locationName ?? '';
}

/** One key per place, across seasons: the public land, else the location name. */
export function placeKey(row: Pick<HarvestStatDto, 'publicLandId' | 'locationName'>): string {
  return row.publicLandId === null ? `name:${row.locationName ?? ''}` : `land:${String(row.publicLandId)}`;
}

/** Harvest ÷ hunters as reported; null when nobody checked in. */
export function successOf(row: Pick<HarvestStatDto, 'hunterNumber' | 'harvestedTotal'>): number | null {
  return row.hunterNumber > 0 ? row.harvestedTotal / row.hunterNumber : null;
}

/** Rows of the chosen animal that pass every filter (areas: either list matches; hunt types: all). */
export function filterRows(rows: readonly HarvestStatDto[], state: HarvestState): HarvestStatDto[] {
  const animal = animalOf(state);
  const weapons = state.weapon ?? [];
  const lands = state.public_land ?? [];
  const names = state.location_name ?? [];
  const types = state.hunt_type ?? [];
  return rows.filter(
    (r) =>
      r.animal === animal &&
      (weapons.length === 0 || weapons.includes(r.weaponType)) &&
      (lands.length + names.length === 0 ||
        (r.publicLandId !== null && lands.includes(r.publicLandId)) ||
        (r.publicLandId === null && r.locationName !== null && names.includes(r.locationName))) &&
      types.every((t) => r.tags.includes(t)),
  );
}

/** Sorted copy. Rows nobody hunted sort last on success; undated rows last on dates; then area, dates, id. */
export function sortRows(rows: readonly HarvestStatDto[], sort: HarvestSort): HarvestStatDto[] {
  const dir = sort.descending ? -1 : 1;
  const byArea = (a: HarvestStatDto, b: HarvestStatDto): number => placeName(a).localeCompare(placeName(b));
  const byDates = (a: HarvestStatDto, b: HarvestStatDto): number =>
    Number(a.startDate === null) - Number(b.startDate === null) || (a.startDate ?? '').localeCompare(b.startDate ?? '');
  const primary = (a: HarvestStatDto, b: HarvestStatDto): number => {
    switch (sort.key) {
      case 'success': {
        const [x, y] = [successOf(a), successOf(b)];
        if (x === null || y === null) return Number(x === null) - Number(y === null);
        return dir * (x - y);
      }
      case 'hunters':
        return dir * (a.hunterNumber - b.hunterNumber);
      case 'total':
        return dir * (a.harvestedTotal - b.harvestedTotal);
      case 'area':
        return dir * byArea(a, b);
      case 'dates': {
        const undated = Number(a.startDate === null) - Number(b.startDate === null);
        return undated || dir * (a.startDate ?? '').localeCompare(b.startDate ?? '');
      }
    }
  };
  return [...rows].sort((a, b) => primary(a, b) || byArea(a, b) || byDates(a, b) || a.id - b.id);
}

export interface HarvestTotals {
  /** Statistics counted. */
  readonly rows: number;
  /** Hunter check-ins: one person in three hunts counts three times. */
  readonly hunters: number;
  readonly harvest: number;
  /** Bucks and does (deer only; null for bears). */
  readonly bucks: number | null;
  readonly does: number | null;
  /** Pooled: Σ harvest ÷ Σ hunters; null without hunters. */
  readonly success: number | null;
}

export function summarise(rows: readonly HarvestStatDto[]): HarvestTotals {
  let hunters = 0;
  let harvest = 0;
  let bucks: number | null = null;
  let does: number | null = null;
  for (const r of rows) {
    hunters += r.hunterNumber;
    harvest += r.harvestedTotal;
    if (r.harvestedMale !== null) bucks = (bucks ?? 0) + r.harvestedMale;
    if (r.harvestedFemale !== null) does = (does ?? 0) + r.harvestedFemale;
  }
  return { rows: rows.length, hunters, harvest, bucks, does, success: hunters > 0 ? harvest / hunters : null };
}

export interface HarvestComparison {
  /** This season's totals over the areas both seasons report. */
  readonly current: HarvestTotals;
  /** The other season's totals over the same areas. */
  readonly previous: HarvestTotals;
  /** Areas both seasons report (for the label "same N areas"). */
  readonly areas: number;
}

/**
 * Like-for-like totals: only areas present in both seasons (after the same filters), so the change
 * measures hunting, not areas joining or leaving the data (about 1 in 10 a season).
 */
export function compareTotals(
  current: readonly HarvestStatDto[],
  previous: readonly HarvestStatDto[],
): HarvestComparison {
  const inPrevious = new Set(previous.map(placeKey));
  const inCurrent = new Set(current.map(placeKey));
  const shared = [...inCurrent].filter((k) => inPrevious.has(k));
  const keep = new Set(shared);
  return {
    current: summarise(current.filter((r) => keep.has(placeKey(r)))),
    previous: summarise(previous.filter((r) => keep.has(placeKey(r)))),
    areas: shared.length,
  };
}

/** Relative change, or null when there is nothing to compare with. */
export function change(now: number | null, before: number | null): number | null {
  if (now === null || before === null || before === 0) return null;
  return (now - before) / before;
}

export interface HarvestOptions {
  readonly weapons: string[];
  readonly huntTypes: string[];
  /** Area choices: value `land:<id>` or `name:<location name>`, sorted by label. */
  readonly areas: { value: string; label: string }[];
}

/** Filter choices present in the season for the chosen animal. */
export function harvestOptions(rows: readonly HarvestStatDto[], state: Pick<HarvestState, 'animal'>): HarvestOptions {
  const animal = animalOf(state);
  const ofAnimal = rows.filter((r) => r.animal === animal);
  const areas = new Map<string, string>();
  for (const r of ofAnimal) areas.set(placeKey(r), placeName(r));
  return {
    weapons: [...new Set(ofAnimal.map((r) => r.weaponType))].sort((a, b) => a.localeCompare(b)),
    huntTypes: [...new Set(ofAnimal.flatMap((r) => r.tags))].sort((a, b) => a.localeCompare(b)),
    areas: [...areas]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label) || a.value.localeCompare(b.value)),
  };
}

/** The Area filter's values from the URL (`land:<id>` / `name:<name>`). */
export function areaValues(state: Pick<HarvestState, 'public_land' | 'location_name'>): string[] {
  return [
    ...(state.public_land ?? []).map((id) => `land:${String(id)}`),
    ...(state.location_name ?? []).map((n) => `name:${n}`),
  ];
}

/** The URL's area params from the Area filter's values. */
export function fromAreaValues(values: readonly string[]): Pick<HarvestState, 'public_land' | 'location_name'> {
  const lands = values.filter((v) => v.startsWith('land:')).map((v) => Number(v.slice(5)));
  const names = values.filter((v) => v.startsWith('name:')).map((v) => v.slice(5));
  return {
    public_land: lands.length > 0 ? lands.filter((n) => Number.isInteger(n) && n > 0) : undefined,
    location_name: names.length > 0 ? names : undefined,
  };
}
