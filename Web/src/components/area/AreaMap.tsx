import '../../map/setup';
import { ActionIcon, Box, Center, Group, Text, useComputedColorScheme } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconMapPinFilled, IconMaximize, IconMinimize } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, type JSX, type MouseEventHandler } from 'react';
import MapGL, {
  Layer,
  Marker,
  NavigationControl,
  Popup,
  ScaleControl,
  Source,
  type MapLayerMouseEvent,
  type MapRef,
} from 'react-map-gl/maplibre';
import type { PublicLandDto } from '../../api/client';
import { AREA_KIND_COLORS, areaLabel } from '../../area/areas';
import { mapStyleFor } from '../../map/basemaps';
import { colorFor, geometryBounds } from '../../map/layers';
import { useBasemapFallback } from '../../map/useBasemapFallback';
import { BasemapSwitch } from '../map/BasemapSwitch';
import classes from './AreaMap.module.css';

/** Each area's fill and edge by its kind (`AREA_KIND_COLORS`). */
const AREA_COLOR = [
  'match',
  ['get', 'kind'],
  ...Object.entries(AREA_KIND_COLORS).flat(),
  AREA_KIND_COLORS.other,
] as never;
const AREA_FILL = 'area-designated-fill';

interface AreaPick {
  readonly lon: number;
  readonly lat: number;
  readonly label: string;
}

/**
 * One public land on a map: its outline when it has one (published or staff's), else a pin at its
 * point, with DNR's designated areas inside it (a tap names one), the base-map switch and visible
 * attributions. Lazy-loaded: MapLibre is large.
 */
export default function AreaMap({
  land,
  expanded = false,
  onToggleExpand,
}: {
  readonly land: PublicLandDto;
  readonly expanded?: boolean;
  readonly onToggleExpand?: MouseEventHandler<HTMLButtonElement> | undefined;
}): JSX.Element {
  const mapRef = useRef<MapRef>(null);
  const isWide = useMediaQuery('(min-width: 62em)', true, { getInitialValueInEffect: false });
  const scheme = useComputedColorScheme('light');
  const { basemap, onError, resetFallback } = useBasemapFallback(mapRef);
  /** Set once the map has drawn (exposed for end-to-end tests). */
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    mapRef.current?.resize();
  }, [expanded]);
  const color = colorFor(land.locationType);
  const bounds = useMemo(() => geometryBounds(land.outline), [land.outline]);
  const outline = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: land.outline.map((geometry) => ({ type: 'Feature' as const, properties: {}, geometry })),
    }),
    [land.outline],
  );
  const areas = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: land.areas.map((a) => ({
        type: 'Feature' as const,
        properties: { kind: a.kind, label: areaLabel(a) },
        geometry: a.geometry,
      })),
    }),
    [land.areas],
  );
  const [picked, setPicked] = useState<AreaPick | null>(null);
  const onClick = (e: MapLayerMouseEvent): void => {
    const label: unknown = e.features?.[0]?.properties.label;
    setPicked(typeof label === 'string' ? { lon: e.lngLat.lng, lat: e.lngLat.lat, label } : null);
  };

  if (!land.point && !land.access && !bounds) {
    return (
      // Nothing to draw, so already "idle": tests waiting on the map don't hang.
      <Center className={classes.empty} p="md" data-map-idle="true">
        <Text size="sm" c="dimmed" ta="center">
          No map position for this area yet
        </Text>
      </Center>
    );
  }

  const center = land.point ?? land.access;

  return (
    <Box
      className={classes.root}
      data-map-idle={idle ? 'true' : 'false'}
      data-outline-shapes={land.outline.length}
      data-area-shapes={land.areas.length}
    >
      <MapGL
        ref={mapRef}
        initialViewState={
          bounds
            ? { bounds, fitBoundsOptions: { padding: 32 } }
            : { longitude: center?.lon ?? 0, latitude: center?.lat ?? 0, zoom: 11 }
        }
        mapStyle={mapStyleFor(basemap, scheme)}
        style={{ width: '100%', height: '100%' }}
        attributionControl={{ compact: !isWide }}
        onIdle={() => {
          setIdle(true);
        }}
        onResize={() => {
          // Expanded or shrunk: not idle again until the new size is drawn.
          setIdle(false);
        }}
        onError={onError}
        interactiveLayerIds={land.areas.length > 0 ? [AREA_FILL] : []}
        onClick={onClick}
      >
        <NavigationControl position="top-right" showCompass={false} />
        {/* Above the attribution in its corner, so the expanded compact attribution never covers it. */}
        <ScaleControl position="bottom-right" unit="imperial" />
        {bounds && (
          <Source id="area-outline" type="geojson" data={outline}>
            <Layer id="area-outline-fill" type="fill" paint={{ 'fill-color': color, 'fill-opacity': 0.15 }} />
            <Layer id="area-outline-line" type="line" paint={{ 'line-color': color, 'line-width': 2 }} />
          </Source>
        )}
        {land.areas.length > 0 && (
          <Source id="area-designated" type="geojson" data={areas}>
            <Layer id={AREA_FILL} type="fill" paint={{ 'fill-color': AREA_COLOR, 'fill-opacity': 0.3 }} />
            <Layer
              id="area-designated-line"
              type="line"
              paint={{ 'line-color': AREA_COLOR, 'line-width': 1.5, 'line-dasharray': [2, 1] }}
            />
          </Source>
        )}
        {picked && (
          <Popup
            longitude={picked.lon}
            latitude={picked.lat}
            closeOnClick={false}
            onClose={() => {
              setPicked(null);
            }}
          >
            <Text size="sm">{picked.label}</Text>
          </Popup>
        )}
        {bounds && land.access && (
          <Marker longitude={land.access.lon} latitude={land.access.lat} anchor="bottom">
            <IconMapPinFilled size={30} color={color} role="img" aria-label={`${land.name} access point`} />
          </Marker>
        )}
        {!bounds && center && (
          <Marker longitude={center.lon} latitude={center.lat} anchor="bottom">
            <IconMapPinFilled
              size={34}
              color={color}
              role="img"
              aria-label={land.point ? land.name : `${land.name} access point`}
            />
          </Marker>
        )}
      </MapGL>
      <Group className={classes.topLeft} gap={6} align="center">
        <BasemapSwitch value={basemap} onSelect={resetFallback} />
        {onToggleExpand && (
          <ActionIcon
            variant="default"
            size={isWide ? 'md' : 44}
            aria-label={expanded ? 'Exit full-screen map' : 'Expand map'}
            data-map-expand
            onClick={onToggleExpand}
          >
            {expanded ? <IconMinimize size={16} /> : <IconMaximize size={16} />}
          </ActionIcon>
        )}
      </Group>
    </Box>
  );
}
