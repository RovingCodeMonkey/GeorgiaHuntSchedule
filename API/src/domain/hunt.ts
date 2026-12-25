import { z } from 'zod';
import type { ExcerptRef } from './booklet.js';
import { LOCATION_TYPES, SPECIFICATION_TAGS } from './vocabulary.js';

/**
 * Two schema layers:
 *
 * 1. `ExtractedHuntSchema` — the "raw" shape produced by both the text-layer
 *    parser and the LLM: month/day pairs without years, several date ranges
 *    per listing, quota size as a number. Deterministic work (year resolution,
 *    splitting ranges/species into rows, tag formatting) happens in code.
 *
 * 2. `HuntRecordSchema` — the flat, normalized row exported to JSON/CSV/XLSX.
 */

// ---------------------------------------------------------------------------
// Shared enums
// ---------------------------------------------------------------------------

export const LocationTypeSchema = z.enum(LOCATION_TYPES);
export type LocationType = z.infer<typeof LocationTypeSchema>;

/** Canonical specification tags decoded from icons and inline text (see `vocabulary.ts`). */
export const SpecificationTagSchema = z.enum(SPECIFICATION_TAGS);
export type SpecificationTag = z.infer<typeof SpecificationTagSchema>;

/** Between a "State season" listing's printed line and the statewide dates it was given, in a row's source text. */
export const STATE_SEASON_MARK = ' → ';

/** Tags that only make sense on deer rows (see multi-species splitting). */
export const DEER_ONLY_TAGS: ReadonlySet<SpecificationTag> = new Set([
  'Buck Only',
  'Antlerless Only',
  'Antlerless Last Day',
  'Either-Sex',
  'Either-Sex Last Day',
  'Either-Sex Last Two Days',
  'Antler Restricted',
  'Bonus',
]);

export const WeekdaySchema = z.enum(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
export type Weekday = z.infer<typeof WeekdaySchema>;

/** Suggested values given to the model; not enforced so new booklets don't hard-fail. */
export const SUGGESTED_ANIMALS = [
  'Deer',
  'Bear',
  'Turkey',
  'Alligator',
  'Feral Hog',
  'Coyote',
  'Dove',
  'Duck',
  'Goose',
  'Teal',
  'Waterfowl',
  'Woodcock',
  'Snipe',
  'Crow',
  'Rails',
  'Quail',
  'Rabbit',
  'Squirrel',
  'Grouse',
  'Fox',
  'Bobcat',
  'Raccoon',
  'Opossum',
  'Small Game',
  'Furbearers',
] as const;

export const SUGGESTED_WEAPONS = [
  'Archery',
  'Primitive Weapons',
  'Firearms',
  'Shotgun Only',
  'Shotgun (Buckshot Only)',
  'Small Game Weapons',
  'Falconry',
  'Trapping',
  'Not Specified',
] as const;

// ---------------------------------------------------------------------------
// Layer 1: raw extraction (parser + LLM)
// ---------------------------------------------------------------------------

export const MonthDaySchema = z.object({
  month: z.number().int().min(1).max(12),
  day: z.number().int().min(1).max(31),
});
export type MonthDay = z.infer<typeof MonthDaySchema>;

export const RawDateRangeSchema = z.object({
  start: MonthDaySchema,
  end: MonthDaySchema.describe('Same as start for single-day hunts.'),
});
export type RawDateRange = z.infer<typeof RawDateRangeSchema>;

export const ExtractedHuntSchema = z.object({
  page_index: z
    .number()
    .int()
    .min(1)
    .describe('1-based position of the page this came from among the TARGET pages provided.'),
  location_type: LocationTypeSchema,
  location_name: z.string().describe('e.g. "Allatoona WMA", "Zone Green", "Statewide".'),
  counties: z.array(z.string()).describe('Counties this applies to, if listed; otherwise empty.'),
  animal: z
    .string()
    .describe(
      `ONE species per record (split "Deer & Bear" into two records). Prefer: ${SUGGESTED_ANIMALS.join(', ')}.`,
    ),
  weapon_type: z.string().describe(`From the listing sub-header. Prefer: ${SUGGESTED_WEAPONS.join(', ')}.`),
  date_ranges: z
    .array(RawDateRangeSchema)
    .describe('Every distinct date range in the listing. Empty only for state seasons or unpublished dates.'),
  follows_state_season: z
    .boolean()
    .describe('True when the listing says "State Season(s)" instead of giving explicit dates.'),
  dates_not_published: z
    .boolean()
    .describe('True when no dates are printed (e.g. "visit the refuge website for season dates").'),
  weekdays: z
    .array(WeekdaySchema)
    .describe('Restrict to these weekdays (e.g. "Wednesdays, Saturdays"). Empty means every day.'),
  specifications: z.array(SpecificationTagSchema),
  quota_slots: z.number().int().positive().nullable().describe('N from a "QN" quota marker, else null.'),
  bag_limit_notes: z.string().describe('Bag limits, restrictions and notes for this hunt. Empty string if none.'),
  source_text: z.string().describe('The listing line(s) as printed, for auditing.'),
});
export type ExtractedHunt = z.infer<typeof ExtractedHuntSchema>;

export const ExtractionResponseSchema = z.object({
  hunts: z.array(ExtractedHuntSchema),
});
export type ExtractionResponse = z.infer<typeof ExtractionResponseSchema>;

/** A state season followed only in part ("State seasons through Jan. 1", "State Season after Nov. 11"). */
export interface SeasonLimit {
  /** First day it is open. */
  readonly from?: MonthDay;
  /** Last day it is open. */
  readonly to?: MonthDay;
  /** The state's seasons left out, by their dates ("except no early antlerless firearms season Oct. 4-5"). */
  readonly without?: readonly RawDateRange[];
  /** Only the last part of a split season ("2nd season"). */
  readonly lastSplit?: boolean;
}

/**
 * Common intermediate form produced by both the parser and (after page mapping)
 * the LLM. May still list several animals; normalization splits them into rows.
 */
export interface DraftHunt {
  readonly origin: 'parser' | 'llm';
  /** 1-based PDF page. */
  readonly page: number;
  /** Normalized area identity used for coverage and gap replacement. */
  readonly area_key: string;
  readonly location_type: LocationType;
  readonly location_name: string;
  readonly counties: readonly string[];
  readonly animals: readonly string[];
  readonly weapon_type: string;
  readonly date_ranges: readonly RawDateRange[];
  readonly follows_state_season: boolean;
  /**
   * Set when a label names the draft's weapon ("PRIMITIVE", or one of "ARCHERY & PRIMITIVE"): a state season gives it
   * only its own weapon's dates, never the state's other seasons.
   */
  readonly own_weapon_season?: boolean;
  /** What the listing takes off the state season the draft follows. */
  readonly season_limit?: SeasonLimit;
  /** Animals of a general season ("Small Game") that the area gives a hunt of their own instead. */
  readonly except_animals?: readonly string[];
  readonly dates_not_published: boolean;
  readonly weekdays: readonly Weekday[];
  readonly specifications: readonly SpecificationTag[];
  readonly quota_slots: number | null;
  readonly bag_limit_notes: string;
  readonly source_text: string;
  /** The booklet entry (listing or table) and its lines this draft was read from; parser drafts only. */
  readonly excerpt?: ExcerptRef;
}

// ---------------------------------------------------------------------------
// Layer 2: normalized export row
// ---------------------------------------------------------------------------

export const HuntRecordSchema = z
  .object({
    location_type: LocationTypeSchema,
    location_name: z.string(),
    counties: z.array(z.string()),
    animal: z.string(),
    weapon_type: z.string(),
    /** Null only for unresolved state seasons or unpublished dates (see refinement). */
    start_date: z.iso.date().nullable(),
    end_date: z.iso.date().nullable(),
    /** Canonical tags plus derived ones such as "Quota: 300" or "Days: Wed, Sat". */
    specifications: z.array(z.string()),
    bag_limit_notes: z.string(),
    /** 1-based page number in the uploaded PDF (not the printed page number). */
    source_page: z.number().int().min(1),
    source_text: z.string(),
  })
  .refine(
    (r) =>
      (r.start_date !== null && r.end_date !== null) ||
      r.specifications.includes('Dates Not Published') ||
      r.specifications.includes('State Season'),
    { error: 'Rows without dates must be tagged "Dates Not Published" or "State Season"' },
  );
export type HuntRecord = z.infer<typeof HuntRecordSchema>;

/** Column order for CSV/XLSX exports. */
export const HUNT_RECORD_COLUMNS = [
  'location_type',
  'location_name',
  'counties',
  'animal',
  'weapon_type',
  'start_date',
  'end_date',
  'specifications',
  'bag_limit_notes',
  'source_page',
  'source_text',
] as const satisfies readonly (keyof HuntRecord)[];
