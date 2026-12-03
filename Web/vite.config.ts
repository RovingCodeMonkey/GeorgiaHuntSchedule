import basicSsl from '@vitejs/plugin-basic-ssl';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { accentSwatch, DEFAULT_ACCENT } from './src/app/themes';

/** The API (npm run dev -w API). Requests to /api are proxied so the browser sees one origin. */
const API_TARGET = process.env.API_URL ?? 'http://localhost:3000';

/**
 * `npm run dev`      → http://localhost:5173
 * `npm run dev:lan`  → https://<this-pc-ip>:5173 with a self-signed certificate, so a phone on
 *                      the same Wi-Fi can use geolocation (browsers allow it only on HTTPS or localhost).
 */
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
  return {
    plugins: [react(), themeColorMeta(), ...(lan ? [basicSsl()] : [])],
    server: { host: lan ? true : '127.0.0.1', port: 5173, strictPort: true, proxy },
    preview: { port: 4173, proxy },
    // Pre-bundle the lazily loaded map's dependencies at startup; otherwise Vite discovers
    // them on first map view, re-optimizes and reloads the page mid-session.
    optimizeDeps: { include: ['maplibre-gl', 'react-map-gl/maplibre', '@turf/circle'] },
    build: {
      sourcemap: true,
      rolldownOptions: {
        output: {
          // Libraries that change rarely get their own chunks, so a release that changes only app
          // code doesn't make returning visitors download them again. Only modules the main
          // bundle already loads are named here; lazy ones (map, date pickers, auth) stay lazy.
          codeSplitting: {
            groups: [
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
              { name: 'mantine', test: /node_modules[\\/]@mantine[\\/](core|hooks)[\\/]/ },
              { name: 'tanstack', test: /node_modules[\\/]@tanstack[\\/]/ },
            ],
          },
        },
      },
    },
  };
});
