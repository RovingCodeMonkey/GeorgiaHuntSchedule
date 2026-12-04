import 'maplibre-gl/dist/maplibre-gl.css';
import { Box, Center, SegmentedControl, Text, useComputedColorScheme } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconMapPinFilled } from '@tabler/icons-react';
import { setWorkerUrl, type LngLatBoundsLike } from 'maplibre-gl';
// The worker is a standalone file; Vite copies it and gives its URL (MapLibre can't find it once bundled).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useMemo, useRef, useState, type JSX } from 'react';
import MapGL, { Layer, Marker, NavigationControl, ScaleControl, Source, type MapRef } from 'react-map-gl/maplibre';
import type { PublicLandDto } from '../../api/client';
import { BASEMAP_LABELS, FALLBACK_BASEMAP, mapStyleFor } from '../../map/basemaps';
import { colorFor } from '../../map/layers';
import { useUiStore, type Basemap } from '../../state/ui';
import classes from './AreaMap.module.css';

setWorkerUrl(workerUrl);

/** Bounds of the outline's rings, or null without any. */
function outlineBounds(outline: PublicLandDto['outline']): LngLatBoundsLike | null {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const g of outline) {
    const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const ring of polygons.flat()) {
      for (const [lon = 0, lat = 0] of ring) {
        minLon = Math.min(minLon, lon);
        minLat = Math.min(minLat, lat);
        maxLon = Math.max(maxLon, lon);
        maxLat = Math.max(maxLat, lat);
      }
    }
  }
  return Number.isFinite(minLon) ? [minLon, minLat, maxLon, maxLat] : null;
}

/**
 * One public land on a map: its outline when one was imported, else a pin at its point, with the
 * base-map switch and visible attributions. Lazy-loaded: MapLibre is large.
 */
export default function AreaMap({ land }: { readonly land: PublicLandDto }): JSX.Element {
  const mapRef = useRef<MapRef>(null);
  const isWide = useMediaQuery('(min-width: 62em)');
  const scheme = useComputedColorScheme('light');
  const basemap = useUiStore((s) => s.basemap);
  const setBasemap = useUiStore((s) => s.setBasemap);
  /** Set once the map has drawn (exposed for end-to-end tests). */
  const [idle, setIdle] = useState(false);
  const color = colorFor(land.locationType);
  const bounds = useMemo(() => outlineBounds(land.outline), [land.outline]);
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
    <Box className={classes.root} data-map-idle={idle ? 'true' : 'false'}>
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
        onError={(event) => {
          if (basemap === 'streets' && !mapRef.current?.isStyleLoaded()) {
            console.error('Base map failed to load; using USGS Topo instead', event.error);
            setBasemap(FALLBACK_BASEMAP);
          }
        }}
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
        <SegmentedControl
          size="xs"
          value={basemap}
          onChange={(value) => {
            setBasemap(value);
          }}
          data={(Object.keys(BASEMAP_LABELS) as Basemap[]).map((key) => ({ value: key, label: BASEMAP_LABELS[key] }))}
          aria-label="Base map"
        />
      </Box>
    </Box>
  );
}
