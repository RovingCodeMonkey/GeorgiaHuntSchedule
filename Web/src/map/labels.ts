import type { FeatureCollection, Point } from 'geojson';
import type { SymbolLayerSpecification } from 'maplibre-gl';
import type { LayerProps } from 'react-map-gl/maplibre';
import type { HuntLocationFeature, LandMapFeature } from '../api/client';
import type { Basemap } from '../state/ui';
import type { ColorScheme } from './basemaps';
import { LOCATION_TYPE_COLORS, OTHER_COLOR } from './layers';

/**
 * Name labels on the search map's areas (pure). Each land in the results gets one label: inside its
 * outline at the API's `label` point, or beside its dot when it has no outline. A label fades in as
 * the clusters break up and fades out as the land grows on screen (`fit_zoom`, the zoom at which it
 * spans about 400 px), so it names small areas and never sits over the ground a hunter zoomed in on.
 */

export const LABELS_SOURCE = 'land-labels';
export const LABEL_LAYER_PREFIX = 'land-label';
export const LABEL_FONT_BOLD = ['Noto Sans Bold'];

type SymbolLayout = NonNullable<SymbolLayerSpecification['layout']>;
type SymbolPaint = NonNullable<SymbolLayerSpecification['paint']>;

/** The fade window (zoom levels). Tuned by eye on phone and desktop screenshots. */
export const LABEL_FADE = {
  /** Names start to fade in once the clusters have broken up (`CLUSTER_MAX_ZOOM` 9)… */
  inStart: 9.5,
  /** …and are solid from the zoom outlines replace the dots (`OUTLINE_ZOOM`). */
  inEnd: 10,
  /** Zoom steps a name takes to fade out, ending at its land's `fit_zoom` (about 200 → 400 px across). */
  out: 1,
  /** No land's name is gone before this zoom, so the biggest still show at zoom 10. */
  minFit: 10.5,
  /** The last bucket: smaller lands than this fade with it. */
  maxFit: 16,
  /** Buckets of half a zoom step: each is one layer with its own literal zoom stops. */
  step: 0.5,
  /** A land with no outline (a dot): its name fades out here. */
  bareFit: 13,
  /** The hovered or focused land keeps its name this much longer. */
  emphasis: 1,
} as const;

/** One label, as the labels source holds it. */
export interface LabelProperties {
  readonly public_land_id: number;
  readonly name: string;
  readonly location_type: string | null;
  /** The zoom the name has faded out by (its land's bucket). */
  readonly fade_zoom: number;
  /** Lower first: bigger lands win label collisions. */
  readonly sort: number;
  /** A land without an outline: the name sits beside its dot. */
  readonly bare: boolean;
}

/** The name as a label: without a trailing note in brackets ("Lake Seminole WMA (Outside of WMAS)"). */
export function labelName(name: string): string {
  const trimmed = name.replace(/\s*\([^()]*\)\s*$/, '').trim();
  return trimmed === '' ? name.trim() : trimmed;
}

/** A `fit_zoom` → its bucket: the nearest half step, within `minFit` … `maxFit`. */
export function fadeBucket(fitZoom: number): number {
  const rounded = Math.round(fitZoom / LABEL_FADE.step) * LABEL_FADE.step;
  return Math.min(LABEL_FADE.maxFit, Math.max(LABEL_FADE.minFit, rounded));
}

/** Every bucket, smallest lands (latest fade) first. */
export const FADE_BUCKETS: readonly number[] = (() => {
  const buckets: number[] = [];
  for (let z: number = LABEL_FADE.maxFit; z >= LABEL_FADE.minFit; z -= LABEL_FADE.step) buckets.push(z);
  return buckets;
})();

/**
 * One label per land in the results: at its outline's `label` point when it has one, else at its dot
 * (`bare`, fading at `bareFit`).
 */
export function labelFeatures(
  outlines: readonly LandMapFeature[],
  results: readonly HuntLocationFeature[],
): FeatureCollection<Point, LabelProperties> {
  const byLand = new Map(outlines.map((o) => [o.id, o]));
  return {
    type: 'FeatureCollection',
    features: results.map((land) => {
      const outline = byLand.get(land.id);
      const label = outline?.properties.label;
      const fit = outline?.properties.fit_zoom;
      const shaped = label !== undefined && label !== null && fit !== undefined && fit !== null;
      const fadeZoom = shaped ? fadeBucket(fit) : LABEL_FADE.bareFit;
      const [lon, lat] = shaped ? label : land.geometry.coordinates;
      return {
        type: 'Feature',
        id: land.id,
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: {
          public_land_id: land.id,
          name: labelName(land.properties.name),
          location_type: land.properties.location_type,
          fade_zoom: fadeZoom,
          sort: shaped ? fit : LABEL_FADE.bareFit,
          bare: !shaped,
        },
      };
    }),
  };
}

/** A label's opacity at `zoom` when it has faded by `fadeZoom`: fade in, solid, fade out. */
export function labelOpacity(zoom: number, fadeZoom: number): number {
  const fadeIn = (zoom - LABEL_FADE.inStart) / (LABEL_FADE.inEnd - LABEL_FADE.inStart);
  const fadeOut = (fadeZoom - zoom) / LABEL_FADE.out;
  return Math.min(1, Math.max(0, Math.min(fadeIn, fadeOut)));
}

/**
 * The fade as literal zoom stops (MapLibre can't read a feature property inside a zoom curve): the
 * curve's corners, plus where fading in meets fading out when the window is short.
 */
export function fadeStops(fadeZoom: number): [number, number][] {
  const { inStart, inEnd, out } = LABEL_FADE;
  const outStart = fadeZoom - out;
  const zooms = [inStart, inEnd, outStart, fadeZoom];
  if (outStart < inEnd) {
    // fadeIn = fadeOut: (z − inStart) / (inEnd − inStart) = (fadeZoom − z) / out.
    const width = inEnd - inStart;
    zooms.push((inStart * out + fadeZoom * width) / (out + width));
  }
  const unique = [...new Set(zooms.filter((z) => z >= inStart && z <= fadeZoom))].sort((a, b) => a - b);
  return unique.map((z) => [z, Math.round(labelOpacity(z, fadeZoom) * 1000) / 1000]);
}

function opacityExpression(fadeZoom: number): unknown[] {
  return ['interpolate', ['linear'], ['zoom'], ...fadeStops(fadeZoom).flat()];
}

// --- Colour ---

function channels(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: readonly number[]): string {
  return `#${[r, g, b]
    .map((c) =>
      Math.round(c ?? 0)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** WCAG contrast ratio of two #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** Text must reach this against its halo (WCAG AA). */
export const LABEL_CONTRAST = 4.5;

/** A type colour darkened towards black until white reaches `LABEL_CONTRAST` against it. */
function darkened(hex: string): string {
  const base = channels(hex);
  for (let keep = 1; keep > 0; keep -= 0.02) {
    const color = toHex(base.map((c) => c * keep));
    if (contrastRatio(color, '#ffffff') >= LABEL_CONTRAST + 0.1) return color;
  }
  return '#000000';
}

const DARK_TYPE_COLORS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(LOCATION_TYPE_COLORS).map(([type, color]) => [type, darkened(color)]),
);
const DARK_OTHER = darkened(OTHER_COLOR);

/** Light base maps get dark text on a white halo; dark mode and satellite imagery get the reverse. */
function onDarkGround(scheme: ColorScheme, basemap: Basemap): boolean {
  return scheme === 'dark' || basemap === 'satellite';
}

/** A label's text and halo colour for its land's type on this base map. */
export function labelColor(
  type: string | null,
  scheme: ColorScheme,
  basemap: Basemap,
): { readonly text: string; readonly halo: string } {
  const dark = (type && DARK_TYPE_COLORS[type]) ?? DARK_OTHER;
  return onDarkGround(scheme, basemap) ? { text: '#ffffff', halo: dark } : { text: dark, halo: '#ffffff' };
}

/** `labelColor` for every type, as a MapLibre `match` on `location_type`. */
function colorExpression(part: 'text' | 'halo', scheme: ColorScheme, basemap: Basemap): unknown[] {
  const match: unknown[] = ['match', ['coalesce', ['get', 'location_type'], '']];
  for (const type of Object.keys(LOCATION_TYPE_COLORS)) match.push(type, labelColor(type, scheme, basemap)[part]);
  match.push(labelColor(null, scheme, basemap)[part]);
  return match;
}

// --- Layers ---

/** The land whose name lasts `emphasis` longer: the hovered one, or the one a card focused. */
export interface EmphasisedLabel {
  readonly id: number;
  readonly fadeZoom: number;
  readonly bare: boolean;
}

export interface LabelLayerOptions {
  readonly emphasised: EmphasisedLabel | null;
  readonly scheme: ColorScheme;
  readonly basemap: Basemap;
}

export function bucketLayerId(fadeZoom: number): string {
  return `${LABEL_LAYER_PREFIX}-${String(fadeZoom)}`;
}
export const BARE_LABEL_LAYER = `${LABEL_LAYER_PREFIX}-bare`;
export const EMPHASIS_LABEL_LAYER = `${LABEL_LAYER_PREFIX}-emphasis`;
export const EMPHASIS_BARE_LABEL_LAYER = `${LABEL_LAYER_PREFIX}-emphasis-bare`;

/**
 * The label layers, bottom to top. One layer per `FADE_BUCKETS` bucket (smallest lands first, so the
 * biggest are placed first and win collisions), then the dots' names, then the emphasised land's.
 * A layer's `maxzoom` is its fade-out zoom: a faded name leaves the collision space, so the next name
 * gets the room (a label at opacity 0 would still block it). The set never changes with the results,
 * so the layers keep their order when the map mounts them.
 */
export function labelLayers({ emphasised, scheme, basemap }: LabelLayerOptions): LayerProps[] {
  const emphasisedId = emphasised?.id ?? -1;
  const notEmphasised = ['!=', ['get', 'public_land_id'], emphasisedId];
  const paint: SymbolPaint = {
    'text-color': colorExpression('text', scheme, basemap) as never,
    'text-halo-color': colorExpression('halo', scheme, basemap) as never,
    'text-halo-width': 1.5,
    'text-halo-blur': 0.5,
  };
  const layout: SymbolLayout = {
    'text-field': ['get', 'name'],
    'text-font': LABEL_FONT_BOLD,
    'text-size': ['interpolate', ['linear'], ['zoom'], 10, 12, 13, 14],
    'text-max-width': 8,
    'text-letter-spacing': 0.02,
    'text-padding': 4,
    'symbol-sort-key': ['get', 'sort'],
  };
  const bareLayout: SymbolLayout = { ...layout, 'text-anchor': 'left', 'text-offset': [1, 0], 'text-justify': 'left' };
  const layer = (id: string, fadeZoom: number, filter: unknown[], bare: boolean): LayerProps => ({
    id,
    type: 'symbol',
    source: LABELS_SOURCE,
    minzoom: LABEL_FADE.inStart,
    maxzoom: fadeZoom,
    filter: ['all', filter, ['==', ['get', 'bare'], bare]] as never,
    layout: bare ? bareLayout : layout,
    paint: { ...paint, 'text-opacity': opacityExpression(fadeZoom) as never },
  });

  const emphasisZoom = (emphasised?.fadeZoom ?? LABEL_FADE.bareFit) + LABEL_FADE.emphasis;
  const isEmphasised = ['==', ['get', 'public_land_id'], emphasisedId];
  return [
    ...FADE_BUCKETS.map((z) =>
      layer(bucketLayerId(z), z, ['all', ['==', ['get', 'fade_zoom'], z], notEmphasised], false),
    ),
    layer(BARE_LABEL_LAYER, LABEL_FADE.bareFit, notEmphasised, true),
    layer(EMPHASIS_LABEL_LAYER, emphasisZoom, isEmphasised, false),
    layer(EMPHASIS_BARE_LABEL_LAYER, emphasisZoom, isEmphasised, true),
  ];
}

/** Every label layer's id (for `queryRenderedFeatures`). */
export const LABEL_LAYER_IDS: readonly string[] = [
  ...FADE_BUCKETS.map(bucketLayerId),
  BARE_LABEL_LAYER,
  EMPHASIS_LABEL_LAYER,
  EMPHASIS_BARE_LABEL_LAYER,
];

/** The emphasised land's label (hovered or focused), from the labels source; null when it has none. */
export function emphasisOf(
  labels: FeatureCollection<Point, LabelProperties>,
  id: number | null,
): EmphasisedLabel | null {
  if (id === null) return null;
  const feature = labels.features.find((f) => f.properties.public_land_id === id);
  return feature ? { id, fadeZoom: feature.properties.fade_zoom, bare: feature.properties.bare } : null;
}

/** The lands whose name shows at `zoom` among the rendered labels (for `data-visible-labels`). */
export function visibleLabels(
  rendered: readonly { readonly properties: Partial<Record<string, unknown>> }[],
  zoom: number,
  emphasised: EmphasisedLabel | null,
): number[] {
  const ids = new Set<number>();
  for (const f of rendered) {
    const id = Number(f.properties.public_land_id);
    const fade = Number(f.properties.fade_zoom) + (id === emphasised?.id ? LABEL_FADE.emphasis : 0);
    if (labelOpacity(zoom, fade) > 0) ids.add(id);
  }
  return [...ids].sort((a, b) => a - b);
}
