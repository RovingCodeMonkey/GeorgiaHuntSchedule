import { describe, expect, it } from 'vitest';
import { buildZipBlob, crc32, splitPhotoChunks } from '../../src/trips/photoZip';

describe('photoZip', () => {
  it('computes standard IEEE CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('splits 120 photos into chunks of 50, 50, and 20', () => {
    const items = Array.from({ length: 120 }, (_, i) => i + 1);
    const chunks = splitPhotoChunks(items);
    expect(chunks.map((c) => c.length)).toEqual([50, 50, 20]);
  });

  it('builds a valid STORE-mode PKZIP archive with exact bytes and filenames', async () => {
    const jpeg1 = new Uint8Array([0xff, 0xd8, 0x01, 0x02, 0xff, 0xd9]);
    const jpeg2 = new Uint8Array([0xff, 0xd8, 0xaa, 0xbb, 0xcc, 0xff, 0xd9]);
    const blob = buildZipBlob([
      { name: '2026-12-27-001.jpg', bytes: jpeg1 },
      { name: '2026-12-27-002.jpg', bytes: jpeg2 },
    ]);
    const buf = new Uint8Array(await blob.arrayBuffer());
    const dv = new DataView(buf.buffer);

    // Local file header 1
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    const nameLen1 = dv.getUint16(26, true);
    const name1 = new TextDecoder().decode(buf.subarray(30, 30 + nameLen1));
    expect(name1).toBe('2026-12-27-001.jpg');
    expect(buf.subarray(30 + nameLen1, 30 + nameLen1 + jpeg1.length)).toEqual(jpeg1);

    // End of central directory at tail
    const eocdPos = buf.length - 22;
    expect(dv.getUint32(eocdPos, true)).toBe(0x06054b50);
    expect(dv.getUint16(eocdPos + 10, true)).toBe(2); // total entries
    const cdOffset = dv.getUint32(eocdPos + 16, true);
    expect(dv.getUint32(cdOffset, true)).toBe(0x02014b50); // central dir header
  });
});
