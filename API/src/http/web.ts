import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import { areaParam, areaPath, harvestPath, matchPage, parseLandId, searchPath } from '../domain/addresses.js';
import { fillPage, type PageContent } from './pages/html.js';
import { mountSiteFiles, publicPage } from './pages/index.js';
import type { AppConfig } from '../config/env.js';
import type { AppEnv } from './types.js';

/** Vite emits content-hashed file names under /assets, so they can be cached for a year. */
const IMMUTABLE = 'public, max-age=31536000, immutable';

/** Hosts the map reads from: OpenFreeMap (styles, vector tiles, sprites, fonts) and USGS (raster tiles). */
const MAP_HOSTS = ['https://tiles.openfreemap.org', 'https://basemap.nationalmap.gov'];

/**
 * Hosts of sign-in photos (avatars): Google stores a URL there. Microsoft's photo is stored as a
 * data: URL, already allowed.
 */
const AVATAR_HOSTS = ['https://*.googleusercontent.com'];

/**
 * The Content-Security-Policy for the app's pages. Scripts come only from the site itself plus
 * the inline scripts of `index.html` (the dark-mode script that runs before the bundle), allowed
 * by hash. Styles need 'unsafe-inline': Mantine sets style attributes and injects style tags.
 * MapLibre loads tiles with fetch (connect-src), draws images from data: and blob: URLs, and runs
 * its worker from /assets. Avatars may come from a sign-in provider (`AVATAR_HOSTS`). `statsUrl` is
 * the visit counter's origin, which pages send counts to (connect-src). `wsOrigins` allows same-origin
 * WebSockets on Safari <= 15.3 (which does not treat `'self'` as covering `wss:`).
 */
export function documentCsp(indexHtml: string, statsUrl: string | null, wsOrigins: readonly string[] = []): string {
  const hashes = inlineScripts(indexHtml).map(
    (code) => `'sha256-${createHash('sha256').update(code, 'utf8').digest('base64')}'`,
  );
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${[...MAP_HOSTS, ...AVATAR_HOSTS].join(' ')}`,
    `connect-src 'self' ${[...wsOrigins, ...MAP_HOSTS, ...(statsUrl === null ? [] : [statsUrl])].join(' ')}`,
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

function wsOriginsFor(config: Pick<AppConfig, 'siteUrl' | 'auth'>): string[] {
  const urls = [config.siteUrl, config.auth?.appUrl].filter((u): u is string => u !== null && u !== undefined);
  const out = new Set<string>();
  for (const raw of urls) {
    try {
      const parsed = new URL(raw);
      const scheme = parsed.protocol === 'https:' ? 'wss:' : parsed.protocol === 'http:' ? 'ws:' : null;
      if (scheme) out.add(`${scheme}//${parsed.host}`);
    } catch {
      // Ignore invalid origin strings.
    }
  }
  return [...out];
}

/** The contents of every `<script>` that runs and has no `src` attribute (browsers never run structured data). */
function inlineScripts(html: string): string[] {
  const out: string[] = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const [, attributes = '', code = ''] = match;
    if (!/\bsrc\s*=|\bapplication\/ld\+json\b/i.test(attributes) && code.trim() !== '') out.push(code);
  }
  return out;
}

/** Files browsers must revalidate on every load: the app shell, service worker and manifest. */
const NO_CACHE_STATIC: ReadonlySet<string> = new Set([
  '/',
  '/index.html',
  '/sw.js',
  '/registerSW.js',
  '/manifest.webmanifest',
]);

/**
 * Sends people from an address that isn't a page's own to the one that is, keeping the query: `/` to the search (302:
 * it may become a page of its own), and for good (301) the addresses from before `/hunt/<state>` and an area's address
 * without the land's current name. The Web's router does the same (`Web/src/app/router.tsx`), for the installed app.
 * A land we don't know falls through to `mountPages`, which answers 404.
 */
function mountRedirects(app: Hono<AppEnv>): void {
  app.get('/', (c) => redirectTo(c, searchPath(c.var.deps.profile.webName), 302));
  app.get('/harvest', (c) => redirectTo(c, harvestPath(c.var.deps.profile.webName), 301));
  app.get('/area/:area', async (c) => {
    const area = c.req.param('area');
    const path = (await currentAreaPath(c, area)) ?? areaPath(c.var.deps.profile.webName, encodeURIComponent(area));
    return redirectTo(c, path, 301);
  });
  app.get('/hunt/:state/area/:area', async (c, next) => {
    if (c.req.param('state').toLowerCase() !== c.var.deps.profile.webName) return next();
    const path = await currentAreaPath(c, c.req.param('area'));
    return path === null || path === c.req.path ? next() : redirectTo(c, path, 301);
  });
}

/** The area's address with the land's name now; null for a land we don't have, or when its name can't be read. */
async function currentAreaPath(c: Context<AppEnv>, area: string): Promise<string | null> {
  const { profile, stores } = c.var.deps;
  const id = parseLandId(area);
  if (id === null) return null;
  // A tidy address isn't worth a failed page: without the name the app still loads and says what is wrong.
  const name = await stores.publicLands.nameOf(id).catch((error: unknown) => {
    c.var.log.warn('area name not read', { error });
    return null;
  });
  return name === null ? null : areaPath(profile.webName, areaParam(id, name));
}

/** `no-cache`: browsers keep a 301 for good, so a land renamed and named back would send them in circles. */
function redirectTo(c: Context<AppEnv>, path: string, status: 301 | 302): Response {
  c.header('Cache-Control', 'no-cache');
  return c.redirect(`${path}${new URL(c.req.url).search}`, status);
}

/**
 * Serves the built front end from the same origin as the API (no CORS needed):
 * hashed assets with long caching, other files as-is (with `no-cache` on the app shell, service
 * worker and web manifest), and index.html for any other non-API path (`mountPages`). Old addresses redirect
 * (`mountRedirects`). Pages carry `documentCsp`. `limit` is the public limit per visitor, for the addresses that
 * answer with data (`mountSiteFiles`). Returns false (and mounts nothing) when there is no build.
 */
export function mountWeb(
  app: Hono<AppEnv>,
  config: Pick<AppConfig, 'webDistPath' | 'statsUrl' | 'siteUrl' | 'auth'>,
  limit: MiddlewareHandler<AppEnv>,
): boolean {
  const root = resolve(config.webDistPath);
  const indexFile = join(root, 'index.html');
  if (!existsSync(indexFile)) return false;
  // Read once: a rebuilt index.html with a changed inline script needs a restart to match.
  const template = readFileSync(indexFile, 'utf8');
  const csp = documentCsp(template, config.statsUrl, wsOriginsFor(config));

  // The build writes a Brotli and a gzip copy beside each text file (scripts/precompress.mjs).
  const files = serveStatic({ root, precompressed: true });

  app.use('*', async (c, next) => {
    await next();
    if (c.res.headers.get('Content-Type')?.startsWith('text/html')) c.header('Content-Security-Policy', csp);
    if (NO_CACHE_STATIC.has(c.req.path) && c.res.status === 200) c.header('Cache-Control', 'no-cache');
  });
  mountRedirects(app);
  mountSiteFiles(app, limit);
  app.use(
    '/assets/*',
    async (c, next) => {
      await next();
      if (c.res.status === 200) c.header('Cache-Control', IMMUTABLE);
    },
    files,
    // A file of another release. Answered with the app's page, a browser would keep that as the script for a year.
    async (c) => c.notFound(),
  );
  app.use('*', files);

  mountPages(app, root, template);
  return true;
}

const APP_NAME = 'Georgia Hunts';

/** What a phone shows under a follower's link when someone sends it: this and no more, whoever's trip it is. */
const FOLLOW_PAGE: PageContent = {
  title: `Follow a trip · ${APP_NAME}`,
  description: '',
  path: '/t',
  picture: null,
  body: '',
  data: () => ({}),
};

/**
 * The app's page at every address that isn't a file, always revalidated: filled in for the public pages
 * (`http/pages/`), as it is for the others, and with a 404 where the app has no page, land or state (people still see
 * its "not found").
 */
function mountPages(app: Hono<AppEnv>, root: string, template: string): void {
  const shell = serveStatic<AppEnv>({ root, path: 'index.html', precompressed: true });
  const follow = fillPage(template, FOLLOW_PAGE, null, APP_NAME);
  app.get('/t', (c) => {
    c.header('Cache-Control', 'no-cache');
    c.header('X-Robots-Tag', 'noindex');
    return c.html(follow);
  });
  app.get('*', async (c, next) => {
    if (c.req.path === '/api' || c.req.path.startsWith('/api/')) return c.notFound();
    c.header('Cache-Control', 'no-cache');
    const match = matchPage(c.req.path);
    if (match?.kind === 'private') c.header('X-Robots-Tag', 'noindex');
    let found = match !== null;
    if (match?.kind === 'public') {
      try {
        const page = await publicPage(c, template, match);
        if (page) return await page.send(c, { revalidate: true });
        found = false;
      } catch (error) {
        // The app still loads and says what is wrong.
        c.var.log.warn('page not filled in', { path: match.route, error });
      }
    }
    const page = await shell(c, next);
    // `serveStatic` always answers 200.
    return page && !found ? new Response(page.body, { status: 404, headers: page.headers }) : page;
  });
}
