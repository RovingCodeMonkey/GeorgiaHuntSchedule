import '../../../map/setup';
import { Box, useComputedColorScheme } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import MapGL, { Layer, NavigationControl, ScaleControl, Source, type MapRef } from 'react-map-gl/maplibre';
import type { FilterSpecification } from 'maplibre-gl';
import type { LandShapes } from '../../../admin/api';
import { BasemapSwitch } from '../../../components/map/BasemapSwitch';
import { GEORGIA_VIEW, mapStyleFor } from '../../../map/basemaps';
import { geometryBounds } from '../../../map/layers';
import { useBasemapFallback } from '../../../map/useBasemapFallback';

const SHAPE_COLOR = '#2f9e44';
// Multi* shapes too: published outlines are MultiPolygons.
const POLYGONS: FilterSpecification = ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]];
const POINTS: FilterSpecification = ['in', ['geometry-type'], ['literal', ['Point', 'MultiPoint']]];

/** A land's stored point and shapes on a small map, zoomed to fit them, with the shared base-map switch. */
export default function LandShapesMap({ shapes }: { readonly shapes: LandShapes }): JSX.Element {
  const isWide = useMediaQuery('(min-width: 62em)', true, { getInitialValueInEffect: false });
  const scheme = useComputedColorScheme('light');
  const mapRef = useRef<MapRef>(null);
  const { basemap, onError, resetFallback } = useBasemapFallback(mapRef);
  /** Set once the map has drawn (exposed for end-to-end tests). */
  const [idle, setIdle] = useState(false);
  const bounds = useMemo(() => geometryBounds(shapes.features.map((f) => f.geometry)), [shapes]);

  useEffect(() => {
    if (bounds && mapRef.current) mapRef.current.fitBounds(bounds, { padding: 40, maxZoom: 13, duration: 0 });
  }, [bounds]);

  return (
    <Box
      h={320}
      pos="relative"
      style={{ borderRadius: 'var(--mantine-radius-md)', overflow: 'hidden' }}
      data-map-idle={idle ? 'true' : 'false'}
    >
      <MapGL
        ref={mapRef}
        initialViewState={bounds ? { bounds, fitBoundsOptions: { padding: 40, maxZoom: 13 } } : GEORGIA_VIEW}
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
        <Source id="land-shapes" type="geojson" data={shapes}>
          <Layer
            id="land-fill"
            type="fill"
            filter={POLYGONS}
            paint={{ 'fill-color': SHAPE_COLOR, 'fill-opacity': 0.25 }}
          />
          <Layer
            id="land-outline"
            type="line"
            filter={POLYGONS}
            paint={{ 'line-color': SHAPE_COLOR, 'line-width': 2 }}
          />
          <Layer
            id="land-points"
            type="circle"
            filter={POINTS}
            paint={{
              'circle-color': SHAPE_COLOR,
              'circle-radius': 7,
              'circle-stroke-color': '#fff',
              'circle-stroke-width': 2,
            }}
          />
        </Source>
      </MapGL>
      <Box pos="absolute" top={10} left={10} right={56} style={{ zIndex: 2 }}>
        <BasemapSwitch value={basemap} onSelect={resetFallback} />
      </Box>
    </Box>
  );
}
