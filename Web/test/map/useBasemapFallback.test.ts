import { act, renderHook } from '@testing-library/react';
import type { MapRef } from 'react-map-gl/maplibre';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBasemapFallback } from '../../src/map/useBasemapFallback';
import { useUiStore } from '../../src/state/ui';

/** A map ref whose style has, or hasn't, finished loading. */
const mapRef = (styleLoaded: boolean): { current: MapRef } => ({
  current: { isStyleLoaded: () => styleLoaded } as unknown as MapRef,
});

describe('useBasemapFallback', () => {
  afterEach(() => {
    useUiStore.setState({ basemap: 'streets' });
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    vi.restoreAllMocks();
  });

  it('switches the active basemap to USGS Topo transiently without overwriting saved preference', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    useUiStore.setState({ basemap: 'streets' });
    const { result } = renderHook(() => useBasemapFallback(mapRef(false)));
    expect(result.current.basemap).toBe('streets');

    act(() => {
      result.current.onError({ error: new Error('style unreachable') });
    });
    expect(result.current.basemap).toBe('topo');
    expect(useUiStore.getState().basemap).toBe('streets');

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current.basemap).toBe('streets');
  });

  it('skips fallback when offline', () => {
    useUiStore.setState({ basemap: 'streets' });
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const { result } = renderHook(() => useBasemapFallback(mapRef(false)));

    act(() => {
      result.current.onError({ error: new Error('offline') });
    });
    expect(result.current.basemap).toBe('streets');
  });

  describe('for a map whose own lines must show without signal', () => {
    /** A map ref whose style is here, or not yet. */
    const styled = (here: boolean): { current: MapRef } => ({
      current: { isStyleLoaded: () => false, getStyle: () => (here ? {} : undefined) } as unknown as MapRef,
    });

    it('draws on the topo style offline', () => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
      const { result } = renderHook(() => useBasemapFallback(styled(false), { drawAnyway: true }));
      act(() => {
        result.current.onError({ error: new Error('offline') });
      });
      expect(result.current.basemap).toBe('topo');
    });

    it('draws on it when the street style takes too long, and not when that is here', () => {
      vi.useFakeTimers();
      const slow = renderHook(() => useBasemapFallback(styled(false), { drawAnyway: true }));
      const loaded = renderHook(() => useBasemapFallback(styled(true), { drawAnyway: true }));
      const other = renderHook(() => useBasemapFallback(styled(false)));
      act(() => {
        vi.advanceTimersByTime(8_000);
      });
      expect(slow.result.current.basemap).toBe('topo');
      expect(loaded.result.current.basemap).toBe('streets');
      expect(other.result.current.basemap).toBe('streets');
      vi.useRealTimers();
    });
  });

  it('keeps the base map for errors after the style has loaded (a missing tile)', () => {
    useUiStore.setState({ basemap: 'streets' });
    const { result } = renderHook(() => useBasemapFallback(mapRef(true)));

    act(() => {
      result.current.onError({ error: new Error('tile error') });
    });
    expect(result.current.basemap).toBe('streets');
  });

  it('leaves a raster base map alone', () => {
    useUiStore.setState({ basemap: 'satellite' });
    const { result } = renderHook(() => useBasemapFallback(mapRef(false)));

    act(() => {
      result.current.onError({ error: new Error('style unreachable') });
    });
    expect(result.current.basemap).toBe('satellite');
  });

  it('clears fallback on explicit resetFallback call and when saved preference changes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    useUiStore.setState({ basemap: 'streets' });
    const { result } = renderHook(() => useBasemapFallback(mapRef(false)));

    act(() => {
      result.current.onError({ error: new Error('style unreachable') });
    });
    expect(result.current.basemap).toBe('topo');

    act(() => {
      result.current.resetFallback();
    });
    expect(result.current.basemap).toBe('streets');

    act(() => {
      result.current.onError({ error: new Error('style unreachable') });
    });
    expect(result.current.basemap).toBe('topo');

    act(() => {
      useUiStore.getState().setBasemap('satellite');
    });
    expect(result.current.basemap).toBe('satellite');

    act(() => {
      useUiStore.getState().setBasemap('streets');
    });
    expect(result.current.basemap).toBe('streets');
  });
});
