/**
 * Harvest statistics: check-in results (hunters, deer or bears taken) per public-land hunt, as the
 * state publishes them after each season (Georgia DNR "WMA Hunt Summaries"). Stored per season and
 * linked to the hunts they describe. No I/O here.
 */
import { z } from 'zod';
import type { LocationType, SpecificationTag } from './hunt.js';

/** Species the harvest summaries report. */
export const HARVEST_ANIMALS = ['Deer', 'Bear'] as const;
export type HarvestAnimal = (typeof HARVEST_ANIMALS)[number];

/** One row of the source data: a check-in hunt at one area in one season. */
export interface HarvestSourceRow {
  readonly objectId: number;
  /** The area as the source names it ("West Point WMA - Dixie Creek"). */
  readonly wmaName: string;
  /** Free-text hunt label ("Deer/Bear Firearms Bonus Buck Only Dec 03-Dec 06"). */
  readonly hunt: string;
  readonly numHunters: number | null;
  readonly numBucks: number | null;
  readonly numDoes: number | null;
  readonly totalDeer: number | null;
  readonly totalBears: number | null;
}

const count = z.number().int().min(0).nullable();

/** A source row as seed files and data loads keep it. */
export const HarvestSourceRowSchema = z.object({
  objectId: z.number().int(),
  wmaName: z.string(),
  hunt: z.string(),
  numHunters: count,
  numBucks: count,
  numDoes: count,
  totalDeer: count,
  totalBears: count,
}) satisfies z.ZodType<HarvestSourceRow>;

/** Where harvest data comes from (the ArcGIS feature layer in production, a fake in tests). */
export interface HarvestSource {
  /** Every row the source holds for the season starting in `seasonStartYear`. */
  fetchSeason(seasonStartYear: number): Promise<HarvestSourceRow[]>;
}

/** What a hunt label says, once parsed. */
export interface ParsedHarvestLabel {
  readonly animals: readonly HarvestAnimal[];
  /** Canonical weapon type, as hunts use it ("Firearms", "Primitive Weapons"…). */
  readonly weaponType: string;
  /** ISO dates; both null when the label has none (the whole season for that weapon). */
  readonly startDate: string | null;
  readonly endDate: string | null;
  /** Tags used to choose between hunts with the same dates (Youth, Specialty…). */
  readonly tags: readonly SpecificationTag[];
}

/**
 * One stored statistic: one animal of one source row, at one place. The place is a public land
 * (which covers every hunt linked to it, sub-areas included) or, for areas that have no public-land
 * row (some state parks and tracts), a hunt location name. At least one of the two is set.
 */
export interface HarvestStatInput {
  readonly seasonStartYear: number;
  readonly publicLandId: number | null;
  /** Our hunts' `location_name`, used when the area has no public land. */
  readonly locationName: string | null;
  readonly animal: HarvestAnimal;
  readonly weaponType: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly hunterNumber: number;
  /** Bucks; null for bears (the source has no sex split). */
  readonly harvestedMale: number | null;
  /** Does; null for bears. */
  readonly harvestedFemale: number | null;
  readonly harvestedTotal: number;
  readonly sourceObjectId: number;
  readonly sourceWma: string;
  readonly sourceHunt: string;
  /** Tie-break tags from the label (not stored). */
  readonly tags: readonly SpecificationTag[];
}

export interface HarvestStat extends Omit<HarvestStatInput, 'tags' | 'animal'> {
  readonly id: number;
  /** "Deer" or "Bear" (as the animal list spells it now). */
  readonly animal: string;
  readonly publicLandName: string | null;
  /** The public land's location type ("WMA", "State Park"…); null without a public land. */
  readonly locationType: LocationType | null;
  /** Tags from the source label (Youth, Specialty, Bonus…). */
  readonly tags: readonly string[];
  /** ISO timestamp of the import that stored it. */
  readonly fetchedAt: string;
  /** Hunts this statistic describes, ascending. */
  readonly huntIds: readonly number[];
}

/** A deer or bear hunt away from statewide/zone rules, as the matcher needs it. */
export interface HarvestCandidateHunt {
  readonly id: number;
  readonly publicLandId: number | null;
  readonly animal: string;
  readonly weaponType: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly locationName: string;
  readonly tags: readonly string[];
}

export interface HarvestStatLink {
  readonly harvestStatId: number;
  readonly huntId: number;
}

/** A stored statistic plus what the matcher needs (its id and tie-break tags). */
export interface HarvestStatForMatch extends Omit<HarvestStatInput, 'sourceWma' | 'sourceHunt' | 'animal'> {
  readonly id: number;
  readonly animal: string;
}

/** A deer or bear hunt of any season, for matching it to earlier seasons' statistics. */
export interface HistoryCandidateHunt extends HarvestCandidateHunt {
  readonly seasonStartYear: number;
}

/** A statistic of any season, with the source's area name (compared directly for old seasons). */
export interface HarvestStatForHistory extends HarvestStatForMatch {
  readonly sourceWma: string;
}

/**
 * What earlier seasons say about a hunt: the latest matching season's figures, and a success rate
 * over every matching earlier season, weighted toward recent ones (`services/harvest-history.ts`).
 */
export interface HarvestHistory {
  readonly lastSeason: number;
  readonly lastStatId: number | null;
  readonly lastHunters: number;
  readonly lastHarvest: number;
  /** lastHarvest ÷ lastHunters; null when nobody hunted. */
  readonly lastSuccess: number | null;
  /** Decay-weighted pooled ratio (Σ w·harvest ÷ Σ w·hunters); null when no season had hunters. */
  readonly avgSuccess: number | null;
  /** Seasons that counted toward the average, and the oldest of them. */
  readonly avgSeasons: number;
  readonly avgFirstSeason: number | null;
  /**
   * The typical rate the average leans toward (p₀: pooled success of every earlier statistic for the
   * animal and weapon); null when there is none. The Recommended sort compares the average with it.
   */
  readonly typicalSuccess: number | null;
}

/** A hunt's history as stored: with the buck columns, all null without buck history. */
export interface StoredHarvestHistory extends HarvestHistory {
  readonly buckLastSeason: number | null;
  readonly buckLastHunters: number | null;
  readonly buckLastHarvest: number | null;
  readonly buckAvgSuccess: number | null;
  readonly buckAvgSeasons: number | null;
  readonly buckTypicalSuccess: number | null;
}

/**
 * The same figures counting bucks only (Deer seasons that give a buck count; does never count, in
 * the hunt's rate or the typical one): the Trophy bucks + success sort.
 */
export interface BuckHistory {
  readonly lastSeason: number;
  readonly lastHunters: number;
  readonly lastHarvest: number;
  readonly avgSuccess: number | null;
  readonly avgSeasons: number;
  readonly typicalSuccess: number | null;
}

export interface HuntHarvestHistory extends HarvestHistory {
  readonly huntId: number;
  /** Null without buck history (other animals, or no season with a buck count). */
  readonly buck?: BuckHistory | null;
}

export interface HarvestStatFilter {
  readonly seasonStartYears?: readonly number[];
  readonly publicLandIds?: readonly number[];
  readonly animals?: readonly string[];
  readonly huntIds?: readonly number[];
}

/** How a source area name was matched to one of our public lands. */
export const WMA_MATCH_METHODS = ['alias', 'exact', 'loose', 'tokens', 'prefix', 'parent'] as const;
export type WmaMatchMethod = (typeof WMA_MATCH_METHODS)[number];

export interface HarvestImportSummary {
  readonly seasonStartYear: number;
  readonly rowsFetched: number;
  /** Rows for other species (feral hogs…). */
  readonly rowsSkipped: number;
  readonly statsStored: number;
  readonly statsLinked: number;
  readonly huntsLinked: number;
  /** Hunts of any season with history from earlier seasons, after this import. */
  readonly huntsWithHistory: number;
  /** Source names matched other than exactly, for review. */
  readonly fuzzyWmas: readonly {
    readonly sourceName: string;
    /** Our public land or hunt location name. */
    readonly matchedName: string;
    readonly method: WmaMatchMethod;
  }[];
  /** Source names with no public land (their rows are not stored). */
  readonly unmatchedWmas: readonly string[];
  /** Labels with no recognisable weapon (their rows are not stored). */
  readonly unparsedLabels: readonly { readonly sourceName: string; readonly hunt: string }[];
  /** Stored statistics that describe none of our hunts. */
  readonly unlinkedStats: readonly { readonly place: string; readonly hunt: string }[];
}

const ids = z
  .union([z.coerce.number().int().positive(), z.array(z.coerce.number().int().positive())])
  .transform((v) => (Array.isArray(v) ? v : [v]));

/** Query of GET /api/harvest-stats; lists use repeated keys. */
export const HarvestStatsQuerySchema = z.object({
  /** Repeat for several seasons (a season and the one it is compared with). Default: the latest with statistics. */
  season: z
    .union([z.coerce.number().int().min(2000).max(2200), z.array(z.coerce.number().int().min(2000).max(2200)).max(20)])
    .transform((v) => (Array.isArray(v) ? v : [v]))
    .optional(),
  public_land: ids.optional(),
  hunt_id: ids.optional(),
  animal: z
    .union([z.enum(HARVEST_ANIMALS), z.array(z.enum(HARVEST_ANIMALS))])
    .transform((v) => (Array.isArray(v) ? v : [v]))
    .optional(),
});
