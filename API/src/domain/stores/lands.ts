/**
 * Storage ports for public lands, geometry, outlines, zone maps, rut, notices, DNR amenities, mast, and land changes.
 */
import type { Geometry, MultiPolygon } from 'geojson';
import type { LocationType } from '../hunt.js';
import type { LandAreaDto, SeedLandArea } from '../land-areas.js';
import type { DetectedLandChange, LandChangeFacts, LandChangeKind, LandChangeOrigin } from '../land-changes.js';
import type { OutlineSource, SeedLandOutline, SeedOutlinesResult, StoredLandOutline } from '../land-outlines.js';
import type { LocationInfo } from '../location.js';
import type {
  LandEcoregion,
  MastRelation,
  MastRoute,
  MastRouteLink,
  MastSeed,
  MastSurvey,
  StoredMastSurvey,
} from '../mast.js';
import type { CountyNotice, CountyNoticeSet } from '../notices.js';
import type { LandOrigin } from '../public-lands-seed.js';
import type { RutCounty, RutSeed } from '../rut.js';
import type { DnrInfo, LandAmenities, StaffAmenities, StoredStaffAmenities, WmaInfoSeed } from '../wma-info.js';
import type { ZoneMapSeed } from '../zone-map.js';
import type { AuditActor } from './admin.js';

// ---------------------------------------------------------------------------
// Public lands
// ---------------------------------------------------------------------------

/** A land's outline as the search map draws it (`PublicLandStore.mapOutlines`). */
export interface LandMapOutline {
  readonly id: number;
  readonly locationType: LocationType | null;
  /** Who published it; null for staff's shapes. */
  readonly source: OutlineSource | null;
  readonly geometry: MultiPolygon;
}

/** Where links to outside map apps point for one land (`PublicLandStore.mapTargets`). */
export interface LandMapTarget {
  /** The access point where trusted (`trustedAccess`, as the area page's Directions), else the map pin. */
  readonly to: { readonly lat: number; readonly lon: number };
  /** West, south, east, north of all its polygon rows; null when it has none. */
  readonly bounds: readonly [number, number, number, number] | null;
}

/** A public land's representative map point. */
export interface LandPoint {
  readonly id: number;
  readonly name: string;
  readonly locationType: LocationType | null;
  readonly lat: number;
  readonly lon: number;
}

export interface PublicLandInput {
  readonly name: string;
  readonly locationType: LocationType | null;
  readonly zones: readonly string[];
  readonly counties: readonly string[];
  readonly position: { readonly lat: number; readonly lon: number } | null;
}

/** A land from `seed/public-lands.json`, with where it came from. */
export interface SeedLandInput extends PublicLandInput {
  readonly origin: LandOrigin;
}

/** Point / polygon / multipolygon in WGS84 longitude-latitude (GeoJSON order). */
export type LandGeometry = Extract<Geometry, { type: 'Point' | 'MultiPoint' | 'Polygon' | 'MultiPolygon' }>;

export interface NearQuery {
  readonly lat: number;
  readonly lon: number;
  /** Omitted: no limit (every land is measured). */
  readonly radiusMiles?: number | undefined;
  /** Only lands where this animal is generally available (from imported hunts). */
  readonly animal?: string | undefined;
  readonly limit?: number | undefined;
}

export interface NearbyLand {
  readonly id: number;
  readonly name: string;
  readonly locationType: LocationType | null;
  /** Distance from the query point to the closest of the land's geometries (0 when inside). */
  readonly distanceMiles: number;
  readonly closestGeometry: LandGeometry['type'];
  readonly animals: readonly string[];
}

/** What `addSeedLands` did, as land names. */
export interface SeedLandsResult {
  readonly added: readonly string[];
  /** Lands given the file's counties. */
  readonly corrected: readonly string[];
  /** Lands whose counties differ from the file's but that staff created or changed: left alone. */
  readonly keptByStaff: readonly string[];
}

export interface PublicLandStore {
  /** Inserts or updates lands by name key; replaces their zones, counties and "csv" point. */
  upsertLands(lands: readonly PublicLandInput[]): Promise<{ readonly inserted: number; readonly updated: number }>;
  /**
   * Adds the committed lands whose name key this database has never seeded and doesn't hold, and
   * remembers every key of the file (`seeded_land_keys`), so a land staff renamed or deleted is never
   * added again. A land it holds only ever gets the file's counties, and only while staff never changed it.
   * Stores the file's hash under `seed_files` key `public-lands`, in the same transaction.
   */
  addSeedLands(lands: readonly SeedLandInput[], hash: string): Promise<SeedLandsResult>;
  count(): Promise<number>;
  list(): Promise<LocationInfo[]>;
  /**
   * Replaces a land's geometries from one source (e.g. a GeoJSON file name).
   * Returns false when no land has that name key.
   */
  replaceGeometries(nameKey: string, source: string, geometries: readonly LandGeometry[]): Promise<boolean>;
  findNear(query: NearQuery): Promise<NearbyLand[]>;
  /** Every public land within the radius → miles (closest of its shapes; 0 inside). */
  landDistances(query: Omit<NearQuery, 'limit'>): Promise<Map<number, number>>;
  /**
   * One point per land: its locations-file point, else the centre of its first shape's bounds.
   * Lands without any geometry are absent from the map.
   */
  points(ids: readonly number[]): Promise<Map<number, LandPoint>>;
  /** Where the hunt cards' Google Maps and onX links point, by land id; lands without geometry are absent. */
  mapTargets(ids: readonly number[]): Promise<Map<number, LandMapTarget>>;
  /**
   * Every land's drawn outline for the search map: its shown polygons (published or staff's) as one
   * MultiPolygon, by land id. Lands showing a `parent` guess (a tract with its WMA's whole shape) are
   * left out: they stay pins.
   */
  mapOutlines(): Promise<readonly LandMapOutline[]>;
  /**
   * The lands whose outline (or staff's shapes) holds the point, smallest first; lands drawn only as a point
   * never match. For a pin on a trip (`placeOf`).
   */
  landsAt(lat: number, lon: number): Promise<readonly { readonly id: number; readonly name: string }[]>;

  // ----- staff edits: each writes its audit entry in the same transaction -----

  /** Every land with its links and a geometry summary (no shapes), by name. */
  listDetailed(): Promise<PublicLandDetail[]>;
  get(id: number): Promise<PublicLandDetail | null>;
  /** Only a land's name (its page's address is checked on every load); null for an unknown land. */
  nameOf(id: number): Promise<string | null>;
  /** Several lands' names by id; unknown ids are left out. */
  namesOf(ids: readonly number[]): Promise<ReadonlyMap<number, string>>;
  /** A land's stored shapes. NotFoundError for an unknown land. */
  geometries(id: number): Promise<StoredGeometry[]>;
  /** ConflictError when another land has the same name key. */
  create(input: PublicLandInput, actor: AuditActor): Promise<PublicLandDetail>;
  /**
   * Replaces name, type, zones, counties and the locations-file point. Hunts stay linked by id.
   * NotFoundError; ConflictError for a stale version or a name another land already has.
   */
  update(id: number, input: PublicLandInput, expectedVersion: number, actor: AuditActor): Promise<PublicLandDetail>;
  /** Deletes the land and its shapes; its hunts lose the link (they are not deleted). */
  remove(id: number, expectedVersion: number, actor: AuditActor): Promise<{ readonly huntsUnlinked: number }>;
  /** Replaces the land's shapes from one source (the locations-file source is set by `update`). */
  setGeometries(
    id: number,
    source: string,
    geometries: readonly LandGeometry[],
    expectedVersion: number,
    actor: AuditActor,
  ): Promise<PublicLandDetail>;
}

export interface GeometrySummary {
  readonly source: string;
  readonly kind: LandGeometry['type'];
  readonly count: number;
}

export interface PublicLandDetail {
  readonly id: number;
  readonly name: string;
  readonly nameKey: string;
  readonly locationType: LocationType | null;
  readonly zones: readonly string[];
  readonly counties: readonly string[];
  /** The locations-file point. */
  readonly position: { readonly lat: number; readonly lon: number } | null;
  readonly geometries: readonly GeometrySummary[];
  /** Hunts linked to it, across all years. */
  readonly hunts: number;
  readonly version: number;
  /** Where the land came from: the owner's locations file, a published map, or staff. */
  readonly origin: LandOrigin;
  /** Its published outline (`LandOutlineStore`), also when hidden or replaced by a staff shape. */
  readonly outline: StoredLandOutline | null;
}

export interface StoredGeometry {
  readonly id: number;
  readonly source: string;
  readonly geometry: LandGeometry;
}

/** One layer of a hunt year's Statewide county map ("deer-zones", "bear-zones"). */
export interface StoredZoneMap {
  readonly layer: string;
  readonly seed: ZoneMapSeed;
}

/**
 * Zone maps by hunt year and layer: which county is in which zone. County names are kept
 * through the `counties` lookup (matched case-insensitively), so lookup merges and renames apply.
 */
export interface ZoneMapStore {
  /** Replaces a hunt year's zones of one layer (its zones and their counties) in one transaction. */
  replace(layer: string, seed: ZoneMapSeed): Promise<void>;
  /** The hunt year's zone maps, every layer, zones in legend order and counties sorted. */
  forSeason(seasonStartYear: number): Promise<StoredZoneMap[]>;
  /** Every stored (hunt year, layer). */
  list(): Promise<{ seasonStartYear: number; layer: string }[]>;
}

// ---------------------------------------------------------------------------
// Deer rut map (per county peak week; see domain/rut.ts)
// ---------------------------------------------------------------------------

export interface RutStore {
  /** Stores a rut map, replacing a stored one with the same source key, in one transaction. */
  replace(seed: RutSeed): Promise<void>;
  /** The map in use (the latest imported), counties sorted by name; null when none is stored. */
  active(): Promise<RutSeed | null>;
  /** Every stored source key. */
  keys(): Promise<string[]>;
  /** Each land's counties with a peak week in the map in use (lands without any are left out). */
  forLands(landIds: readonly number[]): Promise<Map<number, RutCounty[]>>;
}

// ---------------------------------------------------------------------------
// County-wide rule notices (CWD Management Area; see domain/notices.ts)
// ---------------------------------------------------------------------------

export interface CountyNoticeStore {
  /** Replaces one kind's counties with the given set, in one transaction. */
  replace(set: CountyNoticeSet): Promise<void>;
  /** Every stored county of every kind, by kind then county name. */
  list(): Promise<CountyNotice[]>;
  /** Each land's counties (lands without any are left out). */
  landCounties(landIds: readonly number[]): Promise<Map<number, string[]>>;
  /** The counties of each named zone in a hunt year's zone maps (every layer), by location name. */
  zoneCounties(seasonStartYear: number, locationNames: readonly string[]): Promise<Map<string, string[]>>;
}

// ---------------------------------------------------------------------------
// What DNR says about each property (camping, ADA, boat ramp, its page; see domain/wma-info.ts)
// ---------------------------------------------------------------------------

export interface DnrInfoStore {
  /**
   * Stores the seed, replacing every land's row, in one transaction. `lands` maps each row's index
   * in `seed.rows` to a public land id (rows that map to none are left out; when several rows land
   * on one land, a flag is on if any row has it and the first row's links are kept).
   */
  replace(seed: WmaInfoSeed, lands: ReadonlyMap<number, number>): Promise<void>;
  /** Each land's info, staff's values where they set them (lands without any are left out). */
  forLands(landIds: readonly number[]): Promise<Map<number, DnrInfo>>;
  /** One land's DNR values and staff's, side by side (the admin land page). */
  amenities(landId: number): Promise<LandAmenities>;
  /** Every land staff set amenities for, with their values. */
  staffAmenities(): Promise<Map<number, StoredStaffAmenities>>;
  /**
   * Sets staff's amenities for a land (null: use DNR's again), in one transaction with the land's
   * version (+1, 409 when stale) and an audit entry (`amenities.set` / `amenities.clear`).
   */
  setStaffAmenities(
    landId: number,
    values: StaffAmenities | null,
    expectedVersion: number,
    actor: AuditActor,
  ): Promise<LandAmenities>;
}

// ---------------------------------------------------------------------------
// DNR's north Georgia acorn survey (see domain/mast.ts)
// ---------------------------------------------------------------------------

export interface MastStore {
  /**
   * Stores the seed, replacing every survey and route link, in one transaction. `links` are the
   * routes matched to public lands (unmatched routes keep their ratings, linked to no land).
   */
  replace(
    seed: MastSeed,
    links: readonly { readonly route: string; readonly landId: number; readonly relation: MastRelation }[],
  ): Promise<void>;
  /**
   * Stores one hunt year's survey (replacing that year's), keeping the route table and the other
   * years. The stored copy in `harvest_sources` follows.
   */
  replaceSurvey(survey: MastSurvey): Promise<void>;
  /** Replaces the route table and every route's land links, keeping the surveys. */
  replaceRoutes(
    routes: readonly MastRoute[],
    links: readonly { readonly route: string; readonly landId: number; readonly relation: MastRelation }[],
  ): Promise<void>;
  /** The stored route table and surveys (oldest first), or null when nothing was ever stored. */
  stored(): Promise<{ readonly routes: MastRoute[]; readonly surveys: MastSurvey[] } | null>;
  /** Hunt years with a survey, ascending. */
  seasons(): Promise<number[]>;
  /** One hunt year's survey, or null. */
  survey(season: number): Promise<StoredMastSurvey | null>;
  /** Each land's routes, own first, then by name (lands without any are left out). */
  routeLinks(landIds: readonly number[]): Promise<Map<number, MastRouteLink[]>>;
  /**
   * Replaces every land's EPA ecoregion (lands left out get none) and stores the fingerprint of what
   * they were worked out from (`seedLandEcoregions`), in one transaction.
   */
  replaceLandEcoregions(ecoregions: ReadonlyMap<number, LandEcoregion>, fingerprint: string): Promise<void>;
  /** The fingerprint stored with the lands' ecoregions, or null before they were first placed. */
  landEcoregionsFingerprint(): Promise<string | null>;
  /** Each land's EPA ecoregion (lands without one are left out). */
  landEcoregions(landIds: readonly number[]): Promise<Map<number, LandEcoregion>>;
}

/**
 * Published land outlines (`public_land_outlines`, shown as each land's `seed` shapes) and the hash of
 * the seed file they came from. A land shows its outline unless staff hid it or uploaded a shape of
 * their own (`PublicLandStore.setGeometries` keeps that rule).
 */
export interface LandOutlineStore {
  /** The hash of a seed file when last loaded, or null. */
  seedHash(key: string): Promise<string | null>;
  /**
   * Replaces every land's outline and stores the file's hash, in one transaction. Lands left out lose
   * theirs; staff's hidden flags are kept.
   */
  replaceSeed(outlines: readonly SeedLandOutline[], key: string, hash: string): Promise<SeedOutlinesResult>;
  /** Each land's outline, also when hidden or replaced (lands without one are left out). */
  forLands(landIds: readonly number[]): Promise<Map<number, StoredLandOutline>>;
  /**
   * Shows a hidden outline again (it still yields to a staff shape). NotFoundError without a land or
   * an outline; ConflictError for a stale version. Audited as `geometry.restore`.
   */
  restore(id: number, expectedVersion: number, actor: AuditActor): Promise<PublicLandDetail>;
  /** Replaces every land's designated areas and stores the file's hash, in one transaction. */
  replaceAreas(areas: readonly SeedLandArea[], key: string, hash: string): Promise<number>;
  /** A land's designated areas, largest first (smaller ones are drawn on top). */
  areas(landId: number): Promise<Omit<LandAreaDto, 'kind'>[]>;
}

// ---------------------------------------------------------------------------
// New and expanded land (domain/land-changes.ts)
// ---------------------------------------------------------------------------

/** One flag, as staff see it. */
export interface StoredLandChange extends LandChangeFacts {
  readonly id: number;
  readonly publicLandId: number;
  readonly landName: string;
  readonly origin: LandChangeOrigin;
  readonly dismissedBy: string | null;
  /** ISO timestamp: staff looked at an import flag (kept or removed it). */
  readonly reviewedAt: string | null;
  readonly createdAt: string;
  readonly version: number;
}

/** A flag staff add by hand. */
export interface LandChangeWrite {
  readonly publicLandId: number;
  readonly season: number;
  readonly kind: LandChangeKind;
  readonly acresBefore: number | null;
  readonly acresAfter: number | null;
  readonly note: string | null;
  readonly sourceUrl: string | null;
}

/** What the rule reads from the database. */
export interface LandChangeRuleInputs {
  /** Every booklet or staff hunt's place, once per hunt year (rule-made hunts left out). */
  readonly places: readonly {
    readonly season: number;
    readonly locationType: string;
    readonly locationName: string;
    readonly landId: number | null;
    /** The land's `areaKey` name. */
    readonly landKey: string | null;
  }[];
  /** Every booklet listing's name and info line ("6,870 acres • 229.426.5267"), per hunt year. */
  readonly listings: readonly { readonly season: number; readonly name: string; readonly info: string | null }[];
}

/** Staff's part of the flags, by land name key: what `seed/land-changes.json` keeps. */
export interface LandChangeStaffState {
  readonly added: readonly (Omit<LandChangeWrite, 'publicLandId'> & {
    readonly landKey: string;
    readonly landName: string;
    readonly dismissed: boolean;
  })[];
  readonly dismissed: readonly {
    readonly landKey: string;
    readonly landName: string;
    readonly season: number;
    readonly kind: LandChangeKind;
  }[];
}

export interface LandChangeStore {
  ruleInputs(): Promise<LandChangeRuleInputs>;
  /**
   * Makes the import flags these: adds the new ones, updates acres on kept ones, deletes the rest
   * unless staff removed them (a removal stays, so the next run doesn't flag the land again). Staff
   * rows are never touched; a found flag a staff row already holds is skipped.
   */
  replaceFound(found: readonly DetectedLandChange[]): Promise<{ readonly added: number; readonly removed: number }>;
  /** Every flag, newest hunt year first, then land name. */
  list(): Promise<StoredLandChange[]>;
  get(id: number): Promise<StoredLandChange | null>;
  /** The flags of these lands (removed ones too), newest first. */
  forLands(landIds: readonly number[]): Promise<Map<number, StoredLandChange[]>>;
  /** The kinds with a flag in reach of this hunt year on a land with hunts that year. */
  kindsInSeason(season: number): Promise<LandChangeKind[]>;
  /** Import flags of this hunt year nobody has looked at yet. */
  unreviewed(season: number): Promise<number>;
  /** ConflictError when the land already has that flag for that year; NotFoundError for an unknown land. */
  add(input: LandChangeWrite, actor: AuditActor): Promise<StoredLandChange>;
  dismiss(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredLandChange>;
  restore(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredLandChange>;
  /** Marks an import flag looked at and kept. */
  review(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredLandChange>;
  staffState(): Promise<LandChangeStaffState>;
  /** Whether staff have added or removed any flag (start-up then leaves the seed file alone). */
  hasStaffState(): Promise<boolean>;
  /** Puts a seed's staff part in (lands by name key; unknown names are returned). */
  applyStaffState(state: LandChangeStaffState): Promise<{ readonly unknownLands: string[] }>;
}
