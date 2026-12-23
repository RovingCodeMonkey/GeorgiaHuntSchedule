import '../../map/setup';
import { Alert, Badge, Box, Button, Group, Loader, Paper, Stack, Text, useComputedColorScheme } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconArrowsMaximize, IconCurrentLocation, IconMapPin, IconSparkles, IconTarget } from '@tabler/icons-react';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode,
  type Ref,
} from 'react';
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
import { areaPageLink } from '../../app/addresses';
import type { HuntLocationFeature, HuntLocations } from '../../api/client';
import { useLandOutlines } from '../../api/queries';
import { GEO_MESSAGES, type GeoStatus } from '../../hooks/useGeolocation';
import { countLabel, milesLabel } from '../../search/format';
import type { LatLon } from '../../search/schema';
import { GEORGIA_VIEW, mapStyleFor } from '../../map/basemaps';
import {
  BARE_POINT_HIT_LAYER,
  BARE_POINT_LAYER,
  boundsOf,
  CLUSTER_LAYER,
  CLUSTER_MAX_ZOOM,
  colorFor,
  focusTarget,
  LOCATION_TYPE_COLORS,
  locationLayers,
  LOCATIONS_SOURCE,
  OUTLINE_FILL_LAYER,
  OUTLINE_ZOOM,
  outlineLayers,
  OUTLINES_SOURCE,
  POINT_HIT_LAYER,
  POINT_LAYER,
  radiusRing,
  toFeatureCollection,
} from '../../map/layers';
import { typeBadgeProps } from '../../map/typeBadge';
import {
  emphasisOf,
  LABEL_LAYER_IDS,
  labelFeatures,
  labelLayers,
  LABELS_SOURCE,
  visibleLabels,
} from '../../map/labels';
import { useBasemapFallback } from '../../map/useBasemapFallback';
import { useUiStore } from '../../state/ui';
import { ButtonLink } from '../ButtonLink';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { RutLine } from '../rut/RutTags';
import { landChangeSentence } from '../../lands/changes';
import { searchRutWindow } from '../../rut/rut';
import { ARCHERY_ONLY_BADGE } from '../../search/specifics';
import type { DateWindow } from '../../search/when';
import { BasemapSwitch } from './BasemapSwitch';
import classes from './HuntMap.module.css';
import { useCornerInset } from './useCornerInset';

export interface HuntMapProps {
  readonly locations: HuntLocations | undefined;
  readonly loading: boolean;
  readonly error?: Error | null | undefined;
  readonly onRetry?: (() => void) | undefined;
  /** Where distances are measured from (user or shared location). */
  readonly searchPoint: LatLon | null;
  /** Radius ring to draw around the search point (undefined = any distance). */
  readonly radiusMiles: number | undefined;
  /** "Show these hunts" in a point's popup: every hunt linked to that public land. */
  readonly onShowHunts: (publicLandId: number) => void;
  /** The search's hunt year (undefined = the latest), kept when the popup opens an area page. */
  readonly season: number | undefined;
  /** The hunt year in effect and the search's dates, for the popup's rut line. */
  readonly huntYear: number | null;
  readonly dates: DateWindow;
  /** For the Both view's cards: `showLand` brings a land into view. */
  readonly ref?: Ref<HuntMapHandle>;
  /** Request device location from the map overlay. */
  readonly onLocate?: (() => void) | undefined;
  readonly geoStatus?: GeoStatus | undefined;
  /** Optional control (e.g. Back to calendar) stacked neatly below the toolbar row in the top-left overlay. */
  readonly topLeftExtra?: ReactNode | undefined;
}

export interface HuntMapHandle {
  /** Fly to a land in the results (its outline, else its dot) and highlight it; no popup. */
  readonly showLand: (publicLandId: number) => void;
  /**
   * Mark a land in the results where it already is, without moving the map (a card under the mouse):
   * its outline's thick edge and its names, or a light ring round its dot. Null clears it.
   */
  readonly previewLand: (publicLandId: number | null) => void;
}

export default function HuntMap({
  locations,
  loading,
  error,
  onRetry,
  searchPoint,
  radiusMiles,
  onShowHunts,
  season,
  huntYear,
  dates,
  ref,
  onLocate,
  geoStatus,
  topLeftExtra,
}: HuntMapProps): JSX.Element {
  const mapRef = useRef<MapRef>(null);
  const isWide = useMediaQuery('(min-width: 62em)', true, { getInitialValueInEffect: false });
  const { root: cornerRoot, track: trackCorner } = useCornerInset();
  const [legendOverride, setLegendOverride] = useState<boolean | null>(null);
  const legendOpen = legendOverride ?? isWide;
  // Dark streets and a dimmed topo map in dark mode.
  const scheme = useComputedColorScheme('light');
  const { basemap, onError, resetFallback } = useBasemapFallback(mapRef);
  const [dismissedFor, setDismissedFor] = useState<GeoStatus | null>(null);
  const geoMessage =
    geoStatus && geoStatus !== 'locating' && dismissedFor !== geoStatus ? GEO_MESSAGES[geoStatus] : null;
  const picking = useUiStore((s) => s.pickingLocation);
  const setPicking = useUiStore((s) => s.setPickingLocation);
  const setUserLocation = useUiStore((s) => s.setUserLocation);
  /** The land whose popup is open, and where it opens ([lon, lat]: the click on its outline, or its dot). */
  const [selection, setSelection] = useState<{ land: HuntLocationFeature; at: readonly [number, number] } | null>(null);
  const selected = selection?.land ?? null;
  /** Markers/clusters actually drawn once the map is idle (exposed for end-to-end tests). */
  const [renderedPoints, setRenderedPoints] = useState(0);
  /** Lands whose outline is drawn once the map is idle (exposed for end-to-end tests). */
  const [renderedOutlines, setRenderedOutlines] = useState(0);
  /** Lands whose name label shows once the map is idle, by id, and the zoom (exposed for end-to-end tests). */
  const [shownLabels, setShownLabels] = useState('');
  const [idleZoom, setIdleZoom] = useState('');
  /** The map's centre once idle, "lon,lat" (exposed for end-to-end tests, to find a place on screen). */
  const [idleCenter, setIdleCenter] = useState('');
  /** The outlined land under the pointer, and whether anything clickable is. */
  const [hovered, setHovered] = useState<number | null>(null);
  const [overFeature, setOverFeature] = useState(false);
  /** The land a card asked to see ("Show on map"), until the map is clicked elsewhere. */
  const [highlighted, setHighlighted] = useState<number | null>(null);
  /** The land whose card is under the mouse (`previewLand`). */
  const [previewed, setPreviewed] = useState<number | null>(null);
  const outlinesQuery = useLandOutlines();
  const outlines = outlinesQuery.data;
  const mapError = error ?? outlinesQuery.error;
  const retryMap = (): void => {
    if (error && onRetry) onRetry();
    if (outlinesQuery.error) void outlinesQuery.refetch();
  };

  const features = useMemo(() => locations?.features ?? [], [locations]);
  const byId = useMemo(() => new Map(features.map((f) => [f.id, f])), [features]);
  // New results without that land drop the highlight.
  const focusedId = highlighted !== null && byId.has(highlighted) ? highlighted : null;
  const focused = focusedId !== null ? (byId.get(focusedId) ?? null) : null;
  const previewId = previewed !== null && byId.has(previewed) ? previewed : null;
  const previewedLand = previewId !== null && previewId !== focusedId ? (byId.get(previewId) ?? null) : null;
  const geojson = useMemo(() => toFeatureCollection(features), [features]);
  // The results' lands that have an outline: drawn as shapes, and without a dot once zoomed in.
  const resultOutlines = useMemo(() => (outlines?.features ?? []).filter((o) => byId.has(o.id)), [outlines, byId]);
  const outlined = useMemo(() => resultOutlines.map((o) => o.id), [resultOutlines]);
  const pointLayers = useMemo(() => locationLayers(outlined), [outlined]);
  // The map's own hover wins, then a card under the mouse, then the card that asked to be shown.
  const edged = hovered ?? previewId ?? focusedId;
  const shapeLayers = useMemo(() => outlineLayers(outlined, edged), [outlined, edged]);
  const focusedOutlined = focusedId !== null && outlined.includes(focusedId);
  // A previewed land's dot gets a ring while its dot shows: always without an outline, else zoomed out.
  const previewRing =
    previewedLand !== null && (!outlined.includes(previewedLand.id) || Number(idleZoom || '0') < OUTLINE_ZOOM);
  // One name per land in the results: inside its outline, else beside its dot.
  const labels = useMemo(() => labelFeatures(outlines?.features ?? [], features), [outlines, features]);
  const emphasised = useMemo(() => emphasisOf(labels, edged), [labels, edged]);
  const nameLayers = useMemo(() => labelLayers({ emphasised, scheme, basemap }), [emphasised, scheme, basemap]);
  const outlineSource = useMemo(
    () => (outlines ? { type: 'FeatureCollection' as const, features: [...outlines.features] } : null),
    [outlines],
  );
  const ring = useMemo(
    () => (searchPoint && radiusMiles !== undefined ? radiusRing(searchPoint, radiusMiles) : null),
    [searchPoint, radiusMiles],
  );

  // Fit the view to the results (and the search point) whenever they change, and once the map has loaded:
  // results already cached arrive before the lazy map exists, so the effect alone would miss them.
  const fitToResults = useCallback(
    (duration: number): void => {
      const bounds = boundsOf(
        features,
        searchPoint,
        resultOutlines.map((o) => o.geometry),
      );
      if (!bounds || !mapRef.current) return;
      mapRef.current.fitBounds(bounds, { padding: 56, maxZoom: 11, duration });
    },
    [features, searchPoint, resultOutlines],
  );
  useEffect(() => {
    fitToResults(600);
  }, [fitToResults]);

  useImperativeHandle(
    ref,
    () => ({
      showLand: (publicLandId) => {
        const land = byId.get(publicLandId);
        const map = mapRef.current;
        if (!land || !map) return;
        setSelection(null);
        setHighlighted(publicLandId);
        setPreviewed(null);
        const outline = resultOutlines.find((o) => o.id === publicLandId);
        const target = focusTarget(land, outline?.geometry ?? null);
        if ('bounds' in target) {
          map.fitBounds(target.bounds, { padding: 56, maxZoom: 13, duration: 600 });
        } else {
          map.easeTo({ center: target.center, zoom: Math.max(map.getZoom(), target.zoom), duration: 600 });
        }
      },
      previewLand: setPreviewed,
    }),
    [byId, resultOutlines],
  );

  const countRendered = (): void => {
    const map = mapRef.current;
    if (!map?.getLayer(CLUSTER_LAYER) || !map.getLayer(POINT_LAYER) || !map.getLayer(BARE_POINT_LAYER)) return;
    setRenderedPoints(map.queryRenderedFeatures({ layers: [CLUSTER_LAYER, POINT_LAYER, BARE_POINT_LAYER] }).length);
    const shapes = map.getLayer(OUTLINE_FILL_LAYER) ? map.queryRenderedFeatures({ layers: [OUTLINE_FILL_LAYER] }) : [];
    // A land's outline comes back once per tile it crosses: count lands, not pieces.
    setRenderedOutlines(new Set(shapes.map((f) => Number(f.properties.public_land_id))).size);
    // Only labels placed (not crowded out) come back.
    const labelLayerIds = LABEL_LAYER_IDS.filter((id) => map.getLayer(id));
    const names = labelLayerIds.length > 0 ? map.queryRenderedFeatures({ layers: labelLayerIds }) : [];
    setShownLabels(visibleLabels(names, map.getZoom(), emphasised).join(','));
    setIdleZoom(map.getZoom().toFixed(2));
    const center = map.getCenter();
    setIdleCenter(`${center.lng.toFixed(5)},${center.lat.toFixed(5)}`);
  };

  const handleMouseMove = (event: MapLayerMouseEvent): void => {
    const feature = event.features?.[0];
    setOverFeature(feature !== undefined);
    setHovered(feature?.layer.id === OUTLINE_FILL_LAYER ? Number(feature.properties.public_land_id) : null);
  };

  const handleClick = (event: MapLayerMouseEvent): void => {
    if (picking) {
      setUserLocation({ lat: event.lngLat.lat, lon: event.lngLat.lng, source: 'map' });
      return;
    }
    const feature = event.features?.[0];
    setHighlighted(null);
    if (!feature) {
      setSelection(null);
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
    // Properties from the map are flattened; look the land up in the API data instead. A click on an
    // outline opens the popup where it landed (the land's pin may be off screen, in another piece), a
    // click on a dot at the dot.
    const land = byId.get(Number(feature.properties.public_land_id));
    if (!land) {
      setSelection(null);
      return;
    }
    const onOutline = feature.layer.id === OUTLINE_FILL_LAYER;
    const [lon, lat] = land.geometry.coordinates;
    setSelection({ land, at: onOutline ? [event.lngLat.lng, event.lngLat.lat] : [lon, lat] });
  };

  const typesShown = useMemo(
    () => [...new Set(features.map((f) => f.properties.location_type ?? 'Other'))].sort(),
    [features],
  );

  return (
    <Box
      ref={cornerRoot}
      className={classes.root}
      data-rendered-points={renderedPoints}
      data-rendered-outlines={renderedOutlines}
      data-visible-labels={shownLabels}
      data-map-zoom={idleZoom}
      data-map-center={idleCenter}
      data-focused-land={focusedId ?? ''}
      data-previewed-land={previewId ?? ''}
    >
      <MapGL
        ref={mapRef}
        initialViewState={GEORGIA_VIEW}
        mapStyle={mapStyleFor(basemap, scheme)}
        style={{ width: '100%', height: '100%' }}
        interactiveLayerIds={[
          CLUSTER_LAYER,
          POINT_LAYER,
          BARE_POINT_LAYER,
          POINT_HIT_LAYER,
          BARE_POINT_HIT_LAYER,
          OUTLINE_FILL_LAYER,
        ]}
        onClick={handleClick}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => {
          setHovered(null);
          setOverFeature(false);
        }}
        cursor={picking ? 'crosshair' : overFeature ? 'pointer' : undefined}
        attributionControl={{ compact: !isWide }}
        onIdle={countRendered}
        onLoad={(event) => {
          trackCorner(event.target.getContainer());
          fitToResults(0);
        }}
        onSourceData={(event) => {
          // New results finished loading into the clustering worker: count again once drawn.
          const counted = [LOCATIONS_SOURCE, OUTLINES_SOURCE, LABELS_SOURCE];
          if (counted.includes(event.sourceId) && event.isSourceLoaded) {
            mapRef.current?.getMap().once('idle', countRendered);
          }
        }}
        onError={onError}
      >
        <NavigationControl position="top-right" showCompass={false} />
        {/* Above the attribution in its corner, so the two never overlap; the legend sits above both. */}
        <ScaleControl position="bottom-right" unit="imperial" />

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

        {/* Outlines first, so the dots and clusters draw on top of them. */}
        {outlineSource && (
          <Source
            id={OUTLINES_SOURCE}
            type="geojson"
            data={outlineSource}
            attribution={outlines?.sources.length ? `Boundaries: ${outlines.sources.join(', ')}` : undefined}
          >
            {shapeLayers.map((layer) => (
              <Layer key={layer.id} {...layer} />
            ))}
          </Source>
        )}

        <Source
          id={LOCATIONS_SOURCE}
          type="geojson"
          data={geojson}
          cluster
          clusterMaxZoom={CLUSTER_MAX_ZOOM}
          clusterRadius={44}
        >
          {pointLayers.map((layer) => (
            <Layer key={layer.id} {...layer} />
          ))}
        </Source>

        {/* Names after the points in the tree, so the clusters exist to slide them under: they never take
            clicks (a click on a name reaches the shape below) and stay under the dots and clusters. */}
        <Source id={LABELS_SOURCE} type="geojson" data={labels}>
          {nameLayers.map((layer) => (
            <Layer key={layer.id} {...layer} beforeId={CLUSTER_LAYER} />
          ))}
        </Source>

        {/* A land without a drawn outline: a ring around its dot (an outlined one gets a thick edge). */}
        {focused && !focusedOutlined && (
          <Marker
            longitude={focused.geometry.coordinates[0]}
            latitude={focused.geometry.coordinates[1]}
            anchor="center"
          >
            <div className={classes.focus} title={focused.properties.name} />
          </Marker>
        )}

        {/* A card under the mouse: a light ring round its land's dot, the map left where it is. */}
        {previewedLand && previewRing && (
          <Marker
            longitude={previewedLand.geometry.coordinates[0]}
            latitude={previewedLand.geometry.coordinates[1]}
            anchor="center"
          >
            <div className={classes.preview} />
          </Marker>
        )}

        {searchPoint && (
          <Marker longitude={searchPoint.lon} latitude={searchPoint.lat} anchor="center">
            <div className={classes.me} title="Search location" />
          </Marker>
        )}

        {selection && selected && (
          <Popup
            longitude={selection.at[0]}
            latitude={selection.at[1]}
            offset={12}
            onClose={() => {
              setSelection(null);
            }}
            closeOnClick={false}
            maxWidth="280px"
          >
            <Stack gap={4}>
              <Text fw={600} size="sm" lh={1.3}>
                {selected.properties.name}
              </Text>
              <Group gap={6}>
                <Badge size="xs" {...typeBadgeProps(selected.properties.location_type, 'filled')}>
                  {selected.properties.location_type ?? 'Other'}
                </Badge>
                <Text size="xs" c="dimmed">
                  {countLabel(selected.properties.hunt_count, 'hunt')}
                  {selected.properties.distance_miles !== null &&
                    ` · ${milesLabel(selected.properties.distance_miles) ?? ''}`}
                </Text>
              </Group>
              <Text size="xs">{selected.properties.animals.join(', ')}</Text>
              {selected.properties.archery_only && (
                <Group gap={4} wrap="nowrap" align="flex-start">
                  <IconTarget size={14} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
                  <Text size="xs">{ARCHERY_ONLY_BADGE.label}</Text>
                </Group>
              )}
              {selected.properties.land_change && (
                <Group gap={4} wrap="nowrap" align="flex-start">
                  <IconSparkles size={14} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
                  <Text size="xs">
                    <b>{selected.properties.land_change.label}:</b>{' '}
                    {landChangeSentence(selected.properties.land_change)}
                  </Text>
                </Group>
              )}
              {selected.properties.rut && huntYear !== null && (
                <RutLine rut={selected.properties.rut} season={huntYear} window={searchRutWindow(dates)} />
              )}
              <Button
                size="compact-xs"
                variant="light"
                mt={4}
                onClick={() => {
                  onShowHunts(selected.properties.public_land_id);
                  setSelection(null);
                }}
              >
                Show these hunts
              </Button>
              <ButtonLink
                size="compact-xs"
                variant="default"
                {...areaPageLink(selected.properties.public_land_id, selected.properties.name)}
                search={{ season }}
              >
                Area page
              </ButtonLink>
            </Stack>
          </Popup>
        )}
      </MapGL>

      {/* Overlays */}
      <Box className={classes.topLeftStack}>
        <Group className={classes.topLeftRow} gap={6} align="center" wrap="wrap">
          <BasemapSwitch value={basemap} onSelect={resetFallback} />
          <Button
            size="xs"
            variant="default"
            leftSection={<IconArrowsMaximize size={14} />}
            disabled={features.length === 0 && !searchPoint}
            onClick={() => {
              fitToResults(500);
            }}
          >
            Fit results
          </Button>
          {onLocate && (
            <Button
              size="xs"
              variant="default"
              leftSection={<IconCurrentLocation size={14} />}
              loading={geoStatus === 'locating'}
              disabled={geoStatus === 'unsupported'}
              onClick={() => {
                setDismissedFor(null);
                onLocate();
              }}
            >
              Locate me
            </Button>
          )}
          {loading && <Loader size="sm" role="status" aria-label="Loading map results" />}
        </Group>

        {topLeftExtra}

        {onLocate && geoMessage && !picking && (
          <Paper className={classes.banner} shadow="sm" withBorder>
            <Alert
              color="yellow"
              variant="light"
              p="xs"
              withCloseButton
              closeButtonLabel="Dismiss location message"
              onClose={() => {
                if (geoStatus) setDismissedFor(geoStatus);
              }}
            >
              <Text size="xs">{geoMessage}</Text>
            </Alert>
          </Paper>
        )}

        {mapError ? (
          <Box className={classes.banner}>
            <QueryErrorAlert title="Could not load map data" error={mapError} onRetry={retryMap} />
          </Box>
        ) : picking ? (
          <Paper className={classes.banner} shadow="md" p="xs" withBorder>
            <Group gap="xs" wrap="wrap">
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
                {countLabel(locations.unmapped, 'hunt')} without a map position{' '}
                {locations.unmapped === 1 ? 'is' : 'are'} in the list only
              </Text>
            </Paper>
          )
        )}
      </Box>

      {typesShown.length > 0 && (
        <Paper className={classes.legend} shadow="sm" p={6} withBorder aria-label="Map legend">
          <Stack gap={legendOpen ? 4 : 0}>
            <Group justify="space-between" gap={8} wrap="nowrap">
              {legendOpen && (
                <Text size="xs" fw={600}>
                  Legend
                </Text>
              )}
              <Button
                variant="subtle"
                size="compact-xs"
                aria-expanded={legendOpen}
                onClick={() => {
                  setLegendOverride(!legendOpen);
                }}
              >
                {legendOpen ? 'Hide legend' : 'Legend'}
              </Button>
            </Group>
            {legendOpen && (
              <Stack gap={2}>
                {typesShown.map((type) => (
                  <Group key={type} gap={6} wrap="nowrap">
                    <IconMapPin size={14} color={LOCATION_TYPE_COLORS[type] ?? colorFor(null)} />
                    <Text size="xs">{type}</Text>
                  </Group>
                ))}
                {outlined.length > 0 && (
                  <Group gap={6} wrap="nowrap">
                    <span className={classes.boundary} aria-hidden />
                    <Text size="xs">Area boundary</Text>
                  </Group>
                )}
              </Stack>
            )}
          </Stack>
        </Paper>
      )}
    </Box>
  );
}
