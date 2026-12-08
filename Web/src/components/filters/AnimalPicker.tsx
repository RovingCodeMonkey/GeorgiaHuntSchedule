import { Checkbox, Combobox, Group, Pill, PillsInput, Text, useCombobox } from '@mantine/core';
import { useState, type JSX } from 'react';
import type { AnimalGroup } from '../../api/client';
import {
  animalPicked,
  groupLabel,
  groupPartly,
  groupPicked,
  pickAnimal,
  pickerSections,
  pickGroup,
  unpickAnimal,
  unpickGroup,
  type AnimalSelection,
} from '../../search/animals';

export interface AnimalPickerProps {
  readonly value: AnimalSelection;
  readonly onChange: (next: AnimalSelection) => void;
  /** The year and side's animals ("Not Specified" already left out by the API). */
  readonly animals: readonly string[];
  /** The groups, each cut to the year's animals (empty ones are skipped). */
  readonly groups: readonly AnimalGroup[];
  readonly loading?: boolean;
}

const GROUP = 'group:';
const ANIMAL = 'animal:';

/**
 * The Animal filter: a searchable list of groups (Big game, Small game, Trapping, Migratory birds),
 * each a checkbox row ("Small game (all)", a dash when some of its animals are picked) above its
 * animals, then the animals in no group. A whole group is one pill and clusters the results; an
 * animal picked alone is its own pill. Nothing picked means every animal.
 */
export function AnimalPicker({ value, onChange, animals, groups, loading = false }: AnimalPickerProps): JSX.Element {
  const [query, setQuery] = useState('');
  const combobox = useCombobox({
    onDropdownClose: () => {
      combobox.resetSelectedOption();
    },
  });
  const sections = pickerSections(animals, groups, query);
  const pickedGroups = value.animal_group ?? [];
  const pickedAnimals = value.animal ?? [];
  const empty = pickedGroups.length === 0 && pickedAnimals.length === 0;

  const submit = (option: string): void => {
    if (option.startsWith(GROUP)) {
      const group = groups.find((g) => g.key === option.slice(GROUP.length));
      if (!group) return;
      onChange(groupPicked(value, group) ? unpickGroup(value, group) : pickGroup(value, group));
    } else {
      const animal = option.slice(ANIMAL.length);
      onChange(animalPicked(value, groups, animal) ? unpickAnimal(value, groups, animal) : pickAnimal(value, animal));
    }
  };

  const pills = [
    ...pickedGroups.map((key) => (
      <Pill
        key={`${GROUP}${key}`}
        withRemoveButton
        onRemove={() => {
          const group = groups.find((g) => g.key === key);
          onChange(
            group
              ? unpickGroup(value, group)
              : { animal: value.animal, animal_group: pickedGroups.filter((k) => k !== key) },
          );
        }}
        removeButtonProps={{ 'aria-label': `Remove ${groupLabel(key, groups)}` }}
      >
        {groupLabel(key, groups)}
      </Pill>
    )),
    ...pickedAnimals.map((animal) => (
      <Pill
        key={`${ANIMAL}${animal}`}
        withRemoveButton
        onRemove={() => {
          onChange(unpickAnimal(value, groups, animal));
        }}
        removeButtonProps={{ 'aria-label': `Remove ${animal}` }}
      >
        {animal}
      </Pill>
    )),
  ];

  const tick = (checked: boolean, indeterminate = false): JSX.Element => (
    <Checkbox
      checked={checked}
      indeterminate={indeterminate}
      onChange={() => undefined}
      aria-hidden
      tabIndex={-1}
      size="xs"
      style={{ pointerEvents: 'none' }}
    />
  );

  const options = sections.map((section) => {
    const { group } = section;
    const rows = section.animals.map((animal) => {
      const picked = animalPicked(value, groups, animal);
      return (
        <Combobox.Option
          key={`${group?.key ?? 'other'}:${animal}`}
          value={`${ANIMAL}${animal}`}
          active={picked}
          selected={picked}
          pl={group ? 'xl' : undefined}
        >
          <Group gap="xs" wrap="nowrap">
            {tick(picked)}
            <span>{animal}</span>
          </Group>
        </Combobox.Option>
      );
    });
    if (!group) {
      return (
        <Combobox.Group key="other" label="Other animals">
          {rows}
        </Combobox.Group>
      );
    }
    const whole = groupPicked(value, group);
    return (
      <Combobox.Group key={group.key} label={group.label}>
        <Combobox.Option value={`${GROUP}${group.key}`} active={whole} selected={whole}>
          <Group gap="xs" wrap="nowrap">
            {tick(whole, groupPartly(value, groups, group))}
            <Text span fw={500} size="sm">
              {group.label} (all)
            </Text>
          </Group>
        </Combobox.Option>
        {rows}
      </Combobox.Group>
    );
  });

  return (
    <Combobox store={combobox} onOptionSubmit={submit} shadow="md">
      <Combobox.DropdownTarget>
        <PillsInput
          label="Animal"
          description="Pick a whole group to see its hunts together"
          pointer
          disabled={loading}
          onClick={() => {
            combobox.openDropdown();
          }}
        >
          <Pill.Group>
            {pills}
            <Combobox.EventsTarget withExpandedAttribute>
              <PillsInput.Field
                value={query}
                placeholder={empty ? (loading ? 'Loading…' : 'All') : undefined}
                aria-label="Animal"
                onFocus={() => {
                  combobox.openDropdown();
                }}
                onBlur={() => {
                  combobox.closeDropdown();
                  setQuery('');
                }}
                onChange={(event) => {
                  combobox.openDropdown();
                  combobox.updateSelectedOptionIndex();
                  setQuery(event.currentTarget.value);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Backspace' || query.length > 0) return;
                  const lastAnimal = pickedAnimals.at(-1);
                  const lastGroup = groups.find((g) => g.key === pickedGroups.at(-1));
                  if (lastAnimal !== undefined) {
                    event.preventDefault();
                    onChange(unpickAnimal(value, groups, lastAnimal));
                  } else if (lastGroup) {
                    event.preventDefault();
                    onChange(unpickGroup(value, lastGroup));
                  }
                }}
              />
            </Combobox.EventsTarget>
          </Pill.Group>
        </PillsInput>
      </Combobox.DropdownTarget>
      <Combobox.Dropdown>
        <Combobox.Options mah={300} style={{ overflowY: 'auto' }}>
          {options.length > 0 ? options : <Combobox.Empty>No matches</Combobox.Empty>}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
