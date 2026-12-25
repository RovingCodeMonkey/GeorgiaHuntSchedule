import '../../map/setup';
import {
  Anchor,
  Box,
  Button,
  ColorSwatch,
  Group,
  Loader,
  NativeSelect,
  Paper,
  Stack,
  Text,
  useComputedColorScheme,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import MapGL, {
  Layer,
  NavigationControl,
  Popup,
  ScaleControl,
  Source,
  type MapLayerMouseEvent,
  type MapRef,
} from 'react-map-gl/maplibre';
import type { CountyHarvestResponse, ZoneMapResponse } from '../../api/client';
import { useCountyHarvest, useCountyNotices, useHuntNames, useRut } from '../../api/queries';
import {
  harvestChoiceAnimal,
  harvestLegend,
  harvestMapLayers,
  HARVEST_MAP_ANIMALS,
  HARVEST_MAP_CHOICES,
  HARVEST_MAP_LABELS,
  unitCaption,
} from '../../map/harvest';
import { HarvestCountyPopup } from './HarvestCountyPopup';
import { GEORGIA_VIEW, mapStyleFor } from '../../map/basemaps';
import { useBasemapFallback } from '../../map/useBasemapFallback';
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
import {
  hatchImage,
  RUT_HATCH_IMAGE,
  RUT_MAP_CHOICE,
  rutMapLayers,
  rutZoneLegend,
  weeksLabel,
  type RutCountyInfo,
} from '../../map/rut';
import { cwdCounties, cwdLayer, showsCwdOn } from '../../map/notices';
import { CWD_RULES_URL } from '../../notices/notices';
import { countLabel } from '../../search/format';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { forgetCountyMapChoice, nextCountyMapChoice } from '../../state/countyMap';
import { RutCountyPopup } from './RutCountyPopup';
import classes2 from './ZoneMap.module.css';
import type { ApiSearchBody } from '../../search/request';
import { BasemapSwitch } from './BasemapSwitch';
import classes from './HuntMap.module.css';
import { useCornerInset } from './useCornerInset';

export interface ZoneMapProps {
  readonly zoneMap: ZoneMapResponse | undefined;
  readonly loading: boolean;
  readonly error?: Error | null | undefined;
  readonly onRetry?: (() => void) | undefined;
  /** Hunts matching the search (without its Location and County filters) per location name, lower-cased. */
  readonly counts: ReadonlyMap<string, number>;
  /** That search, for counting one county's hunts of a county-list layer. */
  readonly countsBody: ApiSearchBody | null;
  /** The search's Location and County filters (outlined on the map). */
  readonly locationNames: readonly string[] | undefined;
  readonly counties: readonly string[] | undefined;
  /** The hunt year in effect: the rut layer's popup gives that year's stage dates. */
  readonly season: number | null;
  /**
   * "Show these hunts" in a popup: the area's hunt location name ("Zone Cyan"), and for a
   * county-list layer the county whose hunts to show (null for a zone: its hunts cover every county).
   */
  readonly onShowHunts: (locationName: string, county: string | null) => void;
  /** Optional control (e.g. Back to calendar) stacked below the basemap switch in the top-left overlay. */
  readonly topLeftExtra?: ReactNode | undefined;
}

interface Picked {
  readonly lon: number;
  readonly lat: number;
  readonly county: string;
}

/**
 * The county map of the statewide side. "Map shows" picks a layer: deer zones (booklet colours),
 * bear zones, a county-list hunt name (Extended Archery, Dog-Deer Permit), or "Peak rut week"
 * (counties by rut zone, low-sample ones hatched; its popup gives the county's stage dates). Areas
 * with no hunt matching the search are faded; hovering outlines an area (a county on county-list
 * layers and the rut) and clicking a county offers its hunts.
 */
export default function ZoneMap(props: ZoneMapProps): JSX.Element {
  const {
    zoneMap,
    loading,
    error,
    onRetry,
    counts,
    countsBody,
    locationNames,
    counties,
    season,
    onShowHunts,
    topLeftExtra,
  } = props;
  const isWide = useMediaQuery('(min-width: 62em)', true, { getInitialValueInEffect: false });
  const { root: cornerRoot, track: trackCorner } = useCornerInset();
  const [legendOverride, setLegendOverride] = useState<boolean | null>(null);
  const legendOpen = legendOverride ?? isWide;
  const scheme = useComputedColorScheme('light');
  const mapRef = useRef<MapRef>(null);
  const { basemap, onError, resetFallback } = useBasemapFallback(mapRef);
  const [hovered, setHovered] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [chosen, setChosen] = useState<string | null>(nextCountyMapChoice);
  useEffect(forgetCountyMapChoice, []);
  // True once the map has drawn everything it has (tests and screenshots wait on it).
  const [idle, setIdle] = useState(false);

  const layers = useMemo(() => zoneMap?.layers ?? [], [zoneMap]);
  // The rut map (about 6 KB, kept for the session) is a "Map shows" choice of its own.
  const rut = useRut();
  const rutCounties = useMemo(() => (rut.data?.source ? rut.data.counties : null), [rut.data]);
  const showsRut = chosen === RUT_MAP_CHOICE && rutCounties !== null;
  const rutByName = useMemo(() => new Map((rutCounties ?? []).map((c) => [c.county, c])), [rutCounties]);
  // DNR harvest by county (bear, turkey), fetched only while its layer shows.
  const harvestAnimal = harvestChoiceAnimal(chosen);
  const harvest = useCountyHarvest(harvestAnimal);
  const harvestData = harvestAnimal && harvest.data?.animal === harvestAnimal ? harvest.data : null;
  const showsHarvest = harvestData !== null;
  const harvestByName = useMemo(() => new Map((harvestData?.counties ?? []).map((c) => [c.county, c])), [harvestData]);
  // The layer picked in "Map shows", else the one the Location filter points at, else deer zones.
  const layer = layers.find((l) => l.id === chosen) ?? layerFor(layers, locationNames) ?? layers[0];
  const byCounty = showsRut || showsHarvest || layer?.kind === 'counties';
  const choices = [
    ...layers.map((l) => ({ value: l.id, label: l.label })),
    ...(rutCounties ? [{ value: RUT_MAP_CHOICE, label: 'Peak rut week' }] : []),
    ...HARVEST_MAP_ANIMALS.map((a) => ({ value: HARVEST_MAP_CHOICES[a], label: HARVEST_MAP_LABELS[a] })),
  ];

  const highlighted = useMemo(() => {
    if (showsRut || showsHarvest) return hovered ? [hovered] : [];
    const selected = selectedCounties(layer, locationNames, counties);
    if (!hovered) return selected;
    const area = areaOf(layer, hovered);
    // Zones outline as a whole; county-list hunts differ by county, so only the county outlines.
    return [...selected, ...(area && !byCounty ? area.counties : [hovered])];
  }, [layer, locationNames, counties, hovered, byCounty, showsRut, showsHarvest]);
  // The CWD Management Area: a dashed outline on the deer layers (the rut too), never on bear zones
  // or the harvest layers.
  const notices = useCountyNotices();
  const cwd = useMemo(() => cwdCounties(notices.data), [notices.data]);
  const showsCwd = cwd.length > 0 && !showsHarvest && (showsRut || showsCwdOn(layer?.id));
  const mapLayers = useMemo(
    () => [
      ...(showsRut
        ? rutMapLayers(rutCounties, highlighted)
        : harvestData
          ? harvestMapLayers(harvestData.counties, highlighted)
          : zoneLayers(layer, counts, highlighted)),
      ...(showsCwd ? [cwdLayer(cwd)] : []),
    ],
    [showsRut, rutCounties, harvestData, layer, counts, highlighted, showsCwd, cwd],
  );
  const legendValue = showsRut
    ? RUT_MAP_CHOICE
    : harvestAnimal
      ? HARVEST_MAP_CHOICES[harvestAnimal]
      : (layer?.id ?? '');
  const legendLabel = showsRut ? 'Peak rut week' : harvestAnimal ? HARVEST_MAP_LABELS[harvestAnimal] : layer?.label;

  const countyAt = (event: MapLayerMouseEvent): string | null => {
    const name: unknown = event.features?.[0]?.properties.name;
    return typeof name === 'string' ? name : null;
  };

  return (
    <Box
      ref={cornerRoot}
      className={classes.root}
      data-zone-counties={zoneMap?.counties.features.length ?? 0}
      data-map-idle={idle && zoneMap ? 'true' : 'false'}
    >
      <MapGL
        ref={mapRef}
        initialViewState={GEORGIA_VIEW}
        mapStyle={mapStyleFor(basemap, scheme)}
        style={{ width: '100%', height: '100%' }}
        interactiveLayerIds={[ZONE_FILL_LAYER]}
        attributionControl={{ compact: !isWide }}
        cursor={hovered ? 'pointer' : undefined}
        onLoad={(event) => {
          // The hatch over low-sample rut counties; added again whenever a new base map drops it.
          const map = event.target;
          trackCorner(map.getContainer());
          map.addImage(RUT_HATCH_IMAGE, hatchImage());
          map.on('styleimagemissing', (missing: { id: string }) => {
            if (missing.id === RUT_HATCH_IMAGE && !map.hasImage(RUT_HATCH_IMAGE)) {
              map.addImage(RUT_HATCH_IMAGE, hatchImage());
            }
          });
        }}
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
        onError={onError}
      >
        <NavigationControl position="top-right" showCompass={false} />
        {/* Above the attribution in its corner, so the two never overlap; the legend sits above both. */}
        <ScaleControl position="bottom-right" unit="imperial" />

        {zoneMap && (
          <Source
            id={ZONES_SOURCE}
            type="geojson"
            data={zoneMap.counties}
            attribution="Counties: U.S. Census Bureau · Zones, rut map and harvest: Georgia DNR"
          >
            {mapLayers.map((mapLayer) => (
              <Layer key={mapLayer.id} {...mapLayer} />
            ))}
          </Source>
        )}

        {picked && showsRut && (
          <Popup
            longitude={picked.lon}
            latitude={picked.lat}
            offset={8}
            onClose={() => {
              setPicked(null);
            }}
            closeOnClick={false}
            maxWidth="260px"
          >
            <RutCountyPopup county={picked.county} rut={rutByName.get(picked.county) ?? null} season={season} />
          </Popup>
        )}

        {picked && harvestData && (
          <Popup
            longitude={picked.lon}
            latitude={picked.lat}
            offset={8}
            onClose={() => {
              setPicked(null);
            }}
            closeOnClick={false}
            maxWidth="280px"
          >
            <HarvestCountyPopup
              county={picked.county}
              figure={harvestByName.get(picked.county) ?? null}
              response={harvestData}
            />
          </Popup>
        )}

        {picked && !showsRut && !harvestAnimal && layer && (
          <Popup
            longitude={picked.lon}
            latitude={picked.lat}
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

      <Box className={classes.topLeftStack}>
        <Group className={classes.topLeftRow} gap={8} align="flex-start" wrap="wrap">
          <BasemapSwitch value={basemap} onSelect={resetFallback} />
          {(loading || harvest.isFetching) && <Loader size="sm" role="status" aria-label="Loading map results" />}
        </Group>

        {topLeftExtra}

        {(error ?? rut.error ?? harvest.error ?? notices.error) ? (
          <Box className={classes.banner}>
            <QueryErrorAlert
              title="Could not load map layer"
              error={error ?? rut.error ?? harvest.error ?? notices.error ?? new Error('Unknown error')}
              onRetry={() => {
                if (error && onRetry) onRetry();
                if (rut.error) void rut.refetch();
                if (harvest.error) void harvest.refetch();
                if (notices.error) void notices.refetch();
              }}
            />
          </Box>
        ) : (
          zoneMap &&
          layers.length === 0 &&
          !showsRut &&
          !harvestAnimal && (
            <Paper className={classes.banner} shadow="sm" p={6} px="xs" withBorder>
              <Text size="xs" c="dimmed">
                No zone map for this hunt year
              </Text>
            </Paper>
          )
        )}
      </Box>

      {choices.length > 0 && (
        <Paper className={classes.legend} shadow="sm" p={6} withBorder aria-label={legendLabel ?? 'Map shows'}>
          <Stack gap={legendOpen ? 4 : 0}>
            <Group gap={4} wrap="nowrap">
              <NativeSelect
                size="xs"
                aria-label="Map shows"
                value={legendValue}
                onChange={(event) => {
                  setChosen(event.currentTarget.value);
                  setPicked(null);
                }}
                data={choices}
              />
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
              <>
                {showsRut && <RutLegend counties={rutCounties} season={season} />}
                {harvestData && <HarvestLegend response={harvestData} />}
                {!showsRut &&
                  !harvestAnimal &&
                  layer?.areas.map((area) => (
                    <Group key={area.name} gap={6} wrap="nowrap">
                      <ColorSwatch color={area.color} size={12} />
                      <Text size="xs">
                        {area.name} · {countLabel(areaCount(counts, area), 'hunt')}
                      </Text>
                    </Group>
                  ))}
                {showsCwd && (
                  <Group gap={6} wrap="nowrap">
                    <span className={classes2.cwd} aria-hidden />
                    <Text size="xs">
                      CWD Management Area ·{' '}
                      <Anchor href={CWD_RULES_URL} target="_blank" rel="noopener noreferrer" size="xs">
                        DNR rules ↗
                      </Anchor>
                    </Text>
                  </Group>
                )}
              </>
            )}
          </Stack>
        </Paper>
      )}
    </Box>
  );
}

/** A harvest layer's legend: the unit, each level's range and county count, the County-wide note and source. */
function HarvestLegend({ response }: { readonly response: CountyHarvestResponse }): JSX.Element {
  const unreported = response.animal === 'Bear';
  return (
    <>
      <Text size="xs" c="dimmed">
        {unitCaption(response.unit)}, five-{response.animal === 'Bear' ? 'season' : 'spring'} average
      </Text>
      {harvestLegend(response).map((row) => (
        <Group key={row.level} gap={6} wrap="nowrap">
          <ColorSwatch color={row.color} size={12} />
          <Text size="xs">
            {row.label} · {countLabel(row.counties, 'county', 'counties')}
          </Text>
        </Group>
      ))}
      {unreported && (
        <Group gap={6} wrap="nowrap">
          <ColorSwatch color={NO_ZONE_COLOR} size={12} />
          <Text size="xs">Reported only as zone totals</Text>
        </Group>
      )}
      <Text size="xs" c="dimmed" maw={240}>
        County-wide, private land included; never a chance of success.{' '}
        {response.source && (
          <Anchor href={response.source.url} target="_blank" rel="noopener noreferrer" size="xs">
            Source ↗
          </Anchor>
        )}
      </Text>
    </>
  );
}

/** The rut layer's legend: each zone's weeks and county count, then the hatch for "Less certain". */
function RutLegend({
  counties,
  season,
}: {
  readonly counties: readonly RutCountyInfo[];
  readonly season: number | null;
}): JSX.Element {
  const year = season ?? new Date().getFullYear();
  return (
    <>
      {rutZoneLegend(counties).map((row) => (
        <Group key={row.zone.key} gap={6} wrap="nowrap">
          <ColorSwatch color={row.color} size={12} />
          <Text size="xs">
            {row.zone.key} · {weeksLabel(row.first, row.last, year)} · {countLabel(row.counties, 'county', 'counties')}
          </Text>
        </Group>
      ))}
      {counties.some((c) => c.low_sample) && (
        <Group gap={6} wrap="nowrap">
          <span className={classes2.hatch} aria-hidden />
          <Text size="xs">Less certain (few records)</Text>
        </Group>
      )}
    </>
  );
}

interface CountyPopupProps {
  readonly layer: MapLayerInfo;
  readonly county: string;
  readonly area: AreaInfo | null;
  readonly counts: ReadonlyMap<string, number>;
  readonly countsBody: ApiSearchBody | null;
  readonly onShowHunts: (locationName: string, county: string | null) => void;
  /** Optional control (e.g. Back to calendar) stacked below the basemap switch in the top-left overlay. */
  readonly topLeftExtra?: ReactNode | undefined;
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
        {count !== null &&
          ` · ${countyNames.error ? 'could not count hunts' : count === undefined ? 'counting…' : countLabel(count, 'hunt')}`}
      </Text>
      {byCounty && countyNames.error && (
        <Button
          size="compact-xs"
          variant="subtle"
          onClick={() => {
            void countyNames.refetch();
          }}
        >
          Retry count
        </Button>
      )}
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
