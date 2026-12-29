/**
 * Trip photos: constants, storage port, validation schemas, and a strict bounded streaming JPEG sanitizer.
 * Pure TypeScript (no Node `fs`, canvas, or sharp), shared with the Web as `@ga-hunts/api/photos`.
 *
 * The sanitizer parses every JPEG marker, also those between the scans of a progressive photo, using at most ~66 KB of
 * buffer memory. It strips all metadata segments (APP1 EXIF/GPS/XMP, APP2–APP15, COM) and embedded thumbnails while
 * preserving only the EXIF Orientation tag (2–8) inside a minimal freshly built APP1 block, streams the entropy-coded scan
 * data straight through, and enforces `maxBytes`, a size in pixels and a trailing EOI (0xFF 0xD9).
 */
import { z } from 'zod';
import { AppError } from './errors.js';

export const MAX_PHOTO_BYTES = 1_572_864; // 1.5 MiB
export const MAX_THUMB_BYTES = 262_144; // 256 KiB
export const MAX_PHOTOS_PER_MESSAGE = 10;
export const MAX_PHOTOS_PER_TRIP = 200;
export const MAX_PHOTO_UPLOADS_PER_HOUR = 60;
export const MAX_PHOTO_ALT = 300;
export const MAX_PHOTO_DIM = 16_000;
/** Pixels in an uploaded file, about 64 MB once a phone opens it. The site itself sends at most 1600 × 1600. */
export const MAX_PHOTO_PIXELS = 16_000_000;
export const PHOTO_FULL_MAX_PX = 1600;
export const PHOTO_THUMB_MAX_PX = 320;
export const SAVE_PHOTOS_NOTICE_DAYS = 7;
export const PHOTO_ZIP_CHUNK_SIZE = 50;
export const PHOTO_CACHE_SECONDS = 86_400;
export const PHOTO_UPLOAD_TIMEOUT_MS = 60_000;

export class InvalidPhotoError extends AppError {
  readonly code = 'VALIDATION_FAILED';
  readonly status = 400;
}

export class PhotoTooLargeError extends AppError {
  readonly code = 'VALIDATION_FAILED';
  readonly status = 413;
}

export const TripPhotoSlotSchema = z.object({
  width: z.number().int().min(1).max(MAX_PHOTO_DIM),
  height: z.number().int().min(1).max(MAX_PHOTO_DIM),
  alt: z.string().trim().max(MAX_PHOTO_ALT).optional(),
});
export type TripPhotoSlot = z.infer<typeof TripPhotoSlotSchema>;

export interface TripPhotoState {
  readonly id: number;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
  readonly ready: boolean;
  readonly bytes: number | null;
}

/** The picture itself, and the small one shown in the messages. */
export type PhotoSize = 'full' | 'thumb';

/** Storage key format: random hex id under `photos/`, optionally `.thumb`. Never exposed to browsers. */
const PHOTO_KEY_RE = /^photos\/[0-9a-f]{32}(?:\.thumb)?$/;
export const isPhotoKey = (key: string): boolean => PHOTO_KEY_RE.test(key);
export const thumbKey = (storageKey: string): string => `${storageKey}.thumb`;

/** Base storage key with any `.thumb` suffix stripped (for orphan sweep comparisons against `trip_photos`). */
export const basePhotoKey = (objectKey: string): string =>
  objectKey.endsWith('.thumb') ? objectKey.slice(0, -'.thumb'.length) : objectKey;

export interface PhotoStore {
  /** Streams a verified local temp file into storage with known Content-Length and SHA-256. */
  putFromFile(key: string, filePath: string, size: number, sha256Hex: string): Promise<void>;
  /** Opens a readable stream for `key`, or returns null when absent. */
  getStream(key: string): Promise<{ readonly stream: ReadableStream<Uint8Array>; readonly size: number } | null>;
  /** Deletes both `${storageKey}` and `${storageKey}.thumb`; treats missing objects as success. */
  delete(storageKey: string): Promise<void>;
  /** Deletes a single object key (used by the weekly orphan sweep and mid-upload race cleanup). */
  deleteObject(objectKey: string): Promise<void>;
  /** Lists all stored object keys under `photos/` with their last modified time. */
  listKeys(): Promise<readonly { readonly key: string; readonly lastModified: Date }[]>;
}

// ---------------------------------------------------------------------------
// Strict bounded streaming JPEG sanitizer
// ---------------------------------------------------------------------------

/** In the whole file, without restart markers. */
const MAX_MARKERS = 256;
/** Each scan makes a phone go over the whole picture again. Progressive photos have about 10. */
const MAX_SCANS = 50;
const MAX_TIFF_ENTRIES = 128;
const EXIF_HEADER = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]); // "Exif\0\0"
const JFIF_HEADER = new Uint8Array([0x4a, 0x46, 0x49, 0x46, 0x00]); // "JFIF\0"

/** DQT, DHT and DRI, which a decoder needs. */
const isKeptTable = (marker: number): boolean => marker === 0xdb || marker === 0xc4 || marker === 0xdd;

function isSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

const isRestartMarker = (marker: number): boolean => marker >= 0xd0 && marker <= 0xd7;

function startsWithBytes(haystack: Uint8Array, prefix: Uint8Array): boolean {
  if (haystack.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (haystack[i] !== prefix[i]) return false;
  }
  return true;
}

/** Extracts TIFF Orientation tag (0x0112) from an APP1 Exif payload, strictly within segment bounds. */
export function extractExifOrientation(payload: Uint8Array): number | null {
  if (!startsWithBytes(payload, EXIF_HEADER)) return null;
  const tiff = payload.subarray(EXIF_HEADER.length);
  if (tiff.length < 8) return null;

  let littleEndian: boolean;
  if (tiff[0] === 0x49 && tiff[1] === 0x49) {
    littleEndian = true;
  } else if (tiff[0] === 0x4d && tiff[1] === 0x4d) {
    littleEndian = false;
  } else {
    return null;
  }

  const readU16 = (offset: number): number => {
    const b0 = tiff[offset] ?? 0;
    const b1 = tiff[offset + 1] ?? 0;
    return littleEndian ? b0 | (b1 << 8) : (b0 << 8) | b1;
  };
  const readU32 = (offset: number): number => {
    const b0 = tiff[offset] ?? 0;
    const b1 = tiff[offset + 1] ?? 0;
    const b2 = tiff[offset + 2] ?? 0;
    const b3 = tiff[offset + 3] ?? 0;
    return littleEndian
      ? (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0
      : ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
  };

  if (readU16(2) !== 42) return null;
  const ifd0 = readU32(4);
  if (ifd0 < 8 || ifd0 + 2 > tiff.length) return null;

  const entryCount = readU16(ifd0);
  if (entryCount > MAX_TIFF_ENTRIES) return null;

  const entriesStart = ifd0 + 2;
  for (let i = 0; i < entryCount; i++) {
    const pos = entriesStart + i * 12;
    if (pos + 12 > tiff.length) return null;
    const tag = readU16(pos);
    if (tag !== 0x0112) continue;
    const type = readU16(pos + 2);
    const count = readU32(pos + 4);
    if (type !== 3 || count !== 1) return null; // SHORT, count 1
    const orientation = readU16(pos + 8);
    return orientation >= 1 && orientation <= 8 ? orientation : null;
  }
  return null;
}

/**
 * Builds a minimal 34-byte APP1 Exif segment carrying only the TIFF header + 1 IFD0 Orientation entry.
 * Total segment after marker `FF E1`: 2-byte length (0x00 0x20 = 32) + 6-byte "Exif\0\0" + 26-byte TIFF.
 */
function buildOrientationApp1(orientation: number): Uint8Array {
  const seg = new Uint8Array(36);
  seg[0] = 0xff;
  seg[1] = 0xe1;
  seg[2] = 0x00;
  seg[3] = 0x22; // 34 bytes including these 2 length bytes
  // "Exif\0\0"
  seg.set(EXIF_HEADER, 4);
  // Big-endian TIFF header ("MM", 0x002A, IFD0 offset 0x00000008)
  seg[10] = 0x4d;
  seg[11] = 0x4d;
  seg[12] = 0x00;
  seg[13] = 0x2a;
  seg[14] = 0x00;
  seg[15] = 0x00;
  seg[16] = 0x00;
  seg[17] = 0x08;
  // IFD0 entry count: 1
  seg[18] = 0x00;
  seg[19] = 0x01;
  // Entry: Tag 0x0112 (Orientation), Type 3 (SHORT), Count 1, Value (orientation in high 16 bits, big-endian)
  seg[20] = 0x01;
  seg[21] = 0x12;
  seg[22] = 0x00;
  seg[23] = 0x03;
  seg[24] = 0x00;
  seg[25] = 0x00;
  seg[26] = 0x00;
  seg[27] = 0x01;
  seg[28] = 0x00;
  seg[29] = orientation & 0xff;
  seg[30] = 0x00;
  seg[31] = 0x00;
  // Next IFD offset: 0 (none)
  seg[32] = 0x00;
  seg[33] = 0x00;
  seg[34] = 0x00;
  seg[35] = 0x00;
  return seg;
}

export interface JpegSanitizer {
  /** Processes one incoming chunk and returns 0 or more sanitized output chunks. */
  push(chunk: Uint8Array): Uint8Array[];
  /** Validates EOF (must have seen SOF, SOS, and trailing EOI 0xFF 0xD9). */
  finish(): Uint8Array[];
}

type ParserState =
  | 'soi'
  | 'marker_ff'
  | 'marker_code'
  | 'len_hi'
  | 'len_lo'
  | 'seg_payload'
  /** Entropy-coded data of a scan. */
  | 'scan'
  /** A 0xFF inside a scan: a stuffed byte, a restart marker, or the end of the scan. */
  | 'scan_ff'
  | 'done';

const invalidPhoto = (): InvalidPhotoError => new InvalidPhotoError('That file isn’t a valid JPEG photo');

/** One segment with its marker and length in front. */
function frameSegment(marker: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(payload.length + 4);
  const len = payload.length + 2;
  out[0] = 0xff;
  out[1] = marker;
  out[2] = len >> 8;
  out[3] = len & 0xff;
  out.set(payload, 4);
  return out;
}

/**
 * A JFIF header (14 bytes) without the thumbnail that may follow it: that small picture is of the original photo, so it
 * could show what an edit took out. Null for anything else in APP0 (such as JFXX, which is only a thumbnail).
 */
function jfifWithoutThumbnail(payload: Uint8Array): Uint8Array | null {
  if (payload.length < 14 || !startsWithBytes(payload, JFIF_HEADER)) return null;
  const header = payload.slice(0, 14);
  header[12] = 0;
  header[13] = 0;
  return header;
}

/** Refuses a frame whose size a phone couldn't open (a small file can claim 65,535 × 65,535 pixels). */
function checkFrame(payload: Uint8Array): void {
  const height = ((payload[1] ?? 0) << 8) | (payload[2] ?? 0);
  const width = ((payload[3] ?? 0) << 8) | (payload[4] ?? 0);
  const components = payload[5] ?? 0;
  if (components < 1 || components > 4 || payload.length !== 6 + components * 3) throw invalidPhoto();
  // A height of 0 means "said later" (DNL), which would get past this check.
  if (height < 1 || width < 1) throw invalidPhoto();
  if (height > MAX_PHOTO_DIM || width > MAX_PHOTO_DIM || height * width > MAX_PHOTO_PIXELS) {
    throw new InvalidPhotoError('That photo has too many pixels');
  }
}

function checkScanHeader(payload: Uint8Array): void {
  const components = payload[0] ?? 0;
  if (components < 1 || components > 4 || payload.length !== 4 + components * 2) throw invalidPhoto();
}

/**
 * Creates a strict, bounded streaming JPEG sanitizer.
 * Enforces `totalInputBytes <= maxBytes` and the frame's size in pixels, verifies SOI/SOF/SOS/EOI, drops APP1–APP15, COM
 * and thumbnails wherever they stand (also between the scans of a progressive photo), and preserves only EXIF Orientation
 * (values 2–8) in a freshly synthesized minimal APP1 segment.
 */
export function createJpegSanitizer(maxBytes: number): JpegSanitizer {
  let state: ParserState = 'soi';
  let totalInput = 0;
  let markersSeen = 0;
  let scansSeen = 0;
  let hasSof = false;
  let jfifEmitted = false;
  let orientationEmitted = false;

  let soiSeen = 0;
  let currentMarker = 0;
  let lenHi = 0;
  /** Payload bytes of the current segment still to come. */
  let segLeft = 0;
  /** The current segment's payload, or null when it is dropped unread. */
  let segBuf: Uint8Array | null = null;
  let segPos = 0;

  /** Whether a segment's payload is needed, to keep it or to read something from it. */
  const isRead = (marker: number): boolean => {
    if (marker === 0xda || isKeptTable(marker) || isSofMarker(marker)) return true;
    if (marker === 0xe0) return !jfifEmitted && scansSeen === 0;
    return marker === 0xe1 && !orientationEmitted && scansSeen === 0;
  };

  /** A whole segment has been read: what goes out in its place. */
  const segmentOut = (marker: number, payload: Uint8Array): Uint8Array | null => {
    if (marker === 0xe0) {
      const header = jfifWithoutThumbnail(payload);
      if (!header) return null;
      jfifEmitted = true;
      return frameSegment(marker, header);
    }
    if (marker === 0xe1) {
      const orientation = extractExifOrientation(payload);
      if (orientation === null || orientation < 2) return null;
      orientationEmitted = true;
      return buildOrientationApp1(orientation);
    }
    if (isSofMarker(marker)) {
      // A second frame could be larger than the one checked.
      if (hasSof) throw invalidPhoto();
      checkFrame(payload);
      hasSof = true;
    }
    if (marker === 0xda) {
      checkScanHeader(payload);
      scansSeen += 1;
      if (scansSeen > MAX_SCANS) throw invalidPhoto();
    }
    return frameSegment(marker, payload);
  };

  const endSegment = (out: Uint8Array[]): void => {
    const piece = segBuf && segmentOut(currentMarker, segBuf);
    if (piece) out.push(piece);
    segBuf = null;
    state = currentMarker === 0xda ? 'scan' : 'marker_ff';
  };

  const startMarker = (marker: number, out: Uint8Array[]): void => {
    if (marker === 0xd9) {
      if (scansSeen === 0) throw invalidPhoto();
      out.push(new Uint8Array([0xff, 0xd9]));
      state = 'done';
      return;
    }
    // 0x00 and restart markers belong inside a scan, and a photo starts once.
    if (marker === 0x00 || marker === 0xd8 || isRestartMarker(marker)) throw invalidPhoto();
    markersSeen += 1;
    if (markersSeen > MAX_MARKERS) throw invalidPhoto();
    if (marker === 0x01) {
      state = 'marker_ff';
      return;
    }
    if (marker === 0xda && !hasSof) throw invalidPhoto();
    currentMarker = marker;
    state = 'len_hi';
  };

  /** Copies scan data from `from` until something other than data ends it. Returns where it stopped. */
  const copyScan = (chunk: Uint8Array, from: number, out: Uint8Array[]): number => {
    let i = from;
    for (;;) {
      const ff = chunk.indexOf(0xff, i);
      if (ff === -1) {
        out.push(chunk.subarray(from));
        return chunk.length;
      }
      const next = chunk[ff + 1];
      if (next === 0x00 || (next !== undefined && isRestartMarker(next))) {
        i = ff + 2;
        continue;
      }
      // Fill bytes stay as they came. Leaving them out would cut the scan in pieces, up to one for every 3 bytes.
      if (next === 0xff) {
        i = ff + 1;
        continue;
      }
      // A marker, or the chunk ends here: the 0xFF waits until what follows it is known.
      if (ff > from) out.push(chunk.subarray(from, ff));
      state = 'scan_ff';
      return ff + 1;
    }
  };

  return {
    push(chunk) {
      if (chunk.length === 0) return [];
      totalInput += chunk.length;
      if (totalInput > maxBytes) {
        throw new PhotoTooLargeError(`Photo exceeds ${String(maxBytes)} bytes`);
      }

      const out: Uint8Array[] = [];
      let i = 0;

      while (i < chunk.length) {
        if (state === 'scan') {
          i = copyScan(chunk, i, out);
          continue;
        }

        if (state === 'seg_payload') {
          const take = Math.min(chunk.length - i, segLeft);
          segBuf?.set(chunk.subarray(i, i + take), segPos);
          segPos += take;
          segLeft -= take;
          i += take;
          if (segLeft === 0) endSegment(out);
          continue;
        }

        const b = chunk[i++] ?? 0;
        switch (state) {
          case 'soi':
            if (b !== (soiSeen === 0 ? 0xff : 0xd8)) throw new InvalidPhotoError('That file isn’t a JPEG photo');
            soiSeen += 1;
            if (soiSeen === 2) {
              out.push(new Uint8Array([0xff, 0xd8]));
              state = 'marker_ff';
            }
            break;
          case 'marker_ff':
            if (b !== 0xff) throw invalidPhoto();
            state = 'marker_code';
            break;
          case 'marker_code':
            // JPEG allows more 0xFF bytes before a marker.
            if (b !== 0xff) startMarker(b, out);
            break;
          case 'scan_ff':
            if (b === 0xff) {
              // The one that waited was fill. This one is looked at with what follows it.
              out.push(new Uint8Array([0xff]));
              state = 'scan';
              i -= 1;
            } else if (b === 0x00 || isRestartMarker(b)) {
              out.push(new Uint8Array([0xff, b]));
              state = 'scan';
            } else {
              startMarker(b, out);
            }
            break;
          case 'len_hi':
            lenHi = b;
            state = 'len_lo';
            break;
          case 'len_lo': {
            const len = (lenHi << 8) | b;
            if (len < 2) throw invalidPhoto();
            segLeft = len - 2;
            segPos = 0;
            segBuf = isRead(currentMarker) ? new Uint8Array(segLeft) : null;
            if (segLeft === 0) endSegment(out);
            else state = 'seg_payload';
            break;
          }
          case 'done':
            // Nothing may follow the photo (prevents appended polyglot payloads).
            throw invalidPhoto();
        }
      }

      return out;
    },

    finish() {
      if (state !== 'done') throw invalidPhoto();
      return [];
    },
  };
}
