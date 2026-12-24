/** What a picked filter value is called, on its chip and in the prompt for an AI assistant. Pure. */
import type { AnimalGroup } from '../api/client';
import { landChangeChipLabel } from '../lands/changes';
import { groupLabel } from './animals';
import type { ListFilter } from './schema';
import { specialtyChipLabel, specificChipLabel } from './specifics';

/** `groups`: the year's animal groups; a group shows its key until they are known. */
export function filterValueLabel(
  filter: ListFilter,
  value: string,
  groups: readonly AnimalGroup[] | undefined,
): string {
  switch (filter) {
    case 'animal_group':
      return groupLabel(value, groups);
    case 'specialty':
      return specialtyChipLabel(value);
    case 'specification':
      return specificChipLabel(value);
    case 'land_change':
      return landChangeChipLabel(value);
    default:
      return value;
  }
}

export const landLabel = (id: number, names: ReadonlyMap<number, string>): string => names.get(id) ?? 'Selected area';
export const countyLabel = (county: string): string => `${county} County`;
export const radiusLabel = (miles: number): string => `Within ${String(miles)} mi`;
