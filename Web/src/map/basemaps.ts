import type { RasterLayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { Basemap } from '../state/ui';

/**
 * Free base maps, no API keys:
 *  - Streets: OpenFreeMap vector tiles (OpenStreetMap data), no usage limits; light and dark styles.
 *  - Topo / Satellite: USGS The National Map (public domain).
 * Attribution is required and shown by the map's attribution control (from each source).
 */
const OPENFREEMAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;
/** Fonts for cluster labels on raster styles (which have no glyphs of their own). */
export const GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
export const LABEL_FONT = ['Noto Sans Regular'];

const USGS_ATTRIBUTION =
  'Base map: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noreferrer">USGS The National Map</a>';

export type ColorScheme = 'light' | 'dark';

/** Dims a bright raster (the topo map) so it doesn't glare in dark mode. */
export const DARK_RASTER_PAINT: RasterLayerSpecification['paint'] = {
  'raster-brightness-max': 0.75,
  'raster-saturation': -0.25,
};

function usgsRaster(id: string, service: string, paint?: RasterLayerSpecification['paint']): StyleSpecification {
  return {
    version: 8,
    glyphs: GLYPHS_URL,
    sources: {
      [id]: {
        type: 'raster',
        tiles: [`https://basemap.nationalmap.gov/arcgis/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`],
        tileSize: 256,
        maxzoom: 16,
        attribution: USGS_ATTRIBUTION,
      },
    },
    layers: [{ id, type: 'raster', source: id, ...(paint ? { paint } : {}) }],
  };
}

export const BASEMAP_LABELS: Readonly<Record<Basemap, string>> = {
  streets: 'Streets',
  topo: 'Topo',
  satellite: 'Satellite',
};

/** Every base map, in the switch's order. */
export const BASEMAPS: readonly Basemap[] = ['streets', 'topo', 'satellite'];

// Built once: MapLibre diffs styles by identity, so the same scheme must give the same object.
const STYLES: Readonly<Record<Basemap, Readonly<Record<ColorScheme, string | StyleSpecification>>>> = {
  streets: OPENFREEMAP_STYLES,
  topo: { light: usgsRaster('usgs-topo', 'USGSTopo'), dark: usgsRaster('usgs-topo', 'USGSTopo', DARK_RASTER_PAINT) },
  // Imagery is already dark enough; it's the same in both schemes.
  satellite: (() => {
    const imagery = usgsRaster('usgs-imagery', 'USGSImageryOnly');
    return { light: imagery, dark: imagery };
  })(),
};

/**
 * The map style for a basemap in the current colour scheme: dark streets in dark mode,
 * a dimmed topo map, and unchanged satellite imagery.
 */
export function mapStyleFor(basemap: Basemap, scheme: ColorScheme): string | StyleSpecification {
  return STYLES[basemap][scheme];
}

/** If the streets style can't load (service down), fall back to this. */
export const FALLBACK_BASEMAP: Basemap = 'topo';

/** Georgia, for the initial view before results arrive. */
export const GEORGIA_VIEW = { longitude: -83.4, latitude: 32.7, zoom: 5.8 } as const;
