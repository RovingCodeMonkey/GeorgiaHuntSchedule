import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Box,
  Button,
  ColorSwatch,
  Group,
  Loader,
  NativeSelect,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  useComputedColorScheme,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { setWorkerUrl } from 'maplibre-gl';
// The worker is a standalone file; Vite copies it and gives its URL (MapLibre can't find it once bundled).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useMemo, useState, type JSX } from 'react';
import MapGL, {
  Layer,
  NavigationControl,
  Popup,
  ScaleControl,
  Source,
  type MapLayerMouseEvent,
} from 'react-map-gl/maplibre';
import type { ZoneMapResponse } from '../../api/client';
import { useHuntNames } from '../../api/queries';
import { BASEMAP_LABELS, FALLBACK_BASEMAP, GEORGIA_VIEW, mapStyleFor } from '../../map/basemaps';
import {
  areaCount,
  areaOf,
  layerFor,
  NO_ZONE_COLOR,
  selectedCounties,
  ZONE_FILL_LAYER,
  zoneLayers,
  ZONES_SOURCE,
  type AreaInfo,
  type MapLayerInfo,
} from '../../map/zones';
import { countLabel } from '../../search/format';
import type { ApiSearchBody } from '../../search/request';
import { useUiStore, type Basemap } from '../../state/ui';
import classes from './HuntMap.module.css';

setWorkerUrl(workerUrl);

export interface ZoneMapProps {
  readonly zoneMap: ZoneMapResponse | undefined;
  readonly loading: boolean;
  /** Hunts matching the search (without its Location and County filters) per location name, lower-cased. */
  readonly counts: ReadonlyMap<string, number>;
  /** That search, for counting one county's hunts of a county-list layer. */
  readonly countsBody: ApiSearchBody | null;
  /** The search's Location and County filters (outlined on the map). */
  readonly locationNames: readonly string[] | undefined;
  readonly counties: readonly string[] | undefined;
  /**
   * "Show these hunts" in a popup: the area's hunt location name ("Zone Cyan"), and for a
   * county-list layer the county whose hunts to show (null for a zone: its hunts cover every county).
   */
  readonly onShowHunts: (locationName: string, county: string | null) => void;
}

interface Picked {
  readonly lon: number;
  readonly lat: number;
  readonly county: string;
}

/**
 * The county map of the statewide side. "Map shows" picks a layer: deer zones (booklet colours),
 * bear zones, or a county-list hunt name (Extended Archery, Dog-Deer Permit). Areas with no hunt
 * matching the search are faded; hovering outlines an area (a county on county-list layers) and
 * clicking a county offers its hunts.
 */
export default function ZoneMap(props: ZoneMapProps): JSX.Element {
  const { zoneMap, loading, counts, countsBody, locationNames, counties, onShowHunts } = props;
  const isWide = useMediaQuery('(min-width: 62em)');
  const scheme = useComputedColorScheme('light');
  const basemap = useUiStore((s) => s.basemap);
  const setBasemap = useUiStore((s) => s.setBasemap);
  const [hovered, setHovered] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  // True once the map has drawn everything it has (tests and screenshots wait on it).
  const [idle, setIdle] = useState(false);

  const layers = useMemo(() => zoneMap?.layers ?? [], [zoneMap]);
  // The layer picked in "Map shows", else the one the Location filter points at, else deer zones.
  const layer = layers.find((l) => l.id === chosen) ?? layerFor(layers, locationNames) ?? layers[0];
  const byCounty = layer?.kind === 'counties';

  const highlighted = useMemo(() => {
    const selected = selectedCounties(layer, locationNames, counties);
    if (!hovered) return selected;
    const area = areaOf(layer, hovered);
    // Zones outline as a whole; county-list hunts differ by county, so only the county outlines.
    return [...selected, ...(area && !byCounty ? area.counties : [hovered])];
  }, [layer, locationNames, counties, hovered, byCounty]);
  const mapLayers = useMemo(() => zoneLayers(layer, counts, highlighted), [layer, counts, highlighted]);

  const countyAt = (event: MapLayerMouseEvent): string | null => {
    const name: unknown = event.features?.[0]?.properties.name;
    return typeof name === 'string' ? name : null;
  };

  return (
    <Box
      className={classes.root}
      data-zone-counties={zoneMap?.counties.features.length ?? 0}
      data-map-idle={idle && zoneMap ? 'true' : 'false'}
    >
      <MapGL
        initialViewState={GEORGIA_VIEW}
        mapStyle={mapStyleFor(basemap, scheme)}
        style={{ width: '100%', height: '100%' }}
        interactiveLayerIds={[ZONE_FILL_LAYER]}
        attributionControl={{ compact: !isWide }}
        cursor={hovered ? 'pointer' : undefined}
        onIdle={(event) => {
          setIdle(event.target.getLayer(ZONE_FILL_LAYER) !== undefined);
        }}
        onMouseMove={(event) => {
          setHovered(countyAt(event));
        }}
        onMouseLeave={() => {
          setHovered(null);
        }}
        onClick={(event) => {
          const county = countyAt(event);
          setPicked(county ? { lon: event.lngLat.lng, lat: event.lngLat.lat, county } : null);
        }}
        onError={(event) => {
          if (basemap === 'streets') {
            console.error('Base map failed to load; using USGS Topo instead', event.error);
            setBasemap(FALLBACK_BASEMAP);
          }
        }}
      >
        <NavigationControl position="top-right" showCompass={false} />
        <ScaleControl position="bottom-left" unit="imperial" />

        {zoneMap && (
          <Source
            id={ZONES_SOURCE}
            type="geojson"
            data={zoneMap.counties}
            attribution="Counties: U.S. Census Bureau · Zones: Georgia DNR"
          >
            {mapLayers.map((mapLayer) => (
              <Layer key={mapLayer.id} {...mapLayer} />
            ))}
          </Source>
        )}

        {picked && layer && (
          <Popup
            longitude={picked.lon}
            latitude={picked.lat}
            anchor="bottom"
            offset={8}
            onClose={() => {
              setPicked(null);
            }}
            closeOnClick={false}
            maxWidth="260px"
          >
            <CountyPopup
              layer={layer}
              county={picked.county}
              area={areaOf(layer, picked.county)}
              counts={counts}
              countsBody={countsBody}
              onShowHunts={(locationName, county) => {
                onShowHunts(locationName, county);
                setPicked(null);
              }}
            />
          </Popup>
        )}
      </MapGL>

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

      {zoneMap && layers.length === 0 && (
        <Paper className={classes.banner} shadow="sm" p={6} px="xs" withBorder>
          <Text size="xs" c="dimmed">
            No zone map for this hunt year
          </Text>
        </Paper>
      )}

      {layer && (
        <Paper className={classes.legend} shadow="sm" p={6} withBorder aria-label={layer.label}>
          <Stack gap={4}>
            <NativeSelect
              size="xs"
              aria-label="Map shows"
              value={layer.id}
              onChange={(event) => {
                setChosen(event.currentTarget.value);
                setPicked(null);
              }}
              data={layers.map((l) => ({ value: l.id, label: l.label }))}
            />
            {layer.areas.map((area) => (
              <Group key={area.name} gap={6} wrap="nowrap">
                <ColorSwatch color={area.color} size={12} />
                <Text size="xs">
                  {area.name} · {countLabel(areaCount(counts, area), 'hunt')}
                </Text>
              </Group>
            ))}
          </Stack>
        </Paper>
      )}
    </Box>
  );
}

interface CountyPopupProps {
  readonly layer: MapLayerInfo;
  readonly county: string;
  readonly area: AreaInfo | null;
  readonly counts: ReadonlyMap<string, number>;
  readonly countsBody: ApiSearchBody | null;
  readonly onShowHunts: (locationName: string, county: string | null) => void;
}

/** A clicked county: its area in the layer shown, how many hunts match there, and a way to list them. */
function CountyPopup({ layer, county, area, counts, countsBody, onShowHunts }: CountyPopupProps): JSX.Element {
  const byCounty = layer.kind === 'counties';
  // County-list hunts differ by county: count this county's own.
  const countyBody = useMemo(
    () => (countsBody && area && byCounty ? { ...countsBody, county: [county] } : null),
    [countsBody, area, byCounty, county],
  );
  const countyNames = useHuntNames(countyBody, countyBody !== null);
  const count = !area
    ? null
    : byCounty
      ? countyNames.data && !countyNames.isPlaceholderData
        ? areaCount(new Map(countyNames.data.names.map((n) => [n.location_name.toLowerCase(), n.hunt_count])), area)
        : undefined
      : areaCount(counts, area);

  return (
    <Stack gap={4}>
      <Group gap={6} wrap="nowrap">
        <ColorSwatch color={area?.color ?? NO_ZONE_COLOR} size={14} />
        <Text fw={600} size="sm">
          {area ? area.locationName : `Not in the ${layer.label.toLowerCase()}`}
        </Text>
      </Group>
      <Text size="xs" c="dimmed">
        {county} County
        {count !== null && ` · ${count === undefined ? 'counting…' : countLabel(count, 'hunt')}`}
      </Text>
      {area && count !== null && count !== undefined && count > 0 && (
        <Button
          size="compact-xs"
          variant="light"
          mt={4}
          onClick={() => {
            onShowHunts(area.locationName, byCounty ? county : null);
          }}
        >
          Show these hunts
        </Button>
      )}
    </Stack>
  );
}
