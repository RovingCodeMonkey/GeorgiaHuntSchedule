import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Badge,
  Box,
  Button,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  useComputedColorScheme,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconCurrentLocation, IconMapPin } from '@tabler/icons-react';
import { setWorkerUrl } from 'maplibre-gl';
// The worker is a standalone file; Vite copies it and gives its URL (MapLibre can't find it once bundled).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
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
import type { GeoJSONSource } from 'maplibre-gl';
import type { HuntLocationFeature, HuntLocations } from '../../api/client';
import { countLabel, milesLabel } from '../../search/format';
import type { LatLon } from '../../search/schema';
import { BASEMAP_LABELS, FALLBACK_BASEMAP, GEORGIA_VIEW, mapStyleFor } from '../../map/basemaps';
import {
  boundsOf,
  CLUSTER_LAYER,
  colorFor,
  LOCATION_TYPE_COLORS,
  locationLayers,
  LOCATIONS_SOURCE,
  POINT_LAYER,
  radiusRing,
  toFeatureCollection,
} from '../../map/layers';
import { useUiStore, type Basemap } from '../../state/ui';
import { ButtonLink } from '../ButtonLink';
import classes from './HuntMap.module.css';

setWorkerUrl(workerUrl);

export interface HuntMapProps {
  readonly locations: HuntLocations | undefined;
  readonly loading: boolean;
  /** Where distances are measured from (user or shared location). */
  readonly searchPoint: LatLon | null;
  /** Radius ring to draw around the search point (undefined = any distance). */
  readonly radiusMiles: number | undefined;
  /** "Show these hunts" in a point's popup: every hunt linked to that public land. */
  readonly onShowHunts: (publicLandId: number) => void;
  /** The search's hunt year (undefined = the latest), kept when the popup opens an area page. */
  readonly season: number | undefined;
}

const LAYERS = locationLayers();

export default function HuntMap({
  locations,
  loading,
  searchPoint,
  radiusMiles,
  onShowHunts,
  season,
}: HuntMapProps): JSX.Element {
  const mapRef = useRef<MapRef>(null);
  const isWide = useMediaQuery('(min-width: 62em)');
  // Dark streets and a dimmed topo map in dark mode.
  const scheme = useComputedColorScheme('light');
  const basemap = useUiStore((s) => s.basemap);
  const setBasemap = useUiStore((s) => s.setBasemap);
  const picking = useUiStore((s) => s.pickingLocation);
  const setPicking = useUiStore((s) => s.setPickingLocation);
  const setUserLocation = useUiStore((s) => s.setUserLocation);
  const [selected, setSelected] = useState<HuntLocationFeature | null>(null);
  /** Markers/clusters actually drawn once the map is idle (exposed for end-to-end tests). */
  const [renderedPoints, setRenderedPoints] = useState(0);

  const features = useMemo(() => locations?.features ?? [], [locations]);
  const byId = useMemo(() => new Map(features.map((f) => [f.id, f])), [features]);
  const geojson = useMemo(() => toFeatureCollection(features), [features]);
  const ring = useMemo(
    () => (searchPoint && radiusMiles !== undefined ? radiusRing(searchPoint, radiusMiles) : null),
    [searchPoint, radiusMiles],
  );

  // Fit the view to the results (and the search point) whenever they change, and once the map has loaded:
  // results already cached arrive before the lazy map exists, so the effect alone would miss them.
  const fitToResults = useCallback(
    (duration: number): void => {
      const bounds = boundsOf(features, searchPoint);
      if (!bounds || !mapRef.current) return;
      mapRef.current.fitBounds(bounds, { padding: 56, maxZoom: 11, duration });
    },
    [features, searchPoint],
  );
  useEffect(() => {
    fitToResults(600);
  }, [fitToResults]);

  const countRendered = (): void => {
    const map = mapRef.current;
    if (!map?.getLayer(CLUSTER_LAYER) || !map.getLayer(POINT_LAYER)) return;
    setRenderedPoints(map.queryRenderedFeatures({ layers: [CLUSTER_LAYER, POINT_LAYER] }).length);
  };

  const handleClick = (event: MapLayerMouseEvent): void => {
    if (picking) {
      setUserLocation({ lat: event.lngLat.lat, lon: event.lngLat.lng, source: 'map' });
      return;
    }
    const feature = event.features?.[0];
    if (!feature) {
      setSelected(null);
      return;
    }
    if (feature.layer.id === CLUSTER_LAYER) {
      const clusterId = Number(feature.properties.cluster_id);
      const source = mapRef.current?.getSource<GeoJSONSource>(LOCATIONS_SOURCE);
      const [lon, lat] = feature.geometry.type === 'Point' ? feature.geometry.coordinates : [];
      if (!source || lon === undefined || lat === undefined) return;
      void source.getClusterExpansionZoom(clusterId).then((zoom) => {
        mapRef.current?.easeTo({ center: [lon, lat], zoom, duration: 500 });
      });
      return;
    }
    // Properties from the map are flattened; look the point up in the API data instead.
    setSelected(byId.get(Number(feature.properties.public_land_id)) ?? null);
  };

  const typesShown = useMemo(
    () => [...new Set(features.map((f) => f.properties.location_type ?? 'Other'))].sort(),
    [features],
  );

  return (
    <Box className={classes.root} data-rendered-points={renderedPoints}>
      <MapGL
        ref={mapRef}
        initialViewState={GEORGIA_VIEW}
        mapStyle={mapStyleFor(basemap, scheme)}
        style={{ width: '100%', height: '100%' }}
        interactiveLayerIds={[CLUSTER_LAYER, POINT_LAYER]}
        onClick={handleClick}
        cursor={picking ? 'crosshair' : undefined}
        attributionControl={{ compact: !isWide }}
        onIdle={countRendered}
        onLoad={() => {
          fitToResults(0);
        }}
        onSourceData={(event) => {
          // New results finished loading into the clustering worker: count again once drawn.
          if (event.sourceId === LOCATIONS_SOURCE && event.isSourceLoaded) {
            mapRef.current?.getMap().once('idle', countRendered);
          }
        }}
        onError={(event) => {
          // The vector style service is unreachable: switch to the USGS raster map.
          if (basemap === 'streets' && !mapRef.current?.isStyleLoaded()) {
            console.error('Base map failed to load; using USGS Topo instead', event.error);
            setBasemap(FALLBACK_BASEMAP);
          }
        }}
      >
        <NavigationControl position="top-right" showCompass={false} />
        <ScaleControl position="bottom-left" unit="imperial" />

        {ring && (
          <Source id="search-radius" type="geojson" data={ring}>
            <Layer id="search-radius-fill" type="fill" paint={{ 'fill-color': '#1c7ed6', 'fill-opacity': 0.06 }} />
            <Layer
              id="search-radius-line"
              type="line"
              paint={{ 'line-color': '#1c7ed6', 'line-width': 1.5, 'line-dasharray': [2, 2] }}
            />
          </Source>
        )}

        <Source id={LOCATIONS_SOURCE} type="geojson" data={geojson} cluster clusterMaxZoom={9} clusterRadius={44}>
          {LAYERS.map((layer) => (
            <Layer key={layer.id} {...layer} />
          ))}
        </Source>

        {searchPoint && (
          <Marker longitude={searchPoint.lon} latitude={searchPoint.lat} anchor="center">
            <div className={classes.me} title="Search location" />
          </Marker>
        )}

        {selected && (
          <Popup
            longitude={selected.geometry.coordinates[0]}
            latitude={selected.geometry.coordinates[1]}
            anchor="bottom"
            offset={12}
            onClose={() => {
              setSelected(null);
            }}
            closeOnClick={false}
            maxWidth="280px"
          >
            <Stack gap={4}>
              <Text fw={600} size="sm" lh={1.3}>
                {selected.properties.name}
              </Text>
              <Group gap={6}>
                <Badge size="xs" color={colorFor(selected.properties.location_type)} variant="filled">
                  {selected.properties.location_type ?? 'Other'}
                </Badge>
                <Text size="xs" c="dimmed">
                  {countLabel(selected.properties.hunt_count, 'hunt')}
                  {selected.properties.distance_miles !== null &&
                    ` · ${milesLabel(selected.properties.distance_miles) ?? ''}`}
                </Text>
              </Group>
              <Text size="xs">{selected.properties.animals.join(', ')}</Text>
              <Button
                size="compact-xs"
                variant="light"
                mt={4}
                onClick={() => {
                  onShowHunts(selected.properties.public_land_id);
                  setSelected(null);
                }}
              >
                Show these hunts
              </Button>
              <ButtonLink
                size="compact-xs"
                variant="default"
                to="/area/$publicLandId"
                params={{ publicLandId: String(selected.properties.public_land_id) }}
                search={{ season }}
              >
                Area page
              </ButtonLink>
            </Stack>
          </Popup>
        )}
      </MapGL>

      {/* Overlays */}
      <Group className={classes.topLeft} gap={8} align="flex-start">
        <SegmentedControl
          size="xs"
          value={basemap}
          onChange={(value) => {
            setBasemap(value);
          }}
          data={(Object.keys(BASEMAP_LABELS) as Basemap[]).map((key) => ({ value: key, label: BASEMAP_LABELS[key] }))}
          aria-label="Base map"
        />
        {loading && <Loader size="sm" aria-label="Loading map results" />}
      </Group>

      {picking ? (
        <Paper className={classes.banner} shadow="md" p="xs" withBorder>
          <Group gap="xs" wrap="nowrap">
            <IconCurrentLocation size={18} />
            <Text size="sm">Tap the map to set your location</Text>
            <Button
              size="compact-xs"
              variant="subtle"
              onClick={() => {
                setPicking(false);
              }}
            >
              Cancel
            </Button>
          </Group>
        </Paper>
      ) : (
        locations &&
        locations.unmapped > 0 && (
          <Paper className={classes.banner} shadow="sm" p={6} px="xs" withBorder>
            <Text size="xs" c="dimmed">
              {/* Since the Public land / Statewide split these are public-land hunts whose area has
                  no map position yet, not statewide ones: they are in the list, just not drawn. */}
              {countLabel(locations.unmapped, 'hunt')} without a map position {locations.unmapped === 1 ? 'is' : 'are'}{' '}
              in the list only
            </Text>
          </Paper>
        )
      )}

      {typesShown.length > 0 && (
        <Paper className={classes.legend} shadow="sm" p={6} withBorder aria-label="Map legend">
          <Stack gap={2}>
            {typesShown.map((type) => (
              <Group key={type} gap={6} wrap="nowrap">
                <IconMapPin size={14} color={LOCATION_TYPE_COLORS[type] ?? colorFor(null)} />
                <Text size="xs">{type}</Text>
              </Group>
            ))}
          </Stack>
        </Paper>
      )}
    </Box>
  );
}
