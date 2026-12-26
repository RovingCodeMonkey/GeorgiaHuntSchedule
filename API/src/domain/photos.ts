/**
 * Trip photos: constants, storage port, validation schemas, and a strict bounded streaming JPEG sanitizer.
 * Pure TypeScript (no Node `fs`, canvas, or sharp), shared with the Web as `@ga-hunts/api/photos`.
 *
 * The sanitizer parses JPEG markers before SOS (0xFF 0xDA) using at most ~66 KB of buffer memory, strips all
 * metadata segments (APP1 EXIF/GPS/XMP, APP2–APP15, COM) while preserving only the EXIF Orientation tag (1–8)
 * inside a minimal freshly built 30-byte APP1 block, then streams the entropy-coded scan data straight through
 * while enforcing `maxBytes` and checking for a trailing EOI (0xFF 0xD9).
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

const MAX_PRE_SOS_MARKERS = 256;
const MAX_SEGMENT_PAYLOAD = 65_535;
const MAX_TIFF_ENTRIES = 128;
const EXIF_HEADER = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]); // "Exif\0\0"

/** Keep: APP0 (JFIF), DQT, DHT, DRI, and SOF markers (excluding JPG/DHT/DAC). */
function isKeptSegmentMarker(marker: number): boolean {
  if (marker === 0xe0 || marker === 0xdb || marker === 0xc4 || marker === 0xdd) return true;
  return isSofMarker(marker);
}

function isSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function isStandaloneMarker(marker: number): boolean {
  return marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7);
}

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
  | 'sos_len_hi'
  | 'sos_len_lo'
  | 'sos_payload'
  | 'scan';

/**
 * Creates a strict, bounded streaming JPEG sanitizer.
 * Enforces `totalInputBytes <= maxBytes`, verifies SOI/SOF/SOS/EOI, drops APP1–APP15 & COM metadata,
 * and preserves only EXIF Orientation (values 2–8) in a freshly synthesized minimal APP1 segment.
 */
export function createJpegSanitizer(maxBytes: number): JpegSanitizer {
  let state: ParserState = 'soi';
  let totalInput = 0;
  let markersSeen = 0;
  let hasSof = false;
  let orientationEmitted = false;

  const soiBuf: number[] = [];
  let currentMarker = 0;
  let lenHi = 0;
  let segLen = 0;
  let segBuf: Uint8Array | null = null;
  let segPos = 0;

  let scanLastByte = -1;
  let seenEoi = false;

  const appendSosByte = (b: number, out: Uint8Array[]): void => {
    if (!segBuf) return;
    segBuf[segPos++] = b;
    if (segPos === segLen) {
      out.push(segBuf);
      segBuf = null;
      state = 'scan';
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
          const rest = chunk.subarray(i);
          for (const b of rest) {
            if (seenEoi) {
              // Reject trailing data after EOI (prevents appended polyglot payloads).
              throw new InvalidPhotoError('That file isn’t a valid JPEG photo');
            }
            if (scanLastByte === 0xff && b === 0xd9) {
              seenEoi = true;
            }
            scanLastByte = b;
          }
          out.push(rest);
          break;
        }

        const b = chunk[i++] ?? 0;

        if (state === 'soi') {
          soiBuf.push(b);
          if (soiBuf.length === 2) {
            if (soiBuf[0] !== 0xff || soiBuf[1] !== 0xd8) {
              throw new InvalidPhotoError('That file isn’t a JPEG photo');
            }
            out.push(new Uint8Array([0xff, 0xd8]));
            state = 'marker_ff';
          }
          continue;
        }

        if (state === 'marker_ff') {
          if (b !== 0xff) throw new InvalidPhotoError('That file isn’t a valid JPEG photo');
          state = 'marker_code';
          continue;
        }

        if (state === 'marker_code') {
          if (b === 0xff) continue; // JPEG fill byte before marker code
          if (b === 0x00 || b === 0xd8) throw new InvalidPhotoError('That file isn’t a valid JPEG photo');
          if (b === 0xd9) {
            // EOI before any scan data is invalid.
            throw new InvalidPhotoError('That file isn’t a valid JPEG photo');
          }
          markersSeen += 1;
          if (markersSeen > MAX_PRE_SOS_MARKERS) {
            throw new InvalidPhotoError('That file isn’t a valid JPEG photo');
          }
          currentMarker = b;
          if (isStandaloneMarker(b)) {
            out.push(new Uint8Array([0xff, b]));
            state = 'marker_ff';
          } else if (b === 0xda) {
            if (!hasSof) throw new InvalidPhotoError('That file isn’t a valid JPEG photo');
            state = 'sos_len_hi';
          } else {
            state = 'len_hi';
          }
          continue;
        }

        if (state === 'len_hi') {
          lenHi = b;
          state = 'len_lo';
          continue;
        }

        if (state === 'len_lo') {
          segLen = (lenHi << 8) | b;
          if (segLen < 2 || segLen > MAX_SEGMENT_PAYLOAD) {
            throw new InvalidPhotoError('That file isn’t a valid JPEG photo');
          }
          const payloadLen = segLen - 2;
          if (isSofMarker(currentMarker)) hasSof = true;

          const keep = isKeptSegmentMarker(currentMarker);
          const inspectApp1 = currentMarker === 0xe1 && !orientationEmitted;

          if (keep || inspectApp1) {
            const total = keep ? payloadLen + 4 : payloadLen;
            segBuf = new Uint8Array(total);
            if (keep) {
              segBuf[0] = 0xff;
              segBuf[1] = currentMarker;
              segBuf[2] = lenHi;
              segBuf[3] = b;
              segPos = 4;
            } else {
              segPos = 0;
            }
          } else {
            // Discard dropped metadata segment bytes without buffering.
            segBuf = null;
            segPos = 0;
          }

          if (payloadLen === 0) {
            if (keep && segBuf) out.push(segBuf);
            segBuf = null;
            state = 'marker_ff';
          } else {
            segLen = payloadLen;
            state = 'seg_payload';
          }
          continue;
        }

        if (state === 'seg_payload') {
          const available = chunk.length - (i - 1);
          const need = segLen - (segBuf && isKeptSegmentMarker(currentMarker) ? segPos - 4 : segPos);
          const take = Math.min(available, need);
          const slice = chunk.subarray(i - 1, i - 1 + take);
          i = i - 1 + take;

          if (segBuf) {
            segBuf.set(slice, segPos);
          }
          segPos += take;

          const done = isKeptSegmentMarker(currentMarker) ? segPos - 4 === segLen : segPos === segLen;
          if (done) {
            if (isKeptSegmentMarker(currentMarker) && segBuf) {
              out.push(segBuf);
            } else if (currentMarker === 0xe1 && !orientationEmitted && segBuf) {
              const orientation = extractExifOrientation(segBuf);
              if (orientation !== null && orientation >= 2 && orientation <= 8) {
                out.push(buildOrientationApp1(orientation));
                orientationEmitted = true;
              }
            }
            segBuf = null;
            segPos = 0;
            state = 'marker_ff';
          }
          continue;
        }

        if (state === 'sos_len_hi') {
          lenHi = b;
          state = 'sos_len_lo';
          continue;
        }

        if (state === 'sos_len_lo') {
          const totalLen = (lenHi << 8) | b;
          if (totalLen < 6 || totalLen > MAX_SEGMENT_PAYLOAD) {
            throw new InvalidPhotoError('That file isn’t a valid JPEG photo');
          }
          segLen = totalLen + 2;
          segBuf = new Uint8Array(segLen);
          segBuf[0] = 0xff;
          segBuf[1] = 0xda;
          segBuf[2] = lenHi;
          segBuf[3] = b;
          segPos = 4;
          state = 'sos_payload';
          continue;
        }

        appendSosByte(b, out);
      }

      return out;
    },

    finish() {
      if (state !== 'scan' || !hasSof || !seenEoi) {
        throw new InvalidPhotoError('That file isn’t a valid JPEG photo');
      }
      return [];
    },
  };
}
