import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hc } from 'hono/client';
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { ApiRoutes } from '../../src/http/rpc.js';
import { createLogger } from '../../src/lib/logger.js';
import type { LandOutlinesResponse } from '../../src/services/public-lands.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

function appWith(env: Record<string, string> = {}) {
  const stores = memoryStores();
  const app = createApp({
    config: loadConfig({ LLM_PROVIDER: 'none', ...env }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores,
  });
  return { app, stores };
}

describe('typed RPC client (what the Web workspace uses)', () => {
  it('calls search, locations and filters with typed inputs and outputs', async () => {
    const { app, stores } = appWith();
    await seedHunts(stores);
    const api = hc<ApiRoutes>('http://localhost/api', { fetch: app.request });

    const search = await api.hunts.$get({ query: { animal: ['Deer', 'Bear'], season: '2026', sort: ['-start_date'] } });
    expect(search.ok).toBe(true);
    const body = await search.json();
    // Typed: `body.hunts[0].location_name` is a string at compile time.
    expect(body.hunts.map((h) => h.animal)).toEqual(['Deer', 'Deer', 'Deer', 'Deer', 'Bear']);

    const locations = await (await api.hunts.locations.$get({ query: { season: '2026' } })).json();
    expect(locations.features.map((f) => f.properties.name)).toEqual(['Far WMA', 'Near WMA']);

    const filters = await (await api.hunts.filters.$get({ query: { season: '2025' } })).json();
    expect(filters.animals).toEqual(['Deer']);

    // The outlines body is sent pre-serialized, yet typed for the client like `c.json`.
    const outlines = await api['public-lands'].outlines.$get();
    expect(outlines.status).toBe(200);
    const outlinesBody = await outlines.json();
    expectTypeOf(outlinesBody).toEqualTypeOf<LandOutlinesResponse>();
    expect(outlinesBody.type).toBe('FeatureCollection');
  });
});

describe('serving the built Web app', () => {
  let dist: string | null = null;
  afterEach(() => {
    if (dist) rmSync(dist, { recursive: true, force: true });
    dist = null;
  });

  function fakeDist(): string {
    dist = mkdtempSync(join(tmpdir(), 'web-dist-'));
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Hunts</title><div id="root"></div>');
    writeFileSync(join(dist, 'assets', 'app-1a2b3c.js'), 'console.log("app")');
    return dist;
  }

  it('serves index.html for app routes and caches hashed assets', async () => {
    const { app } = appWith({ WEB_DIST: fakeDist() });

    const home = await app.request('/hunt/georgia');
    expect(home.status).toBe(200);
    // A public page gets its own title (pages.test.ts); any other is the page as it was built.
    expect(await home.text()).toContain('<title>Georgia Hunting Seasons');
    expect(await (await app.request('/login')).text()).toContain('<title>Hunts</title>');
    // The app shell is always revalidated, served at a page's address or by name, so a deploy shows at once.
    expect(home.headers.get('cache-control')).toBe('no-cache');
    expect((await app.request('/index.html')).headers.get('cache-control')).toBe('no-cache');

    const deepLink = await app.request('/hunt/georgia?animal=Bear&season=2026');
    expect(await deepLink.text()).toContain('<div id="root">');
    const clientRoute = await app.request('/some/client/route');
    expect(clientRoute.headers.get('cache-control')).toBe('no-cache');

    const asset = await app.request('/assets/app-1a2b3c.js');
    expect(asset.status).toBe(200);
    expect(asset.headers.get('cache-control')).toContain('immutable');

    // A file of another release: the app's page in its place would be kept as that script for a year.
    const gone = await app.request('/assets/app-0f0f0f.js');
    expect(gone.status).toBe(404);
    expect(gone.headers.get('cache-control') ?? '').not.toContain('immutable');
  });

  it('sends the copies compressed at build time, with the same headers', async () => {
    const root = fakeDist();
    writeFileSync(join(root, 'assets', 'app-1a2b3c.js.br'), 'brotli copy');
    writeFileSync(join(root, 'assets', 'app-1a2b3c.js.gz'), 'gzip copy');
    writeFileSync(join(root, 'index.html.br'), 'brotli page');
    const { app } = appWith({ WEB_DIST: root });
    const get = (path: string, encodings: string) => app.request(path, { headers: { 'Accept-Encoding': encodings } });

    const br = await get('/assets/app-1a2b3c.js', 'gzip, deflate, br, zstd');
    expect(br.headers.get('content-encoding')).toBe('br');
    expect(br.headers.get('content-type')).toContain('javascript');
    expect(br.headers.get('vary')).toContain('Accept-Encoding');
    expect(br.headers.get('cache-control')).toContain('immutable');
    expect(await br.text()).toBe('brotli copy');
    expect(await (await get('/assets/app-1a2b3c.js', 'gzip')).text()).toBe('gzip copy');
    expect(await (await app.request('/assets/app-1a2b3c.js')).text()).toBe('console.log("app")');

    // Pages have no file of their own: they get the app's one page, also with a 404 (a public page is filled in first).
    for (const [path, status] of [
      ['/login', 200],
      ['/nonsense', 404],
    ] as const) {
      const page = await get(path, 'br');
      expect(page.status).toBe(status);
      expect(page.headers.get('content-encoding')).toBe('br');
      expect(page.headers.get('content-type')).toContain('text/html');
      expect(await page.text()).toBe('brotli page');
      expect(page.headers.get('cache-control')).toBe('no-cache');
      expect(page.headers.get('content-security-policy')).toContain("script-src 'self'");
    }
  });

  it('keeps JSON 404s for unknown API paths and still serves the API', async () => {
    const { app } = appWith({ WEB_DIST: fakeDist() });
    const missing = await app.request('/api/nope');
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe('NOT_FOUND');
    expect((await app.request('/api/hunts/filters')).status).toBe(200);
    expect((await app.request('/health')).status).toBe(200);
  });

  it('lets the site ask for the position, and nothing for the camera, microphone, payments or USB', async () => {
    const { app } = appWith({ WEB_DIST: fakeDist() });
    for (const path of ['/', '/hunt/georgia', '/api/hunts/filters', '/api/nope', '/nonsense', '/health']) {
      expect((await app.request(path)).headers.get('permissions-policy'), path).toBe(
        'geolocation=(self), camera=(), microphone=(), payment=(), usb=()',
      );
    }
  });

  it('sends a Content-Security-Policy that allows the inline theme script by hash', async () => {
    const root = fakeDist();
    const inline = "document.documentElement.dataset.theme = 'dark';";
    writeFileSync(
      join(root, 'index.html'),
      `<!doctype html><script>${inline}</script><script type="application/ld+json">{}</script><script type="module" src="/assets/app-1a2b3c.js"></script>`,
    );
    writeFileSync(join(root, 'sw.js'), '// sw');
    writeFileSync(join(root, 'manifest.webmanifest'), '{"name":"GA Hunts"}');
    const { app } = appWith({ WEB_DIST: root });
    const csp = (await app.request('/some/client/route')).headers.get('content-security-policy') ?? '';
    const hash = createHash('sha256').update(inline).digest('base64');
    // Structured data never runs, so it needs no hash.
    expect(csp).toContain(`script-src 'self' 'sha256-${hash}';`);
    expect(csp).toContain("manifest-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('connect-src');
    // Google sign-in photos (avatars) are URLs on its image host.
    expect(csp).toMatch(/img-src [^;]*https:\/\/\*\.googleusercontent\.com/);
    expect((await app.request('/hunt/georgia')).headers.get('content-security-policy')).toBe(csp);
    expect((await app.request('/sw.js')).headers.get('cache-control')).toBe('no-cache');
    expect((await app.request('/manifest.webmanifest')).headers.get('cache-control')).toBe('no-cache');
    // Not on scripts; API responses get their own, stricter policy.
    expect((await app.request('/assets/app-1a2b3c.js')).headers.get('content-security-policy')).toBeNull();
    expect((await app.request('/api/hunts/filters')).headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
  });

  it('names the visit counter only when STATS_URL is set', async () => {
    const answers = async (env: Record<string, string>) => {
      const { app } = appWith({ WEB_DIST: fakeDist(), ...env });
      const csp = (await app.request('/hunt/georgia')).headers.get('content-security-policy') ?? '';
      const filters = (await (await app.request('/api/hunts/filters')).json()) as { statsUrl: string | null };
      return { connect: /connect-src [^;]*/.exec(csp)?.[0], statsUrl: filters.statsUrl };
    };
    const maps = "connect-src 'self' https://tiles.openfreemap.org https://basemap.nationalmap.gov";
    expect(await answers({})).toEqual({ connect: maps, statsUrl: null });
    expect(await answers({ STATS_URL: 'https://stats.example.org/' })).toEqual({
      connect: `${maps} https://stats.example.org`,
      statsUrl: 'https://stats.example.org',
    });
  });

  it('names the assistant endpoint only when ASSISTANTS=on', async () => {
    const assistantUrl = async (env: Record<string, string>) => {
      const { app } = appWith({ WEB_DIST: fakeDist(), ...env });
      const filters = (await (await app.request('/api/hunts/filters')).json()) as { assistantUrl: string | null };
      return filters.assistantUrl;
    };
    expect(await assistantUrl({ APP_URL: 'https://hunts.example.org' })).toBeNull();
    expect(await assistantUrl({ ASSISTANTS: 'on', APP_URL: 'https://hunts.example.org' })).toBe(
      'https://hunts.example.org/mcp',
    );
  });

  it('gives the contact address only when CONTACT_EMAIL is set', async () => {
    const contactEmail = async (env: Record<string, string>) => {
      const { app } = appWith({ WEB_DIST: fakeDist(), ...env });
      const filters = (await (await app.request('/api/hunts/filters')).json()) as { contactEmail: string | null };
      return filters.contactEmail;
    };
    expect(await contactEmail({ CONTACT_EMAIL: '' })).toBeNull();
    expect(await contactEmail({ CONTACT_EMAIL: 'help@hunts.example.org' })).toBe('help@hunts.example.org');
  });

  describe('addresses', () => {
    const where = (res: Response) => [res.status, res.headers.get('location')];

    it('sends the bare address and the old ones to their pages, with their query', async () => {
      const { app, stores } = appWith({ WEB_DIST: fakeDist() });
      await seedHunts(stores);
      const near = (await stores.publicLands.listDetailed()).find((l) => l.name === 'Near WMA');
      const id = String(near?.id);
      const query = '?animal=%5B%22Bear%22%5D&when=any';

      const home = await app.request('/');
      expect(where(home)).toEqual([302, '/hunt/georgia']);
      expect(where(await app.request(`/${query}`))).toEqual([302, `/hunt/georgia${query}`]);
      expect(where(await app.request(`/harvest${query}`))).toEqual([301, `/hunt/georgia/harvest${query}`]);
      const area = await app.request(`/area/${id}?tab=notes`);
      expect(where(area)).toEqual([301, `/hunt/georgia/area/${id}-near-wma?tab=notes`]);
      // A browser keeps an uncontrolled 301 for good, which would loop once a land got its old name back.
      expect(area.headers.get('cache-control')).toBe('no-cache');
    });

    it("corrects an area's missing or outdated name, and leaves unknown lands and states to the app", async () => {
      const { app, stores } = appWith({ WEB_DIST: fakeDist() });
      await seedHunts(stores);
      const near = (await stores.publicLands.listDetailed()).find((l) => l.name === 'Near WMA');
      const current = `/hunt/georgia/area/${String(near?.id)}-near-wma`;

      expect((await app.request(current)).status).toBe(200);
      for (const old of [String(near?.id), `${String(near?.id)}-older-name`]) {
        expect(where(await app.request(`/hunt/georgia/area/${old}?season=2026`))).toEqual([
          301,
          `${current}?season=2026`,
        ]);
      }
      // The address from before the state was in it always moves; whether the land exists is then the new one's to say.
      expect(where(await app.request('/area/999999?tab=notes'))).toEqual([301, '/hunt/georgia/area/999999?tab=notes']);
      expect(where(await app.request('/area/a%2F%3Fb'))).toEqual([301, '/hunt/georgia/area/a%2F%3Fb']);
      for (const path of ['/hunt/georgia/area/999999', `/hunt/florida/area/${String(near?.id)}`]) {
        const res = await app.request(path);
        expect(res.status, path).toBe(404);
        expect(await res.text(), path).toContain('<div id="root">');
      }
    });

    it('still opens an area when its name cannot be read', async () => {
      const { app, stores } = appWith({ WEB_DIST: fakeDist() });
      stores.publicLands.nameOf = () => Promise.reject(new Error('database is locked'));
      const res = await app.request('/hunt/georgia/area/8');
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('<div id="root">');
    });
  });

  it('mounts nothing when there is no build', async () => {
    const { app } = appWith({ WEB_DIST: join(tmpdir(), 'definitely-not-a-dist-folder') });
    expect((await app.request('/')).status).toBe(404);
  });
});
