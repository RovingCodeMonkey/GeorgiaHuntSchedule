/**
 * Turns a raster mask into polygons along pixel edges, for reading filled areas off a map image
 * (`services/corps-maps.ts`). Pure. Coordinates are pixel corners: x right, y down, (0, 0) the top-left
 * corner of the first pixel.
 */

/** A closed ring of pixel corners, first point not repeated. */
export type PixelRing = [number, number][];

/** One traced region: its outer ring and the holes inside it. */
export interface PixelPolygon {
  readonly outer: PixelRing;
  readonly holes: PixelRing[];
}

/** A mask: `width × height` cells, non-zero = inside, row by row from the top. */
export interface Mask {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/**
 * Morphological closing with a square of side 2r + 1: fills gaps and lines up to 2r pixels wide inside
 * a region (a road or an outline drawn across it) without growing its edge.
 */
export function closeMask(mask: Mask, r: number): Mask {
  if (r <= 0) return mask;
  return { ...mask, data: erode(dilate(mask, r), r).data };
}

function dilate(mask: Mask, r: number): Mask {
  return sweep(mask, r, true);
}

function erode(mask: Mask, r: number): Mask {
  return sweep(mask, r, false);
}

/** A square max (dilate) or min (erode) filter, rows then columns. Outside the mask counts as empty. */
function sweep(mask: Mask, r: number, grow: boolean): Mask {
  const { width: w, height: h } = mask;
  const rows = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const at = (x: number): number => (x < 0 || x >= w ? 0 : (mask.data[y * w + x] ?? 0) === 0 ? 0 : 1);
    for (let x = 0; x < w; x++) rows[y * w + x] = window(at, x, r, grow);
  }
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    const at = (y: number): number => (y < 0 || y >= h ? 0 : (rows[y * w + x] ?? 0));
    for (let y = 0; y < h; y++) out[y * w + x] = window(at, y, r, grow);
  }
  return { width: w, height: h, data: out };
}

function window(at: (i: number) => number, i: number, r: number, grow: boolean): number {
  for (let k = i - r; k <= i + r; k++) {
    const v = at(k);
    if (grow && v === 1) return 1;
    if (!grow && v === 0) return 0;
  }
  return grow ? 0 : 1;
}

/** Directions, clockwise on screen: right, down, left, up. */
const DX: readonly number[] = [1, 0, -1, 0];
const DY: readonly number[] = [0, 1, 0, -1];

/**
 * The regions of a mask as polygons. Each inside cell's sides that face an outside cell become edges,
 * walked clockwise on screen around the inside, so outer rings run clockwise and holes anticlockwise.
 * Where two inside cells touch only at a corner, the walk turns right first, so they stay separate
 * regions (cells connect through their sides only). Straight runs are merged into one segment.
 */
export function traceMask(mask: Mask): PixelPolygon[] {
  const { width: w, height: h } = mask;
  const inside = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < w && y < h && (mask.data[y * w + x] ?? 0) !== 0;
  const cols = w + 1;
  // Up to two edges leave a corner (two at a saddle): bit d of `out` = an unused edge in direction d.
  const out = new Uint8Array(cols * (h + 1));
  const addEdge = (x: number, y: number, d: number): void => {
    const v = y * cols + x;
    out[v] = (out[v] ?? 0) | (1 << d);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!inside(x, y)) continue;
      if (!inside(x, y - 1)) addEdge(x, y, 0);
      if (!inside(x + 1, y)) addEdge(x + 1, y, 1);
      if (!inside(x, y + 1)) addEdge(x + 1, y + 1, 2);
      if (!inside(x - 1, y)) addEdge(x, y + 1, 3);
    }
  }

  const rings: PixelRing[] = [];
  for (let start = 0; start < out.length; start++) {
    while ((out[start] ?? 0) !== 0) {
      const ring: PixelRing = [];
      let x = start % cols;
      let y = Math.floor(start / cols);
      let d = lowestBit(out[start] ?? 0);
      let prev = -1;
      for (;;) {
        const v = y * cols + x;
        out[v] = (out[v] ?? 0) & ~(1 << d);
        if (d !== prev) ring.push([x, y]);
        prev = d;
        x += DX[d] ?? 0;
        y += DY[d] ?? 0;
        const next = y * cols + x;
        const free = out[next] ?? 0;
        // Back at the start (a saddle start keeps its other edge for the next ring).
        if (next === start || free === 0) break;
        // Right turn first, then straight on, then left.
        const turn = [(d + 1) % 4, d, (d + 3) % 4].find((t) => (free & (1 << t)) !== 0);
        if (turn === undefined) break;
        d = turn;
      }
      // The start corner is a vertex only if the walk turns there.
      if (ring.length > 1 && prev === dirFrom(ring[0], ring[1])) ring.shift();
      if (ring.length >= 4) rings.push(ring);
    }
  }

  const outers = rings.filter((r) => signedArea(r) > 0);
  const holes = rings.filter((r) => signedArea(r) < 0);
  const polygons: PixelPolygon[] = outers.map((outer) => ({ outer, holes: [] }));
  // Smallest outer first: a hole belongs to the innermost region around it.
  const bySize = [...polygons].sort((a, b) => signedArea(a.outer) - signedArea(b.outer));
  for (const hole of holes) {
    // A hole's corners lie inside its region's outer ring (on it only where they touch at a corner).
    const owner = bySize.find((p) => hole.some(([hx, hy]) => pointInRing(hx + 0.25, hy + 0.25, p.outer)));
    owner?.holes.push(hole);
  }
  return polygons;
}

function lowestBit(bits: number): number {
  for (let d = 0; d < 4; d++) if ((bits & (1 << d)) !== 0) return d;
  return 0;
}

function dirFrom(a: [number, number] | undefined, b: [number, number] | undefined): number {
  if (!a || !b) return -1;
  const dx = Math.sign(b[0] - a[0]);
  const dy = Math.sign(b[1] - a[1]);
  return [0, 1, 2, 3].find((d) => DX[d] === dx && DY[d] === dy) ?? -1;
}

/** Shoelace area; positive for a ring clockwise on screen (y down). */
export function signedArea(ring: PixelRing): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i] ?? [0, 0];
    const [x2, y2] = ring[(i + 1) % ring.length] ?? [0, 0];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function pointInRing(x: number, y: number, ring: PixelRing): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] ?? [0, 0];
    const [xj, yj] = ring[j] ?? [0, 0];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
