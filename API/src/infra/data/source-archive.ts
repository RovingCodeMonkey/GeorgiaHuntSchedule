/**
 * The raw source archive in a folder (`SOURCE_ARCHIVE_DIR`, git-ignored under `data/`): developers,
 * tests and e2e. Production will use S3 behind the same port (admin data-sources plan, step 3).
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { archiveKey, isArchiveKey, type SourceArchive } from '../../domain/data-sources.js';

export function folderSourceArchive(dir: string): SourceArchive {
  const root = resolve(dir);
  const pathOf = (key: string): string => {
    if (!isArchiveKey(key)) throw new Error(`Not an archive key: ${key}`);
    const target = resolve(join(root, ...key.split('/')));
    if (!target.startsWith(`${root}${sep}`)) throw new Error(`Archive path escapes root: ${key}`);
    return target;
  };

  /** Writes the file unless it is there already (keys name their content, so it is the same file). */
  const writeOnce = async (key: string, bytes: Uint8Array): Promise<void> => {
    const path = pathOf(key);
    try {
      await stat(path);
      return; // already there: same content, same name
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    await mkdir(dirname(path), { recursive: true });
    const partial = `${path}.${String(process.pid)}.${randomUUID()}.partial`;
    try {
      await writeFile(partial, bytes);
      try {
        await rename(partial, path);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'EEXIST' || code === 'EPERM' || code === 'EACCES') {
          await stat(path); // Another concurrent writer placed the same content-addressed file.
          await unlink(partial).catch(() => undefined);
          return;
        }
        throw err;
      }
    } catch (err) {
      await unlink(partial).catch(() => undefined);
      throw err;
    }
  };

  return {
    async put(sourceKey, bytes, ext) {
      const key = archiveKey(sourceKey, createHash('sha256').update(bytes).digest('hex'), ext);
      await writeOnce(key, bytes);
      return key;
    },

    async putAt(key, bytes) {
      await writeOnce(key, bytes);
    },

    async get(key) {
      if (!isArchiveKey(key)) return null;
      try {
        return new Uint8Array(await readFile(pathOf(key)));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw err;
      }
    },
  };
}
