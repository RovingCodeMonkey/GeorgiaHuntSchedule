import type { Feature, FeatureCollection, LineString, Point, Position } from 'geojson';
import type { SymbolLayerSpecification } from 'maplibre-gl';
import type { LayerProps } from 'react-map-gl/maplibre';
import type { HuntLocationFeature, LandMapFeature } from '../api/client';
import type { Basemap } from '../state/ui';
import type { ColorScheme } from './basemaps';
import { darkenToContrast, LABEL_CONTRAST } from './contrast';
import { LOCATION_TYPE_COLORS, OTHER_COLOR } from './layers';

/**
 * Name labels on the search map's areas (pure). Each land in the results gets a label in each
 * significant piece of its outline, at the API's `labels` points, or one beside its dot when it has no
 * outline. A label fades in as the clusters break up and fades out as its piece grows on screen (its
 * `fit_zoom`, the zoom at which the piece spans about 600 px), so it names small areas and never sits
 * over the ground a hunter zoomed in on, and a tract far from the land's biggest block keeps a name.
 * Closer in, the name follows the outline's edge instead (`edgeLabelLayer`).
 */

export const LABELS_SOURCE = 'land-labels';
export const LABEL_LAYER_PREFIX = 'land-label';
export const LABEL_FONT_BOLD = ['Noto Sans Bold'];

type SymbolLayout = NonNullable<SymbolLayerSpecification['layout']>;
type SymbolPaint = NonNullable<SymbolLayerSpecification['paint']>;

/** The fade window (zoom levels). Tuned by eye on phone and desktop screenshots. */
export const LABEL_FADE = {
  /** Names start to fade in as the clusters break up (`CLUSTER_MAX_ZOOM` 9)… */
  inStart: 9,
  /** …and are solid half a step later, before the outlines replace the dots (`OUTLINE_ZOOM`). */
  inEnd: 9.5,
  /** Zoom steps a name takes to fade out, ending at its piece's `fit_zoom` (about 300 → 600 px across). */
  out: 1,
  /** No piece's name is gone before this zoom, so the biggest still show at zoom 11. */
  minFit: 11.5,
  /** The last bucket: smaller lands than this fade with it. */
  maxFit: 16,
  /** Buckets of half a zoom step: each is one layer with its own literal zoom stops. */
  step: 0.5,
  /** A land with no outline (a dot): its name fades out here. */
  bareFit: 15,
  /** The hovered or focused land keeps its names this much longer (after its last piece's). */
  emphasis: 1,
} as const;

/** One label, as the labels source holds it. */
export interface LabelProperties {
  readonly public_land_id: number;
  readonly name: string;
  readonly location_type: string | null;
  /** The zoom the name has faded out by (its piece's bucket). */
  readonly fade_zoom: number;
  /** Lower first: bigger pieces win label collisions. */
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

/** Label feature ids: a land's pieces count up from `land id × LABEL_ID_STRIDE` (the API names at most 12). */
export const LABEL_ID_STRIDE = 100;

/**
 * The labels of the lands in the results: one at each of its outline's `labels` points (largest piece
 * first, each fading at its own `fit_zoom`), else one at its dot (`bare`, fading at `bareFit`). Every
 * piece's label carries its land's `public_land_id`.
 */
export function labelFeatures(
  outlines: readonly LandMapFeature[],
  results: readonly HuntLocationFeature[],
): FeatureCollection<Point, LabelProperties> {
  const byLand = new Map(outlines.map((o) => [o.id, o]));
  return {
    type: 'FeatureCollection',
    features: results.flatMap((land) => {
      const label = (
        point: readonly number[],
        fadeZoom: number,
        sort: number,
        bare: boolean,
        index: number,
      ): Feature<Point, LabelProperties> => {
        const [lon = 0, lat = 0] = point;
        return {
          type: 'Feature',
          id: land.id * LABEL_ID_STRIDE + index,
          geometry: { type: 'Point', coordinates: [lon, lat] },
          properties: {
            public_land_id: land.id,
            name: labelName(land.properties.name),
            location_type: land.properties.location_type,
            fade_zoom: fadeZoom,
            sort,
            bare,
          },
        };
      };
      const parts = (byLand.get(land.id)?.properties.labels ?? []).slice(0, LABEL_ID_STRIDE);
      if (parts.length === 0)
        return [label(land.geometry.coordinates, LABEL_FADE.bareFit, LABEL_FADE.bareFit, true, 0)];
      return parts.map((p, i) => label(p.point, fadeBucket(p.fit_zoom), p.fit_zoom, false, i));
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

/** A type colour darkened towards black until white reaches `LABEL_CONTRAST` against it. */
function darkened(hex: string): string {
  return darkenToContrast(hex, '#ffffff', LABEL_CONTRAST + 0.1);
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

/** The land whose names last `emphasis` longer: the hovered one, or the one a card focused. */
export interface EmphasisedLabel {
  readonly id: number;
  /** Its last piece's fade zoom: every one of its names shows until this plus `emphasis`. */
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

// --- Names along the edges, close in ---

/** Separate line source of nearly straight outline runs for `line-center` edge names. */
export const EDGE_LABELS_SOURCE = 'land-edge-labels';

/** Not one of `LABEL_LAYER_IDS`: those are the names inside the areas, which fade out as this one fades in. */
export const OUTLINE_EDGE_LABEL_LAYER = 'land-outline-edge-label';

/** When the names along the edges fade in, as the biggest pieces lose theirs (`LABEL_FADE.minFit`). */
export const EDGE_LABEL_FADE = { inStart: LABEL_FADE.minFit, inEnd: LABEL_FADE.minFit + 1, opacity: 0.85 } as const;

export interface EdgeLabelProperties {
  readonly public_land_id: number;
  readonly name: string;
  readonly location_type: string | null;
  /** Which side of the edge the name goes on (`EdgeRun`). */
  readonly inside_below: boolean;
}

export interface StraightRunOptions {
  readonly maxCornerDeg?: number;
  readonly maxCurveDeg?: number;
  readonly minLengthMeters?: number;
}

const DEFAULT_MAX_CORNER_DEG = 30;
const DEFAULT_MAX_CURVE_DEG = 35;
const DEFAULT_MIN_RUN_METERS = 200;
const MAX_RUN_ANGLE_DEG = 45;
const METERS_PER_DEGREE = 111_320;

const samePosition = (a: Position, b: Position): boolean => a[0] === b[0] && a[1] === b[1];

const angleDiffDeg = (a: number, b: number): number => {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
};

/**
 * Splits a polygon ring into its nearly straight runs so MapLibre can place one centred label per side
 * (`symbol-placement: 'line-center'`). Rotates closed rings to the first sharp corner so a side that
 * wraps across the ring's start/end point stays whole.
 */
export function straightRuns(ring: readonly Position[], options: StraightRunOptions = {}): Position[][] {
  const maxCornerDeg = options.maxCornerDeg ?? DEFAULT_MAX_CORNER_DEG;
  const maxCurveDeg = options.maxCurveDeg ?? DEFAULT_MAX_CURVE_DEG;
  const minLengthMeters = options.minLengthMeters ?? DEFAULT_MIN_RUN_METERS;

  const pts: Position[] = [];
  for (const pos of ring) {
    const prev = pts.at(-1);
    if (!prev || !samePosition(prev, pos)) pts.push(pos);
  }
  const firstPt = pts[0];
  const lastPt = pts.at(-1);
  if (pts.length > 1 && firstPt && lastPt && samePosition(firstPt, lastPt)) pts.pop();
  const n = pts.length;
  if (n < 3) return [];

  let latSum = 0;
  for (const p of pts) latSum += p[1] ?? 0;
  const cosLat = Math.cos(((latSum / n) * Math.PI) / 180);

  const bearings = new Float64Array(n);
  const lengths = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    if (!a || !b) continue;
    const dx = ((b[0] ?? 0) - (a[0] ?? 0)) * cosLat;
    const dy = (b[1] ?? 0) - (a[1] ?? 0);
    bearings[i] = (Math.atan2(dy, dx) * 180) / Math.PI;
    lengths[i] = Math.hypot(dx, dy) * METERS_PER_DEGREE;
  }

  const turns = new Float64Array(n);
  let start = 0;
  for (let i = 0; i < n; i++) {
    const turn = angleDiffDeg(bearings[(i - 1 + n) % n] ?? 0, bearings[i] ?? 0);
    turns[i] = turn;
    if (start === 0 && turn > maxCornerDeg) start = i;
  }

  const startPos = pts[start];
  const secondPos = pts[(start + 1) % n];
  if (!startPos || !secondPos) return [];

  const runs: Position[][] = [];
  let current: Position[] = [startPos, secondPos];
  let runStartBearing = bearings[start] ?? 0;
  let cumulativeBend = 0;
  let runLength = lengths[start] ?? 0;

  for (let k = 1; k < n; k++) {
    const v = (start + k) % n;
    const turn = turns[v] ?? 0;
    const bearing = bearings[v] ?? 0;
    const len = lengths[v] ?? 0;
    const fromPos = pts[v];
    const nextPos = pts[(v + 1) % n];
    if (!fromPos || !nextPos) continue;

    if (
      turn > maxCornerDeg ||
      angleDiffDeg(bearing, runStartBearing) > maxCurveDeg ||
      cumulativeBend + turn > MAX_RUN_ANGLE_DEG
    ) {
      if (runLength >= minLengthMeters) runs.push(current);
      current = [fromPos, nextPos];
      runStartBearing = bearing;
      cumulativeBend = 0;
      runLength = len;
    } else {
      current.push(nextPos);
      cumulativeBend += turn;
      runLength += len;
    }
  }
  if (runLength >= minLengthMeters) runs.push(current);
  return runs;
}

interface EdgeRun {
  readonly coordinates: Position[];
  /** Whether the land lies below the run, as a name along it is read. */
  readonly insideBelow: boolean;
}

/** Whether a ring goes round against the clock, so what it encloses is on its left. */
function isAnticlockwise(ring: readonly Position[]): boolean {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += (a?.[0] ?? 0) * (b?.[1] ?? 0) - (b?.[0] ?? 0) * (a?.[1] ?? 0);
  }
  return area > 0;
}

/**
 * Every land's straight outline runs, by its id. Each corner of every outline is measured, so the map works them out
 * once for the outlines, not again for each search.
 */
export function edgeRuns(outlines: readonly LandMapFeature[]): ReadonlyMap<number, readonly EdgeRun[]> {
  return new Map(
    outlines.map((outline) => [
      outline.id,
      outline.geometry.coordinates.flatMap((rings) =>
        rings.flatMap((ring, i) => {
          // After the first ring come the holes, with the land outside them.
          const landOnLeft = isAnticlockwise(ring) === (i === 0);
          return straightRuns(ring).map((coordinates) => {
            // A name is turned to read from west to east, whichever way its run goes.
            const eastward = (coordinates.at(-1)?.[0] ?? 0) >= (coordinates[0]?.[0] ?? 0);
            return { coordinates, insideBelow: eastward !== landOnLeft };
          });
        }),
      ),
    ]),
  );
}

/**
 * The runs of the lands in the results, for `EDGE_LABELS_SOURCE`. Only matching results are included,
 * so the layer needs no filter.
 */
export function edgeLabelFeatures(
  runs: ReturnType<typeof edgeRuns>,
  results: ReadonlyMap<number, HuntLocationFeature>,
): FeatureCollection<LineString, EdgeLabelProperties> {
  const features: Feature<LineString, EdgeLabelProperties>[] = [];
  for (const [id, own] of runs) {
    const land = results.get(id);
    if (!land) continue;
    const name = labelName(land.properties.name);
    for (const { coordinates, insideBelow } of own) {
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates },
        properties: {
          public_land_id: id,
          name,
          location_type: land.properties.location_type,
          inside_below: insideBelow,
        },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** One centred name per nearly straight side, fading in once zoomed past the names inside. */
export function edgeLabelLayer(scheme: ColorScheme, basemap: Basemap): LayerProps {
  const { inStart, inEnd, opacity } = EDGE_LABEL_FADE;
  return {
    id: OUTLINE_EDGE_LABEL_LAYER,
    type: 'symbol',
    source: EDGE_LABELS_SOURCE,
    // Not before the fade: a name at opacity 0 would still push the base map's names away.
    minzoom: inStart,
    layout: {
      'symbol-placement': 'line-center',
      'text-field': ['get', 'name'],
      'text-font': LABEL_FONT_BOLD,
      'text-size': 11,
      'text-max-angle': MAX_RUN_ANGLE_DEG,
      // Beside the edge, which would otherwise run through the letters, on the land's own side of it: across the edge the
      // name would stand on the neighbour. (A map turned south up has them outside.)
      'text-offset': ['case', ['get', 'inside_below'], ['literal', [0, 0.9]], ['literal', [0, -0.9]]],
      'text-letter-spacing': 0.02,
      'text-padding': 4,
    },
    paint: {
      'text-color': colorExpression('text', scheme, basemap) as never,
      'text-halo-color': colorExpression('halo', scheme, basemap) as never,
      'text-halo-width': 1.5,
      'text-halo-blur': 0.5,
      'text-opacity': ['interpolate', ['linear'], ['zoom'], inStart, 0, inEnd, opacity],
    },
  };
}

/** Every label layer's id (for `queryRenderedFeatures`). */
export const LABEL_LAYER_IDS: readonly string[] = [
  ...FADE_BUCKETS.map(bucketLayerId),
  BARE_LABEL_LAYER,
  EMPHASIS_LABEL_LAYER,
  EMPHASIS_BARE_LABEL_LAYER,
];

/**
 * The emphasised land's labels (hovered or focused), from the labels source: they all last until its
 * last piece's fade zoom (plus `emphasis`), so every piece in view names it. Null when it has none.
 */
export function emphasisOf(
  labels: FeatureCollection<Point, LabelProperties>,
  id: number | null,
): EmphasisedLabel | null {
  if (id === null) return null;
  const own = labels.features.filter((f) => f.properties.public_land_id === id);
  const first = own[0];
  if (!first) return null;
  const fadeZoom = Math.max(...own.map((f) => f.properties.fade_zoom));
  return { id, fadeZoom, bare: first.properties.bare };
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
    const fade = id === emphasised?.id ? emphasised.fadeZoom + LABEL_FADE.emphasis : Number(f.properties.fade_zoom);
    if (labelOpacity(zoom, fade) > 0) ids.add(id);
  }
  return [...ids].sort((a, b) => a - b);
}
