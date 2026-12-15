/**
 * Published land outlines, read with the polite `ArcgisClient`: Georgia DNR's hunting map
 * (`WRD_WMA_Public`: Boundary, Dove_Fields and Designated_Areas, one page each), DNR's older managed
 * lands layer (one page), the Fish and Wildlife Service's refuge land around Georgia (one page), the
 * Defense Department's Georgia installations (one page) and USGS PAD-US 4.1's Georgia land managed by
 * the state and federal agencies that hold hunting land (one page). Only names and shapes are asked
 * for; the servers thin the shapes first.
 */
import type { MultiPolygon, Polygon } from 'geojson';
import {
  DNR_HUNTING_MAP_URL,
  DNR_LANDS_URL,
  FWS_REALTY_URL,
  MIRTA_URL,
  PADUS_URL,
  USACE_RECREATION_URL,
  USACE_RESERVOIRS_URL,
} from '../../config/defaults.js';
import { UpstreamError } from '../../domain/errors.js';
import type { PublishedArea } from '../../domain/land-areas.js';
import type {
  CorpsCuts,
  LandOutlineSource,
  PublishedLandShapes,
  PublishedOutlines,
  PublishedPolygon,
} from '../../domain/land-outlines.js';
import { ArcgisClient, type ArcgisClientOptions, type ArcgisFeature } from './arcgis-client.js';

/** About 5 m: the importer simplifies further. */
const SERVER_OFFSET = 0.00005;
/**
 * PAD-US managers whose Georgia land can hold a hunt (state DNR, Corps of Engineers, Forest Service,
 * refuges, Park Service: Cumberland Island).
 */
const PADUS_MANAGERS = ['SDNR', 'USACE', 'USFS', 'FWS', 'NPS'];
/** Georgia, [west, south, east, north]: the refuge layer has no state field. */
const GEORGIA_BOX = [-85.61, 30.35, -80.75, 35.0] as const;
/**
 * The refuge's own interest types that are hunting land: owned (O), on another agency's land it manages
 * (S: Eufaula on the Corps' lake) and agreements (A). Easements (E) and reserved rights (R) are private
 * land.
 */
const FWS_INTERESTS = ['O', 'S', 'A'];
/** The hunting map's layers. */
const LAYERS = { boundary: 14, designated: 16, dove: 17 } as const;

export interface LandOutlineSourceOptions extends ArcgisClientOptions {
  readonly huntingMapUrl?: string;
  readonly dnrUrl?: string;
  readonly padusUrl?: string;
  readonly fwsUrl?: string;
  readonly mirtaUrl?: string;
  /** The shared client (one pace with every other ArcGIS request); a new one otherwise. */
  readonly client?: ArcgisClient;
  /** The Corps lakes' reservoir and recreation-site names to fetch (`profile.outlines.corps`); none: not fetched. */
  readonly corps?: { readonly reservoirs: readonly string[]; readonly sites: readonly string[] };
}

/** An SQL list of quoted names (single quotes doubled). */
const sqlList = (names: readonly string[]): string => names.map((n) => `'${n.replaceAll("'", "''")}'`).join(',');

export type { PublishedLandShapes };

export class ArcgisLandOutlineSource implements LandOutlineSource {
  private readonly client: ArcgisClient;
  private readonly huntingMapUrl: string;
  private readonly dnrUrl: string;
  private readonly padusUrl: string;
  private readonly fwsUrl: string;
  private readonly mirtaUrl: string;
  private readonly corps: LandOutlineSourceOptions['corps'];

  constructor(opts: LandOutlineSourceOptions) {
    this.client = opts.client ?? new ArcgisClient(opts);
    this.huntingMapUrl = opts.huntingMapUrl ?? DNR_HUNTING_MAP_URL;
    this.dnrUrl = opts.dnrUrl ?? DNR_LANDS_URL;
    this.padusUrl = opts.padusUrl ?? PADUS_URL;
    this.fwsUrl = opts.fwsUrl ?? FWS_REALTY_URL;
    this.mirtaUrl = opts.mirtaUrl ?? MIRTA_URL;
    this.corps = opts.corps;
  }

  /** The national wildlife refuges' hunting land around Georgia, by refuge (`ORGNAME`). */
  async refuges(fetchedAt: string): Promise<PublishedOutlines> {
    const rows = await this.client.queryFeatures({
      layerUrl: this.fwsUrl,
      where: `RSL_TYPE='NWR' AND INTTYPE1 IN (${sqlList(FWS_INTERESTS)})`,
      outFields: ['OBJECTID', 'ORGNAME'],
      orderBy: 'OBJECTID',
      label: 'FWS refuge land',
      maxAllowableOffset: SERVER_OFFSET,
      precision: 6,
      envelope: GEORGIA_BOX,
    });
    return {
      source: {
        key: 'fws',
        name: 'US Fish and Wildlife Service National Realty Tracts (simplified)',
        url: this.fwsUrl,
        version: fetchedAt.slice(0, 10),
        citation: null,
        fetched_at: fetchedAt,
      },
      polygons: polygons(rows, 'ORGNAME', 'FWS refuge land'),
    };
  }

  /** The Defense Department's Georgia installations, by site (`SITENAME`). */
  async installations(fetchedAt: string): Promise<PublishedOutlines> {
    const rows = await this.client.queryFeatures({
      layerUrl: this.mirtaUrl,
      where: "STATENAMECODE='GA'",
      outFields: ['OBJECTID', 'SITENAME'],
      orderBy: 'OBJECTID',
      label: 'DoD installations',
      maxAllowableOffset: SERVER_OFFSET,
      precision: 6,
    });
    return {
      source: {
        key: 'dod',
        name: 'Department of Defense Military Installations, Ranges, and Training Areas (MIRTA)',
        url: this.mirtaUrl,
        version: fetchedAt.slice(0, 10),
        citation: null,
        fetched_at: fetchedAt,
      },
      polygons: polygons(rows, 'SITENAME', 'DoD installations'),
    };
  }

  /** PAD-US's Georgia land of the agencies that hold hunting land. */
  async padus(fetchedAt: string): Promise<PublishedOutlines> {
    const rows = await this.client.queryFeatures({
      layerUrl: this.padusUrl,
      where: `State_Nm='GA' AND Mang_Name IN (${sqlList(PADUS_MANAGERS)})`,
      outFields: ['OBJECTID', 'Unit_Nm'],
      orderBy: 'OBJECTID',
      label: 'PAD-US Georgia',
      maxAllowableOffset: SERVER_OFFSET,
      precision: 6,
    });
    return {
      source: {
        key: 'pad-us',
        name: 'USGS Protected Areas Database of the United States (PAD-US) 4.1',
        url: this.padusUrl,
        version: 'PAD-US 4.1',
        citation:
          'U.S. Geological Survey (USGS) Gap Analysis Project (GAP), 2024, Protected Areas Database of the United States (PAD-US) 4.1: U.S. Geological Survey data release, https://doi.org/10.5066/P96WBCHS.',
        fetched_at: fetchedAt,
      },
      polygons: polygons(rows, 'Unit_Nm', 'PAD-US'),
    };
  }

  /** PAD-US Georgia shapes with these unit names (the Corps lakes' land, for `import-lands`). */
  async padusUnits(names: readonly string[]): Promise<PublishedPolygon[]> {
    if (names.length === 0) return [];
    const units = await this.client.queryFeatures({
      layerUrl: this.padusUrl,
      where: `State_Nm='GA' AND Unit_Nm IN (${sqlList(names)})`,
      outFields: ['OBJECTID', 'Unit_Nm'],
      orderBy: 'OBJECTID',
      label: 'PAD-US Corps units',
      maxAllowableOffset: SERVER_OFFSET,
      precision: 6,
    });
    return polygons(units, 'Unit_Nm', 'PAD-US Corps units');
  }

  /** The Corps lakes' reservoirs and recreation areas (two requests); null when none are asked for. */
  async corpsCuts(fetchedAt: string): Promise<CorpsCuts | null> {
    const corps = this.corps;
    if (!corps || corps.reservoirs.length === 0) return null;
    const reservoirs = await this.client.queryFeatures({
      layerUrl: USACE_RESERVOIRS_URL,
      where: `NAME IN (${sqlList(corps.reservoirs)})`,
      outFields: ['OBJECTID', 'NAME'],
      orderBy: 'OBJECTID',
      label: 'USACE reservoirs',
      maxAllowableOffset: SERVER_OFFSET,
      precision: 6,
    });
    const recreation = await this.client.queryFeatures({
      layerUrl: USACE_RECREATION_URL,
      where: `RECPROJECTSITENAME IN (${sqlList(corps.sites)})`,
      outFields: ['OBJECTID', 'RECPROJECTSITENAME'],
      orderBy: 'OBJECTID',
      label: 'USACE recreation areas',
      maxAllowableOffset: SERVER_OFFSET,
      precision: 6,
    });
    return {
      source: {
        key: 'usace',
        name: 'US Army Corps of Engineers: reservoirs and recreation areas',
        url: USACE_RESERVOIRS_URL,
        version: fetchedAt.slice(0, 10),
        citation: null,
        fetched_at: fetchedAt,
      },
      reservoirs: polygons(reservoirs, 'NAME', 'USACE reservoirs'),
      recreation: polygons(recreation, 'RECPROJECTSITENAME', 'USACE recreation areas'),
    };
  }

  /** DNR's hunting map's properties and tracts, without shapes DNR keeps off its public map. */
  async boundaries(): Promise<ArcgisFeature[]> {
    return this.client.queryFeatures({
      layerUrl: `${this.huntingMapUrl}/${String(LAYERS.boundary)}`,
      where: "Public_Map IS NULL OR Public_Map <> 'No'",
      outFields: ['OBJECTID', 'PropName', 'Tract_Name'],
      orderBy: 'OBJECTID',
      label: 'DNR hunting map boundaries',
      maxAllowableOffset: SERVER_OFFSET,
      precision: 6,
    });
  }

  /**
   * The hunting map first, then DNR's 2018 layer, the refuges, the installations, then PAD-US: the order
   * the importer trusts them.
   */
  async fetch(): Promise<PublishedLandShapes> {
    const fetchedAt = new Date().toISOString();
    const boundaries = await this.boundaries();
    const dove = await this.client.queryFeatures({
      layerUrl: `${this.huntingMapUrl}/${String(LAYERS.dove)}`,
      where: '1=1',
      outFields: ['OBJECTID', 'PropName'],
      orderBy: 'OBJECTID',
      label: 'DNR dove fields',
      maxAllowableOffset: SERVER_OFFSET,
      precision: 6,
    });
    const designated = await this.client.queryFeatures({
      layerUrl: `${this.huntingMapUrl}/${String(LAYERS.designated)}`,
      where: '1=1',
      outFields: ['OBJECTID', 'PropName', 'Name', 'Designation'],
      orderBy: 'OBJECTID',
      label: 'DNR designated areas',
      maxAllowableOffset: SERVER_OFFSET,
      precision: 6,
    });
    const dnr = await this.client.queryFeatures({
      layerUrl: this.dnrUrl,
      where: '1=1',
      outFields: ['OBJECTID', 'NAME'],
      orderBy: 'OBJECTID',
      label: 'DNR managed lands',
      maxAllowableOffset: SERVER_OFFSET,
      precision: 6,
    });
    const refuges = await this.refuges(fetchedAt);
    const installations = await this.installations(fetchedAt);
    const padus = await this.padus(fetchedAt);
    return {
      outlines: [
        {
          source: {
            key: 'ga-dnr-wma',
            name: 'Georgia DNR Interactive Hunting Map (WRD_WMA_Public)',
            url: this.huntingMapUrl,
            version: fetchedAt.slice(0, 10),
            citation: null,
            fetched_at: fetchedAt,
          },
          polygons: huntingMapPolygons(boundaries, dove),
        },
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
        refuges,
        installations,
        padus,
      ],
      areas: designatedAreas(designated),
      corps: await this.corpsCuts(fetchedAt),
    };
  }
}

/** Named polygons; features without a name or a polygon are left out. */
export function polygons(features: readonly ArcgisFeature[], nameField: string, label: string): PublishedPolygon[] {
  if (features.length === 0) throw new UpstreamError(`${label} listed no land`);
  return features.flatMap((f) => {
    const name = text(f.properties[nameField]);
    const g = polygonOf(f);
    return name === null || !g ? [] : [{ name, geometry: g }];
  });
}

/**
 * The hunting map's shapes by name: each property under its own name (all its rows together), and
 * each tract also as "PROPERTY - TRACT" ("TOWNSEND WMA - BUCK ISLAND"). Dove fields count only for a
 * property the boundary layer doesn't outline (Rogers State Prison Farm Dove Fields): elsewhere they
 * are fields inside the property.
 */
export function huntingMapPolygons(
  boundaries: readonly ArcgisFeature[],
  dove: readonly ArcgisFeature[],
): PublishedPolygon[] {
  if (boundaries.length === 0) throw new UpstreamError('DNR hunting map listed no land');
  const out: PublishedPolygon[] = [];
  const outlined = new Set<string>();
  for (const f of boundaries) {
    const property = text(f.properties.PropName);
    const g = polygonOf(f);
    if (property === null || !g) continue;
    outlined.add(property.toUpperCase());
    out.push({ name: property, geometry: g });
    const tract = text(f.properties.Tract_Name);
    if (tract !== null && !property.toUpperCase().endsWith(tract.toUpperCase())) {
      out.push({ name: `${property} - ${tract}`, geometry: g });
    }
  }
  for (const f of dove) {
    const property = text(f.properties.PropName);
    const g = polygonOf(f);
    if (property !== null && g && !outlined.has(property.toUpperCase())) out.push({ name: property, geometry: g });
  }
  return out;
}

/** Designated areas with a property and a designation. */
export function designatedAreas(features: readonly ArcgisFeature[]): PublishedArea[] {
  return features.flatMap((f) => {
    const property = text(f.properties.PropName);
    const designation = text(f.properties.Designation);
    const g = polygonOf(f);
    if (property === null || designation === null || !g) return [];
    return [{ property, name: text(f.properties.Name), designation, geometry: g }];
  });
}

function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const t = value.replace(/\s+/g, ' ').trim();
  return t === '' ? null : t;
}

function polygonOf(f: ArcgisFeature): Polygon | MultiPolygon | null {
  const g = f.geometry;
  return g && (g.type === 'Polygon' || g.type === 'MultiPolygon') ? (g as Polygon | MultiPolygon) : null;
}
