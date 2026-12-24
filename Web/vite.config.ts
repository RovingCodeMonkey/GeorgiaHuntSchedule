import basicSsl from '@vitejs/plugin-basic-ssl';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { accentSwatch, DEFAULT_ACCENT } from './src/app/themes';
import { ON_DEMAND_ADDRESSES, precachePublicPages } from './vite.precache';

/** The API (npm run dev -w API). Requests to /api are proxied so the browser sees one origin. */
const API_TARGET = process.env.API_URL ?? 'http://localhost:3000';

/**
 * Ports: the root scripts (scripts/with-ports.mjs) set WEB_PORT and WEB_PREVIEW_PORT per checkout
 * (a worktree gets its own; `npm run ports`). Run directly, the usual 5173 and 4173.
 * `npm run dev`      → http://localhost:5173
 * `npm run dev:lan`  → https://<this-pc-ip>:5173 with a self-signed certificate, so a phone on
 *                      the same Wi-Fi can use geolocation (browsers allow it only on HTTPS or localhost).
 */
const WEB_PORT = portFrom(process.env.WEB_PORT, 5173);
const WEB_PREVIEW_PORT = portFrom(process.env.WEB_PREVIEW_PORT, 4173);

function portFrom(value: string | undefined, fallback: number): number {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 ? port : fallback;
}

/** True while the process exists (one we may not signal still exists). */
function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err instanceof Error && 'code' in err && err.code === 'EPERM';
  }
}

/**
 * With GA_PARENT_PID (set by scripts/with-ports.mjs), the dev and preview servers close once that
 * launcher is gone, however it went: on Windows a killed parent leaves its children running.
 */
function stopWithLauncher(): Plugin {
  const pid = Number(process.env.GA_PARENT_PID);
  const watch = (close: () => Promise<void>): void => {
    if (!Number.isInteger(pid) || pid <= 0) return;
    const timer = setInterval(() => {
      if (processAlive(pid)) return;
      clearInterval(timer);
      void close().finally(() => process.exit(0));
    }, 2000);
    timer.unref();
  };
  return {
    name: 'stop-with-launcher',
    configureServer: (server) => {
      watch(() => server.close());
    },
    configurePreviewServer: (server) => {
      watch(() => server.close());
    },
  };
}

/** Browser toolbar colour before the app runs: the default accent's light-mode colour (as useThemeColorMeta sets it). */
function themeColorMeta(): Plugin {
  return {
    name: 'theme-color-meta',
    transformIndexHtml: (html) => html.replace('%DEFAULT_THEME_COLOR%', accentSwatch(DEFAULT_ACCENT, 'light')),
  };
}

export default defineConfig(({ mode }) => {
  const lan = mode === 'lan';
  const proxy = { '/api': { target: API_TARGET, changeOrigin: false } };
  const publicPages = precachePublicPages();
  const buildId = process.env.VITE_BUILD_ID ?? new Date().toISOString();
  return {
    define: { 'import.meta.env.VITE_BUILD_ID': JSON.stringify(buildId) },
    plugins: [
      react(),
      themeColorMeta(),
      stopWithLauncher(),
      publicPages.plugin,
      VitePWA({
        registerType: 'autoUpdate',
        // A plain script tag in the head would hold back the first paint for a round trip.
        injectRegister: 'script-defer',
        manifest: false,
        workbox: {
          // The plugin sets these two only when `injectRegister` is left out. Without them a new version of the site
          // waits until every tab is closed, and a first visit isn't kept for offline use until the next page load.
          skipWaiting: true,
          clientsClaim: true,
          globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
          manifestTransforms: [publicPages.manifestTransform],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          navigateFallback: '/index.html',
          // Answered by the server, never by the app.
          navigateFallbackDenylist: [/^\/(?:api|og)\//, /^\/(?:robots\.txt|sitemap\.xml)$/, ON_DEMAND_ADDRESSES],
          runtimeCaching: [
            {
              // Without a connection, the kept copy still opens and says so.
              urlPattern: new RegExp(`^https?://[^/]+${ON_DEMAND_ADDRESSES.source.slice(1)}`),
              handler: 'NetworkOnly',
              options: { precacheFallback: { fallbackURL: '/index.html' } },
            },
            {
              urlPattern: ({ url }) =>
                url.pathname === '/api/me' ||
                url.pathname.startsWith('/api/me/') ||
                url.pathname === '/api/auth-config' ||
                url.pathname.startsWith('/api/auth/') ||
                url.pathname === '/api/trips' ||
                url.pathname.startsWith('/api/trips/') ||
                url.pathname.startsWith('/api/admin/'),
              handler: 'NetworkOnly',
            },
          ],
        },
      }),
      ...(lan ? [basicSsl()] : []),
    ],
    server: { host: lan ? true : '127.0.0.1', port: WEB_PORT, strictPort: true, proxy },
    preview: { port: WEB_PREVIEW_PORT, strictPort: true, proxy },
    // Pre-bundle the lazily loaded map's dependencies at startup; otherwise Vite discovers
    // them on first map view, re-optimizes and reloads the page mid-session.
    optimizeDeps: { include: ['maplibre-gl', 'react-map-gl/maplibre', '@turf/circle'] },
    build: {
      sourcemap: true,
      rolldownOptions: {
        output: {
          // Libraries that change rarely get their own chunks, so a release that changes only app
          // code doesn't make returning visitors download them again. `$initial` keeps a group to the modules
          // the first page needs: without it the group would hold every module of its library that any page uses, and
          // every visitor would download the staff pages' parts. The rest stays with the lazy pages. MapLibre
          // (about 1 MB) is all lazy: only the map components import it. scripts/bundle-budget.mjs checks the size.
          codeSplitting: {
            groups: [
              { name: 'maplibre', test: /node_modules[\\/]maplibre-gl[\\/]/ },
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
              { name: 'mantine', test: /node_modules[\\/]@mantine[\\/]/, tags: ['$initial'] },
              { name: 'vendor', test: /node_modules[\\/]/, tags: ['$initial'] },
              { name: 'app', tags: ['$initial'] },
            ],
          },
        },
      },
    },
  };
});
