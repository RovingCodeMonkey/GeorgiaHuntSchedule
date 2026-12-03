import { Alert, Button, Group, Select, Stack, Switch, Text } from '@mantine/core';
import { IconCurrentLocation, IconMapPin, IconX } from '@tabler/icons-react';
import type { JSX } from 'react';
import { GEO_MESSAGES, type GeoStatus } from '../../hooks/useGeolocation';
import { RADIUS_CHOICES } from '../../search/schema';
import { useUiStore, type LocationSource } from '../../state/ui';

export interface DistanceFilterProps {
  readonly locationSource: LocationSource | null;
  readonly radiusMiles: number | undefined;
  readonly geoStatus: GeoStatus;
  readonly onLocate: () => void;
  /** Switch to the map and let the user tap their location. */
  readonly onPickOnMap: () => void;
  /** Forget the search point (own location, or a shared link's). */
  readonly onClear: () => void;
  readonly onRadiusChange: (miles: number | undefined) => void;
}

const SOURCE_TEXT = {
  gps: 'Using your device location',
  map: 'Using the location you set on the map',
  shared: 'Using the location from a shared link',
} as const;

/** Where the user is: device location (asked only on request), a tap on the map, or a shared link. */
export function DistanceFilter(props: DistanceFilterProps): JSX.Element {
  const { locationSource, radiusMiles, geoStatus, onLocate, onPickOnMap, onClear, onRadiusChange } = props;
  const accuracy = useUiStore((s) => s.userLocation?.accuracyMeters);
  const shareWithLocation = useUiStore((s) => s.shareWithLocation);
  const setShareWithLocation = useUiStore((s) => s.setShareWithLocation);
  const message = GEO_MESSAGES[geoStatus];

  return (
    <Stack gap="xs">
      <Text size="sm" fw={500}>
        Distance from me
      </Text>
      {locationSource ? (
        <Group justify="space-between" wrap="nowrap" gap="xs">
          <Text size="sm" c="dimmed">
            {SOURCE_TEXT[locationSource]}
            {locationSource === 'gps' && accuracy !== undefined && accuracy > 0 && ` (±${accuracy.toLocaleString()} m)`}
          </Text>
          <Button size="compact-xs" variant="subtle" color="gray" leftSection={<IconX size={12} />} onClick={onClear}>
            Clear
          </Button>
        </Group>
      ) : (
        <Text size="sm" c="dimmed">
          Set your location to see distances and sort by nearest.
        </Text>
      )}
      <Stack gap="xs">
        <Button
          variant="light"
          leftSection={<IconCurrentLocation size={16} />}
          loading={geoStatus === 'locating'}
          onClick={onLocate}
          disabled={geoStatus === 'unsupported'}
        >
          Use my location
        </Button>
        <Button variant="default" leftSection={<IconMapPin size={16} />} onClick={onPickOnMap}>
          Set on map
        </Button>
      </Stack>
      {message && geoStatus !== 'locating' && (
        <Alert color="yellow" variant="light" p="xs">
          <Text size="xs">{message}</Text>
        </Alert>
      )}
      <Select
        label="Within"
        data={[
          { value: 'any', label: 'Any distance' },
          ...RADIUS_CHOICES.map((miles) => ({ value: String(miles), label: `${String(miles)} miles` })),
        ]}
        value={radiusMiles === undefined ? 'any' : String(radiusMiles)}
        onChange={(value) => {
          onRadiusChange(value === null || value === 'any' ? undefined : Number(value));
        }}
        allowDeselect={false}
        disabled={!locationSource}
      />
      {locationSource && locationSource !== 'shared' && (
        <Switch
          size="sm"
          label="Include my approximate location (about 1 km) when sharing a link"
          checked={shareWithLocation}
          onChange={(event) => {
            setShareWithLocation(event.currentTarget.checked);
          }}
        />
      )}
    </Stack>
  );
}
