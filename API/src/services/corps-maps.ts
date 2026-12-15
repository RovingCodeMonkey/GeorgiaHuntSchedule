/**
 * Reads a Corps of Engineers project's hunting area off its map, for `npm run import-corps-maps`.
 * Pure: the map page in (`infra/pdf/geo-raster.ts`), the area's name and shape out.
 *
 * The Mobile District's maps (one per area, ArcMap GeoPDFs) draw the hunting area as a flat fill in the
 * raster under the vector roads, labels and lake, in the colour of the legend's "Hunting Area" swatch.
 * Every pixel of that colour is taken, thin lines across it are closed over, and the pixel edges are
 * traced and put on the map's georeferencing.
 */
import simplify from '@turf/simplify';
import type { Polygon, Position } from 'geojson';
import type { GeoMapPage, GeoRaster } from '../domain/corps-areas.js';
import { areaSqMi } from '../domain/county-harvest.js';
import type { FilledShape, PlacedWord } from '../domain/zone-map.js';
import { closeMask, traceMask, type PixelRing } from '../lib/trace.js';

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
  const target = rgbOf(color);
  if (!target) throw new Error(`Not a colour: ${color}`);
  const { width, height, rgb } = raster;
  const data = new Uint8Array(width * height);
  for (let k = 0; k < width * height; k++) {
    const dr = (rgb[k * 3] ?? 0) - target[0];
    const dg = (rgb[k * 3 + 1] ?? 0) - target[1];
    const db = (rgb[k * 3 + 2] ?? 0) - target[2];
    data[k] = Math.hypot(dr, dg, db) <= COLOR_TOLERANCE ? 1 : 0;
  }
  const traced = traceMask(closeMask({ width, height, data }, CLOSE_RADIUS_PX));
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
