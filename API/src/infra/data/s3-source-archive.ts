/**
 * The raw source archive in S3 (`SOURCE_ARCHIVE_BUCKET`): production, where a rebuild replaces the server's disk.
 * Plain HTTPS requests signed by `aws4fetch`; the app needs three calls, not the AWS SDK. Its key may read and
 * write the bucket but delete nothing (`infra/terraform/base/server-keys.tf`).
 */
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { AwsClient } from 'aws4fetch';
import { archiveKey, isArchiveKey, seedKey, type SourceArchive } from '../../domain/data-sources.js';
import { UpstreamError } from '../../domain/errors.js';

export interface SourceBucketConfig {
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

/** Where the deployment's buckets are (`infra/terraform/base`). */
const REGION = 'us-east-1';
/** One call, its retries included: staff wait for it. */
const TIMEOUT_MS = 45_000;
const ATTEMPTS = 4;
const FIRST_PAUSE_MS = 200;

export interface S3ArchiveOptions {
  /** Sends the signed request (tests: a bucket in memory). */
  readonly send?: (request: Request) => Promise<Response>;
  readonly pauseMs?: number;
}

interface Answer {
  readonly status: number;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

export function s3SourceArchive(config: SourceBucketConfig, options: S3ArchiveOptions = {}): SourceArchive {
  const send = options.send ?? ((request: Request) => fetch(request));
  const pauseMs = options.pauseMs ?? FIRST_PAUSE_MS;
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: 's3',
    region: REGION,
  });

  /** Sends the request and reads the answer, again after a lost connection or an answer that says to; throws UpstreamError. */
  const call = async (
    method: 'GET' | 'PUT',
    key: string,
    body?: Uint8Array<ArrayBuffer>,
    headers: Readonly<Record<string, string>> = {},
  ): Promise<Answer> => {
    const deadline = AbortSignal.timeout(TIMEOUT_MS);
    for (let attempt = 1; ; attempt++) {
      let failure: string;
      let cause: unknown;
      try {
        const request = await client.sign(`https://${config.bucket}.s3.${REGION}.amazonaws.com/${key}`, {
          method,
          // S3 refuses a body that doesn't have this hash, so a file is never stored damaged.
          headers: { ...headers, 'X-Amz-Content-Sha256': sha256(body ?? new Uint8Array()) },
          ...(body ? { body } : {}),
          signal: deadline,
        });
        const response = await send(request);
        const answer = { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) };
        if (!isPassing(answer.status)) return answer;
        failure = reasonOf(answer);
      } catch (err) {
        failure = err instanceof Error ? err.message : String(err);
        cause = err;
      }
      if (attempt === ATTEMPTS || deadline.aborted) {
        throw new UpstreamError(`S3 did not ${method === 'PUT' ? 'store' : 'return'} ${key}: ${failure}`, { cause });
      }
      await sleep(pauseMs * 4 ** (attempt - 1));
    }
  };

  const get = async (key: string): Promise<Uint8Array<ArrayBuffer> | null> => {
    const answer = await call('GET', key);
    if (answer.status === 404) return null;
    if (answer.status !== 200) throw new UpstreamError(`S3 did not return ${key}: ${reasonOf(answer)}`);
    return answer.bytes;
  };

  const put = async (key: string, bytes: Uint8Array, headers: Readonly<Record<string, string>>): Promise<void> => {
    const answer = await call('PUT', key, new Uint8Array(bytes), headers);
    // 412: the key is there already (`If-None-Match`), and a key names its content.
    if (answer.status !== 200 && !(answer.status === 412 && 'If-None-Match' in headers)) {
      throw new UpstreamError(`S3 did not store ${key}: ${reasonOf(answer)}`);
    }
  };

  const putOnce = async (key: string, bytes: Uint8Array): Promise<void> => {
    if (!isArchiveKey(key)) throw new Error(`Not an archive key: ${key}`);
    await put(key, bytes, { 'If-None-Match': '*', 'Content-Type': 'application/octet-stream' });
  };

  return {
    async put(sourceKey, bytes, ext) {
      const key = archiveKey(sourceKey, sha256(bytes), ext);
      await putOnce(key, bytes);
      return key;
    },
    putAt: putOnce,
    get: (key) => (isArchiveKey(key) ? get(key) : Promise.resolve(null)),
    async putSeed(name, text) {
      await put(seedKey(name), new TextEncoder().encode(text), { 'Content-Type': 'application/json; charset=utf-8' });
    },
    async getSeed(name) {
      const bytes = await get(seedKey(name));
      return bytes && new TextDecoder().decode(bytes);
    },
  };
}

/** Worth asking again: too many requests, a fault of S3's, or two writes of one key at the same moment. */
function isPassing(status: number): boolean {
  return status === 409 || status === 429 || status >= 500;
}

/** "403 AccessDenied": S3's own code, without the rest of its answer (which names the key id). */
function reasonOf({ status, bytes }: Answer): string {
  const code = /<Code>(\w+)<\/Code>/.exec(new TextDecoder().decode(bytes))?.[1];
  return `${String(status)}${code ? ` ${code}` : ''}`;
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}
