/** What an upload costs the server, by the way it is sent. What is cleaned out of a photo is in `test/domain/photos.test.ts`. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type * as Files from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sanitizeUploadToTempFile } from '../../../src/infra/photos/stream-sanitize.js';

let writes = 0;
vi.mock('node:fs/promises', async (original) => {
  const files = await original<typeof Files>();
  return {
    ...files,
    open: async (...args: Parameters<typeof files.open>) => {
      const file = await files.open(...args);
      const write = file.writeFile.bind(file);
      file.writeFile = (...what) => {
        writes += 1;
        return write(...what);
      };
      return file;
    },
  };
});

const dir = mkdtempSync(join(tmpdir(), 'ga-sanitize-'));
beforeEach(() => {
  writes = 0;
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const segment = (marker: number, payload: readonly number[]): number[] => [
  0xff,
  marker,
  (payload.length + 2) >> 8,
  (payload.length + 2) & 0xff,
  ...payload,
];

/** A small photo with `scan` bytes of picture. */
function photo(scan: number): Uint8Array {
  const head = [
    0xff,
    0xd8,
    ...segment(0xdb, [0, ...Array<number>(64).fill(1)]),
    ...segment(0xc0, [8, 0, 1, 0, 1, 1, 1, 0x11, 0]),
    ...segment(0xda, [1, 1, 0, 0, 0x3f, 0]),
  ];
  const out = new Uint8Array(head.length + scan + 2);
  out.set(head);
  // Never 0xFF, which would mean something.
  for (let i = 0; i < scan; i += 1) out[head.length + i] = i % 251;
  out.set([0xff, 0xd9], head.length + scan);
  return out;
}

function sentIn(bytes: Uint8Array, size: number): ReadableStream<Uint8Array> {
  let from = 0;
  return new ReadableStream({
    pull(controller) {
      controller.enqueue(bytes.slice(from, from + size));
      from += size;
      if (from >= bytes.length) controller.close();
    },
  });
}

describe('an upload', () => {
  it.each([1, 700, 64 * 1024, 200_000])(
    'sent in pieces of %i bytes comes out whole, in as few writes as its size needs',
    async (size) => {
      const bytes = photo(150_000);
      const file = await sanitizeUploadToTempFile(sentIn(bytes, size), 1_000_000, dir);
      expect(Buffer.compare(readFileSync(file.filePath), bytes)).toBe(0);
      expect(file.bytes).toBe(bytes.length);
      // Three blocks of 64 KB.
      expect(writes).toBeLessThanOrEqual(3);
      await file.cleanup();
    },
  );
});
