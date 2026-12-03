/**
 * Reads a colour-coded county map (the deer zone map): each county is a filled shape with its
 * name printed inside, and a legend names the colours. A county takes the colour of the
 * smallest filled shape under the centre of its name, matched to the nearest legend colour
 * (county fills may be a slightly different shade from their legend swatch).
 */
import type { FilledShape, PlacedWord } from '../domain/zone-map.js';

export interface ZoneMapSpec {
  /** Legend colour names, as printed ("Cyan"). */
  readonly legend: readonly string[];
  /** Every county name to look for. */
  readonly counties: readonly string[];
  /** The zone's hunt location name, "$1" = colour name ("Zone $1"). */
  readonly locationName: string;
}

export interface ExtractedZone {
  readonly name: string;
  readonly color: string;
  readonly locationName: string;
  readonly counties: string[];
}

export interface ZoneMapResult {
  readonly zones: ExtractedZone[];
  /** Counties whose name wasn't found on the page, or found outside any coloured shape. */
  readonly missing: string[];
  /** Counties whose fill is far from every legend colour (likely misread). */
  readonly doubtful: string[];
}

/** Fill colours further than this (RGB distance) from every legend colour are reported. */
const MAX_COLOUR_DISTANCE = 60;

/** The page that has every legend colour name and most of the county names. */
export function isZoneMapPage(words: readonly string[], spec: Pick<ZoneMapSpec, 'legend' | 'counties'>): boolean {
  const present = new Set(words.map(key));
  const counties = spec.counties.filter((c) => present.has(key(c))).length;
  return spec.legend.every((l) => present.has(key(l))) && counties >= spec.counties.length * 0.9;
}

export function readZoneMap(
  shapes: readonly FilledShape[],
  words: readonly PlacedWord[],
  spec: ZoneMapSpec,
): ZoneMapResult {
  const fillAt = (word: PlacedWord): string | null => {
    let best: { fill: string; area: number } | null = null;
    for (const shape of shapes) {
      const area = boxArea(shape);
      if ((best === null || area < best.area) && contains(shape, word.x, word.y)) best = { fill: shape.fill, area };
    }
    return best?.fill ?? null;
  };
  const byKey = new Map<string, PlacedWord>();
  for (const w of words) if (!byKey.has(key(w.text))) byKey.set(key(w.text), w);

  const legend: { name: string; rgb: Rgb; color: string }[] = [];
  for (const name of spec.legend) {
    const word = byKey.get(key(name));
    const fill = word ? fillAt(word) : null;
    const rgb = fill ? parseHex(fill) : null;
    if (fill && rgb) legend.push({ name, rgb, color: fill });
  }
  const zones = new Map(
    legend.map((l) => [
      l.name,
      { name: l.name, color: l.color, locationName: spec.locationName.replace('$1', l.name), counties: [] as string[] },
    ]),
  );

  const missing: string[] = [];
  const doubtful: string[] = [];
  for (const county of spec.counties) {
    const word = byKey.get(key(county));
    const rgb = word ? parseHex(fillAt(word) ?? '') : null;
    if (!rgb) {
      missing.push(county);
      continue;
    }
    let nearest: { name: string; distance: number } | null = null;
    for (const l of legend) {
      const distance = colourDistance(rgb, l.rgb);
      if (nearest === null || distance < nearest.distance) nearest = { name: l.name, distance };
    }
    if (!nearest) {
      missing.push(county);
      continue;
    }
    if (nearest.distance > MAX_COLOUR_DISTANCE) doubtful.push(county);
    zones.get(nearest.name)?.counties.push(county);
  }
  for (const zone of zones.values()) zone.counties.sort((a, b) => a.localeCompare(b));
  return { zones: [...zones.values()], missing, doubtful };
}

type Rgb = readonly [number, number, number];

function parseHex(hex: string): Rgb | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m?.[1] && m[2] && m[3] ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
}

function colourDistance(a: Rgb, b: Rgb): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Case- and space-insensitive name key ("McIntosh" = "Mcintosh", "DeKalb" = "Dekalb"). */
function key(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

function boxArea(shape: FilledShape): number {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of shape.rings) {
    for (const [x, y] of ring) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return maxX < minX ? Infinity : (maxX - minX) * (maxY - minY);
}

/** Even-odd point-in-polygon over every ring (holes included). */
function contains(shape: FilledShape, x: number, y: number): boolean {
  let inside = false;
  for (const ring of shape.rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const pi = ring[i];
      const pj = ring[j];
      if (!pi || !pj) continue;
      const [xi, yi] = pi;
      const [xj, yj] = pj;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}
