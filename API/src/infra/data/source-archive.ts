/**
 * The raw source archive in a folder (`SOURCE_ARCHIVE_DIR`, git-ignored under `data/`): developers,
 * tests and e2e. Production will use S3 behind the same port (admin data-sources plan, step 3).
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ARCHIVE_KEY_PATTERN, archiveKey, type SourceArchive } from '../../domain/data-sources.js';

export function folderSourceArchive(dir: string): SourceArchive {
  const pathOf = (key: string): string => {
    if (!ARCHIVE_KEY_PATTERN.test(key)) throw new Error(`Not an archive key: ${key}`);
    return join(dir, ...key.split('/'));
  };
  return {
    async put(sourceKey, bytes, ext) {
      const key = archiveKey(sourceKey, createHash('sha256').update(bytes).digest('hex'), ext);
      const path = pathOf(key);
      try {
        await stat(path);
        return key; // already there: same content, same name
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
      await mkdir(dirname(path), { recursive: true });
      const partial = `${path}.partial`;
      await writeFile(partial, bytes);
      await rename(partial, path);
      return key;
    },

    async get(key) {
      if (!ARCHIVE_KEY_PATTERN.test(key)) return null;
      try {
        return new Uint8Array(await readFile(pathOf(key)));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw err;
      }
    },
  };
}
