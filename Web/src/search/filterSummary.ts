/**
 * The one-line summaries of the filter panel's sections ("Deer rut · Peak breeding"): what is picked,
 * or a grey default. The labels are the active chips' own. Pure, so every line is unit-tested.
 */
import { landChangeChipLabel } from '../lands/changes';
import { RUT_STAGES, type RutStageKey } from '../rut/rut';
import { specialtyFilterLabel, specificChipLabel } from './specifics';

export interface FilterSummary {
  readonly text: string;
  /**
   * `picked`: something is picked (accent colour). `default`: nothing is (grey). `problem`: the
   * section has a message the user must see (the location wasn't found).
   */
  readonly tone: 'picked' | 'default' | 'problem';
}

const none = (text: string): FilterSummary => ({ text, tone: 'default' });
const picked = (text: string): FilterSummary => ({ text, tone: 'picked' });

/** Picked values, comma separated; `fallback` when there are none. */
export function listSummary(values: readonly string[] | undefined, fallback = 'All'): FilterSummary {
  return values?.length ? picked(values.join(', ')) : none(fallback);
}

export function rutSummary(stages: readonly RutStageKey[] | undefined): FilterSummary {
  const labels = RUT_STAGES.filter((s) => stages?.includes(s.key)).map((s) => s.label);
  return listSummary(labels, 'Any stage');
}

export interface DistanceSummaryInput {
  readonly hasLocation: boolean;
  readonly radiusMiles: number | undefined;
  /** The page couldn't get the device location (denied, timed out…): say so even while closed. */
  readonly locationError: boolean;
}

export function distanceSummary({ hasLocation, radiusMiles, locationError }: DistanceSummaryInput): FilterSummary {
  if (locationError && !hasLocation) return { text: 'Location not found', tone: 'problem' };
  if (!hasLocation) return none('Not set');
  return picked(radiusMiles === undefined ? 'Any distance' : `Within ${String(radiusMiles)} mi`);
}

/**
 * Location: the picked names plus the map's "Show these hunts" picks (areas and counties). One is
 * named; more than one is counted.
 */
export function locationSummary(
  names: readonly string[] | undefined,
  lands: readonly string[],
  counties: readonly string[] | undefined,
): FilterSummary {
  const all = [...(names ?? []), ...lands, ...(counties ?? []).map((c) => `${c} County`)];
  if (all.length === 0) return none('All');
  return picked(all.length === 1 ? (all[0] ?? '') : `${String(all.length)} picked`);
}

/** A specialty kind's name inside a sentence: "quota", "other specialty". */
function kindName(tag: string): string {
  return specialtyFilterLabel(tag).toLowerCase();
}

/** "Hidden", "Also quota" (with the regular hunts) or "Only quota, youth" (`specialty_only`). */
export function specialtySummary(tags: readonly string[] | undefined, only = false): FilterSummary {
  if (!tags?.length) return none('Hidden');
  return picked(`${only ? 'Only' : 'Also'} ${tags.map(kindName).join(', ')}`);
}

/** Hunt specifics: the booklet tags and the land flags both. */
export function specificsSummary(
  tags: readonly string[] | undefined,
  landKinds: readonly string[] | undefined,
): FilterSummary {
  return listSummary([...(tags ?? []).map(specificChipLabel), ...(landKinds ?? []).map(landChangeChipLabel)], 'Any');
}
