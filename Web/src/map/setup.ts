/**
 * MapLibre set-up every map shares: its stylesheet, and the worker's URL. The worker is a standalone
 * file; Vite copies it and gives its URL (MapLibre can't find it once bundled). Import this module
 * (for its effect) from each lazily loaded map, never from an eagerly loaded one.
 */
import 'maplibre-gl/dist/maplibre-gl.css';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

setWorkerUrl(workerUrl);
