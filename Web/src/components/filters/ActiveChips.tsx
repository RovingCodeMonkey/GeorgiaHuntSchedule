import { Button, CloseButton, Group, Pill } from '@mantine/core';
import type { JSX } from 'react';
import { isDefaultShow } from '../../marks/marks';
import { useShowMarks } from '../../marks/useMarks';
import { MarkedChip } from '../marks/ShowMarks';
import { groupLabel } from '../../search/animals';
import { LIST_FILTERS, type ListFilter, type SearchState } from '../../search/schema';
import { onlySpecialtyChipLabel, specialtyChipLabel, specificChipLabel } from '../../search/specifics';
import { useAnimalGroups } from '../../search/useSearchOptions';
import { CLEAR_DATES } from '../../search/when';
import { rutChipLabel, rutFilterAvailable } from '../../rut/rut';
import { landChangeChipLabel } from '../../lands/changes';

export interface ActiveChipsProps {
  readonly search: SearchState;
  /** The date filter in effect ("Open now", "Open from Oct 1, 2026"…), or null for any time. */
  readonly datesLabel: string | null;
  /** Whether a search point exists (a radius only applies with one). */
  readonly hasLocation: boolean;
  /** Public land id → name, for the map's "Show these hunts" filter. */
  readonly landNames: ReadonlyMap<number, string>;
  readonly update: (patch: Partial<SearchState>) => void;
  readonly onClearAll: () => void;
  /** Leaves out the animal and animal group (Availability's panel picks the animal beside the chips). */
  readonly withoutAnimal?: boolean;
}

interface Chip {
  readonly key: string;
  readonly label: string;
  readonly remove: () => void;
}

/** Every active filter as a removable chip, plus "Clear all". */
export function ActiveChips(props: ActiveChipsProps): JSX.Element | null {
  const { search, datesLabel, hasLocation, landNames, update, onClearAll } = props;
  const groups = useAnimalGroups(search);
  const labelOf = (filter: ListFilter, value: string): string => {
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
  };
  const chips: Chip[] = [];
  for (const filter of LIST_FILTERS) {
    if (props.withoutAnimal && (filter === 'animal' || filter === 'animal_group')) continue;
    // "Only these" is one chip for every kind: removing it goes back to hidden.
    if (filter === 'specialty' && search.specialty_only && search.specialty?.length) {
      chips.push({
        key: 'specialty:only',
        label: onlySpecialtyChipLabel(search.specialty),
        remove: () => {
          update({ specialty: undefined, specialty_only: undefined });
        },
      });
      continue;
    }
    for (const value of search[filter] ?? []) {
      chips.push({
        key: `${filter}:${value}`,
        label: labelOf(filter, value),
        remove: () => {
          update({ [filter]: (search[filter] ?? []).filter((v) => v !== value) });
        },
      });
    }
  }
  for (const id of search.public_land ?? []) {
    chips.push({
      key: `land:${String(id)}`,
      label: landNames.get(id) ?? 'Selected area',
      remove: () => {
        update({ public_land: (search.public_land ?? []).filter((v) => v !== id) });
      },
    });
  }
  for (const county of search.county ?? []) {
    chips.push({
      key: `county:${county}`,
      label: `${county} County`,
      remove: () => {
        update({ county: (search.county ?? []).filter((v) => v !== county) });
      },
    });
  }
  if (search.rut?.length && rutFilterAvailable(search, groups)) {
    chips.push({
      key: 'rut',
      label: rutChipLabel(search.rut),
      remove: () => {
        update({ rut: undefined });
      },
    });
  }
  if (datesLabel) {
    chips.push({
      key: 'dates',
      label: datesLabel,
      remove: () => {
        update(CLEAR_DATES);
      },
    });
  }
  if (hasLocation && search.radius_miles !== undefined) {
    chips.push({
      key: 'radius',
      label: `Within ${String(search.radius_miles)} mi`,
      remove: () => {
        update({ radius_miles: undefined });
      },
    });
  }
  // The account's "My marks" choice gets a chip too; "Clear all" leaves it (it isn't in the URL).
  const markedOnly = !isDefaultShow(useShowMarks());
  if (chips.length === 0 && !markedOnly) return null;

  return (
    <Group gap={6} role="group" aria-label="Active filters">
      <MarkedChip />
      {chips.map((chip) => (
        <Pill
          key={chip.key}
          size="md"
          withRemoveButton
          onRemove={chip.remove}
          removeButtonProps={{ 'aria-label': `Remove ${chip.label}`, 'aria-hidden': false, tabIndex: 0 }}
        >
          {chip.label}
        </Pill>
      ))}
      {chips.length > 0 && (
        <Button
          size="compact-sm"
          variant="subtle"
          color="gray"
          onClick={onClearAll}
          rightSection={<CloseButton component="span" size="xs" />}
        >
          Clear all
        </Button>
      )}
    </Group>
  );
}
