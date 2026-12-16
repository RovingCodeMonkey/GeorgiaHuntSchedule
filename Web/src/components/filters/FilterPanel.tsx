import { Button, Divider, Stack, Text } from '@mantine/core';
import { IconRestore } from '@tabler/icons-react';
import type { JSX } from 'react';
import type { FilterOptions } from '../../api/client';
import type { GeoStatus } from '../../hooks/useGeolocation';
import type { SearchState, When } from '../../search/schema';
import type { LocationSource } from '../../state/ui';
import type { DateWindow } from '../../search/when';
import { locationPickerNames } from '../../search/options';
import { useMe } from '../../auth/session';
import { ShowMarksControl } from '../marks/ShowMarks';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { AnimalPicker } from './AnimalPicker';
import { DateFilter } from './DateFilter';
import { DistanceFilter } from './DistanceFilter';
import { HuntSpecificsFilter } from './HuntSpecificsFilter';
import { MultiFilter } from './MultiFilter';
import { SpecialtyFilter } from './SpecialtyFilter';
import { RutFilter } from '../rut/RutFilter';
import { rutFilterAvailable } from '../../rut/rut';
import { selectedAnimals } from '../../search/animals';
import { deerSpecificsAvailable, visibleSpecialty, visibleSpecifics } from '../../search/specifics';
import { landChangeChips } from '../../lands/changes';
import { scopeOf } from '../../search/schema';

export interface FilterPanelProps {
  readonly search: SearchState;
  readonly update: (patch: Partial<SearchState>) => void;
  readonly onReset: () => void;
  readonly options: FilterOptions | undefined;
  readonly optionsLoading: boolean;
  readonly optionsError?: Error | null | undefined;
  readonly onRetryOptions?: (() => void) | undefined;
  readonly locationSource: LocationSource | null;
  readonly geoStatus: GeoStatus;
  readonly onLocate: () => void;
  readonly onPickOnMap: () => void;
  readonly onClearLocation: () => void;
  /** The date mode and dates in effect (see useResolvedSearch). */
  readonly when: When;
  readonly dates: DateWindow;
  /** The distance filter (hidden on the statewide side, whose hunts have no distance). */
  readonly showDistance: boolean;
  /** The date filter (hidden on the calendar, whose days replace it); default shown. */
  readonly showDates?: boolean;
}

/** Every search filter. Empty = all. Values come from the selected hunt year. */
export function FilterPanel(props: FilterPanelProps): JSX.Element {
  const { search, update, onReset, options, optionsLoading } = props;
  const locations = locationPickerNames(options?.locationNames ?? []);
  const animalGroups = options?.animalGroups;
  const tags = options?.specifications ?? [];
  const otherAnimals = (selectedAnimals(search, animalGroups) ?? []).some((a) => a.toLowerCase() !== 'deer');
  const signedIn = Boolean(useMe().data?.user);

  return (
    <Stack gap="md">
      {props.optionsError && (
        <QueryErrorAlert title="Could not load filters" error={props.optionsError} onRetry={props.onRetryOptions} />
      )}
      <MultiFilter
        label="Location type"
        data={[...(options?.locationTypes ?? [])]}
        value={search.location_type}
        onChange={(location_type) => {
          update({ location_type });
        }}
        loading={optionsLoading}
      />
      <MultiFilter
        label="Location"
        data={locations}
        value={search.location_name}
        onChange={(location_name) => {
          update({ location_name });
        }}
        loading={optionsLoading}
      />
      <AnimalPicker
        value={{ animal: search.animal, animal_group: search.animal_group }}
        onChange={({ animal, animal_group }) => {
          update({ animal, animal_group });
        }}
        animals={options?.animals ?? []}
        groups={animalGroups ?? []}
        loading={optionsLoading}
      />
      {rutFilterAvailable(search, animalGroups) && (
        <RutFilter
          value={search.rut}
          onChange={(rut) => {
            update({ rut });
          }}
          otherAnimals={otherAnimals}
        />
      )}
      <MultiFilter
        label="Weapon"
        data={[...(options?.weaponTypes ?? [])]}
        value={search.weapon}
        onChange={(weapon) => {
          update({ weapon });
        }}
        loading={optionsLoading}
      />
      <SpecialtyFilter
        chips={visibleSpecialty(tags)}
        value={search.specialty}
        onChange={(specialty) => {
          update({ specialty });
        }}
      />
      <HuntSpecificsFilter
        chips={visibleSpecifics(tags, deerSpecificsAvailable(search, animalGroups) !== false)}
        value={search.specification}
        onChange={(specification) => {
          update({ specification });
        }}
        otherAnimals={otherAnimals}
        landChips={scopeOf(search) === 'public' ? landChangeChips(options?.landChanges ?? []) : []}
        landValue={search.land_change}
        onLandChange={(kinds) => {
          update({ land_change: kinds.length > 0 ? kinds : undefined });
        }}
      />
      {props.showDates !== false && (
        <DateFilter
          when={props.when}
          dates={props.dates}
          start={search.start_date}
          end={search.end_date}
          includeUndated={search.include_undated ?? false}
          min={options?.dateRange.min ?? null}
          max={options?.dateRange.max ?? null}
          onWhenChange={(when) => {
            // Quick choices are relative to today, so picked dates are dropped.
            update({
              when,
              ...(when === 'dates' ? {} : { start_date: undefined, end_date: undefined }),
              ...(when === 'any' ? { include_undated: undefined } : {}),
            });
          }}
          onDatesChange={({ start, end }) => {
            update({ when: 'dates', start_date: start, end_date: end });
          }}
          onIncludeUndatedChange={(include) => {
            update({ include_undated: include || undefined });
          }}
        />
      )}
      {props.showDistance && (
        <>
          <Divider />
          <DistanceFilter
            locationSource={props.locationSource}
            radiusMiles={search.radius_miles}
            geoStatus={props.geoStatus}
            onLocate={props.onLocate}
            onPickOnMap={props.onPickOnMap}
            onClear={props.onClearLocation}
            onRadiusChange={(radius_miles) => {
              update({ radius_miles });
            }}
          />
        </>
      )}
      {signedIn && (
        <>
          <Divider />
          {/* Saved on the account, never in the link; "Reset all filters" leaves it. */}
          <ShowMarksControl />
        </>
      )}
      <Divider />
      <Button variant="subtle" color="gray" leftSection={<IconRestore size={16} />} onClick={onReset}>
        Reset all filters
      </Button>
      <Text size="xs" c="dimmed">
        Map data © OpenStreetMap contributors (OpenFreeMap) and USGS The National Map. Always confirm dates with the
        official Georgia DNR regulations.
      </Text>
    </Stack>
  );
}
