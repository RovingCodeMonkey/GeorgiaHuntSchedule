import { describe, expect, it } from 'vitest';
import { EMPTY_PROBE } from '../../../src/domain/data-checks.js';
import { HttpSourceProbes, isBlockedIp } from '../../../src/infra/data-checks/http-probes.js';
import { ArcgisClient } from '../../../src/infra/harvest/arcgis-client.js';
import { createLogger } from '../../../src/lib/logger.js';

const LAYER = 'https://example.test/FeatureServer/0';
const PAGE = 'https://example.test/CWD';
const PDF = 'https://example.test/Rut-Map.pdf';

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

/** A fake clock: `sleep` only moves time on. */
function harness(
  responses: (() => Response)[],
  webRpm = 2,
  lookup: (hostname: string) => Promise<readonly string[]> = () => Promise.resolve(['93.184.216.34']),
) {
  let now = 0;
  const calls: { at: number; url: string; method: string; headers: Headers }[] = [];
  const clock = {
    now: () => now,
    sleep: (ms: number) => {
      now += ms;
      return Promise.resolve();
    },
    random: () => 0,
    lookup,
    fetchFn: (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      calls.push({ at: now, url, method: init?.method ?? 'GET', headers: new Headers(init?.headers) });
      const next = responses.shift();
      if (!next) throw new Error('unexpected request');
      return Promise.resolve(next());
    },
  };
  const logger = createLogger('error');
  const arcgis = new ArcgisClient({ rpm: 4, logger, ...clock });
  const probes = new HttpSourceProbes({ arcgis, webRpm, logger, ...clock });
  return { probes, calls };
}

describe('HttpSourceProbes', () => {
  it('reads a layer’s last edit from its description', async () => {
    const { probes, calls } = harness([
      () => json({ name: 'Check_in_Hunt_Summary', editingInfo: { dataLastEditDate: 1796519044450 } }),
      () => json({ name: 'No editing info' }),
    ]);
    expect(await probes.layerEdited(LAYER)).toBe(1796519044450);
    expect(await probes.layerEdited(LAYER)).toBeNull();
    expect(calls[0]?.url).toBe(`${LAYER}?f=json`);
  });

  it('asks for figures per season in one statistics query, without rows', async () => {
    const { probes, calls } = harness([
      () =>
        json({
          features: [
            {
              attributes: {
                Season: '2025',
                n_rows: 812,
                sum_num_hunters: 9000,
                sum_total_deer: 700,
                sum_total_bears: 4,
              },
            },
            {
              attributes: { Season: '2026', n_rows: 177, sum_num_hunters: null, sum_total_deer: 3, sum_total_bears: 0 },
            },
          ],
        }),
    ]);
    const figures = await probes.groupFigures(LAYER, 'Season', ['num_hunters', 'total_deer', 'total_bears']);
    expect(figures.get('2025')).toEqual({
      count: 812,
      sums: { num_hunters: 9000, total_deer: 700, total_bears: 4 },
    });
    expect(figures.get('2026')?.sums.num_hunters).toBe(0);
    const url = new URL(calls[0]?.url ?? '');
    expect(url.pathname).toBe('/FeatureServer/0/query');
    expect(url.searchParams.get('groupByFieldsForStatistics')).toBe('Season');
    expect(url.searchParams.get('returnGeometry')).toBe('false');
    expect(url.searchParams.get('outFields')).toBeNull();
  });

  it('asks for a page conditionally, slowly, and reads a 304 as unchanged', async () => {
    const { probes, calls } = harness([
      () =>
        new Response('<p>CMA</p>', {
          status: 200,
          headers: { ETag: '"7"', 'Last-Modified': 'Fri, 04 Dec 2026 22:18:38 GMT' },
        }),
      () => new Response(null, { status: 304 }),
    ]);
    const first = await probes.page(PAGE, EMPTY_PROBE);
    expect(first).toEqual({
      notModified: false,
      body: '<p>CMA</p>',
      etag: '"7"',
      lastModified: 'Fri, 04 Dec 2026 22:18:38 GMT',
    });
    expect(calls[0]?.headers.get('If-None-Match')).toBeNull();
    expect(calls[0]?.headers.get('User-Agent')).toBe('ga-hunts-data-check/1.0');

    const second = await probes.page(PAGE, {
      ...EMPTY_PROBE,
      etag: '"7"',
      lastModified: 'Fri, 04 Dec 2026 22:18:38 GMT',
    });
    expect(second).toEqual({ notModified: true });
    expect(calls[1]?.headers.get('If-None-Match')).toBe('"7"');
    expect(calls[1]?.headers.get('If-Modified-Since')).toBe('Fri, 04 Dec 2026 22:18:38 GMT');
    // 2 a minute per host: 30 s apart.
    expect((calls[1]?.at ?? 0) - (calls[0]?.at ?? 0)).toBeGreaterThanOrEqual(30_000);
  });

  it('asks for a file’s headers only, conditionally', async () => {
    const { probes, calls } = harness([
      () => new Response(null, { status: 200, headers: { ETag: '"9"', 'Content-Length': '123456' } }),
      () => new Response(null, { status: 304 }),
    ]);
    expect(await probes.file(PDF, EMPTY_PROBE)).toEqual({
      notModified: false,
      etag: '"9"',
      lastModified: null,
      length: 123456,
    });
    expect(calls[0]?.method).toBe('HEAD');
    expect(await probes.file(PDF, { ...EMPTY_PROBE, etag: '"9"' })).toEqual({ notModified: true });
    expect(calls[1]?.headers.get('If-None-Match')).toBe('"9"');
  });

  it('honours Retry-After, then gives up after two retries', async () => {
    const busy = () => new Response('busy', { status: 503, headers: { 'Retry-After': '120' } });
    const { probes, calls } = harness([busy, busy, busy]);
    await expect(probes.page(PAGE, EMPTY_PROBE)).rejects.toThrow('example.test answered HTTP 503');
    expect(calls).toHaveLength(3);
    expect((calls[1]?.at ?? 0) - (calls[0]?.at ?? 0)).toBeGreaterThanOrEqual(120_000);
  });

  it('refuses ArcGIS probes when ArcGIS sources are off', async () => {
    const probes = new HttpSourceProbes({ arcgis: null, webRpm: 2, logger: createLogger('error') });
    await expect(probes.layerEdited(LAYER)).rejects.toThrow(/turned off/);
  });

  it('rejects non-HTTPS, credentials, and private or internal addresses (SSRF)', async () => {
    const { probes, calls } = harness([]);
    await expect(probes.page('http://example.test/CWD', EMPTY_PROBE)).rejects.toThrow(/Only HTTPS/);
    await expect(probes.page('https://user:pass@example.test/CWD', EMPTY_PROBE)).rejects.toThrow(/credentials/);
    for (const ip of ['127.0.0.1', '169.254.169.254', '10.0.0.1', '172.16.5.1', '192.168.1.1', '[::1]', '[fe80::1]']) {
      await expect(probes.page(`https://${ip}/CWD`, EMPTY_PROBE)).rejects.toThrow(/disallowed address/);
    }
    expect(isBlockedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedIp('fc00::1')).toBe(true);
    expect(isBlockedIp('93.184.216.34')).toBe(false);
    expect(calls).toHaveLength(0);

    const dnsPrivate = harness([], 2, () => Promise.resolve(['169.254.169.254']));
    await expect(dnsPrivate.probes.page(PAGE, EMPTY_PROBE)).rejects.toThrow(/disallowed address/);
    expect(dnsPrivate.calls).toHaveLength(0);
  });

  it('validates redirects manually and blocks redirects to internal hosts or redirect loops', async () => {
    const ssrfRedirect = harness(
      [() => new Response(null, { status: 302, headers: { Location: 'https://internal.local/secret' } })],
      2,
      (host) => Promise.resolve(host === 'internal.local' ? ['127.0.0.1'] : ['93.184.216.34']),
    );
    await expect(ssrfRedirect.probes.page(PAGE, EMPTY_PROBE)).rejects.toThrow(/disallowed address/);
    expect(ssrfRedirect.calls).toHaveLength(1);

    const okRedirect = harness([
      () => new Response(null, { status: 302, headers: { Location: 'https://example.test/CWD2' } }),
      () => new Response('<p>Moved</p>', { status: 200 }),
    ]);
    const res = await okRedirect.probes.page(PAGE, EMPTY_PROBE);
    expect(res).toMatchObject({ notModified: false, body: '<p>Moved</p>' });
    expect(okRedirect.calls).toHaveLength(2);

    const loop = harness([
      () => new Response(null, { status: 302, headers: { Location: 'https://example.test/1' } }),
      () => new Response(null, { status: 302, headers: { Location: 'https://example.test/2' } }),
      () => new Response(null, { status: 302, headers: { Location: 'https://example.test/3' } }),
      () => new Response(null, { status: 302, headers: { Location: 'https://example.test/4' } }),
    ]);
    await expect(loop.probes.page(PAGE, EMPTY_PROBE)).rejects.toThrow(/redirected too many times/);
  });

  it('caps streaming response size even without Content-Length', async () => {
    const bigChunk = new Uint8Array(2_000_001).fill(65);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bigChunk);
        controller.close();
      },
    });
    const { probes } = harness([() => new Response(stream, { status: 200 })]);
    await expect(probes.page(PAGE, EMPTY_PROBE)).rejects.toThrow(/too large to check/);
  });
});
