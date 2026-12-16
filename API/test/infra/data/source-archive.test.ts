import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { folderSourceArchive } from '../../../src/infra/data/source-archive.js';

describe('folderSourceArchive', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
    dirs.length = 0;
  });

  it('handles concurrent puts for identical content without partial-file races', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ga-archive-test-'));
    dirs.push(dir);
    const archive = folderSourceArchive(dir);
    const payload = new TextEncoder().encode('{"test":true}');

    const keys = await Promise.all(Array.from({ length: 8 }, () => archive.put('land-outlines', payload, 'json')));
    expect(new Set(keys).size).toBe(1);
    const key = keys[0] ?? '';
    expect(await archive.get(key)).toEqual(payload);

    const files = await readdir(join(dir, 'raw', 'land-outlines'));
    expect(files.some((f) => f.endsWith('.partial'))).toBe(false);
    expect(files).toHaveLength(1);
  });

  it('returns null on unknown valid keys and rejects invalid keys on put', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ga-archive-test-'));
    dirs.push(dir);
    const archive = folderSourceArchive(dir);

    expect(await archive.get('../secret')).toBeNull();
    await expect(archive.put('bad/key' as never, new Uint8Array([1]), 'json')).rejects.toThrow();
  });
});
