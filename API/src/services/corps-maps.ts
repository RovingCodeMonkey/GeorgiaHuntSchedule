/**
 * Reads a Corps of Engineers project's hunting areas off its maps, for `npm run import-corps-maps`.
 * Pure: the map's pixels or a layer's features in (`infra/pdf/geo-raster.ts`, the ArcGIS client), the
 * areas' names and shapes out.
 *
 * The Mobile District's GeoPDFs (one per area) draw the hunting area as a flat fill in the raster under
 * the vector roads, labels and lake, in the colour of the legend's "Hunting Area" swatch. Every pixel of
 * that colour is taken, thin lines across it are closed over, and the pixel edges are traced and put on
 * the map's georeferencing. A map without coordinates (`fit`, `domain/corps-map-sources.ts`) is read the
 * same way, by the colours its source names, and put on the ground by its control points; an area drawn
 * as an outline is what the line encloses.
 */
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import simplify from '@turf/simplify';
import type { MultiPolygon, Polygon, Position } from 'geojson';
import type { GeoMapPage, GeoRaster, MapImage } from '../domain/corps-areas.js';
import type { FitArea, LayerSource } from '../domain/corps-map-sources.js';
import { areaSqMi } from '../domain/county-harvest.js';
import type { FilledShape, PlacedWord } from '../domain/zone-map.js';
import { fitAffine } from '../lib/affine.js';
import { interiorPoint } from '../lib/geo.js';
import { closeMask, traceMask, type Mask, type PixelRing } from '../lib/trace.js';

/** The legend entry and title suffix of the Corps' maps. */
export const HUNTING_AREA_LABEL = 'Hunting Area';
/** A pixel this close to the swatch's colour (RGB distance) is the fill. */
const COLOR_TOLERANCE = 24;
/** Lines up to twice this many pixels wide across an area are closed over (about 3 m at 0.85 m a pixel). */
const CLOSE_RADIUS_PX = 2;
/** Smaller pieces and holes are dropped (half an acre): specks where the fill meets a line. */
const MIN_PIECE_SQ_MI = 0.5 / 640;
/** Simplification in degrees (about 1 m): removes the pixel steps, keeps the shape. */
const SIMPLIFY_TOLERANCE = 0.00001;
const DECIMALS = 6;

/** What every map prints around its frame: never a note about the area. */
const TEMPLATE_TEXT = [
  /^legend$/i,
  /hunting access\/parking$/i,
  /^(creeks|major roads|boundary line|lake surface|hunting area)$/i,
  /hunting area$/i,
  /^us army corps of engineers$/i,
  /^operations project management office$/i,
  /^[\d\s,.-]*(feet|miles)?$/i,
  /^.$/,
];
/** Notes sit in the panel under the frame; labels of roads crossing its edge sit closer than this (points). */
const NOTE_BELOW_FRAME = 10;

/**
 * Words printed under the map frame that aren't the maps' common furniture (legend, office, scale): a
 * note about the area ("Deer Hunting Archery Only December 1 to December 31"), top to bottom.
 */
export function mapNote(page: Pick<GeoMapPage, 'frame' | 'words'>): string | null {
  const notes = page.words
    .filter((w) => w.y < page.frame.bottom - NOTE_BELOW_FRAME)
    .map((w) => ({ ...w, text: w.text.replace(/\s+/g, ' ').trim() }))
    .filter((w) => w.text !== '' && !TEMPLATE_TEXT.some((p) => p.test(w.text)))
    .sort((a, b) => b.y - a.y || a.x - b.x);
  return notes.length === 0 ? null : notes.map((w) => w.text).join(' ');
}

/** "Webster's Overlook Hunting Area" (the map's title) → "Webster's Overlook". */
export function mapAreaName(words: readonly PlacedWord[]): string | null {
  const suffix = ` ${HUNTING_AREA_LABEL}`;
  const titles = words.map((w) => w.text.replace(/\s+/g, ' ').trim()).filter((t) => t.endsWith(suffix));
  const title = titles.sort((a, b) => b.length - a.length)[0];
  return title === undefined ? null : title.slice(0, -suffix.length).trim() || null;
}

/**
 * The fill colour of the legend swatch beside `label` ("#fcedcc"): the coloured shape nearest its left
 * (greys are the legend's outlines, symbols and the north arrow).
 */
export function legendColor(
  swatches: readonly FilledShape[],
  words: readonly PlacedWord[],
  label = HUNTING_AREA_LABEL,
): string | null {
  const entry = words.find((w) => w.text.trim() === label);
  if (!entry) return null;
  let best: { fill: string; distance: number } | null = null;
  for (const shape of swatches) {
    const points = shape.rings.flat();
    const rgb = rgbOf(shape.fill);
    if (points.length === 0 || !rgb || (rgb[0] === rgb[1] && rgb[1] === rgb[2])) continue;
    const cx = points.reduce((s, p) => s + p[0], 0) / points.length;
    const cy = points.reduce((s, p) => s + p[1], 0) / points.length;
    if (cx > entry.x) continue; // swatches sit left of their words
    const distance = Math.hypot(entry.x - cx, entry.y - cy);
    if (!best || distance < best.distance) best = { fill: shape.fill, distance };
  }
  return best?.fill ?? null;
}

/** [longitude, latitude]. */
export type LonLat = [number, number];

/** The raster's pixels of `color` as polygons of [longitude, latitude], largest first. */
export function filledPolygons(raster: GeoRaster, color: string): LonLat[][][] {
  return maskPolygons(raster, colorMask(raster, [color]));
}

/** Pixels within `tolerance` (RGB distance) of any of `colors`. */
export function colorMask(image: MapImage, colors: readonly string[], tolerance = COLOR_TOLERANCE): Mask {
  const targets = colors.map((c) => {
    const rgb = rgbOf(c);
    if (!rgb) throw new Error(`Not a colour: ${c}`);
    return rgb;
  });
  const { width, height, rgb } = image;
  const data = new Uint8Array(width * height);
  for (let k = 0; k < width * height; k++) {
    const [r, g, b] = [rgb[k * 3] ?? 0, rgb[k * 3 + 1] ?? 0, rgb[k * 3 + 2] ?? 0];
    data[k] = targets.some((t) => Math.hypot(r - t[0], g - t[1], b - t[2]) <= tolerance) ? 1 : 0;
  }
  return { width, height, data };
}

/** [x1, y1, x2, y2] in pixels: a stretch of an outline that a label or the frame hides. */
export type Bridge = readonly [number, number, number, number];

/** The mask with each bridge drawn in, `width` pixels wide, so a hidden stretch of line still walls. */
export function withBridges(mask: Mask, bridges: readonly Bridge[], width = 3): Mask {
  const data = Uint8Array.from(mask.data);
  const r = Math.max(0, Math.floor(width / 2));
  for (const [x1, y1, x2, y2] of bridges) {
    const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1)) + 1;
    for (let t = 0; t <= steps; t++) {
      const cx = Math.round(x1 + ((x2 - x1) * t) / steps);
      const cy = Math.round(y1 + ((y2 - y1) * t) / steps);
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          if (x >= 0 && y >= 0 && x < mask.width && y < mask.height) data[y * mask.width + x] = 1;
        }
      }
    }
  }
  return { width: mask.width, height: mask.height, data };
}

/**
 * What an outline drawn as a line encloses, the line included: every pixel that can't reach the
 * image's edge without crossing the line (closed over first, so a scanned line's gaps don't leak).
 */
export function enclosedMask(line: Mask, closeRadius = CLOSE_RADIUS_PX): Mask {
  const { width, height } = line;
  const wall = closeMask(line, closeRadius).data;
  const outside = new Uint8Array(width * height);
  const stack: number[] = [];
  const push = (k: number): void => {
    if (outside[k] === 0 && wall[k] === 0) {
      outside[k] = 1;
      stack.push(k);
    }
  };
  for (let x = 0; x < width; x++) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push(y * width + width - 1);
  }
  for (let k = stack.pop(); k !== undefined; k = stack.pop()) {
    const x = k % width;
    if (x > 0) push(k - 1);
    if (x < width - 1) push(k + 1);
    if (k >= width) push(k - width);
    if (k < (height - 1) * width) push(k + width);
  }
  const data = new Uint8Array(width * height);
  for (let k = 0; k < width * height; k++) data[k] = outside[k] === 1 ? 0 : 1;
  return { width, height, data };
}

/** A mask's pixels as polygons of [longitude, latitude], largest first; thin lines across it closed over. */
export function maskPolygons(raster: GeoRaster, mask: Mask, closeRadius = CLOSE_RADIUS_PX): LonLat[][][] {
  const traced = traceMask(closeMask(mask, closeRadius));
  const toRing = (ring: PixelRing): Position[] => {
    const positions = ring.map(([x, y]) => raster.toLonLat(x, y) as Position);
    const first = positions[0];
    return first ? [...positions, first] : positions;
  };
  const polygons: LonLat[][][] = [];
  for (const { outer, holes } of traced) {
    const shell = toRing(outer);
    if (sqMi([shell]) < MIN_PIECE_SQ_MI) continue;
    const kept = holes.map(toRing).filter((h) => sqMi([h]) >= MIN_PIECE_SQ_MI);
    polygons.push(tidy([shell, ...kept]));
  }
  return polygons.sort((a, b) => sqMi(b) - sqMi(a));
}

/** A hand fit is refused when a control point lands further than this from where it says (about 30 m). */
const MAX_FIT_RESIDUAL = 0.0003;

/** A map without coordinates on the ground through its control points ([x, y, lon, lat]). */
export function fittedRaster(image: MapImage, controlPoints: readonly (readonly number[])[]): GeoRaster {
  const fit = fitAffine(
    controlPoints.map(([x = 0, y = 0]) => [x, y] as const),
    controlPoints.map(([, , lon = 0, lat = 0]) => [lon, lat] as const),
  );
  if (fit.maxResidual > MAX_FIT_RESIDUAL) {
    throw new Error(`The control points don't fit one map (off by ${fit.maxResidual.toFixed(5)}°)`);
  }
  return { ...image, toLonLat: fit.apply };
}

/** The mask with every pixel outside [x0, y0, x1, y1] cleared. */
export function cropMask(mask: Mask, crop: readonly [number, number, number, number] | null): Mask {
  if (!crop) return mask;
  const [x0, y0, x1, y1] = crop;
  const data = Uint8Array.from(mask.data);
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) if (x < x0 || x >= x1 || y < y0 || y >= y1) data[y * mask.width + x] = 0;
  }
  return { width: mask.width, height: mask.height, data };
}

/** One area of a fitted map, as its source describes it: filled in its colours, or enclosed by its line. */
export function fitAreaPolygons(
  raster: GeoRaster,
  area: FitArea,
  crop: readonly [number, number, number, number] | null,
): LonLat[][][] {
  if (area.fill)
    return maskPolygons(raster, cropMask(colorMask(raster, area.fill, area.tolerance), crop), area.close_radius);
  if (!area.line) return [];
  const line = withBridges(
    cropMask(colorMask(raster, [area.line], area.tolerance), crop),
    area.bridges,
    area.bridge_width,
  );
  return maskPolygons(raster, enclosedMask(line, area.close_radius), area.close_radius);
}

/** A layer's piece: its fields and its shape. */
export interface LayerPiece {
  readonly properties: Readonly<Record<string, unknown>>;
  readonly geometry: Polygon | MultiPolygon;
}

/** A named area made of a layer's pieces. */
export interface LayerArea {
  readonly name: string;
  readonly designation: string;
  readonly polygons: LonLat[][][];
}

/**
 * A layer's pieces as named areas: pieces with the same name and designation together, names in the
 * layer's own spelling (spaces tidied), largest piece first. A designation value the source doesn't
 * list is an error, so a new kind of area is never taken for a hunting area.
 */
export function layerAreas(pieces: readonly LayerPiece[], source: LayerSource): LayerArea[] {
  const areas = new Map<string, { name: string; designation: string; polygons: LonLat[][][] }>();
  for (const piece of pieces) {
    const designation = designationOf(piece, source);
    if (designation === null) continue;
    const name = source.name ?? textOf(piece.properties[source.name_field ?? '']);
    if (name === '') throw new Error(`A piece of ${source.layer} has no ${source.name_field ?? 'name'}`);
    const key = `${name.toLowerCase()}\u0000${designation}`;
    const area = areas.get(key) ?? { name, designation, polygons: [] };
    const polygons = piece.geometry.type === 'Polygon' ? [piece.geometry.coordinates] : piece.geometry.coordinates;
    area.polygons.push(...polygons.map((p) => p.map((ring) => ring.map(([x = 0, y = 0]): LonLat => [x, y]))));
    areas.set(key, area);
  }
  return [...areas.values()].map((a) => ({ ...a, polygons: a.polygons.sort((p, q) => sqMi(q) - sqMi(p)) }));
}

function designationOf(piece: LayerPiece, source: LayerSource): string | null {
  if (source.designation !== null) return source.designation;
  const value = textOf(piece.properties[source.designation_field ?? '']);
  if (!(value in source.designations)) {
    throw new Error(`${source.layer}: ${source.designation_field ?? ''} "${value}" isn't in the source's designations`);
  }
  return source.designations[value] ?? null;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : typeof value === 'number' ? String(value) : '';
}

/** The pieces with a point inside one of `regions` (Georgia's counties): a lake's other shore left out. */
export function piecesInside(
  polygons: readonly LonLat[][][],
  regions: readonly (Polygon | MultiPolygon)[],
): LonLat[][][] {
  return polygons.filter((poly) => {
    const at = interiorPoint([poly]);
    return at !== null && regions.some((r) => booleanPointInPolygon([at.lon, at.lat], r));
  });
}

function sqMi(polygon: Position[][]): number {
  return areaSqMi({ type: 'Polygon', coordinates: polygon });
}

/**
 * Pixel steps simplified away, coordinates rounded. The tracer's outer rings run clockwise on screen,
 * and stay clockwise once latitude runs up: reversed, as GeoJSON wants outer rings anticlockwise and
 * holes clockwise.
 */
function tidy(polygon: Position[][]): LonLat[][] {
  const geometry: Polygon = { type: 'Polygon', coordinates: polygon };
  const simple = simplify(geometry, { tolerance: SIMPLIFY_TOLERANCE, highQuality: true });
  const round = (v: number): number => Number(v.toFixed(DECIMALS));
  return simple.coordinates.map((ring) => ring.map(([x = 0, y = 0]): LonLat => [round(x), round(y)]).reverse());
}

function rgbOf(color: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!m) return null;
  return [parseInt(m[1] ?? '0', 16), parseInt(m[2] ?? '0', 16), parseInt(m[3] ?? '0', 16)];
}
