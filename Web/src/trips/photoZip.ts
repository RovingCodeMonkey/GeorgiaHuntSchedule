/**
 * Zero-dependency STORE-mode PKZIP builder and chunked sequential downloader for trip photos.
 * Dynamically imported only when the user opens "Save photos", keeping the main and trip bundles small.
 * Downloads in chunks of 50 photos to avoid exhausting Mobile Safari memory.
 */
import { PHOTO_ZIP_CHUNK_SIZE } from '@ga-hunts/api/photos';
import type { TripPhotoListItemDto } from '@ga-hunts/api/rpc';
import { tripFetch } from '../api/client';

const encoder = new TextEncoder();

/** Standard IEEE 802.3 CRC-32 lookup table. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc = (CRC_TABLE[(crc ^ b) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** Builds a valid uncompressed (STORE) PKZIP archive Blob from in-memory files. */
export function buildZipBlob(files: readonly ZipEntryInput[]): Blob {
  const parts: BlobPart[] = [];
  const centralDir: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(file.bytes);
    const size = file.bytes.length;

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lh = new DataView(localHeader.buffer);
    lh.setUint32(0, 0x04034b50, true); // Local file header signature
    lh.setUint16(4, 20, true); // Version needed to extract (2.0)
    lh.setUint16(6, 0x0800, true); // UTF-8 flag
    lh.setUint16(8, 0, true); // Compression method: STORE
    lh.setUint16(10, 0, true); // Mod time
    lh.setUint16(12, 0x5421, true); // Mod date (2022-01-01)
    lh.setUint32(14, crc, true);
    lh.setUint32(18, size, true);
    lh.setUint32(22, size, true);
    lh.setUint16(26, nameBytes.length, true);
    lh.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    // Central directory header (46 bytes + name)
    const cdHeader = new Uint8Array(46 + nameBytes.length);
    const cd = new DataView(cdHeader.buffer);
    cd.setUint32(0, 0x02014b50, true); // Central directory signature
    cd.setUint16(4, 20, true); // Version made by
    cd.setUint16(6, 20, true); // Version needed
    cd.setUint16(8, 0x0800, true); // UTF-8 flag
    cd.setUint16(10, 0, true); // STORE
    cd.setUint16(12, 0, true);
    cd.setUint16(14, 0x5421, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, size, true);
    cd.setUint32(24, size, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint16(30, 0, true);
    cd.setUint16(32, 0, true);
    cd.setUint16(34, 0, true);
    cd.setUint16(36, 0, true);
    cd.setUint32(38, 0, true);
    cd.setUint32(42, offset, true);
    cdHeader.set(nameBytes, 46);

    parts.push(localHeader);
    // Copy view into a standalone ArrayBuffer-backed Uint8Array for strict BlobPart typing.
    parts.push(new Uint8Array(file.bytes));
    centralDir.push(cdHeader);
    offset += localHeader.length + size;
  }

  let cdSize = 0;
  for (const cd of centralDir) {
    parts.push(new Uint8Array(cd));
    cdSize += cd.length;
  }

  // End of central directory record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);
  parts.push(eocd);

  return new Blob(parts, { type: 'application/zip' });
}

export function splitPhotoChunks<T>(items: readonly T[], chunkSize = PHOTO_ZIP_CHUNK_SIZE): (readonly T[])[] {
  const chunks: (readonly T[])[] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

function safeFileName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'trip-photos';
}

export async function downloadPhotoZipChunk(
  tripId: number,
  tripName: string,
  photos: readonly TripPhotoListItemDto[],
  partIndex: number,
  totalParts: number,
  onProgress: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const entries: ZipEntryInput[] = [];
  for (let i = 0; i < photos.length; i++) {
    const photo = photos[i];
    if (!photo) continue;
    const response = await tripFetch(`/api/trips/${String(tripId)}/photos/${String(photo.id)}`, { signal });
    if (!response.ok) {
      throw new Error(`Could not download photo ${String(photo.id)}`);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const datePart = photo.at.slice(0, 10);
    const num = String(i + 1).padStart(3, '0');
    entries.push({ name: `${datePart}-${num}-${String(photo.id)}.jpg`, bytes });
    onProgress(i + 1, photos.length);
  }
  const zip = buildZipBlob(entries);
  const url = URL.createObjectURL(zip);
  try {
    const suffix = totalParts > 1 ? `-part-${String(partIndex + 1)}-of-${String(totalParts)}` : '';
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeFileName(tripName)}-photos${suffix}.zip`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 10_000);
  }
}
