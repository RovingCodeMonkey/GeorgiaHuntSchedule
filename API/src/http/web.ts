import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Context, Hono, Next } from 'hono';
import { areaParam, areaPath, harvestPath, parseLandId, searchPath } from '../domain/addresses.js';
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
 * its worker from /assets. Avatars may come from a sign-in provider (`AVATAR_HOSTS`).
 */
export function documentCsp(indexHtml: string): string {
  const hashes = inlineScripts(indexHtml).map(
    (code) => `'sha256-${createHash('sha256').update(code, 'utf8').digest('base64')}'`,
  );
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${[...MAP_HOSTS, ...AVATAR_HOSTS].join(' ')}`,
    `connect-src 'self' ${MAP_HOSTS.join(' ')}`,
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** The contents of every `<script>` without a `src` attribute. */
function inlineScripts(html: string): string[] {
  const out: string[] = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const [, attributes = '', code = ''] = match;
    if (!/\bsrc\s*=/i.test(attributes) && code.trim() !== '') out.push(code);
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
 * A land we don't know falls through to the app, which says so.
 */
function mountRedirects(app: Hono<AppEnv>): void {
  app.get('/', (c) => redirectTo(c, searchPath(c.var.deps.profile.webName), 302));
  app.get('/harvest', (c) => redirectTo(c, harvestPath(c.var.deps.profile.webName), 301));
  app.get('/area/:area', (c, next) => toCurrentArea(c, next, c.req.param('area')));
  app.get('/hunt/:state/area/:area', (c, next) =>
    c.req.param('state').toLowerCase() === c.var.deps.profile.webName
      ? toCurrentArea(c, next, c.req.param('area'))
      : next(),
  );
}

async function toCurrentArea(c: Context<AppEnv>, next: Next, area: string): Promise<Response | undefined> {
  const { profile, stores } = c.var.deps;
  const id = parseLandId(area);
  // A tidy address isn't worth a failed page: without the name the app still loads and says what is wrong.
  const name =
    id === null
      ? null
      : await stores.publicLands.nameOf(id).catch((error: unknown) => {
          c.var.log.warn('area name not read', { error });
          return null;
        });
  if (id !== null && name !== null) {
    const path = areaPath(profile.webName, areaParam(id, name));
    if (path !== c.req.path) return redirectTo(c, path, 301);
  }
  await next();
  return undefined;
}

/** `no-cache`: browsers keep a 301 for good, so a land renamed and named back would send them in circles. */
function redirectTo(c: Context<AppEnv>, path: string, status: 301 | 302): Response {
  c.header('Cache-Control', 'no-cache');
  return c.redirect(`${path}${new URL(c.req.url).search}`, status);
}

/**
 * Serves the built front end from the same origin as the API (no CORS needed):
 * hashed assets with long caching, other files as-is (with `no-cache` on the app shell, service
 * worker and web manifest), and index.html for any other non-API path so client-side routes and shared links
 * work. Old addresses redirect (`mountRedirects`). Pages carry `documentCsp`.
 * Returns false (and mounts nothing) when there is no build.
 */
export function mountWeb(app: Hono<AppEnv>, distPath: string): boolean {
  const root = resolve(distPath);
  const indexFile = join(root, 'index.html');
  if (!existsSync(indexFile)) return false;
  // Read once: a rebuilt index.html with a changed inline script needs a restart to match.
  const csp = documentCsp(readFileSync(indexFile, 'utf8'));

  // The build writes a Brotli and a gzip copy beside each text file (scripts/precompress.mjs).
  const files = serveStatic({ root, precompressed: true });

  app.use('*', async (c, next) => {
    await next();
    if (c.res.headers.get('Content-Type')?.startsWith('text/html')) c.header('Content-Security-Policy', csp);
    if (NO_CACHE_STATIC.has(c.req.path) && c.res.status === 200) c.header('Cache-Control', 'no-cache');
  });
  mountRedirects(app);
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

  // SPA fallback: unknown non-API GETs get the app shell (always revalidated).
  const shell = serveStatic<AppEnv>({ root, path: 'index.html', precompressed: true });
  app.get('*', async (c, next) => {
    if (c.req.path === '/api' || c.req.path.startsWith('/api/')) return c.notFound();
    c.header('Cache-Control', 'no-cache');
    return shell(c, next);
  });
  return true;
}
