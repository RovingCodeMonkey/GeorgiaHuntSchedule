/**
 * Local folder implementation of `PhotoStore` (development, tests, and e2e).
 * Streams files from disk with zero full-file buffering.
 */
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readdir, rename, stat, unlink } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { isPhotoKey, thumbKey, type PhotoStore } from '../../domain/photos.js';

export function folderPhotoStore(dir: string): PhotoStore {
  const root = resolve(dir);
  const pathOf = (key: string): string => {
    if (!isPhotoKey(key)) throw new Error(`Invalid photo key: ${key}`);
    const target = resolve(join(root, ...key.split('/')));
    if (!target.startsWith(`${root}${sep}`)) throw new Error(`Photo path escapes root: ${key}`);
    return target;
  };

  const removeOne = async (key: string): Promise<void> => {
    try {
      await unlink(pathOf(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  };

  return {
    async putFromFile(key, filePath) {
      const target = pathOf(key);
      await mkdir(dirname(target), { recursive: true });
      try {
        await rename(filePath, target);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
        await copyFile(filePath, target);
        await unlink(filePath).catch(() => undefined);
      }
    },

    async getStream(key) {
      if (!isPhotoKey(key)) return null;
      const target = pathOf(key);
      try {
        const info = await stat(target);
        const nodeStream = createReadStream(target);
        return { stream: Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>, size: info.size };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw err;
      }
    },

    async delete(storageKey) {
      await removeOne(storageKey);
      await removeOne(thumbKey(storageKey));
    },

    async deleteObject(objectKey) {
      await removeOne(objectKey);
    },

    async listKeys() {
      const photosDir = join(root, 'photos');
      let entries: string[];
      try {
        entries = await readdir(photosDir);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw err;
      }
      const out: { readonly key: string; readonly lastModified: Date }[] = [];
      for (const name of entries) {
        const key = `photos/${name}`;
        if (!isPhotoKey(key)) continue;
        try {
          const info = await stat(join(photosDir, name));
          if (info.isFile()) out.push({ key, lastModified: info.mtime });
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
        }
      }
      return out;
    },
  };
}
