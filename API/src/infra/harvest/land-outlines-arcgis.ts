/**
 * Published land outlines, read with the polite `ArcgisClient`: Georgia DNR's managed lands layer (one
 * page) and USGS PAD-US 4.1's Georgia land managed by the state and federal agencies that hold hunting
 * land (one page). Only names and shapes are asked for; the servers thin the shapes first.
 */
import type { MultiPolygon, Polygon } from 'geojson';
import { DNR_LANDS_URL, PADUS_URL } from '../../config/defaults.js';
import { UpstreamError } from '../../domain/errors.js';
import type { PublishedOutlines, PublishedPolygon } from '../../domain/land-outlines.js';
import { ArcgisClient, type ArcgisClientOptions, type ArcgisFeature } from './arcgis-client.js';

/** About 5 m: the importer simplifies further. */
const SERVER_OFFSET = 0.00005;
/** PAD-US managers whose Georgia land can hold a hunt (state DNR, Corps of Engineers, Forest Service, refuges). */
const PADUS_MANAGERS = ['SDNR', 'USACE', 'USFS', 'FWS'];

export interface LandOutlineSourceOptions extends ArcgisClientOptions {
  readonly dnrUrl?: string;
  readonly padusUrl?: string;
}

export class ArcgisLandOutlineSource {
  private readonly client: ArcgisClient;
  private readonly dnrUrl: string;
  private readonly padusUrl: string;

  constructor(opts: LandOutlineSourceOptions) {
    this.client = new ArcgisClient(opts);
    this.dnrUrl = opts.dnrUrl ?? DNR_LANDS_URL;
    this.padusUrl = opts.padusUrl ?? PADUS_URL;
  }

  /** DNR first, then PAD-US: the order the importer trusts them. */
  async fetch(): Promise<PublishedOutlines[]> {
    const fetchedAt = new Date().toISOString();
    const dnr = await this.client.queryFeatures({
      layerUrl: this.dnrUrl,
      where: '1=1',
      outFields: ['OBJECTID', 'NAME'],
      orderBy: 'OBJECTID',
      label: 'DNR managed lands',
      maxAllowableOffset: SERVER_OFFSET,
      precision: 6,
    });
    const padus = await this.client.queryFeatures({
      layerUrl: this.padusUrl,
      where: `State_Nm='GA' AND Mang_Name IN (${PADUS_MANAGERS.map((m) => `'${m}'`).join(',')})`,
      outFields: ['OBJECTID', 'Unit_Nm'],
      orderBy: 'OBJECTID',
      label: 'PAD-US Georgia',
      maxAllowableOffset: SERVER_OFFSET,
      precision: 6,
    });
    return [
      {
        source: {
          key: 'ga-dnr',
          name: 'Georgia DNR Managed Lands',
          url: this.dnrUrl,
          version: 'dnr18b',
          citation: null,
          fetched_at: fetchedAt,
        },
        polygons: polygons(dnr, 'NAME', 'DNR managed lands'),
      },
      {
        source: {
          key: 'pad-us',
          name: 'USGS Protected Areas Database of the United States (PAD-US) 4.1',
          url: this.padusUrl,
          version: 'PAD-US 4.1',
          citation:
            'U.S. Geological Survey (USGS) Gap Analysis Project (GAP), 2024, Protected Areas Database of the United States (PAD-US) 4.1: U.S. Geological Survey data release, https://doi.org/10.5066/P96WBCHS.',
          fetched_at: fetchedAt,
        },
        polygons: polygons(padus, 'Unit_Nm', 'PAD-US'),
      },
    ];
  }
}

/** Named polygons; features without a name or a polygon are left out. */
export function polygons(features: readonly ArcgisFeature[], nameField: string, label: string): PublishedPolygon[] {
  if (features.length === 0) throw new UpstreamError(`${label} listed no land`);
  return features.flatMap((f) => {
    const name = f.properties[nameField];
    const g = f.geometry;
    if (typeof name !== 'string' || name.trim() === '' || !g) return [];
    if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') return [];
    return [{ name: name.replace(/\s+/g, ' ').trim(), geometry: g as Polygon | MultiPolygon }];
  });
}
