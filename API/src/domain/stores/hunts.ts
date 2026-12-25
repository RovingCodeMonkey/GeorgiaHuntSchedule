/**
 * Storage ports for hunts, search, calendar, booklet excerpts, feral hog rule rows, and Corps rules.
 */
import type { AnimalGroup } from '../animal-groups.js';
import type { BookletExcerpt, BookletExtraction } from '../booklet.js';
import type { BookletPageSet } from '../booklet-pages.js';
import type { CalendarSpan } from '../calendar.js';
import type { CalendarDay, CalendarMonth, RangeCount } from '../calendar-month.js';
import type { CorpsProject } from '../corps.js';
import type { HogMark, HogMarkStatus, HogRow, HogSourceHunt } from '../feral-hogs.js';
import type { StoredHarvestHistory } from '../harvest.js';
import type { HuntRecord, LocationType } from '../hunt.js';
import type { LandChangeKind } from '../land-changes.js';
import type { DayRange } from '../mark-days.js';
import type { MarkView } from '../marks.js';
import type { RutStageKey } from '../rut.js';
import type { DatedHunt } from '../season-overview.js';
import type { SeasonDates } from '../season-phase.js';
import type { SearchScope } from '../vocabulary.js';
import type { AuditActor } from './admin.js';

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
   * kept, rows a staff row now covers, or rows their own printed line no longer gives.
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

/** What folding hunts into areas, and an area's card, need to know of one hunt (`domain/hunt-areas.ts`). */
export type HuntAreaFields = Pick<
  HuntFacts,
  'id' | 'publicLandId' | 'locationName' | 'animal' | 'weaponType' | 'startDate' | 'endDate'
>;

/** The matching hunts at one public land, or of one listing without a land. */
export interface HuntArea<H extends HuntAreaFields = HuntAreaFields> {
  readonly publicLandId: number | null;
  /** In the search's order. */
  readonly hunts: readonly H[];
}

/** An area with its miles from the search point: null without one, or at no measured land. */
export interface PlacedArea extends HuntArea {
  readonly miles: number | null;
}

export interface HuntAreaResult {
  /** Areas with a matching hunt, before paging. */
  readonly total: number;
  /** Matching hunts before paging. */
  readonly huntTotal: number;
  /** One page of areas, in the search's order (an area sorts where its first hunt does). */
  readonly areas: readonly PlacedArea[];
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
  /** That land's counties, which the hunts take over; none without a land. */
  readonly counties: readonly string[];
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
  /** The search folded into areas, whatever animals are picked; paging counts areas. */
  searchAreas(filter: HuntFilter, page: HuntPage): Promise<HuntAreaResult>;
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
  /** The latest hunt year's first opening and last closing on public land; null without a dated hunt there. */
  latestSeasonDates(): Promise<SeasonDates | null>;
  /** What the season overview reads of the matching hunts that have dates; hunts alike in all of it come once. */
  datedHunts(filter: HuntFilter): Promise<DatedHunt[]>;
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
// Booklet excerpts (domain/booklet.ts)
// ---------------------------------------------------------------------------

/** Where a hunt year's booklet excerpts were read from. */
export interface BookletSource {
  readonly file: string;
  /** The booklet PDF's SHA-256: the one the year's hunts came from. */
  readonly sha256: string;
  /** The hash of the last `seed/booklet-YYYY.json` loaded, kept through later imports; null when none was. */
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
