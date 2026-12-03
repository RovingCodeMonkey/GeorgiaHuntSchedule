/**
 * Filled vector shapes and placed words of one PDF page (pdf.js operator list, no rendering),
 * for reading colour-coded maps. Coordinates are PDF user space, the same as text items.
 */
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PdfError } from '../../domain/errors.js';
import type { FilledShape, PlacedWord } from '../../domain/zone-map.js';

type Matrix = readonly [number, number, number, number, number, number];
type Point = readonly [number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** Path-painting operators that fill. */
const FILLS: ReadonlySet<number> = new Set([
  OPS.fill,
  OPS.eoFill,
  OPS.fillStroke,
  OPS.eoFillStroke,
  OPS.closeFillStroke,
  OPS.closeEOFillStroke,
]);

/** pdf.js path data ops inside `constructPath` (its `DrawOPS`). */
const MOVE_TO = 0;
const LINE_TO = 1;
const CURVE_TO = 2;
const QUADRATIC_CURVE_TO = 3;
const CLOSE_PATH = 4;

export interface PageShapes {
  readonly shapes: FilledShape[];
  readonly words: PlacedWord[];
}

export async function readPageShapes(bytes: Uint8Array, pageNumber: number): Promise<PageShapes> {
  const task = getDocument({ data: bytes.slice(), disableFontFace: true, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(pageNumber);
    const ops = await page.getOperatorList();
    const text = await page.getTextContent();
    const words: PlacedWord[] = [];
    for (const item of text.items) {
      if (!('str' in item) || item.str.trim() === '') continue;
      const [, , , , x = 0, y = 0] = item.transform as number[];
      // The baseline is at y; a third of the height up is inside the letters.
      words.push({ text: item.str.trim(), x: x + item.width / 2, y: y + item.height / 3 });
    }
    return { shapes: filledShapes(ops.fnArray, ops.argsArray as unknown[]), words };
  } catch (err) {
    throw new PdfError(`Failed to read the shapes on page ${String(pageNumber)}`, { cause: err });
  } finally {
    await task.destroy();
  }
}

function filledShapes(fnArray: readonly number[], argsArray: readonly unknown[]): FilledShape[] {
  const shapes: FilledShape[] = [];
  const stack: { ctm: Matrix; fill: string | null }[] = [];
  let ctm: Matrix = IDENTITY;
  let fill: string | null = null;

  for (const [i, fn] of fnArray.entries()) {
    const args = argsArray[i];
    switch (fn) {
      case OPS.save:
        stack.push({ ctm, fill });
        break;
      case OPS.restore:
        ({ ctm, fill } = stack.pop() ?? { ctm, fill });
        break;
      case OPS.transform:
        if (isMatrix(args)) ctm = multiply(ctm, args);
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push({ ctm, fill });
        const matrix = Array.isArray(args) ? (args[0] as unknown) : null;
        if (isMatrix(matrix)) ctm = multiply(ctm, matrix);
        break;
      }
      case OPS.paintFormXObjectEnd:
        ({ ctm, fill } = stack.pop() ?? { ctm, fill });
        break;
      case OPS.setFillRGBColor:
        fill = Array.isArray(args) && typeof args[0] === 'string' ? args[0].toLowerCase() : null;
        break;
      case OPS.setFillGray:
      case OPS.setFillCMYKColor:
      case OPS.setFillColorN:
        fill = null; // not a map colour
        break;
      case OPS.constructPath: {
        if (fill === null || !Array.isArray(args)) break;
        const [op, paths] = args as [unknown, unknown];
        const data = Array.isArray(paths) ? (paths[0] as unknown) : null;
        if (typeof op !== 'number' || !FILLS.has(op) || !isNumberArray(data)) break;
        const rings = toRings(data, ctm);
        if (rings.length > 0) shapes.push({ fill, rings });
        break;
      }
      default:
        break;
    }
  }
  return shapes;
}

function toRings(data: ArrayLike<number>, ctm: Matrix): Point[][] {
  const rings: Point[][] = [];
  let ring: Point[] = [];
  const at = (k: number): Point => apply(ctm, data[k] ?? 0, data[k + 1] ?? 0);
  for (let k = 0; k < data.length;) {
    const op = data[k++];
    if (op === MOVE_TO) {
      if (ring.length > 0) rings.push(ring);
      ring = [at(k)];
      k += 2;
    } else if (op === LINE_TO) {
      ring.push(at(k));
      k += 2;
    } else if (op === CURVE_TO) {
      ring.push(at(k + 4)); // the end point is enough to test containment
      k += 6;
    } else if (op === QUADRATIC_CURVE_TO) {
      ring.push(at(k + 2));
      k += 4;
    } else if (op === CLOSE_PATH) {
      continue;
    } else {
      break; // unknown op: stop reading this path
    }
  }
  if (ring.length > 0) rings.push(ring);
  return rings.filter((r) => r.length >= 3);
}

function isMatrix(value: unknown): value is Matrix {
  return isNumberArray(value) && value.length === 6;
}

function isNumberArray(value: unknown): value is ArrayLike<number> {
  return (
    (Array.isArray(value) && value.every((v) => typeof v === 'number')) ||
    value instanceof Float32Array ||
    value instanceof Float64Array
  );
}

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function apply(m: Matrix, x: number, y: number): Point {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}
