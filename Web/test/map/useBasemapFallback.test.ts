import { renderHook } from '@testing-library/react';
import type { MapRef } from 'react-map-gl/maplibre';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBasemapFallback } from '../../src/map/useBasemapFallback';
import { useUiStore } from '../../src/state/ui';

/** A map ref whose style has, or hasn't, finished loading. */
const mapRef = (styleLoaded: boolean): { current: MapRef } => ({
  current: { isStyleLoaded: () => styleLoaded } as unknown as MapRef,
});

const fail = (ref: { current: MapRef }): void => {
  const { result } = renderHook(() => useBasemapFallback(ref));
  result.current({ error: new Error('style unreachable') });
};

describe('useBasemapFallback', () => {
  afterEach(() => {
    useUiStore.setState({ basemap: 'streets' });
    vi.restoreAllMocks();
  });

  it('switches to USGS Topo when the street style fails to load', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    useUiStore.setState({ basemap: 'streets' });
    fail(mapRef(false));
    expect(useUiStore.getState().basemap).toBe('topo');
  });

  it('keeps the base map for errors after the style has loaded (a missing tile)', () => {
    useUiStore.setState({ basemap: 'streets' });
    fail(mapRef(true));
    expect(useUiStore.getState().basemap).toBe('streets');
  });

  it('leaves a raster base map alone', () => {
    useUiStore.setState({ basemap: 'satellite' });
    fail(mapRef(false));
    expect(useUiStore.getState().basemap).toBe('satellite');
  });
});
