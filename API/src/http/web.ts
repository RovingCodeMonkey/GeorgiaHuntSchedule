import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Hono } from 'hono';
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
 * Serves the built front end from the same origin as the API (no CORS needed):
 * hashed assets with long caching, other files as-is (with `no-cache` on the app shell, service
 * worker and web manifest), and index.html for any other non-API path so client-side routes and shared links
 * work. Pages carry `documentCsp`. Returns false (and mounts nothing) when there is no build.
 */
export function mountWeb(app: Hono<AppEnv>, distPath: string): boolean {
  const root = resolve(distPath);
  const indexFile = join(root, 'index.html');
  if (!existsSync(indexFile)) return false;
  // Read once: a rebuilt index.html with a changed inline script needs a restart to match.
  const csp = documentCsp(readFileSync(indexFile, 'utf8'));

  app.use('*', async (c, next) => {
    await next();
    if (c.res.headers.get('Content-Type')?.startsWith('text/html')) c.header('Content-Security-Policy', csp);
    if (NO_CACHE_STATIC.has(c.req.path) && c.res.status === 200) c.header('Cache-Control', 'no-cache');
  });
  app.use(
    '/assets/*',
    async (c, next) => {
      await next();
      if (c.res.status === 200) c.header('Cache-Control', IMMUTABLE);
    },
    serveStatic({ root }),
  );
  app.use('*', serveStatic({ root }));

  // SPA fallback: unknown non-API GETs get the app shell (always revalidated).
  app.get('*', async (c) => {
    if (c.req.path === '/api' || c.req.path.startsWith('/api/')) return c.notFound();
    c.header('Cache-Control', 'no-cache');
    return c.html(await readFile(indexFile, 'utf8'));
  });
  return true;
}
