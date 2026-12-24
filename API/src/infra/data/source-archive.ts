/**
 * The raw source archive: S3 when `SOURCE_ARCHIVE_BUCKET` is set (production), else a folder
 * (`SOURCE_ARCHIVE_DIR`, git-ignored under `data/`) for developers, tests and e2e.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { AppConfig } from '../../config/env.js';
import { archiveKey, isArchiveKey, seedKey, type SourceArchive } from '../../domain/data-sources.js';
import { s3SourceArchive } from './s3-source-archive.js';

/** The archive the settings name. Everything that needs one (server, commands, worker threads) makes it here. */
export function createSourceArchive(config: Pick<AppConfig, 'sourceArchiveDir' | 'sourceBucket'>): SourceArchive {
  const folder = folderSourceArchive(config.sourceArchiveDir);
  return config.sourceBucket ? withOlderFiles(s3SourceArchive(config.sourceBucket), folder) : folder;
}

/** Still finds the files that were stored in the folder before the bucket was set. */
export function withOlderFiles(archive: SourceArchive, folder: SourceArchive): SourceArchive {
  return { ...archive, get: async (key) => (await archive.get(key)) ?? folder.get(key) };
}

export function folderSourceArchive(dir: string): SourceArchive {
  const root = resolve(dir);
  const pathOf = (key: string): string => {
    const target = resolve(join(root, ...key.split('/')));
    if (!target.startsWith(`${root}${sep}`)) throw new Error(`Archive path escapes root: ${key}`);
    return target;
  };

  /** Writes beside the file, then renames, so nobody reads half of one. */
  const write = async (path: string, bytes: Uint8Array | string): Promise<void> => {
    await mkdir(dirname(path), { recursive: true });
    const partial = `${path}.${String(process.pid)}.${randomUUID()}.partial`;
    try {
      await writeFile(partial, bytes);
      await rename(partial, path);
    } catch (err) {
      await unlink(partial).catch(() => undefined);
      throw err;
    }
  };

  /** Writes the file unless it is there already (keys name their content, so it is the same file). */
  const writeOnce = async (key: string, bytes: Uint8Array): Promise<void> => {
    if (!isArchiveKey(key)) throw new Error(`Not an archive key: ${key}`);
    const path = pathOf(key);
    try {
      await stat(path);
      return; // already there: same content, same name
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    try {
      await write(path, bytes);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST' && code !== 'EPERM' && code !== 'EACCES') throw err;
      await stat(path); // Another concurrent writer placed the same content-addressed file.
    }
  };

  const read = async (key: string): Promise<Uint8Array<ArrayBuffer> | null> => {
    try {
      return new Uint8Array(await readFile(pathOf(key)));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  };

  return {
    async put(sourceKey, bytes, ext) {
      const key = archiveKey(sourceKey, createHash('sha256').update(bytes).digest('hex'), ext);
      await writeOnce(key, bytes);
      return key;
    },
    putAt: writeOnce,
    get: (key) => (isArchiveKey(key) ? read(key) : Promise.resolve(null)),
    async putSeed(name, text) {
      await write(pathOf(seedKey(name)), text);
    },
    async getSeed(name) {
      const bytes = await read(seedKey(name));
      return bytes && new TextDecoder().decode(bytes);
    },
  };
}
