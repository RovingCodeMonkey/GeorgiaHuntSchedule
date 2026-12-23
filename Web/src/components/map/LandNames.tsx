import { useEffect, useImperativeHandle, useMemo, useState, type JSX, type Ref } from 'react';
import { Layer, Source, useMap } from 'react-map-gl/maplibre';
import type { ColorScheme } from '../../map/basemaps';
import { emphasisOf, labelLayers, LABELS_SOURCE, type labelFeatures } from '../../map/labels';
import { CLUSTER_LAYER, EDGED_STATE, OUTLINES_SOURCE } from '../../map/layers';
import type { Basemap } from '../../state/ui';

export interface LandNamesHandle {
  /** The outlined land under the pointer, or null. */
  readonly hover: (publicLandId: number | null) => void;
}

/**
 * The search map's area names, and what marks one land: its outline's thick edge and its names, which last a zoom step
 * longer. The hovered land wins over `marked` (a card's). The hover lives here, not in `HuntMap`, so moving the pointer
 * over the map doesn't render the map, its markers and its popup again.
 */
export function LandNames({
  ref,
  labels,
  marked,
  scheme,
  basemap,
}: {
  readonly ref: Ref<LandNamesHandle>;
  readonly labels: ReturnType<typeof labelFeatures>;
  readonly marked: number | null;
  readonly scheme: ColorScheme;
  readonly basemap: Basemap;
}): JSX.Element {
  const [hovered, setHovered] = useState<number | null>(null);
  useImperativeHandle(ref, () => ({ hover: setHovered }), []);
  const land = hovered ?? marked;
  useOutlineEdge(land);

  const emphasised = useMemo(() => emphasisOf(labels, land), [labels, land]);
  const layers = useMemo(() => labelLayers({ emphasised, scheme, basemap }), [emphasised, scheme, basemap]);
  // Names after the points in the tree, so the clusters exist to slide them under: they never take clicks (a click on
  // a name reaches the shape below) and stay under the dots and clusters.
  return (
    <Source id={LABELS_SOURCE} type="geojson" data={labels}>
      {layers.map((layer) => (
        <Layer key={layer.id} {...layer} beforeId={CLUSTER_LAYER} />
      ))}
    </Source>
  );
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
