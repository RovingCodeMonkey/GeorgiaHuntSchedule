/**
 * Unit tests for the strict bounded streaming JPEG sanitizer (`domain/photos.ts`):
 * - strips APP1 EXIF GPS, camera model, XMP, COM, and APP2 ICC
 * - preserves EXIF Orientation (2–8) inside a minimal freshly synthesized APP1 block
 * - drops APP1 completely when Orientation is 1 or absent
 * - strips metadata between scans too, and thumbnails; refuses pixel bombs, second frames and endless scans
 * - rejects non-JPEG bytes, truncated streams, missing SOF, trailing polyglot data, and oversized streams
 */
import { describe, expect, it } from 'vitest';
import {
  createJpegSanitizer,
  extractExifOrientation,
  InvalidPhotoError,
  MAX_PHOTO_DIM,
  PhotoTooLargeError,
} from '../../src/domain/photos.js';

function concat(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const a of arrays) {
    out.set(a, pos);
    pos += a.length;
  }
  return out;
}

function segment(marker: number, payload: Uint8Array): Uint8Array {
  const len = payload.length + 2;
  const header = new Uint8Array([0xff, marker, (len >> 8) & 0xff, len & 0xff]);
  return concat(header, payload);
}

/** Builds an APP1 Exif payload with optional Orientation, GPS IFD marker bytes, and camera model text. */
function exifApp1(options: {
  readonly orientation?: number;
  readonly gpsText?: string;
  readonly model?: string;
}): Uint8Array {
  const entries: Uint8Array[] = [];
  const extras: number[] = [];

  const pushEntry = (tag: number, type: number, count: number, valueBytes: Uint8Array) => {
    const e = new Uint8Array(12);
    const dv = new DataView(e.buffer);
    dv.setUint16(0, tag, false); // big-endian
    dv.setUint16(2, type, false);
    dv.setUint32(4, count, false);
    e.set(valueBytes, 8);
    entries.push(e);
  };

  if (options.orientation !== undefined) {
    pushEntry(0x0112, 3, 1, new Uint8Array([0x00, options.orientation, 0x00, 0x00]));
  }
  if (options.gpsText) {
    // Store bogus GPS bytes inside payload after IFD0
    for (const ch of options.gpsText) extras.push(ch.charCodeAt(0));
    pushEntry(0x8825, 4, 1, new Uint8Array([0x00, 0x00, 0x00, 0x00]));
  }
  if (options.model) {
    const m = new TextEncoder().encode(options.model);
    for (const b of m) extras.push(b);
    pushEntry(0x0110, 2, m.length, new Uint8Array([0x00, 0x00, 0x00, 0x00]));
  }

  const header = new Uint8Array([
    0x45,
    0x78,
    0x69,
    0x66,
    0x00,
    0x00, // Exif\0\0
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0x00,
    0x00,
    0x00,
    0x08, // MM, 42, IFD0 offset 8
    (entries.length >> 8) & 0xff,
    entries.length & 0xff,
  ]);
  const nextIfd = new Uint8Array([0x00, 0x00, 0x00, 0x00]);
  return segment(0xe1, concat(header, ...entries, nextIfd, new Uint8Array(extras)));
}

/** Minimal valid Baseline JPEG (1×1) with optional extra pre-SOS segments and trailing bytes. */
function makeJpeg(extraSegments: Uint8Array[] = [], trailing: Uint8Array = new Uint8Array()): Uint8Array {
  const soi = new Uint8Array([0xff, 0xd8]);
  // Minimal APP0 JFIF
  const app0 = segment(
    0xe0,
    new Uint8Array([0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]),
  );
  // Minimal DQT (65 bytes)
  const dqtPayload = new Uint8Array(65);
  dqtPayload.fill(1, 1);
  const dqt = segment(0xdb, dqtPayload);
  // Minimal SOF0 (1×1, 1 component)
  const sof0 = segment(0xc0, new Uint8Array([0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00]));
  // Minimal SOS (1 component)
  const sos = segment(0xda, new Uint8Array([0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]));
  const scan = new Uint8Array([0x00, 0xff, 0xd9]);
  return concat(soi, app0, ...extraSegments, dqt, sof0, sos, scan, trailing);
}

function sanitizeBytes(input: Uint8Array, maxBytes = 1024 * 1024, chunkSize = 17): Uint8Array {
  const sanitizer = createJpegSanitizer(maxBytes);
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < input.length; i += chunkSize) {
    chunks.push(...sanitizer.push(input.subarray(i, i + chunkSize)));
  }
  chunks.push(...sanitizer.finish());
  return concat(...chunks);
}

function findApp1Payloads(jpeg: Uint8Array): Uint8Array[] {
  const found: Uint8Array[] = [];
  let i = 2;
  while (i + 3 < jpeg.length) {
    if (jpeg[i] !== 0xff) break;
    const marker = jpeg[i + 1] ?? 0;
    if (marker === 0xda) break;
    const len = ((jpeg[i + 2] ?? 0) << 8) | (jpeg[i + 3] ?? 0);
    if (marker === 0xe1) found.push(jpeg.subarray(i + 4, i + 2 + len));
    i += 2 + len;
  }
  return found;
}

describe('streaming JPEG sanitizer', () => {
  it('strips GPS, camera model, XMP, APP2 ICC, and COM while preserving EXIF Orientation=6', () => {
    const gpsSecret = 'GPS_SECRET_30.7612_-84.8701';
    const modelSecret = 'iPhone 17 Pro Max';
    const xmp = segment(0xe1, new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0<secret>home</secret>'));
    const icc = segment(0xe2, new TextEncoder().encode('ICC_PROFILE_SECRET'));
    const com = segment(0xfe, new TextEncoder().encode('COMMENT_SECRET'));
    const input = makeJpeg([exifApp1({ orientation: 6, gpsText: gpsSecret, model: modelSecret }), xmp, icc, com]);

    // Test tiny chunks (17 bytes) to exercise cross-chunk state transitions.
    const output = sanitizeBytes(input, 1024 * 1024, 17);
    const asText = new TextDecoder('latin1').decode(output);

    expect(asText).not.toContain(gpsSecret);
    expect(asText).not.toContain(modelSecret);
    expect(asText).not.toContain('ICC_PROFILE_SECRET');
    expect(asText).not.toContain('COMMENT_SECRET');
    expect(asText).not.toContain('adobe.com');

    const app1s = findApp1Payloads(output);
    expect(app1s).toHaveLength(1);
    const firstApp1 = app1s[0];
    if (!firstApp1) throw new Error('expected APP1 payload');
    expect(extractExifOrientation(firstApp1)).toBe(6);
    expect(output[0]).toBe(0xff);
    expect(output[1]).toBe(0xd8);
    expect(output.at(-2)).toBe(0xff);
    expect(output.at(-1)).toBe(0xd9);
  });

  it('drops APP1 completely when Orientation is 1 or absent', () => {
    const orient1 = makeJpeg([exifApp1({ orientation: 1, gpsText: 'SECRET_COORD' })]);
    const out1 = sanitizeBytes(orient1);
    expect(findApp1Payloads(out1)).toHaveLength(0);
    expect(new TextDecoder('latin1').decode(out1)).not.toContain('SECRET_COORD');

    const noOrient = makeJpeg([exifApp1({ gpsText: 'SECRET_COORD_2' })]);
    const out2 = sanitizeBytes(noOrient);
    expect(findApp1Payloads(out2)).toHaveLength(0);
  });

  it('rejects non-JPEG bytes, missing SOF, truncated EOF, and trailing polyglot bytes', () => {
    expect(() => sanitizeBytes(new TextEncoder().encode('\x89PNG\r\n\x1a\nfake'))).toThrow(InvalidPhotoError);
    expect(() => sanitizeBytes(new TextEncoder().encode('<html>not a photo</html>'))).toThrow(InvalidPhotoError);

    // Missing EOI
    const valid = makeJpeg();
    expect(() => sanitizeBytes(valid.subarray(0, valid.length - 2))).toThrow(InvalidPhotoError);

    // Trailing data after EOI
    const polyglot = makeJpeg([], new TextEncoder().encode('PK\x03\x04hidden'));
    expect(() => sanitizeBytes(polyglot)).toThrow(InvalidPhotoError);

    // Missing SOF before SOS
    const noSof = concat(
      new Uint8Array([0xff, 0xd8]),
      segment(0xda, new Uint8Array([0x01, 0x01, 0x00, 0x00, 0x3f, 0x00])),
      new Uint8Array([0x00, 0xff, 0xd9]),
    );
    expect(() => sanitizeBytes(noSof)).toThrow(InvalidPhotoError);
  });

  it('throws PhotoTooLargeError mid-stream as soon as maxBytes is exceeded', () => {
    const sanitizer = createJpegSanitizer(100);
    const big = new Uint8Array(150);
    big[0] = 0xff;
    big[1] = 0xd8;
    expect(() => sanitizer.push(big)).toThrow(PhotoTooLargeError);
  });

  it('handles EOI split across chunk boundary', () => {
    const jpeg = makeJpeg();
    const sanitizer = createJpegSanitizer(1024);
    sanitizer.push(jpeg.subarray(0, jpeg.length - 1)); // ends on 0xFF
    sanitizer.push(jpeg.subarray(jpeg.length - 1)); // starts on 0xD9
    expect(() => sanitizer.finish()).not.toThrow();
  });

  /** A frame header saying `width` × `height`. */
  const sof = (marker: number, width: number, height: number): Uint8Array =>
    segment(
      marker,
      new Uint8Array([0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x01, 0x01, 0x11, 0x00]),
    );
  const sosHeader = segment(0xda, new Uint8Array([0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]));
  const SOI = new Uint8Array([0xff, 0xd8]);
  const EOI = new Uint8Array([0xff, 0xd9]);
  const latin1 = (bytes: Uint8Array): string => new TextDecoder('latin1').decode(bytes);

  it('strips metadata between the scans of a progressive photo, and keeps the scans byte for byte', () => {
    // A stuffed 0xFF and a restart marker are data: neither ends the scan.
    const scanOne = new Uint8Array([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]);
    const scanTwo = new Uint8Array([0x78, 0xff, 0x00, 0xff, 0xd7, 0x9a]);
    const table = segment(0xc4, new Uint8Array(20).fill(3));
    const frame = sof(0xc2, 8, 8);
    const secrets = [
      exifApp1({ orientation: 6, gpsText: 'GPS_AFTER_SCAN' }),
      segment(0xe1, new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0XMP_AFTER_SCAN')),
      segment(0xfe, new TextEncoder().encode('COMMENT_AFTER_SCAN')),
      segment(0xe0, new TextEncoder().encode('JFXX\0THUMB_AFTER_SCAN')),
    ];
    const input = concat(SOI, frame, sosHeader, scanOne, ...secrets, table, sosHeader, scanTwo, ...secrets, EOI);
    const clean = concat(SOI, frame, sosHeader, scanOne, table, sosHeader, scanTwo, EOI);

    // Every chunk size, so that each marker is split at each of its bytes.
    for (let chunk = 1; chunk <= 32; chunk++) {
      expect(sanitizeBytes(input, 1024 * 1024, chunk), `chunks of ${String(chunk)}`).toEqual(clean);
    }
    expect(sanitizeBytes(input, 1024 * 1024, input.length)).toEqual(clean);
  });

  it('refuses a small file that claims a huge picture, no height, or a second frame', () => {
    const photo = (...frames: Uint8Array[]): Uint8Array =>
      concat(SOI, ...frames, sosHeader, new Uint8Array([0x00]), EOI);

    expect(() => sanitizeBytes(photo(sof(0xc0, 1600, 1600)))).not.toThrow();
    expect(() => sanitizeBytes(photo(sof(0xc0, 65_535, 65_535)))).toThrow(InvalidPhotoError);
    expect(() => sanitizeBytes(photo(sof(0xc0, MAX_PHOTO_DIM + 1, 1)))).toThrow(InvalidPhotoError);
    // Both sides are allowed, their product isn't.
    expect(() => sanitizeBytes(photo(sof(0xc2, MAX_PHOTO_DIM, MAX_PHOTO_DIM)))).toThrow(InvalidPhotoError);
    expect(() => sanitizeBytes(photo(sof(0xc0, 1600, 0)))).toThrow(InvalidPhotoError);
    expect(() => sanitizeBytes(photo(sof(0xc0, 0, 1600)))).toThrow(InvalidPhotoError);
    expect(() => sanitizeBytes(photo(sof(0xc0, 8, 8), sof(0xc0, 9000, 9000)))).toThrow(InvalidPhotoError);
    // Also a second frame after a scan.
    expect(() =>
      sanitizeBytes(concat(SOI, sof(0xc2, 8, 8), sosHeader, new Uint8Array([0x00]), sof(0xc2, 9000, 9000), EOI)),
    ).toThrow(InvalidPhotoError);
    // A frame header too short to say its size.
    expect(() => sanitizeBytes(photo(segment(0xc0, new Uint8Array([0x08, 0x00]))))).toThrow(InvalidPhotoError);
  });

  it('refuses a photo with endless scans', () => {
    const scan = concat(sosHeader, new Uint8Array([0x00]));
    const photo = (scans: number): Uint8Array =>
      concat(SOI, sof(0xc2, 8, 8), ...Array.from({ length: scans }, () => scan), EOI);
    expect(() => sanitizeBytes(photo(12))).not.toThrow();
    expect(() => sanitizeBytes(photo(100))).toThrow(InvalidPhotoError);
  });

  it('keeps a scan full of fill bytes in one piece, so that a crafted file costs no more than a photo', () => {
    const photo = (pattern: readonly number[], bytes: number): Uint8Array =>
      concat(
        SOI,
        sof(0xc0, 8, 8),
        sosHeader,
        new Uint8Array(bytes).map((_, i) => pattern[i % pattern.length] ?? 0),
        EOI,
      );
    const size = 1_500_000;
    const network = 65_536;
    for (const pattern of [[0xff, 0xff, 0x00], [0xff, 0x00], [0xff, 0xff, 0xff, 0xd0], [0xff]]) {
      const input = photo(pattern, size);
      const sanitizer = createJpegSanitizer(input.length);
      let most = 0;
      for (let i = 0; i < input.length; i += network) {
        most = Math.max(most, sanitizer.push(input.subarray(i, i + network)).length);
      }
      sanitizer.finish();
      expect(most, pattern.join(' ')).toBeLessThan(12);
      // The same however the file is cut up on its way.
      const short = photo(pattern, 60);
      for (let chunk = 1; chunk <= 8; chunk++) expect(sanitizeBytes(short, 1024, chunk)).toEqual(short);
    }
  });

  it('strips the thumbnail inside the JFIF header, and JFXX thumbnails', () => {
    const jfif = concat(
      new Uint8Array([0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02, 0x01, 0x00, 0x48, 0x00, 0x48, 0x03, 0x02]),
      new TextEncoder().encode('THUMBNAIL_PIXELS'),
    );
    const input = concat(
      SOI,
      segment(0xe0, jfif),
      segment(0xe0, new TextEncoder().encode('JFXX\0\x10JFXX_PIXELS')),
      sof(0xc0, 8, 8),
      sosHeader,
      new Uint8Array([0x00]),
      EOI,
    );
    const output = sanitizeBytes(input);
    expect(latin1(output)).not.toContain('PIXELS');
    expect(latin1(output)).not.toContain('JFXX');
    // The rest of the header stays, and says there is no thumbnail.
    expect(output.subarray(2, 20)).toEqual(
      segment(0xe0, new Uint8Array([0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02, 0x01, 0x00, 0x48, 0x00, 0x48, 0, 0])),
    );
  });
});
