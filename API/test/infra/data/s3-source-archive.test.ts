import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SourceArchive } from '../../../src/domain/data-sources.js';
import { UpstreamError } from '../../../src/domain/errors.js';
import { s3SourceArchive } from '../../../src/infra/data/s3-source-archive.js';
import { withOlderFiles } from '../../../src/infra/data/source-archive.js';

const HOST = 'https://practice-sources.s3.us-east-1.amazonaws.com/';
const bytes = new TextEncoder().encode('{"rows":[1]}');
const hash = createHash('sha256').update(bytes).digest('hex');

/** S3's answers, from a map: nothing here reaches AWS. */
describe('s3SourceArchive', () => {
  let bucket: Map<string, Uint8Array>;
  let requests: Request[];
  /** Answers (or lost connections) to give before the bucket's own. */
  let troubles: (() => Response)[];
  let archive: SourceArchive;

  beforeEach(() => {
    bucket = new Map();
    requests = [];
    troubles = [];
    const send = async (request: Request): Promise<Response> => {
      requests.push(request);
      const trouble = troubles.shift();
      if (trouble) return trouble();
      const key = request.url.slice(HOST.length);
      if (request.method === 'PUT') {
        if (request.headers.get('If-None-Match') === '*' && bucket.has(key)) return new Response('', { status: 412 });
        bucket.set(key, new Uint8Array(await request.arrayBuffer()));
        return new Response('');
      }
      const held = bucket.get(key);
      return held ? new Response(new Uint8Array(held)) : answer(404, 'NoSuchKey');
    };
    archive = s3SourceArchive(
      { bucket: 'practice-sources', accessKeyId: 'AKIAPRACTICE', secretAccessKey: 'not-a-real-secret' },
      { send, pauseMs: 0 },
    );
  });

  it('stores a file once per hash and gives it back', async () => {
    const key = await archive.put('bear', bytes, 'json');
    expect(key).toBe(`raw/bear/${hash}.json`);
    expect(await archive.put('bear', bytes, 'json')).toBe(key);
    expect([...bucket.keys()]).toEqual([key]);
    expect(requests.every((r) => r.headers.get('If-None-Match') === '*')).toBe(true);
    expect(await archive.get(key)).toEqual(bytes);
  });

  it('answers null for a missing key, and never asks for one it wouldn’t store', async () => {
    expect(await archive.get(`raw/bear/${hash}.json`)).toBeNull();
    expect(requests).toHaveLength(1);
    expect(await archive.get('../secret')).toBeNull();
    await expect(archive.putAt('elsewhere/file.pdf', bytes)).rejects.toThrow('Not an archive key');
    await expect(archive.putSeed('../hunts.json', '{}')).rejects.toThrow('Not a seed file name');
    expect(requests).toHaveLength(1);
  });

  it('signs each request, with the hash of what it sends', async () => {
    await archive.put('bear', bytes, 'json');
    const headers = requests[0]?.headers;
    expect(headers?.get('X-Amz-Content-Sha256')).toBe(hash);
    expect(headers?.get('Authorization')).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIAPRACTICE\/\d{8}\/us-east-1\/s3\/aws4_request, SignedHeaders=host;if-none-match;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
  });

  it('replaces a seed file', async () => {
    expect(await archive.getSeed('rut-ga.json')).toBeNull();
    await archive.putSeed('rut-ga.json', 'one');
    await archive.putSeed('rut-ga.json', 'two – “2”');
    expect(await archive.getSeed('rut-ga.json')).toBe('two – “2”');
    expect([...bucket.keys()]).toEqual(['seeds/rut-ga.json']);
  });

  it('tries again after a lost connection, a busy S3 and two writes at once, sending the file each time', async () => {
    troubles = [
      () => {
        throw new TypeError('fetch failed');
      },
      () => answer(503, 'SlowDown'),
      () => answer(409, 'ConditionalRequestConflict'),
    ];
    const key = await archive.put('bear', bytes, 'json');
    expect(requests).toHaveLength(4);
    expect(bucket.get(key)).toEqual(bytes);
  });

  it('asks again when the connection ends in the middle of a file', async () => {
    const key = await archive.put('bear', bytes, 'json');
    const cutOff = () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new TypeError('terminated'));
          },
        }),
      );
    troubles = [cutOff];
    expect(await archive.get(key)).toEqual(bytes);
    troubles = Array.from({ length: 4 }, () => cutOff);
    await expect(archive.get(key)).rejects.toThrow(`S3 did not return ${key}: terminated`);
  });

  it('still finds what was in the folder before the bucket was set', async () => {
    const older = { ...archive, get: () => Promise.resolve(bytes) };
    expect(await withOlderFiles(archive, older).get(`raw/bear/${hash}.json`)).toEqual(bytes);
  });

  it('gives up on a refusal at once and on trouble after four tries, without repeating S3’s whole answer', async () => {
    troubles = [() => answer(403, 'AccessDenied')];
    const refused = await archive.put('bear', bytes, 'json').catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(UpstreamError);
    expect((refused as Error).message).toBe(`S3 did not store raw/bear/${hash}.json: 403 AccessDenied`);
    expect(requests).toHaveLength(1);

    troubles = Array.from({ length: 4 }, () => () => answer(500, 'InternalError'));
    await expect(archive.get(`raw/bear/${hash}.json`)).rejects.toThrow('500 InternalError');
    expect(requests).toHaveLength(5);
  });
});

function answer(status: number, code: string): Response {
  return new Response(`<Error><Code>${code}</Code><AWSAccessKeyId>AKIAPRACTICE</AWSAccessKeyId></Error>`, { status });
}
