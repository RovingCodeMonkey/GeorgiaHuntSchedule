/**
 * Storage ports for harvest check-in statistics, trophy antlers, and bear/turkey summaries around an area.
 */
import type {
  CalculatedLandAntlers,
  CountyAntlerRecord,
  LandAntlerDetail,
  ListedLandAntlers,
  RegistryBuck,
  StaffAntlerResolution,
  StaffAntlersInput,
  StoredStaffAntlers,
} from '../antlers.js';
import type {
  AreaBearHarvest,
  AreaTurkeyHarvest,
  BearHarvestSeed,
  CountyHarvestAnimal,
  CountyHarvestFigure,
  TurkeySpring,
} from '../county-harvest.js';
import type {
  HarvestCandidateHunt,
  HarvestStat,
  HarvestStatFilter,
  HarvestStatForHistory,
  HarvestStatForMatch,
  HarvestStatInput,
  HarvestStatLink,
  HistoryCandidateHunt,
  HuntHarvestHistory,
} from '../harvest.js';
import type { AuditActor } from './admin.js';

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
