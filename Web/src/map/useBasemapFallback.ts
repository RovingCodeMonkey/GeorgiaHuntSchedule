import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { MapRef } from 'react-map-gl/maplibre';
import { useUiStore, type Basemap } from '../state/ui';
import { FALLBACK_BASEMAP } from './basemaps';

const STYLE_WAIT_MS = 8_000;

/**
 * Transient map fallback: when the vector street style fails to load online, switch this map
 * session to USGS Topo without overwriting the user's saved `basemap` preference. Errors while
 * offline or after the style has loaded are left alone, and reconnecting restores the saved choice.
 * `drawAnyway`: for a map whose own lines and pins must show without signal too. The topo style is part of the site, so a map
 * draws with it even when no picture of the ground loads; it is used offline, and when the street style takes too long.
 */
export function useBasemapFallback(
  mapRef: RefObject<MapRef | null>,
  { drawAnyway = false }: { readonly drawAnyway?: boolean } = {},
): {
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

  // A weak signal can hold the style for minutes without an error.
  const waitsForStyle = drawAnyway && preferred === 'streets' && !fallback;
  useEffect(() => {
    if (!waitsForStyle) return;
    const timer = setTimeout(() => {
      // Undefined until the style itself is here, however many of its pictures are still loading.
      if (mapRef.current?.getStyle() === undefined) setFallback(true);
    }, STYLE_WAIT_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [waitsForStyle, mapRef]);

  const onError = useCallback(
    (event: { readonly error: Error }) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (drawAnyway && preferred === 'streets' && mapRef.current?.getStyle() === undefined) setFallback(true);
        return;
      }
      if (preferred !== 'streets' || mapRef.current?.isStyleLoaded()) return;
      console.error('Base map failed to load; using USGS Topo instead', event.error);
      setFallback(true);
    },
    [preferred, mapRef, drawAnyway],
  );

  return { basemap, onError, resetFallback };
}
