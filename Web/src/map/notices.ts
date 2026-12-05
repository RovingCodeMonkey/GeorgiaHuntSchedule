/**
 * The CWD Management Area on the Statewide county map: a dashed outline over the counties, drawn on
 * the deer layers (deer zones, county lists, peak rut week) and never on bear zones. An outline, not
 * a hatch, so it reads over every fill, the rut layer's "Less certain" hatch included.
 */
import type { LayerProps } from 'react-map-gl/maplibre';
import type { CountyNoticesResponse } from '../api/client';

export const CWD_LAYER = 'cwd-area';
export const CWD_LINE_COLOR = '#b45309';

/** The layers that show the CWD area: everything but bear zones. */
export const showsCwdOn = (layerId: string | undefined): boolean => layerId !== 'bear-zones';

/** The CWD area's counties (empty when there is none). */
export function cwdCounties(notices: CountyNoticesResponse | undefined): string[] {
  // Every notice kind is CWD today; a second kind will need its own outline.
  return notices?.notices.flatMap((n) => n.counties.map((c) => c.county)) ?? [];
}

/** The dashed outline layer over the given counties. */
export function cwdLayer(counties: readonly string[]): LayerProps {
  return {
    id: CWD_LAYER,
    type: 'line',
    filter: ['in', ['get', 'name'], ['literal', [...counties]]],
    paint: { 'line-color': CWD_LINE_COLOR, 'line-width': 2.5, 'line-dasharray': [2, 1] },
  };
}
