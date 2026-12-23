import '@mantine/core/styles/NumberInput.layer.css';
import {
  Autocomplete,
  Button,
  Group,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  TagsInput,
  Textarea,
} from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
// Loaded with this lazy page, not the main bundle (see DateRangePickers).
import '@mantine/dates/styles.layer.css';
import { schemaResolver, useForm } from '@mantine/form';
import { LOCATION_TYPES, SPECIFICATION_TAGS } from '@ga-hunts/api/vocabulary';
import type { JSX, ReactNode } from 'react';
import type { z } from 'zod';
import { useLookups, usePublicLands } from '../../../admin/api';
import { ErrorAlert } from '../../../admin/ui';
import { useFilterOptions } from '../../../api/queries';
import { huntFormSchema, type HuntFormValues } from './hunt-form';

export interface HuntFormProps {
  readonly initialValues: HuntFormValues;
  /** Offered when adding a hunt; editing keeps the hunt's year. */
  readonly seasons?: readonly number[];
  readonly submitLabel: string;
  readonly onSubmit: (values: z.output<typeof huntFormSchema>) => Promise<void>;
  readonly busy: boolean;
  readonly error: unknown;
  /** Extra buttons beside Save (revert, delete). */
  readonly actions?: ReactNode;
  readonly readOnly?: boolean;
}

const names = (entries: readonly { name: string }[] | undefined): string[] => entries?.map((e) => e.name) ?? [];

/** Every field of a hunt row, with pickers fed by the lookup lists and public lands. */
export function HuntForm(props: HuntFormProps): JSX.Element {
  const form = useForm({
    initialValues: props.initialValues,
    validate: schemaResolver(huntFormSchema, { sync: true }),
    transformValues: (v) => huntFormSchema.parse(v),
  });
  const season = form.values.season_start_year === null ? null : Number(form.values.season_start_year);
  const options = useFilterOptions(season);
  const animals = useLookups('animal');
  const weapons = useLookups('weapon');
  const counties = useLookups('county');
  const lands = usePublicLands();

  return (
    <form onSubmit={form.onSubmit((values) => props.onSubmit(values))} noValidate>
      <fieldset disabled={props.readOnly} style={{ border: 0, padding: 0, margin: 0 }}>
        <Stack gap="md">
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            {props.seasons && (
              <Select
                label="Hunt year"
                withAsterisk
                data={[...props.seasons]
                  .reverse()
                  .map((y) => ({ value: String(y), label: `${String(y)}–${String(y + 1)}` }))}
                {...form.getInputProps('season_start_year')}
              />
            )}
            <Select
              label="Location type"
              withAsterisk
              data={[...LOCATION_TYPES]}
              {...form.getInputProps('location_type')}
            />
            <Autocomplete
              label="Location name"
              description="As the booklet prints it; sub-areas in brackets"
              withAsterisk
              data={options.data?.locationNames ?? []}
              limit={20}
              {...form.getInputProps('location_name')}
            />
            <Select
              label="Public land"
              description="Places the hunt on the map and in distance searches"
              placeholder="None (statewide or zone)"
              searchable
              clearable
              limit={30}
              data={lands.data?.map((l) => ({ value: String(l.id), label: l.name })) ?? []}
              {...form.getInputProps('public_land_id')}
            />
            <Autocomplete label="Animal" withAsterisk data={names(animals.data)} {...form.getInputProps('animal')} />
            <Autocomplete
              label="Weapon"
              withAsterisk
              data={names(weapons.data)}
              {...form.getInputProps('weapon_type')}
            />
            <DatePickerInput
              label="Start date"
              placeholder="Not published"
              clearable
              valueFormat="MMM D, YYYY"
              {...form.getInputProps('start_date')}
            />
            <DatePickerInput
              label="End date"
              placeholder="Not published"
              clearable
              valueFormat="MMM D, YYYY"
              {...form.getInputProps('end_date')}
            />
          </SimpleGrid>

          <TagsInput
            label="Counties"
            data={names(counties.data)}
            limit={20}
            clearable
            {...form.getInputProps('counties')}
          />
          <TagsInput
            label="Specifications"
            description='Tags from the list, plus details such as "Quota: 30" or "Days: Wed, Sat"'
            data={[...SPECIFICATION_TAGS]}
            clearable
            {...form.getInputProps('specifications')}
          />
          <Textarea
            label="Bag limits and notes"
            autosize
            minRows={2}
            maxRows={8}
            {...form.getInputProps('bag_limit_notes')}
          />

          <SimpleGrid cols={{ base: 1, sm: 4 }} spacing="md">
            <NumberInput
              label="Booklet page"
              withAsterisk
              min={1}
              allowDecimal={false}
              {...form.getInputProps('source_page')}
            />
          </SimpleGrid>
          <Textarea
            label="Booklet text"
            description="The listing as printed, so others can check it"
            autosize
            minRows={2}
            maxRows={8}
            {...form.getInputProps('source_text')}
          />

          <ErrorAlert error={props.error} />
          {!props.readOnly && (
            <Group gap="xs">
              <Button type="submit" loading={props.busy}>
                {props.submitLabel}
              </Button>
              {props.actions}
            </Group>
          )}
        </Stack>
      </fieldset>
    </form>
  );
}
