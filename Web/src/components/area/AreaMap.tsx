import '../../map/setup';
import { Box, Center, Text, useComputedColorScheme } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconMapPinFilled } from '@tabler/icons-react';
import { useMemo, useRef, useState, type JSX } from 'react';
import MapGL, { Layer, Marker, NavigationControl, ScaleControl, Source, type MapRef } from 'react-map-gl/maplibre';
import type { PublicLandDto } from '../../api/client';
import { mapStyleFor } from '../../map/basemaps';
import { colorFor, geometryBounds } from '../../map/layers';
import { useBasemapFallback } from '../../map/useBasemapFallback';
import { useUiStore } from '../../state/ui';
import { BasemapSwitch } from '../map/BasemapSwitch';
import classes from './AreaMap.module.css';

/**
 * One public land on a map: its outline when it has one (published or staff's), else a pin at its
 * point, with the base-map switch and visible attributions. Lazy-loaded: MapLibre is large.
 */
export default function AreaMap({ land }: { readonly land: PublicLandDto }): JSX.Element {
  const mapRef = useRef<MapRef>(null);
  const isWide = useMediaQuery('(min-width: 62em)');
  const scheme = useComputedColorScheme('light');
  const basemap = useUiStore((s) => s.basemap);
  const onError = useBasemapFallback(mapRef);
  /** Set once the map has drawn (exposed for end-to-end tests). */
  const [idle, setIdle] = useState(false);
  const color = colorFor(land.locationType);
  const bounds = useMemo(() => geometryBounds(land.outline), [land.outline]);
  const outline = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: land.outline.map((geometry) => ({ type: 'Feature' as const, properties: {}, geometry })),
    }),
    [land.outline],
  );

  if (!land.point && !bounds) {
    return (
      // Nothing to draw, so already "idle": tests waiting on the map don't hang.
      <Center className={classes.empty} p="md" data-map-idle="true">
        <Text size="sm" c="dimmed" ta="center">
          No map position for this area yet
        </Text>
      </Center>
    );
  }

  return (
    <Box className={classes.root} data-map-idle={idle ? 'true' : 'false'} data-outline-shapes={land.outline.length}>
      <MapGL
        ref={mapRef}
        initialViewState={
          bounds
            ? { bounds, fitBoundsOptions: { padding: 32 } }
            : { longitude: land.point?.lon ?? 0, latitude: land.point?.lat ?? 0, zoom: 11 }
        }
        mapStyle={mapStyleFor(basemap, scheme)}
        style={{ width: '100%', height: '100%' }}
        attributionControl={{ compact: !isWide }}
        onIdle={() => {
          setIdle(true);
        }}
        onError={onError}
      >
        <NavigationControl position="top-right" showCompass={false} />
        <ScaleControl position="bottom-left" unit="imperial" />
        {bounds && (
          <Source id="area-outline" type="geojson" data={outline}>
            <Layer id="area-outline-fill" type="fill" paint={{ 'fill-color': color, 'fill-opacity': 0.15 }} />
            <Layer id="area-outline-line" type="line" paint={{ 'line-color': color, 'line-width': 2 }} />
          </Source>
        )}
        {!bounds && land.point && (
          <Marker longitude={land.point.lon} latitude={land.point.lat} anchor="bottom">
            <IconMapPinFilled size={34} color={color} aria-label={land.name} />
          </Marker>
        )}
      </MapGL>
      <Box className={classes.topLeft}>
        <BasemapSwitch />
      </Box>
    </Box>
  );
}
