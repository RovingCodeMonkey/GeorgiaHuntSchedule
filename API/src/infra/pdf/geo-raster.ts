/**
 * Reads a georeferenced map PDF (a GeoPDF, ISO 32000-2's `/VP` viewport with a `/Measure` of type
 * `GEO`, as ArcMap exports them) whose map is a raster image: the image over the viewport as RGB
 * pixels, a function from pixel corners to longitude and latitude, the page's words and its filled
 * vector shapes (the legend's swatches). For the Corps of Engineers' hunting maps
 * (`services/corps-maps.ts`).
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from 'pdf-lib';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { GeoMapPage, GeoRaster, MapImage } from '../../domain/corps-areas.js';
import { PdfError } from '../../domain/errors.js';
import { fitAffine, type Pair } from '../../lib/affine.js';
import { readPageShapes } from './page-shapes.js';

type Matrix = readonly [number, number, number, number, number, number];

/** Corner fits worse than this (about 10 m) are refused: not a plain map frame. */
const MAX_FIT_RESIDUAL_DEG = 0.0001;
/** An image counts as part of the map when it lies inside the viewport, give or take this (points). */
const FRAME_SLACK = 1;

/** The viewport's frame in page points and its corner fit to longitude and latitude. */
interface Viewport {
  /** [x1, y1, x2, y2] as written: the corners LPTS's (0, 0) and (1, 1) stand for. */
  readonly bbox: readonly [number, number, number, number];
  readonly gpts: readonly Pair[];
  readonly lpts: readonly Pair[];
}

export async function readGeoMap(bytes: Uint8Array): Promise<GeoMapPage> {
  const viewport = await readViewport(bytes);
  const [bx1, by1, bx2, by2] = viewport.bbox;
  // GPTS are latitude, longitude pairs; LPTS are fractions of the frame.
  const fit = fitAffine(
    viewport.lpts,
    viewport.gpts.map(([lat, lon]) => [lon, lat] as const),
  );
  if (fit.maxResidual > MAX_FIT_RESIDUAL_DEG) {
    throw new PdfError(`The map's corner points don't fit a plain frame (off by ${fit.maxResidual.toFixed(6)}°)`);
  }
  const pageToLonLat = (px: number, py: number): [number, number] =>
    fit.apply((px - bx1) / (bx2 - bx1), (py - by1) / (by2 - by1));

  const task = getDocument({ data: bytes.slice(), disableFontFace: true, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const images = await placedImages(page);
    const [left, right] = [Math.min(bx1, bx2), Math.max(bx1, bx2)];
    const [bottom, top] = [Math.min(by1, by2), Math.max(by1, by2)];
    const inFrame = images.filter(({ ctm }) => {
      const xs = [ctm[4], ctm[4] + ctm[0]];
      const ys = [ctm[5], ctm[5] + ctm[3]];
      return (
        Math.min(...xs) >= left - FRAME_SLACK &&
        Math.max(...xs) <= right + FRAME_SLACK &&
        Math.min(...ys) >= bottom - FRAME_SLACK &&
        Math.max(...ys) <= top + FRAME_SLACK
      );
    });
    if (inFrame.length === 0) throw new PdfError('The map frame holds no image');
    const frame = { left, right, bottom, top };
    const raster = sample(inFrame, frame, pageToLonLat);
    const { shapes, words } = await readPageShapes(bytes, 1);
    return { raster, frame, words, swatches: shapes };
  } catch (err) {
    if (err instanceof PdfError) throw err;
    throw new PdfError('Failed to read the map image', { cause: err });
  } finally {
    await task.destroy();
  }
}

/**
 * A map without georeferencing as pixels: a PDF page's images over their joint frame, or a JPEG or PNG
 * file as it is (wrapped in a one-page PDF, so pdf.js decodes it as it decodes the maps). Pixel
 * corners are what a fit's control points name (`lib/affine.ts`).
 */
export async function readMapImage(bytes: Uint8Array): Promise<MapImage> {
  const pdfBytes = isPdf(bytes) ? bytes : await wrapImage(bytes);
  const task = getDocument({ data: pdfBytes.slice(), disableFontFace: true, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const images = await placedImages(page);
    if (images.length === 0) throw new PdfError('The map holds no image');
    const xs = images.flatMap(({ ctm }) => [ctm[4], ctm[4] + ctm[0]]);
    const ys = images.flatMap(({ ctm }) => [ctm[5], ctm[5] + ctm[3]]);
    const frame = { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
    const { width, height, rgb } = sample(images, frame, () => [0, 0]);
    return { width, height, rgb };
  } catch (err) {
    if (err instanceof PdfError) throw err;
    throw new PdfError('Failed to read the map image', { cause: err });
  } finally {
    await task.destroy();
  }
}

function isPdf(bytes: Uint8Array): boolean {
  return new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
}

/** A JPEG or PNG on a page its own size: one point per pixel. */
async function wrapImage(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50;
  if (!jpeg && !png) throw new PdfError('Not a PDF, JPEG or PNG file');
  const image = jpeg ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
  doc.addPage([image.width, image.height]).drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
  return doc.save();
}

async function readViewport(bytes: Uint8Array): Promise<Viewport> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const page = doc.getPages()[0];
  const viewports = page?.node.lookupMaybe(PDFName.of('VP'), PDFArray);
  const found: Viewport[] = [];
  for (let i = 0; i < (viewports?.size() ?? 0); i++) {
    const vp = viewports?.lookupMaybe(i, PDFDict);
    const measure = vp?.lookupMaybe(PDFName.of('Measure'), PDFDict);
    const bbox = numbers(vp?.lookupMaybe(PDFName.of('BBox'), PDFArray));
    const gpts = pairs(numbers(measure?.lookupMaybe(PDFName.of('GPTS'), PDFArray)));
    const lpts = pairs(numbers(measure?.lookupMaybe(PDFName.of('LPTS'), PDFArray)));
    const [x1, y1, x2, y2] = bbox;
    if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) continue;
    if (gpts.length < 3 || gpts.length !== lpts.length) continue;
    found.push({ bbox: [x1, y1, x2, y2], gpts, lpts });
  }
  // The main map is the largest georeferenced frame.
  const size = (v: Viewport): number => Math.abs((v.bbox[2] - v.bbox[0]) * (v.bbox[3] - v.bbox[1]));
  const main = found.sort((a, b) => size(b) - size(a))[0];
  if (!main) throw new PdfError('Not a georeferenced map: the page has no viewport with corner coordinates');
  return main;
}

function numbers(array: PDFArray | undefined): number[] {
  if (!array) return [];
  return array.asArray().flatMap((v) => (v instanceof PDFNumber ? [v.asNumber()] : []));
}

function pairs(values: readonly number[]): Pair[] {
  const out: Pair[] = [];
  for (let i = 0; i + 1 < values.length; i += 2) out.push([values[i] ?? 0, values[i + 1] ?? 0]);
  return out;
}

interface DecodedImage {
  readonly width: number;
  readonly height: number;
  /** pdf.js `ImageKind`: 2 = RGB, 3 = RGBA. */
  readonly kind: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}

interface PlacedImage {
  readonly image: DecodedImage;
  /** Maps the image's unit square onto the page. */
  readonly ctm: Matrix;
}

type PdfPage = Awaited<ReturnType<Awaited<ReturnType<typeof getDocument>['promise']>['getPage']>>;

async function placedImages(page: PdfPage): Promise<PlacedImage[]> {
  const ops = await page.getOperatorList();
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  const placed: { id: string; ctm: Matrix }[] = [];
  for (const [i, fn] of ops.fnArray.entries()) {
    const args = ops.argsArray[i] as unknown[] | null;
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform && isMatrix(args)) ctm = multiply(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      const matrix = args?.[0];
      if (isMatrix(matrix)) ctm = multiply(ctm, matrix);
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.paintImageXObject && typeof args?.[0] === 'string') placed.push({ id: args[0], ctm });
  }
  const out: PlacedImage[] = [];
  for (const p of placed) {
    const objs = p.id.startsWith('g_') ? page.commonObjs : page.objs;
    const image = await new Promise<unknown>((resolve) => {
      objs.get(p.id, resolve);
    });
    if (isImage(image) && (image.kind === 2 || image.kind === 3)) out.push({ image, ctm: p.ctm });
  }
  return out;
}

/** One pixel per image pixel over the images' frame; each pixel samples the image covering its centre. */
function sample(
  images: readonly PlacedImage[],
  frame: { left: number; right: number; bottom: number; top: number },
  pageToLonLat: (px: number, py: number) => [number, number],
): GeoRaster {
  const widest = Math.max(...images.map((p) => p.image.width / Math.abs(p.ctm[0])));
  const scale = widest; // pixels per point
  const width = Math.round((frame.right - frame.left) * scale);
  const height = Math.round((frame.top - frame.bottom) * scale);
  const rgb = new Uint8Array(width * height * 3).fill(255);
  for (let row = 0; row < height; row++) {
    const py = frame.top - (row + 0.5) / scale;
    for (let col = 0; col < width; col++) {
      const px = frame.left + (col + 0.5) / scale;
      for (const { image, ctm } of images) {
        const [a, , , d, e, f] = ctm;
        const u = (px - e) / a;
        const v = (py - f) / d;
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        // Image rows run from the top of its unit square (v = 1) down.
        const ix = Math.floor(u * image.width);
        const iy = Math.floor((1 - v) * image.height);
        const step = image.kind === 3 ? 4 : 3;
        const k = (iy * image.width + ix) * step;
        const o = (row * width + col) * 3;
        rgb[o] = image.data[k] ?? 255;
        rgb[o + 1] = image.data[k + 1] ?? 255;
        rgb[o + 2] = image.data[k + 2] ?? 255;
        break;
      }
    }
  }
  const toLonLat = (x: number, y: number): [number, number] =>
    pageToLonLat(frame.left + x / scale, frame.top - y / scale);
  return { width, height, rgb, toLonLat };
}

function isImage(value: unknown): value is DecodedImage {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<DecodedImage>;
  return typeof v.width === 'number' && typeof v.height === 'number' && typeof v.kind === 'number' && !!v.data;
}

function isMatrix(value: unknown): value is Matrix {
  return Array.isArray(value) && value.length === 6 && value.every((v) => typeof v === 'number');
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
