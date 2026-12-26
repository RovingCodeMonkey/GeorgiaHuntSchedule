import { Badge, Paper, Text } from '@mantine/core';
import { useEffect, useImperativeHandle, useMemo, useState, type JSX, type Ref } from 'react';
import { Layer, Source, useMap, type LayerProps } from 'react-map-gl/maplibre';
import type { HuntLocationFeature } from '../../api/client';
import type { ColorScheme } from '../../map/basemaps';
import {
  EDGE_LABELS_SOURCE,
  edgeLabelLayer,
  emphasisOf,
  LABEL_LAYER_IDS,
  labelLayers,
  LABELS_SOURCE,
  type edgeLabelFeatures,
  type labelFeatures,
} from '../../map/labels';
import { CLUSTER_LAYER, EDGED_STATE, OUTLINES_SOURCE } from '../../map/layers';
import { typeBadgeProps } from '../../map/typeBadge';
import type { Basemap } from '../../state/ui';
import classes from './HuntMap.module.css';

const FIRST_NAMES = LABEL_LAYER_IDS[0];

export interface LandNamesHandle {
  /** The outlined land under the pointer, or null, and whether a finger put it there (a tap also moves the pointer). */
  readonly hover: (publicLandId: number | null, touch: boolean) => void;
}

/**
 * The search map's area names, and what marks one land: its outline's thick edge and its names, which last a zoom step
 * longer. The land under a mouse is also named in the map's corner, where its own names may be off screen or faded. The
 * hovered land wins over `marked` (a card's). The hover lives here, not in `HuntMap`, so moving the pointer
 * over the map doesn't render the map, its markers and its popup again.
 */
export function LandNames({
  ref,
  labels,
  edgeLabels,
  lands,
  readout,
  marked,
  scheme,
  basemap,
}: {
  readonly ref: Ref<LandNamesHandle>;
  readonly labels: ReturnType<typeof labelFeatures>;
  /** Straight outline runs for the results' edge labels, close in. */
  readonly edgeLabels: ReturnType<typeof edgeLabelFeatures>;
  /** The results by land id, for the hovered land's name and type. */
  readonly lands: ReadonlyMap<number, HuntLocationFeature>;
  /** Whether the corner may name the hovered land (not while a popup is open or a location is being picked). */
  readonly readout: boolean;
  readonly marked: number | null;
  readonly scheme: ColorScheme;
  readonly basemap: Basemap;
}): JSX.Element {
  const [hovered, setHovered] = useState<{ readonly id: number | null; readonly touch: boolean }>({
    id: null,
    touch: false,
  });
  useImperativeHandle(
    ref,
    () => ({
      hover: (id, touch) => {
        setHovered({ id, touch });
      },
    }),
    [],
  );
  const land = hovered.id ?? marked;
  const named = readout && !hovered.touch && hovered.id !== null ? lands.get(hovered.id)?.properties : undefined;
  useOutlineEdge(land);

  const emphasised = useMemo(() => emphasisOf(labels, land), [labels, land]);
  const layers = useMemo(() => labelLayers({ emphasised, scheme, basemap }), [emphasised, scheme, basemap]);
  const edges = useMemo(() => edgeLabelLayer(scheme, basemap), [scheme, basemap]);
  // Names after the points in the tree, so the clusters exist to slide them under: they never take clicks (a click on
  // a name reaches the shape below) and stay under the dots and clusters.
  return (
    <>
      <Source id={LABELS_SOURCE} type="geojson" data={labels}>
        {layers.map((layer) => (
          <Layer key={layer.id} {...layer} beforeId={CLUSTER_LAYER} />
        ))}
      </Source>
      <Source id={EDGE_LABELS_SOURCE} type="geojson" data={edgeLabels}>
        <EdgeNames layer={edges} />
      </Source>
      {/* Only for the eye: the list, the filters and the popup name every area too. */}
      {named && (
        <Paper className={classes.hovered} shadow="sm" px="xs" py={4} withBorder aria-hidden data-hovered-land>
          <Text size="sm" fw={600} truncate>
            {named.name}
          </Text>
          <Badge size="xs" {...typeBadgeProps(named.location_type)} style={{ flexShrink: 0 }}>
            {named.location_type ?? 'Other'}
          </Badge>
        </Paper>
      )}
    </>
  );
}

/**
 * The names along the outlines' edges, under the names inside, which are placed first and win the room. Mounted only
 * while those layers exist (another base map builds them anew): adding a layer before a missing one is an error, which
 * the map takes for a base map that won't load.
 */
function EdgeNames({ layer }: { readonly layer: LayerProps }): JSX.Element | null {
  const map = useMap().current?.getMap();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!map) return;
    const check = (): void => {
      setReady(FIRST_NAMES !== undefined && map.getLayer(FIRST_NAMES) !== undefined);
    };
    check();
    map.on('styledata', check);
    return () => {
      map.off('styledata', check);
    };
  }, [map]);
  return ready ? <Layer {...layer} beforeId={FIRST_NAMES} /> : null;
}

/** Draws one land's outline with a thick edge (`EDGED_STATE`). */
function useOutlineEdge(land: number | null): void {
  const map = useMap().current?.getMap();
  useEffect(() => {
    if (!map || land === null) return;
    const outline = { source: OUTLINES_SOURCE, id: land };
    const mark = (): void => {
      // Another base map builds the source again, without its states; the outlines may also still be loading.
      if (!map.getSource(OUTLINES_SOURCE)) return;
      const state = map.getFeatureState(outline) as Partial<Record<string, unknown>>;
      if (state[EDGED_STATE] === true) return;
      map.setFeatureState(outline, { [EDGED_STATE]: true });
    };
    mark();
    map.on('styledata', mark);
    return () => {
      map.off('styledata', mark);
      if (map.getSource(OUTLINES_SOURCE)) map.removeFeatureState(outline, EDGED_STATE);
    };
  }, [map, land]);
}
