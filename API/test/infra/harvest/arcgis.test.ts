import { describe, expect, it } from 'vitest';
import { UpstreamError } from '../../../src/domain/errors.js';
import { ArcgisHarvestSource } from '../../../src/infra/harvest/arcgis.js';
import { createLogger } from '../../../src/lib/logger.js';

const URL_BASE = 'https://example.test/FeatureServer/0';

const feature = (objectid: number) => ({
  attributes: {
    objectid,
    wmaname: 'Berry College WMA',
    hunt: 'Deer  Archery   Either Sex',
    num_hunters: 10,
    num_bucks: 1,
    num_does: 2,
    total_deer: 3,
    total_bears: null,
  },
});

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' }, ...init });

/** A fake clock: `sleep` only moves time on, so pacing is visible without waiting. */
function harness(responses: (() => Response)[], rpm = 4) {
  let now = 0;
  const calls: { at: number; url: string; headers: Headers }[] = [];
  const sleeps: number[] = [];
  const source = new ArcgisHarvestSource({
    url: URL_BASE,
    rpm,
    logger: createLogger('error'),
    now: () => now,
    sleep: (ms) => {
      sleeps.push(ms);
      now += ms;
      return Promise.resolve();
    },
    random: () => 0.5,
    fetchFn: (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      calls.push({ at: now, url, headers: new Headers(init?.headers) });
      const next = responses.shift();
      if (!next) throw new Error('unexpected request');
      return Promise.resolve(next());
    },
  });
  return { source, calls, sleeps };
}

describe('ArcgisHarvestSource', () => {
  it('asks only for the season and the fields it uses, and pages slowly', async () => {
    const { source, calls } = harness([
      () => json({ features: [feature(1), feature(2)], exceededTransferLimit: true }),
      () => json({ features: [feature(3)] }),
    ]);
    const rows = await source.fetchSeason(2025);

    expect(rows.map((r) => r.objectId)).toEqual([1, 2, 3]);
    expect(rows[0]).toEqual({
      objectId: 1,
      wmaName: 'Berry College WMA',
      hunt: 'Deer Archery Either Sex',
      numHunters: 10,
      numBucks: 1,
      numDoes: 2,
      totalDeer: 3,
      totalBears: null,
    });
    const first = new URL(calls[0]?.url ?? '');
    expect(first.pathname).toBe('/FeatureServer/0/query');
    expect(first.searchParams.get('where')).toBe("Season='2025'");
    expect(first.searchParams.get('returnGeometry')).toBe('false');
    expect(first.searchParams.get('outFields')).not.toContain('*');
    expect(new URL(calls[1]?.url ?? '').searchParams.get('resultOffset')).toBe('1000');
    expect(calls[0]?.headers.get('User-Agent')).toBe('ga-hunts-harvest-import/1.0');
    // 4 a minute: the second request waits at least 15 s after the first.
    expect((calls[1]?.at ?? 0) - (calls[0]?.at ?? 0)).toBeGreaterThanOrEqual(15_000);
  });

  it('never overlaps requests, even for two seasons at once', async () => {
    const { source, calls } = harness([() => json({ features: [feature(1)] }), () => json({ features: [feature(2)] })]);
    await Promise.all([source.fetchSeason(2024), source.fetchSeason(2025)]);
    expect(calls).toHaveLength(2);
    expect((calls[1]?.at ?? 0) - (calls[0]?.at ?? 0)).toBeGreaterThanOrEqual(15_000);
  });

  it('waits as long as a 429 asks before trying again', async () => {
    const { source, calls, sleeps } = harness([
      () => new Response('slow down', { status: 429, headers: { 'Retry-After': '90' } }),
      () => json({ features: [feature(1)] }),
    ]);
    await source.fetchSeason(2025);
    expect(calls).toHaveLength(2);
    expect(sleeps).toContain(90_000);
  });

  it('backs off on 503 and gives up after two retries', async () => {
    const busy = () => new Response('busy', { status: 503 });
    const { source, calls, sleeps } = harness([busy, busy, busy]);
    await expect(source.fetchSeason(2025)).rejects.toBeInstanceOf(UpstreamError);
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual(expect.arrayContaining([30_000, 60_000]));
  });

  it('does not retry other client errors', async () => {
    const { source, calls } = harness([() => new Response('bad', { status: 400 })]);
    await expect(source.fetchSeason(2025)).rejects.toBeInstanceOf(UpstreamError);
    expect(calls).toHaveLength(1);
  });

  it('fails on an error body sent with HTTP 200', async () => {
    const { source } = harness([() => json({ error: { code: 400, message: 'Invalid query' } })]);
    await expect(source.fetchSeason(2025)).rejects.toThrow('Invalid query');
  });
});
