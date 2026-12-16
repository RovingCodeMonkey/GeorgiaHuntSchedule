import { Badge, Box, Button, Collapse, Divider, Group, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconRestore } from '@tabler/icons-react';
import { useState, type JSX, type ReactNode } from 'react';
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
  const specialtyChips = visibleSpecialty(tags);
  const specificsChips = visibleSpecifics(tags, deerSpecificsAvailable(search, animalGroups) !== false);
  const landChips = scopeOf(search) === 'public' ? landChangeChips(options?.landChanges ?? []) : [];
  const locationTypeActive = search.location_type?.length ?? 0;
  const specialtyActive = search.specialty?.length ?? 0;
  const specificsActive =
    (search.specification?.length ?? 0) + (scopeOf(search) === 'public' ? (search.land_change?.length ?? 0) : 0);

  return (
    <Stack gap="md">
      {props.optionsError && (
        <QueryErrorAlert title="Could not load filters" error={props.optionsError} onRetry={props.onRetryOptions} />
      )}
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
      <MultiFilter
        label="Weapon"
        data={[...(options?.weaponTypes ?? [])]}
        value={search.weapon}
        onChange={(weapon) => {
          update({ weapon });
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
      <Divider />
      <CollapsibleFilter label="Location type" activeCount={locationTypeActive}>
        <MultiFilter
          label="Location type"
          hideLabel
          data={[...(options?.locationTypes ?? [])]}
          value={search.location_type}
          onChange={(location_type) => {
            update({ location_type });
          }}
          loading={optionsLoading}
        />
      </CollapsibleFilter>
      {specialtyChips.length > 0 && (
        <CollapsibleFilter label="Specialty" activeCount={specialtyActive}>
          <SpecialtyFilter
            hideLabel
            chips={specialtyChips}
            value={search.specialty}
            onChange={(specialty) => {
              update({ specialty });
            }}
          />
        </CollapsibleFilter>
      )}
      {(specificsChips.length > 0 || landChips.length > 0) && (
        <CollapsibleFilter label="Hunt specifics" activeCount={specificsActive}>
          <HuntSpecificsFilter
            hideLabel
            chips={specificsChips}
            value={search.specification}
            onChange={(specification) => {
              update({ specification });
            }}
            otherAnimals={otherAnimals}
            landChips={landChips}
            landValue={search.land_change}
            onLandChange={(kinds) => {
              update({ land_change: kinds.length > 0 ? kinds : undefined });
            }}
          />
        </CollapsibleFilter>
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

function CollapsibleFilter({
  label,
  activeCount,
  children,
}: {
  readonly label: string;
  readonly activeCount: number;
  readonly children: ReactNode;
}): JSX.Element {
  const [opened, setOpened] = useState(activeCount > 0);
  return (
    <Box>
      <UnstyledButton
        w="100%"
        py={4}
        aria-expanded={opened}
        onClick={() => {
          setOpened((v) => !v);
        }}
      >
        <Group justify="space-between" wrap="nowrap">
          <Group gap={6}>
            <Text size="sm" fw={500}>
              {label}
            </Text>
            {!opened && activeCount > 0 && (
              <Badge size="xs" variant="light">
                {activeCount}
              </Badge>
            )}
          </Group>
          <IconChevronDown
            size={16}
            aria-hidden
            style={{ transform: opened ? 'rotate(180deg)' : undefined, transition: 'transform 150ms ease' }}
          />
        </Group>
      </UnstyledButton>
      <Collapse expanded={opened} pt={6}>
        {children}
      </Collapse>
    </Box>
  );
}
