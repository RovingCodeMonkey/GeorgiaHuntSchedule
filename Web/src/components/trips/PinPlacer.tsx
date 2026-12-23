import '../../map/setup';
import { Box, Button, Group, Paper, SegmentedControl, Stack, Text, useComputedColorScheme } from '@mantine/core';
import { IconCurrentLocation, IconMapPinFilled } from '@tabler/icons-react';
import { useId, useMemo, useRef, useState, type JSX } from 'react';
import MapGL, { Layer, NavigationControl, Source, type MapRef } from 'react-map-gl/maplibre';
import type { PublicLandDto } from '../../api/client';
import { mapStyleFor } from '../../map/basemaps';
import { colorFor } from '../../map/layers';
import { useBasemapFallback } from '../../map/useBasemapFallback';
import { tripBounds } from '../../trips/bounds';
import { areaAt, metresPerPixel } from '../../trips/core/geo';
import { AREA_RADII, circleAcres, radiusLabel, type AreaRadius, type TripDto } from '../../trips/core/plan';
import { BasemapSwitch } from '../map/BasemapSwitch';
import classes from './PinPlacer.module.css';

/** Where a pin goes: a point, or the middle of a general area. */
export interface PlacedSpot {
  readonly lat: number;
  readonly lon: number;
  readonly radius_m: AreaRadius | null;
}

/** What the browser says about "I'm here now". */
const GEO_FAILED = 'Your location isn’t available. Move the map to the spot instead.';

/**
 * Placing a pin: the map fills the screen and moves under a fixed pin (or circle). First choice: Exact spot or
 * General area (¼, ½, 1 or 2 miles around, with how many acres that is). "I'm here now" asks the phone's location
 * once and moves the map there: it is never stored or sent until the pin is saved, and then only in a request
 * body. The arrow keys pan the map, and the line under the pin names the trip's area it is in.
 * Lazy-loaded: MapLibre is large.
 */
export default function PinPlacer({
  trip,
  lands,
  initial,
  onCancel,
  onPlace,
}: {
  readonly trip: TripDto;
  readonly lands: readonly PublicLandDto[];
  readonly initial: PlacedSpot | null;
  readonly onCancel: () => void;
  readonly onPlace: (spot: PlacedSpot) => void;
}): JSX.Element {
  const mapRef = useRef<MapRef>(null);
  const scheme = useComputedColorScheme('light');
  const { basemap, onError, resetFallback } = useBasemapFallback(mapRef);
  const bounds = useMemo(() => tripBounds(trip, lands), [trip, lands]);
  const [view, setView] = useState<{ lon: number; lat: number; zoom: number } | null>(null);
  const [radius, setRadius] = useState<AreaRadius | null>(initial?.radius_m ?? null);
  const [geo, setGeo] = useState<'idle' | 'locating' | 'failed'>('idle');
  const readoutId = useId();

  const outlines = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: lands.flatMap((land) =>
        land.outline.map((geometry) => ({
          type: 'Feature' as const,
          properties: { color: colorFor(land.locationType) },
          geometry,
        })),
      ),
    }),
    [lands],
  );

  const area = view ? areaAt(lands, view.lon, view.lat) : null;
  const where = area ? `In ${area}` : 'Outside your hunting areas';
  const circlePx = view && radius !== null ? radius / metresPerPixel(view.lat, view.zoom) : 0;

  const hereNow = (): void => {
    if (!('geolocation' in navigator)) {
      setGeo('failed');
      return;
    }
    setGeo('locating');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGeo('idle');
        mapRef.current?.flyTo({
          center: [position.coords.longitude, position.coords.latitude],
          zoom: Math.max(mapRef.current.getZoom(), 15),
        });
      },
      () => {
        setGeo('failed');
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  };

  return (
    <Box className={classes.root} role="dialog" aria-modal aria-label={`${trip.name} map`}>
      <MapGL
        ref={mapRef}
        initialViewState={
          initial
            ? { longitude: initial.lon, latitude: initial.lat, zoom: 15 }
            : bounds
              ? { bounds, fitBoundsOptions: { padding: 40, maxZoom: 15 } }
              : { longitude: -83.4, latitude: 32.7, zoom: 7 }
        }
        mapStyle={mapStyleFor(basemap, scheme)}
        style={{ width: '100%', height: '100%' }}
        attributionControl={{ compact: true }}
        onLoad={(e) => {
          const c = e.target.getCenter();
          setView({ lon: c.lng, lat: c.lat, zoom: e.target.getZoom() });
          // The keys move the map at once: arrows pan, + and - zoom.
          e.target.getCanvas().focus();
        }}
        onMove={(e) => {
          setView({ lon: e.viewState.longitude, lat: e.viewState.latitude, zoom: e.viewState.zoom });
        }}
        onError={onError}
      >
        <NavigationControl position="top-right" showCompass={false} />
        <Source id="placer-areas" type="geojson" data={outlines}>
          <Layer id="placer-areas-fill" type="fill" paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': 0.12 }} />
          <Layer id="placer-areas-line" type="line" paint={{ 'line-color': ['get', 'color'], 'line-width': 2 }} />
        </Source>
      </MapGL>
      {/* Fixed in the middle: the map moves under it. */}
      {radius !== null ? (
        <span
          className={classes.circle}
          style={{ width: circlePx * 2, height: circlePx * 2 }}
          data-testid="placer-circle"
          aria-hidden
        />
      ) : (
        <span className={classes.pin} aria-hidden>
          <IconMapPinFilled size={40} />
        </span>
      )}
      <Group className={classes.top} gap={6}>
        <BasemapSwitch value={basemap} onSelect={resetFallback} />
      </Group>
      <Paper className={classes.panel} shadow="md" p="sm" radius="md">
        <Stack gap="xs">
          <SegmentedControl
            aria-label="How exact"
            fullWidth
            value={radius === null ? 'exact' : 'area'}
            onChange={(v) => {
              setRadius(v === 'exact' ? null : (radius ?? 805));
            }}
            data={[
              { value: 'exact', label: 'Exact spot' },
              { value: 'area', label: 'General area' },
            ]}
          />
          {radius === null ? (
            <Text size="sm">Move the map so the pin sits on the spot.</Text>
          ) : (
            <>
              <Text size="sm">Move the map so the circle covers your spot.</Text>
              <SegmentedControl
                aria-label="Size of the circle"
                fullWidth
                value={String(radius)}
                onChange={(v) => {
                  setRadius(Number(v) as AreaRadius);
                }}
                data={AREA_RADII.map((r) => ({ value: String(r), label: radiusLabel(r) }))}
              />
              <Text size="xs" c="dimmed">
                People will guess the middle, so keep your spot off to one side. About{' '}
                {circleAcres(radius).toLocaleString('en-US')} acres.
              </Text>
            </>
          )}
          <Text size="sm" fw={600} id={readoutId} aria-live="polite">
            {where}
          </Text>
          {geo === 'failed' && (
            <Text size="sm" c="red" role="alert">
              {GEO_FAILED}
            </Text>
          )}
          <Group justify="space-between" gap="xs" wrap="wrap">
            <Button variant="default" onClick={onCancel}>
              Cancel
            </Button>
            <Group gap="xs">
              <Button
                variant="light"
                leftSection={<IconCurrentLocation size={16} />}
                loading={geo === 'locating'}
                onClick={hereNow}
              >
                I’m here now
              </Button>
              <Button
                aria-describedby={readoutId}
                disabled={!view}
                onClick={() => {
                  if (view) onPlace({ lat: view.lat, lon: view.lon, radius_m: radius });
                }}
              >
                {radius === null ? 'Put it here' : 'Use this circle'}
              </Button>
            </Group>
          </Group>
        </Stack>
      </Paper>
    </Box>
  );
}
