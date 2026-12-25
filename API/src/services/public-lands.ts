import type { LandTrophy, TrophyRule } from '../domain/antlers.js';
import { landTrophy } from './antlers.js';
import type { MultiPolygon } from 'geojson';
import type { BookletProfile } from '../config/profile.js';
import type { LandCorpsDto } from '../domain/corps.js';
import type { FeralHogRule, LandFeralHogsDto } from '../domain/feral-hogs.js';
import { landCorps } from './corps.js';
import { landHogs } from './feral-hogs.js';
import { landChangeRows, type LandChangeRowDto } from './land-changes.js';
import type { NearbyBearHarvest, NearbyTurkeyHarvest } from '../domain/county-harvest.js';
import type { LocationType } from '../domain/hunt.js';
import { areaKindOf, type LandAreaDto } from '../domain/land-areas.js';
import {
  OUTLINE_SOURCES,
  toLandOutlineDto,
  type LandOutlineDto,
  type OutlineBasis,
  type OutlineSource,
} from '../domain/land-outlines.js';
import type { PublicLandsSeedFiles } from '../domain/seed.js';
import type { LocationInfo } from '../domain/location.js';
import { PUBLIC_LANDS_SEED_KEY, type PublicLandsSeed } from '../domain/public-lands-seed.js';
import type { PlaceNotice } from '../domain/notices.js';
import type { LandRut } from '../domain/rut.js';
import type { DnrInfo } from '../domain/wma-info.js';
import type { LandMastDto } from '../domain/mast.js';
import type { LandGeometry, PublicLandInput, PublicLandStore, Stores } from '../domain/stores.js';
import { compileGeometry, type LabelPart, labelParts, trustedAccess } from '../lib/geo.js';
import type { Logger } from '../lib/logger.js';
import { areaKey, normalizeHeader, toTitleCase } from '../parser/text.js';
import { landsBearHarvest, landsTurkeyHarvest } from './area-harvest.js';
import { landMast } from './mast.js';
import { landNotices } from './notices.js';
import { landRuts } from './rut.js';

/** A land's boundary shape: what the area page outlines (points are drawn as its map point instead). */
export type LandOutline = Extract<LandGeometry, { type: 'Polygon' | 'MultiPolygon' }>;

/** One public land as the area page shows it. */
export interface AreaLand {
  readonly id: number;
  readonly name: string;
  readonly locationType: LocationType | null;
  readonly counties: readonly string[];
  readonly zones: readonly string[];
  /**
   * The land's map pin: a point inside its outline when it has one, else its locations-file point, else
   * the centre of its first shape; null without any.
   */
  readonly point: { readonly lat: number; readonly lon: number } | null;
  /**
   * Where Directions go: the locations-file point (a rough access point) when the land has no outline
   * or the point lies within `ACCESS_MILES` of it; null otherwise (the Web then uses `point`).
   */
  readonly access: { readonly lat: number; readonly lon: number } | null;
  /**
   * Boundary shapes (polygons only; empty without any): the published outline (`seed`), or the shapes
   * staff uploaded instead.
   */
  readonly outline: readonly LandOutline[];
  /** Where a published outline came from and whether it is a guess; null for staff shapes or none. */
  readonly outlineSource: LandOutlineDto | null;
  /**
   * DNR's designated areas inside the land (archery blocks, no-hunting zones…), largest first; only
   * with the land's own published outline from DNR's hunting map, else empty.
   */
  readonly areas: readonly LandAreaDto[];
  /** Deer rut: one part per peak week of its counties; null when none has rut data. */
  readonly rut: LandRut | null;
  /** County-wide rules over any of its counties (CWD Management Area), every kind; empty when none. */
  readonly notices: readonly PlaceNotice[];
  /**
   * Harvest around the land per animal (its counties, its own WMA rows, bear's zone, turkey's brood
   * survey); null when there is none. Sent whatever is hunted there: the Web shows each with its animal.
   */
  readonly nearbyHarvest: {
    readonly bear: NearbyBearHarvest | null;
    readonly turkey: NearbyTurkeyHarvest | null;
  };
  /** What DNR says about the property (camping, ADA access, boat ramp, its page); null when DNR doesn't list it. */
  readonly dnrInfo: DnrInfo | null;
  /** DNR's latest acorn survey on the land's routes (its own, or a region route over its counties); null without one. */
  readonly mast: LandMastDto | null;
  /** Whether the land has feral hogs (staff's mark, else the booklet's evidence). */
  readonly feralHogs: LandFeralHogsDto;
  /** The Corps of Engineers project on this land (permit, rules, the hunts its rules allow); null elsewhere. */
  readonly corps: LandCorpsDto | null;
  /**
   * The land's New and Expanded flags staff haven't removed, newest first (the area page shows the
   * one in reach of its hunt year).
   */
  readonly changes: readonly LandChangeRowDto[];
  /** The best buck on record there and in its counties (`domain/antlers.ts`). */
  readonly trophy: LandTrophy;
}

const isOutline = (g: LandGeometry): g is LandOutline => g.type === 'Polygon' || g.type === 'MultiPolygon';

/**
 * Whether the land's marked areas go with the outline shown: they were put on its own outline (DNR's,
 * a Corps project's areas or its worked-out land), never on a parent's or a split guess.
 */
function showsAreas(basis: OutlineBasis | undefined): boolean {
  return basis !== undefined && basis !== 'parent' && basis !== 'split';
}

/** One land for its area page, or null when there is no land with that id. */
export async function areaLand(
  stores: Stores,
  id: number,
  hogRule: FeralHogRule,
  trophyRule: TrophyRule,
): Promise<AreaLand | null> {
  const store = stores.publicLands;
  const land = await store.get(id);
  if (!land) return null;
  const outlineSource = toLandOutlineDto(land.outline);
  const [points, shapes, ruts, notices, bear, turkey, dnrInfo, mast, feralHogs, areas, corps, changes, trophy] =
    await Promise.all([
      store.points([id]),
      store.geometries(id),
      landRuts(stores, [id]),
      landNotices(stores, [id]),
      landsBearHarvest(stores, [id]),
      landsTurkeyHarvest(stores, [id]),
      stores.dnrInfo.forLands([id]),
      landMast(stores, id),
      landHogs(stores, hogRule, id),
      showsAreas(outlineSource?.basis) ? stores.outlines.areas(id) : [],
      landCorps(stores, id),
      landChangeRows(stores, id),
      landTrophy(stores, land, trophyRule),
    ]);
  const point = points.get(id);
  const outline = shapes.map((s) => s.geometry).filter(isOutline);
  const csv = land.position;
  const trusted = trustedAccess(csv, outline.map(compileGeometry));
  const access = trusted ? { lat: trusted.lat, lon: trusted.lon } : null;
  return {
    id: land.id,
    name: land.name,
    locationType: land.locationType,
    counties: land.counties,
    zones: land.zones,
    point: point ? { lat: point.lat, lon: point.lon } : null,
    access,
    outline,
    outlineSource,
    areas: areas.map((a) => ({ ...a, kind: areaKindOf(a.designation) })),
    rut: ruts.get(id) ?? null,
    notices: notices.get(id) ?? [],
    nearbyHarvest: { bear: bear.get(id) ?? null, turkey: turkey.get(id) ?? null },
    dnrInfo: dnrInfo.get(id) ?? null,
    mast,
    feralHogs,
    corps,
    changes,
    trophy,
  };
}

/** A land's type, from its name's suffix ("… WMA", "… State Park"); null when none fits. */
export function landTypeOf(name: string, profile: BookletProfile): LocationType | null {
  return profile.locationSuffixes.find((s) => s.pattern.test(normalizeHeader(name)))?.type ?? null;
}

/** Locations-file rows with their type, as the stored lands carry it (to link listings without a database). */
export function withLandTypes(locations: readonly LocationInfo[], profile: BookletProfile): LocationInfo[] {
  return locations.map((l) => ({ ...l, locationType: landTypeOf(l.name, profile) }));
}

/** Locations-file rows → public lands (display-cased names, type from the name's suffix). */
export function toPublicLandInputs(locations: readonly LocationInfo[], profile: BookletProfile): PublicLandInput[] {
  return locations.map((l) => ({
    name: toTitleCase(l.name, profile.listings.acronyms),
    locationType: landTypeOf(l.name, profile),
    zones: l.zones,
    counties: l.counties,
    position: l.position,
  }));
}

/**
 * Adds the committed lands (`seed/public-lands.json`) a database has never had, and gives those staff never
 * changed the file's counties, when the file changed since the last start-up (its hash). Without the file, an empty table is filled from the
 * locations file instead (`seedPublicLandsIfEmpty`).
 */
export async function seedPublicLands(
  stores: Stores,
  files: PublicLandsSeedFiles,
  readLocations: () => Promise<readonly LocationInfo[]>,
  profile: BookletProfile,
  logger: Logger,
): Promise<void> {
  const read = await files.read();
  if (!read) {
    await seedPublicLandsIfEmpty(stores.publicLands, readLocations, profile, logger);
    return;
  }
  if ((await stores.outlines.seedHash(PUBLIC_LANDS_SEED_KEY)) === read.sha256) return;
  const { added, corrected, keptByStaff } = await stores.publicLands.addSeedLands(
    read.seed.lands.map((l) => ({
      name: l.name,
      locationType: l.type,
      origin: l.origin,
      zones: l.zones,
      counties: l.counties,
      position: l.point,
    })),
    read.sha256,
  );
  if (added.length > 0) logger.info('public lands added', { count: added.length, lands: added.slice(0, 50) });
  if (corrected.length > 0) logger.info('public land counties corrected', { lands: corrected.slice(0, 50) });
  if (keptByStaff.length > 0) {
    logger.warn('public lands staff changed keep their counties, which differ from the seed file', {
      lands: keptByStaff.slice(0, 50),
    });
  }
}

/** The committed lands as the link index reads them (to link listings without a database). */
export function seedLandInfos(seed: PublicLandsSeed): LocationInfo[] {
  return seed.lands.map((l) => ({
    name: l.name,
    key: areaKey(l.name),
    zones: l.zones,
    counties: l.counties,
    position: l.point,
    locationType: l.type,
  }));
}

/** Loads public lands into an empty table (first run); an existing table is left alone. */
export async function seedPublicLandsIfEmpty(
  store: PublicLandStore,
  readLocations: () => Promise<readonly LocationInfo[]>,
  profile: BookletProfile,
  logger: Logger,
): Promise<void> {
  if ((await store.count()) > 0) return;
  const locations = await readLocations();
  if (locations.length === 0) {
    logger.warn('no public lands to seed; state seasons will resolve statewide only');
    return;
  }
  const result = await store.upsertLands(toPublicLandInputs(locations, profile));
  logger.info('public lands seeded', result);
}

/** One land's outline as the search map draws it; the feature id is the land id. */
export interface LandMapFeature {
  readonly type: 'Feature';
  readonly id: number;
  readonly geometry: MultiPolygon;
  readonly properties: {
    readonly public_land_id: number;
    readonly location_type: LocationType | null;
    /**
     * Where the land's name goes, largest piece first (`labelParts`): a point inside each significant
     * piece, with the zoom at which that piece spans `FIT_PIXELS` across (its name has faded by then).
     * Empty without parts.
     */
    readonly labels: readonly LabelPart[];
  };
}

/** Every drawn outline for the search map (`GET /api/public-lands/outlines`). */
export interface LandOutlinesResponse {
  readonly type: 'FeatureCollection';
  readonly features: readonly LandMapFeature[];
  /** Who published the outlines drawn ("Georgia DNR", "USGS PAD-US"), for the map's credits. */
  readonly sources: readonly string[];
}

/** Credit order: Georgia DNR first, as outlines are matched. */
const OUTLINE_SOURCE_KEYS = Object.keys(OUTLINE_SOURCES) as OutlineSource[];

export interface CachedLandOutlinesPayload {
  readonly outlinesRef: readonly Awaited<ReturnType<Stores['publicLands']['mapOutlines']>>[number][];
  readonly body: LandOutlinesResponse;
  readonly json: string;
}

const outlinesCache = new WeakMap<Stores, CachedLandOutlinesPayload>();

/**
 * Builds and caches the search map's outline GeoJSON payload + serialized JSON per store,
 * keyed by reference equality on `stores.publicLands.mapOutlines()`.
 */
export async function cachedLandOutlinesPayload(stores: Stores): Promise<CachedLandOutlinesPayload> {
  const outlines = await stores.publicLands.mapOutlines();
  const cached = outlinesCache.get(stores);
  if (cached?.outlinesRef === outlines) return cached;

  const sources = new Set(outlines.flatMap((o) => (o.source ? [o.source] : [])));
  const body: LandOutlinesResponse = {
    type: 'FeatureCollection',
    features: outlines.map((o) => ({
      type: 'Feature',
      id: o.id,
      geometry: o.geometry,
      properties: {
        public_land_id: o.id,
        location_type: o.locationType,
        labels: labelParts(o.geometry),
      },
    })),
    sources: [...new Set(OUTLINE_SOURCE_KEYS.filter((k) => sources.has(k)).map((k) => OUTLINE_SOURCES[k]))],
  };
  const json = JSON.stringify(body);
  const entry: CachedLandOutlinesPayload = { outlinesRef: outlines, body, json };
  outlinesCache.set(stores, entry);
  return entry;
}

/**
 * The search map's outlines: every land's shown polygons (published or staff's), without the
 * `parent` guesses (a tract showing its WMA's whole shape stays a pin).
 */
export async function landOutlines(stores: Stores): Promise<LandOutlinesResponse> {
  return (await cachedLandOutlinesPayload(stores)).body;
}
