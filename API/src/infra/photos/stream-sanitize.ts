/**
 * Streams an incoming HTTP upload body through `createJpegSanitizer` straight to a temp file, computing
 * SHA-256 and output byte size on the fly so photo uploads never buffer the whole image in RAM.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createJpegSanitizer, InvalidPhotoError } from '../../domain/photos.js';

export interface SanitizedTempFile {
  readonly filePath: string;
  readonly bytes: number;
  readonly sha256: string;
  cleanup(): Promise<void>;
}

/** Where uploads wait on the server's disk while they are cleaned. */
export const uploadTempDir = (tripPhotosDir: string): string => join(tripPhotosDir, '.tmp');

const UPLOAD_FILE_RE = /^\.upload-[0-9a-f-]+\.jpg$/;
/** No upload takes this long (`PHOTO_UPLOAD_TIMEOUT_MS`): an older file was left by a server that stopped mid-upload. */
export const LEFT_UPLOAD_MS = 60 * 60_000;

/** Deletes the files that uploads left behind. Answers how many. */
export async function clearLeftUploads(tempDir: string, now: Date, signal?: AbortSignal): Promise<number> {
  const names = await readdir(tempDir).catch((err: unknown) => {
    // Nobody has uploaded a photo yet.
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  });
  let deleted = 0;
  for (const name of names) {
    if (signal?.aborted) break;
    if (!UPLOAD_FILE_RE.test(name)) continue;
    const path = join(tempDir, name);
    try {
      if ((await stat(path)).mtimeMs > now.getTime() - LEFT_UPLOAD_MS) continue;
      await unlink(path);
      deleted += 1;
    } catch (err) {
      // Its own upload just ended.
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }
  return deleted;
}

/** What is collected before it is cleaned and written: the sender chooses how small the pieces are that come in. */
const COLLECT_BYTES = 64 * 1024;

export async function sanitizeUploadToTempFile(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  tempDir: string,
): Promise<SanitizedTempFile> {
  if (!body) throw new InvalidPhotoError('No photo was sent');
  await mkdir(tempDir, { recursive: true });
  const filePath = join(tempDir, `.upload-${randomUUID()}.jpg`);
  // Not a write stream: one that is given up before its file is open makes the file afterwards, and nobody deletes it.
  const out = await open(filePath, 'wx');
  const hash = createHash('sha256');
  const sanitizer = createJpegSanitizer(maxBytes);
  const reader = body.getReader();
  let bytes = 0;

  // One write for each block, however many pieces the sanitizer made of it.
  const write = async (pieces: readonly Uint8Array[]): Promise<void> => {
    const chunk = pieces.length === 1 && pieces[0] ? pieces[0] : Buffer.concat(pieces);
    if (chunk.length === 0) return;
    hash.update(chunk);
    bytes += chunk.length;
    await out.writeFile(chunk);
  };

  const cleanup = async (): Promise<void> => {
    await unlink(filePath).catch(() => undefined);
  };

  try {
    const block = new Uint8Array(COLLECT_BYTES);
    let held = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (let from = 0; from < value.length;) {
        const part = value.subarray(from, from + block.length - held);
        block.set(part, held);
        held += part.length;
        from += part.length;
        if (held < block.length) break;
        await write(sanitizer.push(block));
        held = 0;
      }
    }
    await write(sanitizer.push(block.subarray(0, held)));
    await write(sanitizer.finish());
    await out.close();
    return { filePath, bytes, sha256: hash.digest('hex'), cleanup };
  } catch (err) {
    await out.close().catch(() => undefined);
    await reader.cancel().catch(() => undefined);
    await cleanup();
    throw err;
  } finally {
    reader.releaseLock();
  }
}
