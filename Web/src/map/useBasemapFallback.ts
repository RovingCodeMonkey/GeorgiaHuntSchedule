import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { MapRef } from 'react-map-gl/maplibre';
import { useUiStore, type Basemap } from '../state/ui';
import { FALLBACK_BASEMAP } from './basemaps';

/**
 * Transient map fallback: when the vector street style fails to load online, switch this map
 * session to USGS Topo without overwriting the user's saved `basemap` preference. Errors while
 * offline or after the style has loaded are left alone, and reconnecting restores the saved choice.
 */
export function useBasemapFallback(mapRef: RefObject<MapRef | null>): {
  readonly basemap: Basemap;
  readonly onError: (event: { readonly error: Error }) => void;
  readonly resetFallback: () => void;
} {
  const preferred = useUiStore((s) => s.basemap);
  const [fallback, setFallback] = useState(false);

  const resetFallback = useCallback(() => {
    setFallback(false);
  }, []);

  // Switching saved basemap preference clears any earlier transient fallback.
  useEffect(
    () =>
      useUiStore.subscribe((state, prev) => {
        if (state.basemap !== prev.basemap) setFallback(false);
      }),
    [],
  );

  useEffect(() => {
    window.addEventListener('online', resetFallback);
    return () => {
      window.removeEventListener('online', resetFallback);
    };
  }, [resetFallback]);

  const basemap: Basemap = fallback && preferred === 'streets' ? FALLBACK_BASEMAP : preferred;

  const onError = useCallback(
    (event: { readonly error: Error }) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (preferred !== 'streets' || mapRef.current?.isStyleLoaded()) return;
      console.error('Base map failed to load; using USGS Topo instead', event.error);
      setFallback(true);
    },
    [preferred, mapRef],
  );

  return { basemap, onError, resetFallback };
}
