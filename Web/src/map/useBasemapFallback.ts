import type { RefObject } from 'react';
import type { MapRef } from 'react-map-gl/maplibre';
import { useUiStore } from '../state/ui';
import { FALLBACK_BASEMAP } from './basemaps';

/**
 * The map's `onError`: when the vector street style can't load (the style service is down), switch
 * to the USGS raster map. Errors after the style has loaded (a missing tile, a bad source) leave
 * the chosen base map alone.
 */
export function useBasemapFallback(mapRef: RefObject<MapRef | null>): (event: { readonly error: Error }) => void {
  const basemap = useUiStore((s) => s.basemap);
  const setBasemap = useUiStore((s) => s.setBasemap);
  return (event) => {
    if (basemap !== 'streets' || mapRef.current?.isStyleLoaded()) return;
    console.error('Base map failed to load; using USGS Topo instead', event.error);
    setBasemap(FALLBACK_BASEMAP);
  };
}
