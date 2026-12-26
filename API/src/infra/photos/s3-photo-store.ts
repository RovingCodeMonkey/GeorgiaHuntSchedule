/**
 * Streaming S3 implementation of `PhotoStore` using `aws4fetch` (same dependency as `s3-source-archive.ts`).
 * Uploads stream straight from a sanitized temp file with known `Content-Length` and `X-Amz-Content-Sha256`;
 * downloads return `response.body` straight through — never `arrayBuffer()`.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { AwsClient } from 'aws4fetch';
import { UpstreamError } from '../../domain/errors.js';
import { isPhotoKey, thumbKey, type PhotoStore } from '../../domain/photos.js';

export interface TripPhotosBucketConfig {
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

const REGION = 'us-east-1';
const TIMEOUT_MS = 45_000;
const ATTEMPTS = 4;
const FIRST_PAUSE_MS = 200;
const EMPTY_SHA256 = createHash('sha256').update(new Uint8Array()).digest('hex');

export interface S3PhotoStoreOptions {
  readonly send?: (request: Request) => Promise<Response>;
  readonly pauseMs?: number;
}

function isPassing(status: number): boolean {
  return status === 409 || status === 429 || status >= 500;
}

function decodeXmlEntities(text: string): string {
  return text
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'");
}

function reasonOf(status: number, bodyText: string): string {
  const code = /<Code>(\w+)<\/Code>/.exec(bodyText)?.[1];
  return `${String(status)}${code ? ` ${code}` : ''}`;
}

export function s3PhotoStore(config: TripPhotosBucketConfig, options: S3PhotoStoreOptions = {}): PhotoStore {
  const send = options.send ?? ((request: Request) => fetch(request));
  const pauseMs = options.pauseMs ?? FIRST_PAUSE_MS;
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: 's3',
    region: REGION,
  });

  const baseUrl = `https://${config.bucket}.s3.${REGION}.amazonaws.com`;

  const withRetry = async (label: string, run: (signal: AbortSignal) => Promise<Response>): Promise<Response> => {
    const deadline = AbortSignal.timeout(TIMEOUT_MS);
    for (let attempt = 1; ; attempt++) {
      let failure: string;
      let cause: unknown;
      try {
        const res = await run(deadline);
        if (!isPassing(res.status)) return res;
        failure = reasonOf(res.status, await res.text().catch(() => ''));
      } catch (err) {
        failure = err instanceof Error ? err.message : String(err);
        cause = err;
      }
      if (attempt === ATTEMPTS || deadline.aborted) {
        throw new UpstreamError(`S3 photo store failed to ${label}: ${failure}`, { cause });
      }
      await sleep(pauseMs * 4 ** (attempt - 1));
    }
  };

  const deleteOne = async (objectKey: string): Promise<void> => {
    if (!isPhotoKey(objectKey)) throw new Error(`Invalid photo key: ${objectKey}`);
    const res = await withRetry(`delete ${objectKey}`, async (signal) => {
      const request = await client.sign(`${baseUrl}/${objectKey}`, {
        method: 'DELETE',
        headers: { 'X-Amz-Content-Sha256': EMPTY_SHA256 },
        signal,
      });
      return send(request);
    });
    if (res.status !== 200 && res.status !== 204 && res.status !== 404) {
      throw new UpstreamError(
        `S3 did not delete ${objectKey}: ${reasonOf(res.status, await res.text().catch(() => ''))}`,
      );
    }
    await res.body?.cancel().catch(() => undefined);
  };

  return {
    async putFromFile(key, filePath, size, sha256Hex) {
      if (!isPhotoKey(key)) throw new Error(`Invalid photo key: ${key}`);
      const res = await withRetry(`store ${key}`, async (signal) => {
        const body = Readable.toWeb(createReadStream(filePath)) as unknown as NonNullable<RequestInit['body']>;
        const request = await client.sign(`${baseUrl}/${key}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'image/jpeg',
            'Content-Length': String(size),
            'X-Amz-Content-Sha256': sha256Hex,
          },
          body,
          // Node fetch requires duplex: 'half' when sending a streaming Request body.
          ...({ duplex: 'half' } as Record<string, unknown>),
          signal,
        });
        return send(request);
      });
      if (res.status !== 200 && res.status !== 201) {
        throw new UpstreamError(`S3 did not store ${key}: ${reasonOf(res.status, await res.text().catch(() => ''))}`);
      }
      await res.body?.cancel().catch(() => undefined);
    },

    async getStream(key) {
      if (!isPhotoKey(key)) return null;
      const res = await withRetry(`fetch ${key}`, async (signal) => {
        const request = await client.sign(`${baseUrl}/${key}`, {
          method: 'GET',
          headers: { 'X-Amz-Content-Sha256': EMPTY_SHA256 },
          signal,
        });
        return send(request);
      });
      if (res.status === 404) {
        await res.body?.cancel().catch(() => undefined);
        return null;
      }
      if (res.status !== 200 || !res.body) {
        throw new UpstreamError(`S3 did not return ${key}: ${reasonOf(res.status, await res.text().catch(() => ''))}`);
      }
      const rawLength = Number(res.headers.get('content-length') ?? '0');
      return { stream: res.body, size: Number.isFinite(rawLength) && rawLength > 0 ? rawLength : 0 };
    },

    async delete(storageKey) {
      await deleteOne(storageKey);
      await deleteOne(thumbKey(storageKey));
    },

    async deleteObject(objectKey) {
      await deleteOne(objectKey);
    },

    async listKeys() {
      const results: { readonly key: string; readonly lastModified: Date }[] = [];
      let token: string | null = null;
      do {
        const params = new URLSearchParams({ 'list-type': '2', prefix: 'photos/' });
        if (token) params.set('continuation-token', token);
        const res = await withRetry('list photos', async (signal) => {
          const request = await client.sign(`${baseUrl}/?${params.toString()}`, {
            method: 'GET',
            headers: { 'X-Amz-Content-Sha256': EMPTY_SHA256 },
            signal,
          });
          return send(request);
        });
        const xml = await res.text();
        if (res.status !== 200) {
          throw new UpstreamError(`S3 did not list photos: ${reasonOf(res.status, xml)}`);
        }
        for (const match of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
          const block = match[1] ?? '';
          const rawKey = /<Key>([\s\S]*?)<\/Key>/.exec(block)?.[1];
          const rawDate = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block)?.[1];
          if (!rawKey) continue;
          const key = decodeXmlEntities(rawKey);
          const lastModified = rawDate ? new Date(decodeXmlEntities(rawDate)) : new Date(0);
          results.push({ key, lastModified });
        }
        const truncated = xml.includes('<IsTruncated>true</IsTruncated>');
        const nextToken = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1];
        token = truncated && nextToken ? decodeXmlEntities(nextToken) : null;
      } while (token !== null);
      return results;
    },
  };
}
