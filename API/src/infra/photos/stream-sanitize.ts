/**
 * Streams an incoming HTTP upload body through `createJpegSanitizer` straight to a temp file, computing
 * SHA-256 and output byte size on the fly so photo uploads never buffer the whole image in RAM.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, unlink } from 'node:fs/promises';
import { once } from 'node:events';
import { join } from 'node:path';
import { createJpegSanitizer, InvalidPhotoError } from '../../domain/photos.js';

export interface SanitizedTempFile {
  readonly filePath: string;
  readonly bytes: number;
  readonly sha256: string;
  cleanup(): Promise<void>;
}

export async function sanitizeUploadToTempFile(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  tempDir: string,
): Promise<SanitizedTempFile> {
  if (!body) throw new InvalidPhotoError('No photo was sent');
  await mkdir(tempDir, { recursive: true });
  const filePath = join(tempDir, `.upload-${randomUUID()}.jpg`);
  const out = createWriteStream(filePath, { flags: 'wx' });
  const hash = createHash('sha256');
  const sanitizer = createJpegSanitizer(maxBytes);
  const reader = body.getReader();
  let bytes = 0;

  const writeChunk = async (chunk: Uint8Array): Promise<void> => {
    if (chunk.length === 0) return;
    hash.update(chunk);
    bytes += chunk.length;
    if (!out.write(chunk)) await once(out, 'drain');
  };

  const cleanup = async (): Promise<void> => {
    await unlink(filePath).catch(() => undefined);
  };

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const piece of sanitizer.push(value)) {
        await writeChunk(piece);
      }
    }
    for (const piece of sanitizer.finish()) {
      await writeChunk(piece);
    }
    out.end();
    await once(out, 'finish');
    return { filePath, bytes, sha256: hash.digest('hex'), cleanup };
  } catch (err) {
    out.destroy();
    await reader.cancel().catch(() => undefined);
    await cleanup();
    throw err;
  } finally {
    reader.releaseLock();
  }
}
