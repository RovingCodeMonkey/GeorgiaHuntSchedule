import 'maplibre-gl/dist/maplibre-gl.css';
import { Box, useComputedColorScheme } from '@mantine/core';
import type { FeatureCollection } from 'geojson';
import { setWorkerUrl } from 'maplibre-gl';
// The worker is a standalone file; Vite copies it and gives its URL (MapLibre can't find it once bundled).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useMemo, useRef, type JSX } from 'react';
import MapGL, { Layer, NavigationControl, Source, type MapRef } from 'react-map-gl/maplibre';
import type { LandShapes } from '../../../admin/api';
import { GEORGIA_VIEW, mapStyleFor } from '../../../map/basemaps';
import { useUiStore } from '../../../state/ui';

setWorkerUrl(workerUrl);

const SHAPE_COLOR = '#2f9e44';

/** [minLon, minLat, maxLon, maxLat] of every position in the shapes, or null when there are none. */
function boundsOf(shapes: LandShapes): [number, number, number, number] | null {
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  const visit = (value: unknown): void => {
    if (!Array.isArray(value)) return;
    if (typeof value[0] === 'number' && typeof value[1] === 'number') {
      box[0] = Math.min(box[0], value[0]);
      box[1] = Math.min(box[1], value[1]);
      box[2] = Math.max(box[2], value[0]);
      box[3] = Math.max(box[3], value[1]);
      return;
    }
    for (const item of value) visit(item);
  };
  for (const f of shapes.features) visit(f.geometry.coordinates);
  return Number.isFinite(box[0]) ? box : null;
}

/** A land's stored point and shapes on a small map, zoomed to fit them. */
export default function LandShapesMap({ shapes }: { readonly shapes: LandShapes }): JSX.Element {
  const scheme = useComputedColorScheme('light');
  const basemap = useUiStore((s) => s.basemap);
  const mapRef = useRef<MapRef>(null);
  const bounds = useMemo(() => boundsOf(shapes), [shapes]);

  useEffect(() => {
    if (bounds && mapRef.current) mapRef.current.fitBounds(bounds, { padding: 40, maxZoom: 13, duration: 0 });
  }, [bounds]);

  return (
    <Box h={320} style={{ borderRadius: 'var(--mantine-radius-md)', overflow: 'hidden' }}>
      <MapGL
        ref={mapRef}
        initialViewState={bounds ? { bounds, fitBoundsOptions: { padding: 40, maxZoom: 13 } } : GEORGIA_VIEW}
        mapStyle={mapStyleFor(basemap, scheme)}
        style={{ width: '100%', height: '100%' }}
      >
        <NavigationControl position="top-right" showCompass={false} />
        <Source id="land-shapes" type="geojson" data={shapes as unknown as FeatureCollection}>
          <Layer
            id="land-fill"
            type="fill"
            filter={['==', ['geometry-type'], 'Polygon']}
            paint={{ 'fill-color': SHAPE_COLOR, 'fill-opacity': 0.25 }}
          />
          <Layer
            id="land-outline"
            type="line"
            filter={['==', ['geometry-type'], 'Polygon']}
            paint={{ 'line-color': SHAPE_COLOR, 'line-width': 2 }}
          />
          <Layer
            id="land-points"
            type="circle"
            filter={['==', ['geometry-type'], 'Point']}
            paint={{
              'circle-color': SHAPE_COLOR,
              'circle-radius': 7,
              'circle-stroke-color': '#fff',
              'circle-stroke-width': 2,
            }}
          />
        </Source>
      </MapGL>
    </Box>
  );
}
