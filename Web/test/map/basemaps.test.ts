import type { StyleSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import { BASEMAP_LABELS, BASEMAPS, DARK_RASTER_PAINT, mapStyleFor } from '../../src/map/basemaps';

describe('BASEMAPS', () => {
  it('lists every labelled base map once, streets first', () => {
    expect([...BASEMAPS].sort()).toEqual(Object.keys(BASEMAP_LABELS).sort());
    expect(new Set(BASEMAPS).size).toBe(BASEMAPS.length);
    expect(BASEMAPS[0]).toBe('streets');
  });
});

const rasterPaint = (style: string | StyleSpecification): unknown =>
  typeof style === 'string' ? null : (style.layers[0] as { paint?: unknown }).paint;

describe('mapStyleFor', () => {
  it('uses the dark OpenFreeMap style for streets in dark mode', () => {
    expect(mapStyleFor('streets', 'light')).toBe('https://tiles.openfreemap.org/styles/liberty');
    expect(mapStyleFor('streets', 'dark')).toBe('https://tiles.openfreemap.org/styles/dark');
  });

  it('dims the topo map in dark mode only', () => {
    expect(rasterPaint(mapStyleFor('topo', 'light'))).toBeUndefined();
    expect(rasterPaint(mapStyleFor('topo', 'dark'))).toEqual(DARK_RASTER_PAINT);
  });

  it('leaves satellite imagery unchanged and returns stable style objects', () => {
    expect(mapStyleFor('satellite', 'dark')).toBe(mapStyleFor('satellite', 'light'));
    // Same object each call, so the map doesn't reload its style on every render.
    expect(mapStyleFor('topo', 'dark')).toBe(mapStyleFor('topo', 'dark'));
  });
});
