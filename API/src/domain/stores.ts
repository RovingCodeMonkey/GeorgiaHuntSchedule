/**
 * Storage ports. Services depend on these interfaces only; the database
 * dialect (SQLite today) lives behind them in `infra/db`. All methods are
 * async so a networked database can implement them without API changes.
 */
import type { Geometry, MultiPolygon } from 'geojson';
import type { AnimalGroup } from './animal-groups.js';
import type { CalendarSpan } from './calendar.js';
import type { CalendarDay, CalendarMonth, RangeCount } from './calendar-month.js';
import type {
  HarvestCandidateHunt,
  StoredHarvestHistory,
  HarvestStat,
  HarvestStatFilter,
  HarvestStatForMatch,
  HarvestStatForHistory,
  HarvestStatInput,
  HarvestStatLink,
  HistoryCandidateHunt,
  HuntHarvestHistory,
} from './harvest.js';
import type { BookletExcerpt, BookletExtraction } from './booklet.js';
import type { BookletPageSet } from './booklet-pages.js';
import type { HuntRecord, LocationType } from './hunt.js';
import type {
  AreaBearHarvest,
  AreaTurkeyHarvest,
  BearHarvestSeed,
  CountyHarvestAnimal,
  CountyHarvestFigure,
  TurkeySpring,
} from './county-harvest.js';
import type { OutlineSource } from './land-outlines.js';
import type { TripAudience, TripPinKind, TripRole, TripSeenBy, TripStay, TripState } from './trips.js';
import type { CountyNotice, CountyNoticeSet } from './notices.js';
import type {
  CalculatedLandAntlers,
  ClashChoices,
  CountyAntlerRecord,
  LandAntlerDetail,
  ListedLandAntlers,
  RegistryBuck,
  StaffAntlerResolution,
  StaffAntlersInput,
  StoredStaffAntlers,
} from './antlers.js';
import type { DnrInfo, LandAmenities, StaffAmenities, StoredStaffAmenities, WmaInfoSeed } from './wma-info.js';
import type {
  LandEcoregion,
  MastRelation,
  MastRoute,
  MastRouteLink,
  MastSeed,
  MastSurvey,
  StoredMastSurvey,
} from './mast.js';
import type { RutCounty, RutSeed, RutStageKey } from './rut.js';
import type { ZoneMapSeed } from './zone-map.js';
import type { LocationInfo } from './location.js';
import type { SeedLandOutline, SeedOutlinesResult, StoredLandOutline } from './land-outlines.js';
import type { LandAreaDto, SeedLandArea } from './land-areas.js';
import type { LandOrigin } from './public-lands-seed.js';
import type { FriendRelation } from './friends.js';
import type { HuntInviteStatus } from './invites.js';
import type { HuntMark, MarkView, PlanMark } from './marks.js';
import type { DayRange } from './mark-days.js';
import type { SearchScope } from './vocabulary.js';
import type {
  DataLoadSummary,
  LoadPreview,
  NewDataLoad,
  PlaceAlias,
  SourceKey,
  StoredDataLoad,
} from './data-sources.js';
import type { SourceCheck } from './data-checks.js';
import type { HogMark, HogMarkStatus, HogRow, HogSourceHunt } from './feral-hogs.js';
import type { CorpsProject } from './corps.js';
import type { SavedSearch, SavedSearchPage } from './saved-search.js';
import type { DetectedLandChange, LandChangeFacts, LandChangeKind, LandChangeOrigin } from './land-changes.js';

// ---------------------------------------------------------------------------
// Hunts
// ---------------------------------------------------------------------------

/**
 * Where a hunt row came from: a booklet import, staff (added or edited by hand), the feral hog rule
 * (a hog hunt made from the land's other seasons, `domain/feral-hogs.ts`) or a Corps of Engineers
 * project's rules (a hunt made from Georgia's seasons, `domain/corps.ts`). Rule-made rows are never
 * exported or edited by hand.
 */
export const HUNT_ORIGINS = ['import', 'manual', 'hog-rule', 'corps-rule'] as const;
/** Origins of hunts the site makes itself from a rule. */
export const RULE_ORIGINS = ['hog-rule', 'corps-rule'] as const satisfies readonly HuntOrigin[];
export type HuntOrigin = (typeof HUNT_ORIGINS)[number];

/** One exported row plus the public land it was matched to (by `LocationInfo.key`). */
export interface HuntInput extends HuntRecord {
  readonly publicLandKey: string | null;
  /** Set to "manual" only for staff rows replayed from a seed file; absent means "import". */
  readonly origin?: HuntOrigin;
}

export interface SeasonImport {
  readonly seasonStartYear: number;
  readonly sourceFile: string;
  readonly fileSha256: string;
  readonly llmCalls: number;
  readonly warnings: readonly string[];
  readonly records: readonly HuntInput[];
}

export interface ImportSummary {
  readonly importId: number;
  readonly seasonStartYear: number;
  readonly rowsInserted: number;
  /**
   * Earlier booklet rows removed: when a new row matched several, the others merged into the one
   * kept, or rows a staff row now covers.
   */
  readonly rowsReplaced: number;
  /** Earlier booklet rows a new row matched and updated in place (the hunt keeps its id). */
  readonly rowsUpdated: number;
  /**
   * New rows not stored because a staff-edited row covers them. The staff row keeps its values; the
   * booklet's version waits on it as pending import data when it differs (also a warning).
   */
  readonly rowsKept: number;
}

export interface StoredHunt extends HuntRecord {
  readonly id: number;
  readonly importId: number;
  readonly seasonStartYear: number;
  readonly publicLandId: number | null;
  /** Canonical tags from the specification key table ("Quota", "Youth"…). */
  readonly specificationTags: readonly string[];
  /** Miles from the search point to the hunt's public land; null without a distance search. */
  readonly distanceMiles: number | null;
  readonly origin: HuntOrigin;
  /** Optimistic concurrency token: edits must name the version they read. */
  readonly version: number;
  /** Last staff edit (ISO timestamp) and who made it; null for untouched booklet rows. */
  readonly editedAt: string | null;
  readonly editedBy: string | null;
  /** True when the booklet's version is kept, so the row can be reverted to it. */
  readonly revertible: boolean;
  /** True when a later import's version of this staff row is waiting for staff to decide on it. */
  readonly hasPendingImport: boolean;
  /** Earlier seasons' check-in results for this hunt; null when none match. */
  readonly harvest: StoredHarvestHistory | null;
}

/** A hunt as staff write it: the booklet fields plus its public land. */
export interface HuntChange extends HuntRecord {
  readonly publicLandId: number | null;
}

/** A later import's version of a staff row, waiting for staff to use it or keep their values. */
export interface PendingImport {
  readonly importId: number;
  /** ISO timestamp of that import. */
  readonly importedAt: string;
  readonly sourceFile: string;
  readonly values: HuntChange;
}

/** One booklet import (or seed load) and what it did. */
export interface ImportRun {
  readonly id: number;
  readonly seasonStartYear: number;
  readonly sourceFile: string;
  readonly fileSha256: string;
  /** ISO timestamp. */
  readonly importedAt: string;
  readonly rowsInserted: number;
  readonly rowsReplaced: number;
  readonly rowsUpdated: number;
  readonly llmCalls: number;
  readonly warnings: readonly string[];
}

/** Hunt counts per year, for the admin overview. */
export interface SeasonStats {
  readonly seasonStartYear: number;
  readonly hunts: number;
  /** Rows added or edited by staff. */
  readonly manual: number;
  /** Staff rows with a newer booklet version waiting for a decision. */
  readonly pending: number;
}

/**
 * Hunt search filters. Every list is "any of these values"; omitted or empty means all.
 * Specifications are the exception: a hunt must carry ALL listed tags.
 */
export interface HuntFilter {
  /** One side of the public search (`STATEWIDE_LOCATION_TYPES`); absent = every hunt. */
  readonly scope?: SearchScope;
  readonly seasonStartYears?: readonly number[];
  readonly locationTypes?: readonly LocationType[];
  /** Exact names (case-insensitive); sub-areas "(…)" are separate names. */
  readonly locationNames?: readonly string[];
  /** Hunts that list one of these counties (case-insensitive; hunts listing none never match). */
  readonly counties?: readonly string[];
  /** Hunts linked to these public lands (a land's hunts may use several booklet names). */
  readonly publicLandIds?: readonly number[];
  readonly animals?: readonly string[];
  readonly weaponTypes?: readonly string[];
  readonly specifications?: readonly string[];
  /** Hunts open on or after this ISO date (end_date >= dateFrom). */
  readonly dateFrom?: string;
  /** Hunts open on or before this ISO date (start_date <= dateTo). */
  readonly dateTo?: string;
  /** Staff search: rows from these origins only. */
  readonly origins?: readonly HuntOrigin[];
  /** Staff search: only staff rows with a newer booklet version waiting for a decision. */
  readonly pendingImport?: boolean;
  /** Staff search: text found (case-insensitive) in the location name, notes or source text. */
  readonly text?: string;
  /**
   * Only hunts whose mark by this user is one of `show` ('none' = hunts the user hasn't marked; the
   * user id comes from the session).
   */
  readonly markedBy?: { readonly userId: string; readonly show: readonly MarkView[] };
  /** With a date filter, also return undated rows (Dates Not Published, unresolved State Season). */
  readonly includeUndated?: boolean;
  /**
   * Deer rut (public search): only Deer hunts at a public land with a county in one of these stages
   * on some day the hunt is open and inside `dateFrom`..`dateTo` (open-ended when absent). Undated
   * hunts never match.
   */
  readonly rutStages?: readonly RutStageKey[];
  /**
   * Public search: leave out generated feral hog rows (`origin = 'hog-rule'`). Set unless the Animal
   * filter names the hog animal, so a hog land's seasons don't all show twice.
   */
  readonly hideHogRule?: boolean;
  /**
   * Specialty hunts (public search): hunts carrying a `SPECIALTY_TAGS` tag are left out unless they
   * carry one of `except` (any of). With `only`, regular hunts are left out too: just the hunts
   * carrying one of `except`.
   */
  readonly specialty?: { readonly except: readonly string[]; readonly only?: boolean };
  /**
   * New and expanded land (public search, any of): hunts whose land has a flag of one of these kinds,
   * not removed by staff, from this hunt year or the one before (`domain/land-changes.ts`).
   */
  readonly landChange?: readonly LandChangeKind[];
  /**
   * Animal groups picked as a whole (public search, already expanded into `animals`): results are
   * clustered per group, place, dates and weapon (`searchClusters`), and calendar events are grouped
   * under the group's label.
   */
  readonly clusterGroups?: readonly AnimalGroup[];
  /**
   * Distance search: public land id → miles from the search point (from
   * `PublicLandStore.landDistances`). Enables the `distance` sort; hunts with no distance
   * (no public land, or a land with no known position) sort after every measured one.
   */
  readonly landDistances?: ReadonlyMap<number, number>;
  /**
   * Radius search: only hunts at the lands in `landDistances`. Without it every matching hunt
   * is returned and distances only order them ("any distance").
   */
  readonly restrictToLands?: boolean;
}

export const HUNT_SORT_KEYS = [
  'distance',
  'start_date',
  'end_date',
  'season',
  'location_type',
  'location_name',
  'animal',
  'weapon',
  'specifications',
  'counties',
  'last_hunters',
  'last_harvest',
  'last_success',
  'avg_success',
  /** Earliest peak rut week of a Deer hunt's land; other hunts last. */
  'rut',
  /**
   * Harvest around a Bear or Turkey hunt's land (highest county level, then bears or gobblers on the
   * land); other hunts last.
   */
  'nearby_harvest',
  /**
   * The Recommended score (`domain/recommend.ts`): quality × closeness × the viewer's mark boost.
   * With a search point, unmeasured hunts last.
   */
  'recommended',
  /** The best buck on record at a Deer hunt's land (`domain/antlers.ts`); other hunts last. */
  'antlers',
  /**
   * The trophy sorts (`trophyScore`): the antler factor × closeness × mark boost × freshness, and with
   * `trophy_success` × the hunt's buck success. Other animals last; with a search point, unmeasured
   * hunts last.
   */
  'trophy',
  'trophy_success',
] as const;
export type HuntSortKey = (typeof HUNT_SORT_KEYS)[number];

export interface HuntSort {
  readonly key: HuntSortKey;
  readonly descending: boolean;
}

export interface HuntPage {
  readonly limit?: number;
  readonly offset?: number;
  /** Applied in order; the row id is always the final tie-break. */
  readonly sort?: readonly HuntSort[];
  /** The signed-in user whose marks boost the `recommended` and trophy sorts; absent = no boost. */
  readonly viewerId?: string | null;
  /** What the `antlers` and trophy sorts order by (`trophySortData`); absent = they order nothing. */
  readonly trophy?: TrophySortData | undefined;
}

/** Each land's antler figures, worked out from the profile's rule for one search. */
export interface TrophySortData {
  /** The animals the sorts rate ("Deer"). */
  readonly animals: readonly string[];
  /** Land id → the score it shows, in eighths (lands without one are left out). */
  readonly scores: ReadonlyMap<number, number>;
  /** Land id → `antlerFactor` of that score. */
  readonly factors: ReadonlyMap<number, number>;
  /** The factor of a hunt whose land has no score. */
  readonly missingFactor: number;
}

export interface HuntSearchResult {
  /** Matching rows before paging. */
  readonly total: number;
  readonly hunts: StoredHunt[];
}

/**
 * Hunts of one picked animal group at one place, on the same dates, with the same weapon and tags:
 * booklet rows that differ only in animal. A hunt matched as a lone animal is a cluster of one.
 */
export interface HuntCluster {
  /** The group's key and label; null for a cluster of one matched as a lone animal. */
  readonly group: string | null;
  readonly label: string | null;
  /** In the search's order. */
  readonly huntIds: readonly number[];
}

/** What decides which cluster a hunt falls into (`foldClusters`). */
export interface HuntClusterFields {
  readonly id: number;
  readonly animal: string;
  readonly locationType: string;
  readonly locationName: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly weaponType: string;
  /** Canonical tag names, '|'-separated in any order; null without any. */
  readonly tags: string | null;
}

/** The sorts that depend on the search point or the viewer's marks; the others are a value of the hunt itself. */
type PersonalSortKey = 'distance' | 'recommended' | 'trophy' | 'trophy_success';

/**
 * What sorting, clustering and mapping need to know of one hunt, whoever searches from wherever: read once for a
 * whole hunt year and shared by everyone (`services/hunt-lists.ts`), so it never holds a distance or a mark.
 */
export interface HuntFacts extends HuntClusterFields {
  readonly publicLandId: number | null;
  /** Tagged "Archery Only Area". */
  readonly archeryOnly: boolean;
  /** The value of each sort, as the SQL search orders by it. A new sort key needs one here. */
  readonly values: Readonly<Record<Exclude<HuntSortKey, PersonalSortKey>, string | number | null>>;
  /** The scores before closeness, marks and freshness; null: the sort doesn't rate this animal. */
  readonly scores: Readonly<Record<Exclude<PersonalSortKey, 'distance'>, number | null>>;
  /** Gets the steeper distance curve (`isSmallHunt`). */
  readonly small: boolean;
  /** The land's New or Expanded factor in this hunt year; 1 without a flag. */
  readonly freshness: number;
}

export interface HuntClusterResult {
  /** Matching clusters before paging. */
  readonly total: number;
  /** Matching hunts before paging. */
  readonly huntTotal: number;
  /** One page of clusters, in the search's order (a cluster sorts where its first hunt does). */
  readonly clusters: readonly HuntCluster[];
  /** Every hunt of the page's clusters, in cluster order. */
  readonly hunts: StoredHunt[];
}

export interface LandHuntSummary {
  readonly publicLandId: number;
  readonly huntCount: number;
  readonly animals: readonly string[];
  /** Some matching hunt there carries the "Archery Only Area" tag. */
  readonly archeryOnly: boolean;
}

/** Matching hunts under one booklet location name (e.g. "Zone Cyan"). */
export interface LocationNameCount {
  readonly locationName: string;
  readonly huntCount: number;
}

/** Inclusive ISO dates of a calendar view (a week). */
export interface CalendarWindow {
  readonly from: string;
  readonly to: string;
}

export interface CalendarSpans {
  /** Unordered (the service orders them with the profile's weapons: `orderSpans`). */
  readonly spans: readonly CalendarSpan[];
  /** Matching hunts without dates, which no calendar day can show. */
  readonly undated: number;
  /** The first day after the window on which a matching hunt opens, or null. */
  readonly nextOpen: string | null;
}

export interface CalendarDays {
  readonly days: readonly CalendarDay[];
  /** Matching hunts without dates, which no calendar day can show. */
  readonly undated: number;
  /** The first day after the window on which a matching hunt opens, or null. */
  readonly nextOpen: string | null;
}

/** A statewide hunt name whose hunts list their counties ("Dog-Deer Permit Counties"). */
export interface CountyList {
  readonly locationName: string;
  /** Every county its hunts list that year, sorted. */
  readonly counties: readonly string[];
}

export interface LocationSummary {
  readonly lands: readonly LandHuntSummary[];
  /** Matching hunts with no public land (Statewide, County Zone, unlinked names). */
  readonly unmapped: number;
}

/** A public land's representative map point. */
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

export interface LandPoint {
  readonly id: number;
  readonly name: string;
  readonly locationType: LocationType | null;
  readonly lat: number;
  readonly lon: number;
}

/**
 * What `GET /api/hunts/filters` returns: the values present plus the profile's animal groups, each
 * cut down to the animals present (a group may be empty).
 */
export interface FilterOptions extends StoredFilterOptions {
  readonly animalGroups: readonly AnimalGroup[];
}

/** Distinct values present in the data, for building search forms. */
export interface StoredFilterOptions {
  readonly seasons: readonly number[];
  readonly locationTypes: readonly string[];
  readonly locationNames: readonly string[];
  readonly animals: readonly string[];
  readonly weaponTypes: readonly string[];
  readonly specifications: readonly string[];
  readonly dateRange: { readonly min: string | null; readonly max: string | null };
  /** Public lands with hunts, for labelling a `public_land` filter (id → the land's own name). */
  readonly publicLands: readonly { readonly id: number; readonly name: string }[];
}

/** Booklet rows of one hunt year, location type and name, and the land they are linked to. */
export interface HuntLandLink {
  readonly seasonStartYear: number;
  readonly locationType: LocationType;
  readonly locationName: string;
  readonly publicLandId: number | null;
  /** The land's name key; null without a land. */
  readonly publicLandKey: string | null;
}

/** Booklet rows of one hunt year, location type and name, to be linked to the land with this key. */
export interface HuntLandRelink {
  readonly seasonStartYear: number;
  readonly locationType: LocationType;
  readonly locationName: string;
  readonly publicLandKey: string | null;
}

export interface HuntLandRelinkSummary {
  /** Hunt rows whose land changed. */
  readonly rows: number;
  /** Lands those rows left or joined. */
  readonly landIds: readonly number[];
  /** Hunt years with a changed row. */
  readonly seasons: readonly number[];
}

export interface HuntStore {
  /**
   * Stores a season's records. Hunt ids are stable: a record that matches booklet rows of earlier
   * imports (same location type, location name, animal and weapon type, overlapping dates, or both
   * undated in the same season) **updates** its closest match in place (same dates and details
   * first, then the most overlapping days, then the lowest id; each row goes to one record).
   * Matches no record takes are merged into it and deleted. Other rows are kept; records matching
   * nothing are inserted. Rows of the same import never match each other.
   *
   * Staff rows (origin "manual") are never changed. A record that matches one, by its current
   * values, the booklet values it was edited from, or its pending ones, is not stored: when it
   * differs from the row, from what the row was edited from and from a version staff dismissed, it
   * waits on the row as pending import data (the latest import's only) and the import gets a
   * warning; otherwise any older waiting version is dropped. Booklet rows it matched are merged
   * into the staff row.
   */
  importSeason(input: SeasonImport): Promise<ImportSummary>;
  searchHunts(filter?: HuntFilter, page?: HuntPage): Promise<HuntSearchResult>;
  /** How many hunts match: the search's `total` without a page (the header's quick filter counts). */
  countHunts(filter?: HuntFilter): Promise<number>;
  /**
   * The search clustered by `filter.clusterGroups` (see `HuntCluster`); paging counts clusters.
   * Without groups every hunt is a cluster of one.
   */
  searchClusters(filter: HuntFilter, page: HuntPage): Promise<HuntClusterResult>;
  /** The ids of the matching hunts, in id order. */
  huntIds(filter?: HuntFilter): Promise<number[]>;
  /** The facts of every hunt of a hunt year, in id order; the antler sorts order nothing without `trophy`. */
  huntFacts(seasonStartYear: number, trophy?: TrophySortData): Promise<HuntFacts[]>;
  /** These hunts, without a distance, in no set order; unknown ids are left out. */
  getHunts(ids: readonly number[]): Promise<StoredHunt[]>;
  /** Matching hunts grouped by public land (for maps), plus how many have no public land. */
  locationSummary(filter?: HuntFilter): Promise<LocationSummary>;
  /** Matching hunts per location name, most first (zone and county maps). */
  countByLocationName(filter?: HuntFilter): Promise<LocationNameCount[]>;
  /**
   * Dated matching hunts open on some day of the window (a hunt without an end date is one day),
   * folded into spans by animal, weapon and the days they cover there (the season calendar). The
   * filter's own date window is not applied.
   */
  calendarSpans(filter: HuntFilter, window: CalendarWindow): Promise<CalendarSpans>;
  /**
   * Matching hunts counted per day of the window (open, opening, closing), every day listed: the
   * month grid. The filter's own date window is not applied.
   */
  calendarDays(filter: HuntFilter, window: CalendarWindow): Promise<CalendarDays>;
  /** Matching hunts counted per month (`YYYY-MM`, in the order given): the month rail. */
  calendarMonths(filter: HuntFilter, months: readonly string[]): Promise<CalendarMonth[]>;
  /**
   * Matching hunts counted per range of days (in the order given), as the List counts them for those
   * dates: the Availability tab's "Show 129 hunts".
   */
  calendarRanges(filter: HuntFilter, ranges: readonly DayRange[]): Promise<RangeCount[]>;
  /** Statewide-side hunt names whose hunts list counties, in a hunt year (the county map). */
  countyLists(seasonStartYear: number): Promise<CountyList[]>;
  /** Options across all data, or only the given seasons and side of the search. */
  filterOptions(seasonStartYears?: readonly number[], scope?: SearchScope): Promise<StoredFilterOptions>;
  /** Hunt years present, ascending. */
  seasons(): Promise<number[]>;
  /** The newest hunt year present, or null without hunts. Read for every search of `season: "latest"`, so it is quick. */
  latestSeason(): Promise<number | null>;
  /**
   * A season's current rows as an import (records linked to lands by name key), described by
   * its latest import. Replaying it into an empty database rebuilds the season (seed files).
   */
  exportSeason(seasonStartYear: number): Promise<SeasonImport>;
  /**
   * Booklet rows' land links (`origin` "import" only): one entry per hunt year, location type,
   * location name and land.
   */
  landLinks(): Promise<HuntLandLink[]>;
  /**
   * Points the booklet rows of each hunt year, location type and name at the land named by key
   * (none for null or an unknown key). Staff rows and rule-made rows are left alone: staff may set
   * a hunt's land by hand, and rule-made rows follow their sources when rebuilt. The lands' animal
   * lists are worked out again from their hunts.
   */
  relinkLands(changes: readonly HuntLandRelink[]): Promise<HuntLandRelinkSummary>;
  /** The link rule version booklet rows were last relinked with (`LAND_LINK_VERSION`), or null. */
  landLinkVersion(): Promise<string | null>;
  setLandLinkVersion(version: string): Promise<void>;
  /** The SHA-256 of the hunt year's seed file when it was last loaded (`seed_files` key `hunts-YYYY`), or null. */
  seasonSeedHash(seasonStartYear: number): Promise<string | null>;
  setSeasonSeedHash(seasonStartYear: number, sha256: string): Promise<void>;

  // ----- staff edits: each writes its audit entry in the same transaction -----

  getHunt(id: number): Promise<StoredHunt | null>;
  /**
   * Adds a hunt by hand (origin "manual"), attached to the season's latest import.
   * Throws ValidationError when the season has no import or the public land doesn't exist.
   */
  createHunt(seasonStartYear: number, change: HuntChange, actor: AuditActor): Promise<StoredHunt>;
  /**
   * Replaces a hunt's fields and marks it "manual" (keeping the booklet's version for revert).
   * Throws NotFoundError, or ConflictError when `expectedVersion` is stale.
   */
  updateHunt(id: number, change: HuntChange, expectedVersion: number, actor: AuditActor): Promise<StoredHunt>;
  deleteHunt(id: number, expectedVersion: number, actor: AuditActor): Promise<void>;
  /**
   * Restores the booklet's version an edited row came from, and drops any pending import data.
   * ConflictError when there is none.
   */
  revertHunt(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredHunt>;
  /** A staff row's waiting booklet version, or null. */
  pendingImport(id: number): Promise<PendingImport | null>;
  /**
   * Uses a staff row's waiting booklet version: the row takes its values and becomes a booklet row
   * of that import again. ConflictError when nothing is waiting or `expectedVersion` is stale.
   */
  acceptPendingImport(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredHunt>;
  /**
   * Keeps the staff values: the waiting version is dropped and remembered, so a later import offers
   * only a different one. ConflictError when nothing is waiting or `expectedVersion` is stale.
   */
  dismissPendingImport(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredHunt>;

  /** Imports, newest first. */
  listImports(): Promise<ImportRun[]>;
  /** One import, or null. */
  getImport(id: number): Promise<ImportRun | null>;
  seasonStats(): Promise<SeasonStats[]>;
}

// ---------------------------------------------------------------------------
// Lookup lists
// ---------------------------------------------------------------------------

/**
 * Lookup lists staff can edit. Specification tags are not among them: they are a fixed
 * vocabulary in code (`SpecificationTagSchema`) that the parser and search depend on.
 */
export const LOOKUP_KINDS = ['animal', 'weapon', 'county', 'zone'] as const;
export type LookupKind = (typeof LOOKUP_KINDS)[number];

export interface LookupEntry {
  readonly id: number;
  readonly name: string;
  /** Hunts using it. */
  readonly hunts: number;
  /** Public lands using it (counties, zones, generally available animals). */
  readonly publicLands: number;
}

export interface LookupStore {
  /** Every entry, by name. */
  list(kind: LookupKind): Promise<LookupEntry[]>;
  /** ConflictError when the name exists (case-insensitive). */
  create(kind: LookupKind, name: string, actor: AuditActor): Promise<LookupEntry>;
  /** Renames everywhere it is used. ConflictError when another entry has the name. */
  rename(kind: LookupKind, id: number, name: string, actor: AuditActor): Promise<LookupEntry>;
  /** Moves every use of `id` onto `intoId`, then deletes `id` (two spellings of one thing). */
  merge(kind: LookupKind, id: number, intoId: number, actor: AuditActor): Promise<LookupEntry>;
  /** ConflictError while anything uses it (merge it instead). */
  remove(kind: LookupKind, id: number, actor: AuditActor): Promise<void>;
}

// ---------------------------------------------------------------------------
// Public lands
// ---------------------------------------------------------------------------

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

export interface PublicLandStore {
  /** Inserts or updates lands by name key; replaces their zones, counties and "csv" point. */
  upsertLands(lands: readonly PublicLandInput[]): Promise<{ readonly inserted: number; readonly updated: number }>;
  /**
   * Adds the committed lands whose name key this database has never seeded and doesn't hold, and
   * remembers every key of the file (`seeded_land_keys`), so a land staff renamed or deleted is never
   * added again. Lands it holds are never changed. Stores the file's hash under `seed_files` key
   * `public-lands`, in the same transaction. Returns the names added.
   */
  addSeedLands(lands: readonly SeedLandInput[], hash: string): Promise<{ readonly added: readonly string[] }>;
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

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

/** Who made a change and in which request. */
export interface AuditActor {
  readonly userId: string | null;
  /** Human-readable, kept after the user is deleted (their email at the time). */
  readonly label: string | null;
  readonly requestId: string | null;
}

/**
 * What an audit entry is about. Typed so a new writer can't invent a spelling the admin audit
 * page's filter and links don't know (land changes once wrote 'public_land').
 */
export const AUDIT_ENTITIES = [
  'hunt',
  'publicLand',
  'user',
  'import',
  'booklet',
  'data_load',
  'place_alias',
  'harvest',
  ...LOOKUP_KINDS,
] as const;
export type AuditEntity = (typeof AUDIT_ENTITIES)[number];

/** Spellings older databases hold, read as today's (no migration rewrites the append-only log). */
export const LEGACY_AUDIT_ENTITIES: Readonly<Record<string, AuditEntity>> = { public_land: 'publicLand' };

export interface AuditEntryInput {
  readonly actor: AuditActor;
  /** "<entity>.<verb>", e.g. "user.invite", "hunt.update". */
  readonly action: string;
  readonly entity: AuditEntity;
  readonly entityId: string | null;
  /** JSON-serialisable snapshots; secrets must never be included. */
  readonly before?: unknown;
  readonly after?: unknown;
}

export interface AuditEntry {
  readonly id: number;
  /** ISO timestamp. */
  readonly at: string;
  readonly actorUserId: string | null;
  readonly actorLabel: string | null;
  readonly action: string;
  readonly entity: string;
  readonly entityId: string | null;
  readonly before: unknown;
  readonly after: unknown;
  readonly requestId: string | null;
}

export interface AuditQuery {
  readonly entity?: string;
  readonly entityId?: string;
  readonly actorUserId?: string;
  readonly limit?: number;
  readonly offset?: number;
}

/** Append-only: entries are never updated or deleted. */
export interface AuditStore {
  record(entry: AuditEntryInput): Promise<void>;
  /** Newest first. */
  list(query?: AuditQuery): Promise<{ readonly total: number; readonly entries: AuditEntry[] }>;
}

// ---------------------------------------------------------------------------
// Harvest statistics
// ---------------------------------------------------------------------------

export interface HarvestStatStore {
  /** The season's deer and bear hunts outside statewide and zone rules (what statistics can describe). */
  candidateHunts(seasonStartYear: number): Promise<HarvestCandidateHunt[]>;
  /**
   * Replaces the season's statistics (dropping their hunt links) in one transaction and records an
   * audit entry whose `after` is `auditSummary` (counts only). Returns the stored rows for matching.
   */
  replaceSeason(
    seasonStartYear: number,
    stats: readonly HarvestStatInput[],
    fetchedAt: string,
    actor: AuditActor,
    auditSummary: unknown,
  ): Promise<HarvestStatForMatch[]>;
  /** The season's statistics, for matching them to hunts again. */
  statsForMatch(seasonStartYear: number): Promise<HarvestStatForMatch[]>;
  /** Replaces every hunt link of the season's statistics. */
  replaceLinks(seasonStartYear: number, links: readonly HarvestStatLink[]): Promise<void>;
  /** Matching statistics, by place, animal, weapon and start date. */
  list(filter?: HarvestStatFilter): Promise<HarvestStat[]>;
  /** Seasons that have statistics, ascending. */
  seasons(): Promise<number[]>;
  /** Deer and bear hunts of every season outside statewide and zone rules, for history. */
  historyCandidates(): Promise<HistoryCandidateHunt[]>;
  /** Every season's statistics, for history. */
  allStatsForMatch(): Promise<HarvestStatForHistory[]>;
  /** Replaces every hunt's harvest history in one transaction. */
  replaceHistory(rows: readonly HuntHarvestHistory[], computedAt: string): Promise<void>;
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
// Trophy antlers (best buck per land and county; see domain/antlers.ts)
// ---------------------------------------------------------------------------

export interface AntlerStore {
  /**
   * Stores an applied trophy list, replacing the list's land and county rows, and applies what the
   * list does to staff's scores (`resolutions`: each bumps the land's version and is audited), in
   * one transaction. Counties not in the county list are left out.
   */
  replaceList(
    lands: readonly ListedLandAntlers[],
    counties: readonly CountyAntlerRecord[],
    resolutions: readonly StaffAntlerResolution[],
    actor: AuditActor,
  ): Promise<void>;
  /** Whether a list was ever applied (it has a land or county row). */
  hasList(): Promise<boolean>;
  /** The applied list's rows, by land id. */
  listed(): Promise<Map<number, ListedLandAntlers>>;
  /** The app's own scores, by land id. */
  calculated(): Promise<Map<number, CalculatedLandAntlers>>;
  /** Replaces every calculated score (one transaction); returns whether anything changed. */
  replaceCalculated(rows: readonly CalculatedLandAntlers[]): Promise<boolean>;
  /** The applied list's county records, by county name. */
  countyRecords(): Promise<CountyAntlerRecord[]>;
  /** Replaces the Deer Registry's rows (one transaction); rows naming no stored county are left out. */
  replaceRegistry(rows: readonly RegistryBuck[]): Promise<void>;
  /** How many registry rows are stored. */
  registrySize(): Promise<number>;
  /** Each county's registry bucks (count) and best buck, by county name. */
  registryByCounty(): Promise<Map<string, { readonly count: number; readonly best: CountyAntlerRecord }>>;
  /** Every land staff set a score for. */
  staff(): Promise<Map<number, StoredStaffAntlers>>;
  /** One land's rows side by side (NotFoundError for an unknown land). */
  detail(landId: number): Promise<LandAntlerDetail>;
  /**
   * Sets staff's score for a land (null: remove it), remembering the list's row at the time, in one
   * transaction with the land's version (+1, 409 when stale) and an audit entry (`antlers.set` /
   * `antlers.clear`).
   */
  setStaff(
    landId: number,
    values: StaffAntlersInput | null,
    expectedVersion: number,
    actor: AuditActor,
  ): Promise<LandAntlerDetail>;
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
// Harvest around an area (bear and turkey by county and WMA; see domain/county-harvest.ts)
// ---------------------------------------------------------------------------

/** One season's legal harvest in a county, a public land or a region. */
export interface PlaceSeasonHarvest {
  /** County name, public land id (as text) or region key. */
  readonly place: string;
  readonly season: number;
  readonly harvested: number;
}

export interface LandSeasonHarvest {
  readonly publicLandId: number;
  readonly season: number;
  readonly harvested: number;
  /** DNR's names for the land in that season ("Rich Mt", "Rich Mt - Cartecay"), sorted. */
  readonly sourceNames: readonly string[];
}

export interface AreaHarvestStore {
  /**
   * Stores the bear summaries, replacing a stored source with the same key, in one transaction.
   * `lands` maps DNR's WMA names to public land ids (names that map to none are left out; several
   * names on one land in one season are added up).
   */
  replaceBear(seed: BearHarvestSeed, lands: ReadonlyMap<string, number>): Promise<void>;
  /** The seed file a source was loaded from (null when it isn't stored). */
  storedSeed(key: string): Promise<string | null>;
  /** Every county's seasons for an animal (only county tables that count every bear). */
  countySeasons(animal: string): Promise<PlaceSeasonHarvest[]>;
  /** Lands' own seasons for an animal (every land when `landIds` is absent). */
  landSeasons(animal: string, landIds?: readonly number[]): Promise<LandSeasonHarvest[]>;
  /** Region totals for an animal ("north", "central", "south"). */
  regionSeasons(animal: string): Promise<PlaceSeasonHarvest[]>;
  /**
   * Sets the area of every stored county that has none, from county outlines (`countyKey(name)` →
   * square miles); counties aren't created. Returns how many were set.
   */
  fillCountyAreas(areas: ReadonlyMap<string, number>): Promise<number>;
  /** Each county's area in square miles, by county name. */
  countyAreas(): Promise<Map<string, number>>;
  /** Every county with figures for an animal (the bear or turkey rule), for the Statewide map. */
  countyFigures(animal: CountyHarvestAnimal): Promise<CountyHarvestFigure[]>;
  /**
   * Bear harvest around each land (lands with nothing to show are left out): its counties'
   * figures, its own WMA rows, and its zone's totals when a county has no figure (the latest
   * stored bear zone map says which).
   */
  bearAreas(landIds: readonly number[]): Promise<Map<number, AreaBearHarvest>>;
  /**
   * Turkey harvest around each land (lands with nothing to show are left out): its counties'
   * Game Check figures, its own WMA rows, and its regions' latest brood surveys.
   */
  turkeyAreas(landIds: readonly number[]): Promise<Map<number, AreaTurkeyHarvest>>;
  /** A stored source's name and link; null when it isn't stored. */
  source(key: string): Promise<{ name: string; url: string } | null>;
  /**
   * Stores one spring of turkey figures, replacing that hunt year's (and that brood survey year's)
   * rows of the turkey source, in one transaction. `lands` maps DNR's WMA names (`turkeyWmaName`) to
   * public land ids; several rows on one land are added up. Counties' physiographic regions are
   * replaced by the spring's.
   */
  replaceTurkeySpring(spring: TurkeySpring, lands: ReadonlyMap<string, number>): Promise<void>;
  /** Hunt years with stored turkey figures, oldest first. */
  turkeySeasons(): Promise<number[]>;
  /** Lands' own turkey rows with DNR's area for each spring (every land when `landIds` is absent). */
  landTurkeySeasons(landIds?: readonly number[]): Promise<(LandSeasonHarvest & { areaSqMi: number | null })[]>;
  /** The brood survey, by region and year, oldest first. */
  broodSurveys(): Promise<{ region: string; surveyYear: number; hens: number; poults: number }[]>;
  /** Each county's region of one kind ("physio"), by county name. */
  countyRegions(kind: string): Promise<Map<string, string>>;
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

/** All stores over one database connection. */
// ---------------------------------------------------------------------------
// A user's hunt marks (personal data: not audited)
// ---------------------------------------------------------------------------

/** One of a user's marks, with enough of the hunt to show and filter it without another request. */
export interface StoredHuntMark {
  readonly huntId: number;
  readonly status: HuntMark;
  /** The days the mark covers (merged ranges inside the hunt); null = the whole hunt. */
  readonly days: readonly DayRange[] | null;
  /** ISO timestamp of the last change. */
  readonly updatedAt: string;
  readonly seasonStartYear: number;
  readonly publicLandId: number | null;
  readonly locationType: string;
  readonly locationName: string;
  readonly animal: string;
  readonly weaponType: string;
  /** The hunt's own dates (null when unpublished). */
  readonly startDate: string | null;
  readonly endDate: string | null;
}

export interface MarkedHunt {
  readonly status: HuntMark;
  readonly publicLandId: number | null;
}

export interface HuntMarkStore {
  /** Every mark of the user, newest first. */
  list(userId: string): Promise<StoredHuntMark[]>;
  /** The kinds of mark the user has on at least one hunt (whether a search of theirs can differ from everyone's). */
  statuses(userId: string): Promise<HuntMark[]>;
  /** Hunt id → the user's mark on it, and the hunt's land. */
  byHunt(userId: string): Promise<Map<number, MarkedHunt>>;
  /**
   * Marks a hunt (replacing an earlier mark of it). NotFoundError for an unknown hunt; ConflictError
   * when the user already has `MAX_MARKS_PER_USER` other marks. `days`: undefined keeps the stored days, null
   * clears them (the whole hunt); days outside the hunt's own dates are a ValidationError. Ranges are merged
   * before they are stored, and ranges covering the whole hunt are stored as the whole hunt.
   */
  set(userId: string, huntId: number, status: HuntMark, days?: readonly DayRange[] | null): Promise<StoredHuntMark>;
  /** Removes the user's mark on a hunt (nothing when there is none). */
  clear(userId: string, huntId: number): Promise<void>;
  /** The user's "My marks" choice, in `MARK_VIEWS` order (`DEFAULT_SHOW_MARKS` until they pick one). */
  getShowMarks(userId: string): Promise<MarkView[]>;
  setShowMarks(userId: string, show: readonly MarkView[]): Promise<void>;
}

/** The days a user can hunt (personal, never audited, shared with no one). */
export interface FreeDayStore {
  /** The user's free days, merged and in order (stored ones; days before today go at the next change). */
  list(userId: string): Promise<DayRange[]>;
  /**
   * Replaces the user's free days with `next(current)` in one transaction and returns them; when
   * `next` throws, nothing changes.
   */
  change(userId: string, next: (current: readonly DayRange[]) => DayRange[]): Promise<DayRange[]>;
}

/** A user's last search on a page (personal, never audited). */
export interface SavedSearchStore {
  /** The saved search, or null when there is none, it no longer reads, or remembering is off. */
  get(userId: string, page: SavedSearchPage): Promise<SavedSearch | null>;
  /** Saves it (replacing the last one); does nothing while remembering is off. */
  set(userId: string, page: SavedSearchPage, search: SavedSearch): Promise<void>;
  /** Forgets it (nothing when there is none). */
  clear(userId: string, page: SavedSearchPage): Promise<void>;
  /** Whether the user's searches are remembered (on until they turn it off). */
  getRemember(userId: string): Promise<boolean>;
  /** Turning it off also forgets every saved search of the user. */
  setRemember(userId: string, on: boolean): Promise<void>;
}

// ---------------------------------------------------------------------------
// Friends (personal data: not audited)
// ---------------------------------------------------------------------------

/** Another user as friends see them: never their email or phone. */
export interface FriendUser {
  readonly id: string;
  readonly name: string;
  /** A sign-in provider's photo URL, when Better Auth stored one. */
  readonly image: string | null;
}

/** An account found by its exact email (for invites: whether it is usable, and whether it was ever used). */
export interface AccountByEmail extends FriendUser {
  /** Disabled or waiting for approval. */
  readonly blocked: boolean;
  /** Invited but never signed in (no password and no linked Google/Microsoft account). */
  readonly invited: boolean;
  /** Account role (e.g. 'user', 'admin'). */
  readonly role: string | null;
}

/** A friend or a pending request, with when it began (ISO timestamp). */
export interface FriendLink {
  readonly user: FriendUser;
  readonly since: string;
}

export interface FriendLists {
  readonly friends: readonly FriendLink[];
  /** Requests others sent this user. */
  readonly incoming: readonly FriendLink[];
  /** Requests this user sent. */
  readonly outgoing: readonly FriendLink[];
}

/** The account's friend settings (`user_settings`). */
export interface FriendProfile {
  /** E.164, or null. */
  readonly phone: string | null;
  readonly findableByName: boolean;
  readonly shareMarks: boolean;
  readonly emailNotices: boolean;
}

/**
 * A friend's mark on a hunt (days null = the whole hunt), with the hunt's place, animal, weapon and
 * dates so a calendar can draw it without a search. Ignored marks are never shared.
 */
export interface FriendMark {
  readonly huntId: number;
  readonly userId: string;
  readonly status: PlanMark;
  readonly days: readonly DayRange[] | null;
  readonly publicLandId: number | null;
  readonly locationType: string;
  readonly locationName: string;
  readonly animal: string;
  readonly weaponType: string;
  /** The hunt's own dates (null when unpublished). */
  readonly startDate: string | null;
  readonly endDate: string | null;
}

/**
 * What `request` did: `sent` (a new pending request), `accepted` (they had asked first),
 * `unchanged` (already friends or already pending), `suppressed` (they declined lately; nothing stored).
 */
export type FriendRequestOutcome = 'sent' | 'accepted' | 'unchanged' | 'suppressed';

export interface FriendStore {
  /** The usable account with this exact (lower-cased) email, or null. Disabled and pending accounts aren't found. */
  findByEmail(email: string): Promise<FriendUser | null>;
  /** Any account with this exact email, usable or not (site invites decide what to do with it). */
  accountByEmail(email: string): Promise<AccountByEmail | null>;
  /** Usable accounts that gave this E.164 phone, at most `limit`. */
  findByPhone(phone: string, limit: number): Promise<FriendUser[]>;
  /** Usable accounts that let others find them by name, a word of which starts with `query`; at most `limit`. */
  findByName(query: string, limit: number): Promise<FriendUser[]>;
  /** How each of `otherIds` stands with `userId` (missing ids are `none`). */
  relations(userId: string, otherIds: readonly string[]): Promise<Map<string, FriendRelation>>;
  list(userId: string): Promise<FriendLists>;
  /**
   * Asks `toId` to be friends. NotFoundError for an unknown or unusable account, ValidationError
   * for oneself, ConflictError past `MAX_PENDING_OUTGOING`.
   */
  request(fromId: string, toId: string): Promise<FriendRequestOutcome>;
  /** Accepts `fromId`'s pending request. NotFoundError when there is none. */
  accept(userId: string, fromId: string): Promise<void>;
  /** Declines `fromId`'s pending request (kept hidden for the cool-down). NotFoundError when there is none. */
  decline(userId: string, fromId: string): Promise<void>;
  /** Withdraws this user's pending request to `toId` (nothing when there is none). */
  cancel(userId: string, toId: string): Promise<void>;
  /** Ends a friendship (nothing when there is none). */
  remove(userId: string, friendId: string): Promise<void>;
  /** True when the two are friends. */
  areFriends(userId: string, otherId: string): Promise<boolean>;
  /**
   * The marks of the user's friends on one hunt year's hunts: only accepted friends who share their
   * marks, never disabled accounts. With the friends who have any.
   */
  friendMarks(userId: string, seasonStartYear: number): Promise<{ users: FriendUser[]; marks: FriendMark[] }>;
  /** Where to email this user about friends: their address, or null when they turned emails off or can't sign in. */
  noticeEmail(userId: string): Promise<string | null>;
  getProfile(userId: string): Promise<FriendProfile>;
  setProfile(userId: string, profile: FriendProfile): Promise<FriendProfile>;
}

// ---------------------------------------------------------------------------
// Hunt invites (personal data: not audited)
// ---------------------------------------------------------------------------

/** What an invite shows about its hunt. */
export interface InviteHunt {
  readonly id: number;
  readonly seasonStartYear: number;
  readonly publicLandId: number | null;
  readonly locationName: string;
  readonly animal: string;
  readonly weaponType: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
}

export interface StoredHuntInvite {
  readonly id: number;
  readonly hunt: InviteHunt;
  readonly from: FriendUser;
  readonly to: FriendUser;
  /** The days invited to (null: the whole hunt; ranges no longer inside the hunt are left out, as for marks). */
  readonly days: readonly DayRange[] | null;
  readonly note: string;
  readonly status: HuntInviteStatus;
  /** ISO timestamps. */
  readonly createdAt: string;
  readonly respondedAt: string | null;
}

export interface HuntInviteLists {
  /** Pending invites to this user, on hunts that haven't ended. */
  readonly incoming: readonly StoredHuntInvite[];
  /** This user's invites, pending or answered lately, on hunts that haven't ended. */
  readonly outgoing: readonly StoredHuntInvite[];
}

export interface HuntInviteStore {
  /**
   * Invites friends to a hunt the sender marked Going. `days` null or undefined: the sender's own
   * days (the whole hunt when they set none). Returns the recipients newly invited (a pending
   * invite to the same friend is updated instead). ConflictError unless the sender is Going, or
   * past `MAX_PENDING_INVITES`; ValidationError for days outside the sender's or for anyone who
   * isn't a friend; NotFoundError for an unknown hunt; ConflictError for a hunt that ended before
   * `today` (ISO date: its invites would never be listed).
   */
  send(
    fromId: string,
    huntId: number,
    toIds: readonly string[],
    days: readonly DayRange[] | null | undefined,
    note: string,
    today: string,
  ): Promise<{ readonly invited: string[] }>;
  /** `today` (ISO date) hides invites on hunts that have ended. */
  list(userId: string, today: string): Promise<HuntInviteLists>;
  /**
   * Accepts a pending invite to this user: their mark on the hunt becomes Going for the invite's
   * days (replacing any mark). NotFoundError when there is none or its sender was disabled;
   * ConflictError at the marks cap.
   */
  accept(userId: string, inviteId: number): Promise<void>;
  /** Declines a pending invite to this user. NotFoundError when there is none (or its sender was disabled). */
  decline(userId: string, inviteId: number): Promise<void>;
  /** Withdraws one of this user's invites (nothing when there is none). */
  cancel(userId: string, inviteId: number): Promise<void>;
}

// ---------------------------------------------------------------------------
// Trips (personal data: not audited; domain/trips.ts decides who sees and changes what)
// ---------------------------------------------------------------------------

/** One trip in a user's list: name, dates, areas, people and its hunts only. */
export interface TripSummary {
  readonly id: number;
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly role: TripRole;
  readonly status: 'invited' | 'going';
  /** Who asked this user (for an invite). */
  readonly invitedBy: FriendUser | null;
  /** The areas of the plans for everyone. */
  readonly areas: readonly string[];
  /** Members going. */
  readonly people: readonly FriendUser[];
  /** Friends invited who haven't answered. */
  readonly waiting: readonly FriendUser[];
  /** The hunts on it: those for everyone, and this user's own. */
  readonly huntIds: readonly number[];
}

export interface TripLists {
  /** Going, and on today. */
  readonly now: readonly TripSummary[];
  /** Waiting for this user's answer, on trips that haven't ended. */
  readonly invites: readonly TripSummary[];
  readonly coming: readonly TripSummary[];
  /** The latest `MAX_LISTED_PAST_TRIPS`. */
  readonly past: readonly TripSummary[];
}

export interface NewTrip {
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly hunts: readonly { readonly huntId: number; readonly days?: readonly DayRange[] | undefined }[];
  readonly invite: readonly string[];
  /** For the friends invited. */
  readonly note: string;
}

/** A pin's spot and what is under it (`placeOf`, worked out before the store is called). */
export interface TripSpot {
  readonly lat: number;
  readonly lon: number;
  readonly radiusM: number | null;
  readonly publicLandId: number | null;
  readonly county: string | null;
}

interface TripItemAudienceInput {
  readonly audience: TripAudience;
  /** For `some`: the others on it (the person adding it always is). */
  readonly people: readonly string[];
  readonly seenBy: TripSeenBy;
  readonly note: string;
}

export type TripItemInput =
  | (TripItemAudienceInput & { readonly kind: 'hunt'; readonly huntId: number })
  | (TripItemAudienceInput & {
      readonly kind: TripPinKind;
      readonly spot: TripSpot;
      readonly name: string;
      readonly days: readonly DayRange[] | null;
    });

export interface TripItemChange {
  readonly rev: number;
  readonly kind?: TripPinKind | undefined;
  readonly spot?: TripSpot | undefined;
  readonly name?: string | undefined;
  readonly note?: string | undefined;
  readonly days?: readonly DayRange[] | null | undefined;
  readonly audience?: TripAudience | undefined;
  readonly people?: readonly string[] | undefined;
  readonly seenBy?: TripSeenBy | undefined;
}

export interface TripMeChange {
  readonly status: 'going' | 'declined' | 'left';
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly stay?: TripStay | undefined;
  /** Hunt plans (item ids) they are in for; undefined keeps their answers (on joining: all of them). */
  readonly hunts?: readonly number[] | undefined;
  readonly note?: string | undefined;
}

/**
 * Every method checks the rules itself, inside its transaction, so no route can skip them: NotFoundError for a
 * trip (or plan) the user isn't on, the same as one that doesn't exist; ForbiddenError for a change "Who can
 * change what" refuses; ConflictError at a limit; StaleChangeError when the row changed after `rev`.
 */
export interface TripStore {
  list(userId: string, today: string): Promise<TripLists>;
  /** Makes a trip with this user as maker: its hunts are marked Going for them, friends are invited. */
  create(userId: string, trip: NewTrip, today: string): Promise<{ readonly id: number; readonly invited: string[] }>;
  /** Everything of a trip, for `visibleTrip`; null unless the user is going or invited. */
  get(tripId: number, userId: string): Promise<TripState | null>;
  /** The trip's `rev` and whether its plan changed after `after`; null unless the user is going or invited. */
  changes(tripId: number, userId: string, after: number): Promise<{ rev: number; planChanged: boolean } | null>;
  /** Name and dates (editors). */
  update(
    tripId: number,
    userId: string,
    change: { readonly rev: number; readonly name?: string; readonly from?: string; readonly to?: string },
  ): Promise<void>;
  /** Deletes the trip (the maker). */
  remove(tripId: number, userId: string): Promise<void>;
  addItem(tripId: number, userId: string, item: TripItemInput): Promise<number>;
  updateItem(tripId: number, itemId: number, userId: string, change: TripItemChange): Promise<void>;
  removeItem(tripId: number, itemId: number, userId: string, rev: number): Promise<void>;
  /** This user is in for a plan, or takes themselves off it. */
  setItemMe(tripId: number, itemId: number, userId: string, on: boolean): Promise<void>;
  /** Join, decline, leave; own dates, stay and hunts. */
  setMe(tripId: number, userId: string, change: TripMeChange): Promise<void>;
  /** Invites friends of `userId` (editors), with a note for them; returns the people newly invited. */
  invite(
    tripId: number,
    userId: string,
    toIds: readonly string[],
    note?: string,
  ): Promise<{ readonly invited: string[] }>;
  /** Lets someone edit the trip, or not (the maker). */
  setPerson(tripId: number, userId: string, otherId: string, canEdit: boolean): Promise<void>;
  /** Removes someone from the trip (the maker): they get a 404 from then on. */
  removePerson(tripId: number, userId: string, otherId: string): Promise<void>;
  /** Before an account is deleted: leaves every trip, handing each over (`handOver`). */
  leaveAll(userId: string): Promise<void>;
}

/**
 * Counts for limits that must survive a restart: windows of an hour or more (daily invite caps,
 * once-a-day emails). Shorter limits stay in memory (`http/middleware/rate-limit.ts`).
 */
export interface LimitStore {
  /**
   * Counts one hit for `key` when fewer than `max` hits fell in the last `windowMs` and returns 0;
   * otherwise counts nothing and returns the milliseconds until the oldest of them leaves the window.
   */
  hit(key: string, max: number, windowMs: number, now?: number): Promise<number>;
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
/** Where a hunt year's booklet excerpts were read from. */
export interface BookletSource {
  readonly file: string;
  /** The booklet PDF's SHA-256: the one the year's hunts came from. */
  readonly sha256: string;
  /** `seed/booklet-YYYY.json`'s hash when the excerpts were loaded from it; null after an import. */
  readonly seedSha256: string | null;
}

/** One stored listing or table. */
export interface StoredBookletExcerpt {
  readonly id: number;
  readonly seasonStartYear: number;
  readonly key: string;
  readonly pageFrom: number;
  readonly pageTo: number;
  readonly body: BookletExcerpt;
}

/** A hunt's lines in its excerpt. */
export interface HuntExcerptLink {
  readonly excerptId: number;
  readonly lines: readonly number[];
  /** A staff row, matched by the booklet values it was edited from. */
  readonly staffEdited: boolean;
}

/** Hunts of one year with and without an excerpt, by location type and origin. */
export interface BookletCoverageRow {
  readonly locationType: string;
  readonly origin: string;
  readonly hunts: number;
  readonly linked: number;
}

/**
 * The booklet's listings and tables per hunt year (`booklet_excerpts`), and the hunts' lines in them
 * (`booklet_links`, by identity). A hunt finds its excerpt when it is read: a booklet row by its own
 * values, a staff row by the booklet values it was edited from (`imported_json`); rule-made and staff-added
 * hunts have none. Nothing is keyed by hunt id, so imports, edits and merges need no relinking.
 */
export interface BookletStore {
  /** Replaces one hunt year's excerpts and links and records their source, in one transaction. */
  replaceSeason(
    seasonStartYear: number,
    booklet: BookletExtraction,
    source: { readonly file: string; readonly sha256: string },
    seedSha256: string | null,
  ): Promise<{ readonly excerpts: number; readonly links: number }>;
  /** Where a hunt year's excerpts came from, or null without any. */
  source(seasonStartYear: number): Promise<BookletSource | null>;
  /** Each hunt's excerpt and lines (hunts without one are left out). */
  huntLinks(huntIds: readonly number[]): Promise<Map<number, HuntExcerptLink>>;
  excerpts(ids: readonly number[]): Promise<Map<number, StoredBookletExcerpt>>;
  /** The excerpts a land's hunts of one year point at, in booklet order. */
  landExcerpts(landId: number, seasonStartYear: number): Promise<StoredBookletExcerpt[]>;
  /** One year's hunts with and without an excerpt. */
  coverage(seasonStartYear: number): Promise<BookletCoverageRow[]>;
  /** A year's stored excerpts and links as a seed file holds them. */
  exportSeason(seasonStartYear: number): Promise<BookletExtraction | null>;
  /** The page pictures stored for a hunt year (`domain/booklet-pages.ts`), or null without any. */
  pages(seasonStartYear: number): Promise<BookletPageSet | null>;
  /** Every hunt year with stored page pictures, and how many. */
  pageCounts(): Promise<Map<number, number>>;
  /** Replaces a hunt year's page pictures (drawn from another booklet, or the first time), in one transaction. */
  replacePages(set: BookletPageSet): Promise<void>;
}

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
// Data sources (domain/data-sources.ts)
// ---------------------------------------------------------------------------

/** Loads of every data source: staged, applied, discarded or superseded. */
export interface DataLoadStore {
  /**
   * Stores a load. One stored `applied` (a seed load) supersedes the source's applied load for that
   * season in the same transaction. Audited as `data.stage` unless it came from a seed file.
   */
  create(load: NewDataLoad, actor: AuditActor): Promise<StoredDataLoad>;
  get(id: number): Promise<StoredDataLoad | null>;
  /** A source's loads, newest first. */
  list(sourceKey: SourceKey, options: { readonly season?: number; readonly limit: number }): Promise<DataLoadSummary[]>;
  /** The applied load of a source and season (`null` for a source without seasons). */
  current(sourceKey: SourceKey, season: number | null): Promise<StoredDataLoad | null>;
  /** Every source's latest applied load, and how many staged loads wait per source. */
  overview(): Promise<{
    readonly lastApplied: ReadonlyMap<SourceKey, DataLoadSummary>;
    readonly staged: ReadonlyMap<SourceKey, number>;
  }>;
  /** Whether a load of this source and season already has this input (any status still kept). */
  hasInput(sourceKey: SourceKey, season: number | null, inputSha256: string): Promise<boolean>;
  /** Replaces a staged load's preview and the applied load it was computed against. ConflictError if not staged. */
  updatePreview(id: number, preview: LoadPreview, baseLoadId: number | null): Promise<StoredDataLoad>;
  /** Adds staff's answers to a staged load's clashes (replacing earlier answers for the same lands). ConflictError if not staged. */
  saveChoices(id: number, choices: ClashChoices): Promise<StoredDataLoad>;
  /**
   * Marks a staged load applied and the source's earlier applied load (same season) superseded, and
   * records `data.apply` with the counts. ConflictError when it isn't staged or another load was
   * applied since its preview (`baseLoadId`).
   */
  markApplied(id: number, actor: AuditActor): Promise<StoredDataLoad>;
  /** Discards a staged load (audited `data.discard`). ConflictError if not staged. */
  discard(id: number, actor: AuditActor): Promise<StoredDataLoad>;
  /** Deletes staged and discarded loads created before `before` (ISO). Returns how many. */
  prune(before: string): Promise<number>;
}

/** The daily check's state per source (`source_checks`): housekeeping, not audited. */
export interface SourceCheckStore {
  get(sourceKey: SourceKey): Promise<SourceCheck | null>;
  list(): Promise<SourceCheck[]>;
  /** Inserts or replaces the source's row. */
  save(check: SourceCheck): Promise<void>;
}

export interface PlaceAliasWrite {
  /** `areaKey` of the source's spelling. */
  readonly sourceKey: string;
  readonly sourceName: string;
  readonly publicLandId: number | null;
  readonly locationName: string | null;
  readonly ignore: boolean;
}

/** Staff-kept spellings of places (`place_aliases`). Versioned and audited (`alias.*`). */
export interface PlaceAliasStore {
  /** Every alias, by source name. */
  list(): Promise<PlaceAlias[]>;
  /** ConflictError when the spelling already has an alias; NotFoundError for an unknown land. */
  create(input: PlaceAliasWrite, actor: AuditActor): Promise<PlaceAlias>;
  update(id: number, expectedVersion: number, input: PlaceAliasWrite, actor: AuditActor): Promise<PlaceAlias>;
  delete(id: number, expectedVersion: number, actor: AuditActor): Promise<void>;
}

// ---------------------------------------------------------------------------
// Feral hogs (domain/feral-hogs.ts)
// ---------------------------------------------------------------------------

/** Staff's mark, with who set it. */
export interface StoredHogMark extends HogMark {
  /** ISO timestamp. */
  readonly updatedAt: string;
  readonly updatedBy: string | null;
}

/** A change to one mark: `status` null clears staff's mark (back to the evidence). */
export interface HogMarkChange {
  readonly locationName: string;
  readonly status: HogMarkStatus | null;
  readonly note: string | null;
}

/** A mark in the seed file: by land name key (`seed/feral-hogs.json`). */
export interface HogMarkSeed {
  readonly landKey: string;
  readonly locationName: string;
  readonly status: HogMarkStatus;
  readonly note: string | null;
}

/** What `replaceHogHunts` did. */
export interface HogReplaceSummary {
  readonly inserted: number;
  readonly updated: number;
  /** Rows no longer made (their marks went with them) or merged into a kept one. */
  readonly deleted: number;
}

/** A hog row's season, for the hunt's "During" line. */
export interface HogRuleSeason {
  readonly animal: string;
  readonly weaponType: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
}

/** Hog rows at one section of a land (every season), and the user marks on them. */
export interface HogSectionCount {
  readonly locationName: string;
  readonly hogHunts: number;
  readonly marks: number;
}

export interface FeralHogStore {
  /** Staff's marks, every land or only these. */
  marks(landIds?: readonly number[]): Promise<StoredHogMark[]>;
  /**
   * Changes a land's marks (others are kept) in one transaction with the land's version (+1, 409
   * when stale) and an audit entry (`feral-hogs.set`). NotFoundError for an unknown land.
   */
  setMarks(
    landId: number,
    changes: readonly HogMarkChange[],
    expectedVersion: number,
    actor: AuditActor,
  ): Promise<void>;
  /** True when any mark is stored (a seed file is then left alone). */
  hasMarks(): Promise<boolean>;
  /** Stores the seed file's marks (by `seed`); returns the land keys no land has. */
  seedMarks(marks: readonly HogMarkSeed[]): Promise<{ readonly applied: number; readonly unknownKeys: string[] }>;
  /** Every mark by land name key, for the seed file. */
  exportMarks(): Promise<HogMarkSeed[]>;

  /**
   * A season's hunts at public lands (every land, or only these) that the rule reads, without the
   * hog rows themselves.
   */
  sourceHunts(seasonStartYear: number, landIds?: readonly number[]): Promise<HogSourceHunt[]>;
  /**
   * Hunts of every season at public lands that may be evidence of hogs: the hog animal's own rows,
   * and rows whose notes or text mention hogs (`hogEvidence` tests the wording). No counties or tags.
   */
  evidenceHunts(animal: string, landIds?: readonly number[]): Promise<HogSourceHunt[]>;
  /**
   * Replaces a season's hog rows at these lands (every land when null) with `rows`, keeping ids: a
   * row updates the hog row at the same location name and weapon whose dates match best (same dates
   * and tags first, then the most overlapping days, then the lowest id); other old rows it overlaps
   * are merged into it (marks and invites move); old rows nothing takes are deleted; the rest is
   * inserted. Hog rows hang off the season's latest import; nothing is written without one.
   */
  replaceHogHunts(
    seasonStartYear: number,
    landIds: readonly number[] | null,
    rows: readonly HogRow[],
  ): Promise<HogReplaceSummary>;
  /** Each hog row's seasons, in date order. */
  hogSeasons(huntIds: readonly number[]): Promise<Map<number, HogRuleSeason[]>>;
  /** A land's hog rows per section (every season) and the user marks on them. */
  sectionCounts(landId: number): Promise<HogSectionCount[]>;
  /** The rule version the stored hog rows were made with (null: never built). */
  ruleVersion(): Promise<string | null>;
  setRuleVersion(version: string): Promise<void>;
}

/** A stored Corps of Engineers project and the public land it is on (null: no land has its name). */
export interface StoredCorpsProject {
  readonly publicLandId: number | null;
  readonly project: CorpsProject;
}

/** Corps of Engineers projects (`domain/corps.ts`) and the hunts made from their rules (`corps-rule`). */
export interface CorpsStore {
  /** The stored projects, in the file's order (empty: none stored). */
  projects(): Promise<StoredCorpsProject[]>;
  /**
   * Replaces every project, each on the public land named in it (by name, ignoring case). Returns the
   * names no land has; those projects are kept without a land.
   */
  replace(projects: readonly CorpsProject[]): Promise<{ readonly unknownLands: string[] }>;
  /**
   * A season's statewide-side rows (`STATEWIDE_LOCATION_TYPES`) from the booklet or staff, with their
   * tags: the seasons Corps hunts follow.
   */
  sourceHunts(seasonStartYear: number): Promise<HogSourceHunt[]>;
  /** The animals booklet or staff rows list at these lands in a season, by land. */
  listedAnimals(seasonStartYear: number, landIds: readonly number[]): Promise<Map<number, Set<string>>>;
  /**
   * Replaces a season's `corps-rule` rows at these lands (every land when null), keeping ids as
   * `FeralHogStore.replaceHogHunts` does (matched by place, animal, weapon and dates).
   */
  replaceCorpsHunts(
    seasonStartYear: number,
    landIds: readonly number[] | null,
    rows: readonly HogRow[],
  ): Promise<HogReplaceSummary>;
  /** The rule version the stored rows were made with (null: never built). */
  ruleVersion(): Promise<string | null>;
  setRuleVersion(version: string): Promise<void>;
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

/** What `GET /api/me` says about a signed-in user besides the account itself. */
export interface UserBootstrap {
  /** The "My marks" choice, as `HuntMarkStore.getShowMarks` gives it. */
  readonly showMarks: MarkView[];
  readonly rememberSearch: boolean;
  /** The search page's saved search; null when there is none, it no longer reads, or remembering is off. */
  readonly savedSearch: SavedSearch | null;
  /** What waits for an answer (the avatar's dot). */
  readonly waiting: {
    readonly friendRequests: number;
    /** On hunts that haven't ended. */
    readonly huntInvites: number;
    /** On trips that haven't ended. */
    readonly tripInvites: number;
  };
  /** A trip the user is going on that is on today. */
  readonly tripNow: { readonly id: number; readonly name: string } | null;
}

export interface Stores {
  readonly landChanges: LandChangeStore;
  readonly dataLoads: DataLoadStore;
  readonly corps: CorpsStore;
  readonly sourceChecks: SourceCheckStore;
  readonly aliases: PlaceAliasStore;
  readonly hunts: HuntStore;
  readonly feralHogs: FeralHogStore;
  readonly outlines: LandOutlineStore;
  readonly booklet: BookletStore;
  readonly dnrInfo: DnrInfoStore;
  readonly mast: MastStore;
  readonly limits: LimitStore;
  readonly marks: HuntMarkStore;
  readonly savedSearches: SavedSearchStore;
  readonly freeDays: FreeDayStore;
  readonly friends: FriendStore;
  readonly invites: HuntInviteStore;
  readonly trips: TripStore;
  readonly zoneMaps: ZoneMapStore;
  readonly rut: RutStore;
  readonly antlers: AntlerStore;
  readonly notices: CountyNoticeStore;
  readonly areaHarvest: AreaHarvestStore;
  readonly harvestStats: HarvestStatStore;
  readonly publicLands: PublicLandStore;
  readonly lookups: LookupStore;
  readonly audit: AuditStore;
  /** Everything a page load asks about the signed-in user, in one call that reads their settings once. */
  userBootstrap(userId: string, today: string): Promise<UserBootstrap>;
  /**
   * Copies the whole database (consistently, while in use) into the backup folder and prunes old
   * copies. Returns the file written, or null when there is nothing to keep (an in-memory database).
   * `reason` becomes part of the file name, e.g. "before-import".
   */
  backup(reason: string): Promise<string | null>;
  /**
   * A random token that every write to the data behind the public pages replaces, whoever made it (staff, start-up, a
   * CLI, another process). Accounts, marks, trips and staff bookkeeping don't change it. Cheap enough for every request.
   */
  dataVersion(): Promise<string>;
  /**
   * Proves the database answers (for GET /health); rejects when it doesn't. Returns the newest
   * applied migration's time, so a deploy can tell its migrations ran.
   */
  health(): Promise<DatabaseHealth>;
  /**
   * Writes the time into the database file itself, so a copy of it says how recent it is (`services/heartbeat.ts`).
   * Not a change to the data: `dataVersion` stays as it is.
   */
  markAlive(at: Date): Promise<void>;
  close(): Promise<void>;
}

export interface DatabaseHealth {
  /** ISO time of the newest applied migration (its journal time), or null when none is recorded. */
  readonly latestMigrationAt: string | null;
}
