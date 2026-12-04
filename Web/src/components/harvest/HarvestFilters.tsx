import { Button, Divider, Input, SegmentedControl, Select, Stack } from '@mantine/core';
import type { JSX } from 'react';
import { areaValues, fromAreaValues, type HarvestOptions } from '../../harvest/rows';
import { HARVEST_ANIMALS, animalOf, type HarvestState } from '../../harvest/schema';
import { seasonLabel } from '../../search/format';
import { MultiFilter } from '../filters/MultiFilter';

export interface HarvestFiltersProps {
  readonly state: HarvestState;
  readonly update: (patch: Partial<HarvestState>) => void;
  readonly onReset: () => void;
  /** Choices in the season shown, for the chosen animal (undefined while loading). */
  readonly options: HarvestOptions | undefined;
  /** Every season with results, and the one shown. */
  readonly seasons: readonly number[];
  readonly season: number | null;
}

/** Animal, weapon, area and hunt type filters, and a season to compare with. */
export function HarvestFilters({ state, update, onReset, options, seasons, season }: HarvestFiltersProps): JSX.Element {
  const loading = options === undefined;
  return (
    <Stack gap="md">
      <Input.Wrapper label="Animal">
        <SegmentedControl
          fullWidth
          aria-label="Animal"
          value={animalOf(state)}
          onChange={(value) => {
            const next = HARVEST_ANIMALS.find((a) => a === value);
            // Weapons, areas and hunt types differ between deer and bears: start afresh.
            if (next)
              update({
                animal: next === 'Deer' ? undefined : next,
                weapon: undefined,
                public_land: undefined,
                location_name: undefined,
                hunt_type: undefined,
              });
          }}
          data={[...HARVEST_ANIMALS]}
        />
      </Input.Wrapper>
      <MultiFilter
        label="Weapon"
        data={options?.weapons ?? []}
        value={state.weapon}
        loading={loading}
        onChange={(weapon) => {
          update({ weapon });
        }}
      />
      <MultiFilter
        label="Area"
        data={options?.areas ?? []}
        value={areaValues(state)}
        loading={loading}
        onChange={(values) => {
          update(fromAreaValues(values));
        }}
      />
      <MultiFilter
        label="Hunt type"
        description="Hunts with every type picked"
        data={options?.huntTypes ?? []}
        value={state.hunt_type}
        loading={loading}
        onChange={(hunt_type) => {
          update({ hunt_type });
        }}
      />
      <Divider />
      <Select
        label="Compare with"
        description="Totals over the areas both seasons report"
        placeholder="No comparison"
        clearable
        data={[...seasons]
          .filter((s) => s !== season)
          .reverse()
          .map((s) => ({ value: String(s), label: seasonLabel(s) }))}
        value={state.compare === undefined ? null : String(state.compare)}
        onChange={(value) => {
          update({ compare: value === null ? undefined : Number(value) });
        }}
        comboboxProps={{ shadow: 'md' }}
      />
      <Divider />
      <Button variant="default" onClick={onReset}>
        Clear filters
      </Button>
    </Stack>
  );
}
