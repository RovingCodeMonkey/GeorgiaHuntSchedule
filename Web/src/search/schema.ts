import { LAND_CHANGE_KINDS } from '@ga-hunts/api/land-changes';
import { RUT_STAGE_KEYS } from '@ga-hunts/api/rut';
import { SPECIALTY_TAGS, SPECIFICATION_TAGS } from '@ga-hunts/api/vocabulary';
import { z } from 'zod';
import type { HuntSortKey, SearchScope } from '../api/client';
import { oneOrMany } from './oneOrMany';
import { canonicalTags, migrateSpecifications, withoutStaleSpecialtyOnly } from './specifics';

/**
 * The search lives in the URL (shareable, back/forward work). Every field is optional and
 * every invalid value falls back to "not set" instead of breaking the page, so hand-edited
 * or outdated links still load. Defaults are applied when building the API request.
 *
 * The user's own location is deliberately NOT here (privacy): it lives in the UI store.
 * `near` only appears when the user chooses to share a link with their (rounded) location.
 */
const list = oneOrMany(z.string().min(1)).optional().catch(undefined);
/** A list of known tags: each value is kept in the tag's own spelling or dropped alone. */
const tags = (
  allowed: readonly string[],
): z.ZodCatch<
  z.ZodOptional<z.ZodPipe<z.ZodPreprocess<z.ZodArray<z.ZodString>>, z.ZodTransform<string[] | undefined, string[]>>>
> =>
  oneOrMany(z.string().min(1))
    .transform((values) => {
      const known = canonicalTags(values, allowed);
      return known.length > 0 ? known : undefined;
    })
    .optional()
    .catch(undefined);
const isoDate = z.iso.date().optional().catch(undefined);

/**
 * Every sort the API offers, with its label. Keyed by the API's own type, so a sort key added
 * to the API doesn't compile here until it has a label.
 */
export const SORT_LABELS: Readonly<Record<HuntSortKey, string>> = {
  recommended: 'Recommended',
  trophy: 'Trophy bucks',
  trophy_success: 'Trophy bucks + success',
  antlers: 'Best buck on record',
  distance: 'Distance',
  start_date: 'Start date',
  end_date: 'End date',
  season: 'Hunt year',
  location_type: 'Location type',
  location_name: 'Location name',
  animal: 'Animal',
  weapon: 'Weapon',
  specifications: 'Specifications',
  counties: 'Counties',
  last_hunters: 'Hunters last season',
  last_harvest: 'Harvest last season',
  last_success: 'Success last season',
  avg_success: 'Average success',
  rut: 'Peak rut week',
  nearby_harvest: 'Harvest nearby',
};
export type SortKey = HuntSortKey;
export const SORT_KEYS = Object.keys(SORT_LABELS) as readonly SortKey[];

/** "start_date" or "-start_date" (descending). */
const sortToken = z.string().regex(new RegExp(`^-?(${SORT_KEYS.join('|')})$`));

/**
 * Which dates to search. The quick choices are relative ("open now" means today whenever the
 * link is opened); "dates" uses `start_date`/`end_date`, either of which may be left open.
 */
export const WHENS = ['now', 'weekend', 'soon', 'any', 'dates'] as const;
export type When = (typeof WHENS)[number];

export const RADIUS_CHOICES = [10, 25, 50, 100, 250] as const;
export const PAGE_SIZES = [25, 50, 100] as const;
export const VIEWS = ['list', 'map', 'split', 'calendar'] as const;
export type View = (typeof VIEWS)[number];
export const VIEW_LABELS: Readonly<Record<View, string>> = {
  list: 'List',
  map: 'Map',
  split: 'Both',
  calendar: 'Calendar',
};

/** What the calendar shows: the bars that open this week, or that close (absent = every bar). */
export const CALENDAR_EVENTS = ['open', 'close'] as const;
export type CalendarEventFilter = (typeof CALENDAR_EVENTS)[number];

/**
 * Which calendar: `mine` shows the user's own Interested and Going hunts, `availability` the days they
 * can hunt and the hunts open on them (absent = all hunts).
 */
export const CALENDAR_MODES = ['mine', 'availability'] as const;
export type CalendarMode = (typeof CALENDAR_MODES)[number];
/** Each calendar tab shows a week or a month (absent = the tab's own, `calendarOwnPeriod`). */
export const CALENDAR_PERIODS = ['week', 'month'] as const;
export type CalendarPeriod = (typeof CALENDAR_PERIODS)[number];

/** The zoom a calendar tab opens on (a missing `period`): All hunts a week, My hunts and Availability a month. */
export function calendarOwnPeriod(cal: CalendarMode | undefined): CalendarPeriod {
  return cal === undefined ? 'week' : 'month';
}
/** My hunts shows only Going or only Interested hunts (absent = both). */
export const MINE_CHOICES = ['going', 'interested'] as const;
export type MineChoice = (typeof MINE_CHOICES)[number];

/**
 * The two separate sides of the search: hunts on public land, and statewide rules (statewide
 * seasons, zones, county lists). Absent from the URL = public land.
 */
export const SCOPES = ['public', 'statewide'] as const satisfies readonly SearchScope[];
export const SCOPE_LABELS: Readonly<Record<SearchScope, string>> = { public: 'Public land', statewide: 'Statewide' };

export const searchSchema = z
  .object({
    scope: z.enum(SCOPES).optional().catch(undefined),
    season: z.number().int().min(1900).max(2200).optional().catch(undefined),
    location_type: list,
    location_name: list,
    /** Public land ids (the map's "Show these hunts": every hunt linked to that land, whatever its booklet name). */
    public_land: oneOrMany(z.number().int().positive()).optional().catch(undefined),
    /** County names (the Statewide map's "Show these hunts" for a county-list hunt): hunts listing that county. */
    county: list,
    animal: list,
    /** Whole animal groups (profile keys, e.g. `small-game`): their animals, results clustered. */
    animal_group: list,
    weapon: list,
    /**
     * Hunt specifics: hunts must have all of them (`HUNT_SPECIFIC_TAGS`; four are deer only,
     * `withoutStaleSpecifics`). Old links' specialty tags move to `specialty` (`migrateSpecifications`).
     */
    specification: tags(SPECIFICATION_TAGS),
    /** Specialty hunts to show as well (any of them); every other specialty hunt is left out. */
    specialty: tags(SPECIALTY_TAGS),
    /**
     * "Only these": the picked specialty kinds without the regular hunts. Dropped without a kind
     * (`withoutStaleSpecialtyOnly`), so it never means "every hunt".
     */
    specialty_only: z.literal(true).optional().catch(undefined),
    /**
     * New and expanded land (any of them; each also finds last season's flags). Public-land side only:
     * the year reconcile drops kinds the year's filter options lack (`FilterOptions.landChanges`).
     */
    land_change: tags(LAND_CHANGE_KINDS),
    /**
     * Deer rut stages (any of them). Only applies on the public-land side with Deer among the animals
     * searched; otherwise it is ignored and dropped (`withoutStaleRut`, src/rut/rut.ts).
     */
    rut: z.array(z.enum(RUT_STAGE_KEYS)).optional().catch(undefined),
    /**
     * Absent: "open now" on the latest hunt year, "any" on older ones, "dates" if dates are given.
     * `week` is the old "Next 7 days": old links and bookmarks read it as `soon`.
     */
    when: z.preprocess((v) => (v === 'week' ? 'soon' : v), z.enum(WHENS).optional()).catch(undefined),
    start_date: isoDate,
    end_date: isoDate,
    include_undated: z.boolean().optional().catch(undefined),
    /** Miles around the search point; absent = any distance (results still sorted by distance). */
    radius_miles: z.number().positive().max(500).optional().catch(undefined),
    sort: z.array(sortToken).optional().catch(undefined),
    page: z.number().int().min(1).optional().catch(undefined),
    page_size: z
      .number()
      .refine((n) => (PAGE_SIZES as readonly number[]).includes(n))
      .optional()
      .catch(undefined),
    view: z.enum(VIEWS).optional().catch(undefined),
    /** The calendar's day: it shows that day's week (Monday first). Absent = today. */
    on: isoDate,
    /** The calendar shows only the bars that open, or that close, this week; absent = every bar. */
    events: z.enum(CALENDAR_EVENTS).optional().catch(undefined),
    /** The calendar shows the user's own marked hunts (My hunts) or free days (Availability) instead of every hunt. */
    cal: z.enum(CALENDAR_MODES).optional().catch(undefined),
    /** The calendar: a week or a month (absent = the tab's own: a week on All hunts, a month on the others). */
    period: z.enum(CALENDAR_PERIODS).optional().catch(undefined),
    /** My hunts: only Going or only Interested hunts (absent = both). */
    mine: z.enum(MINE_CHOICES).optional().catch(undefined),
    /** Shared search point "lat,lon" (rounded); only present on links shared with a location. */
    near: z
      .string()
      .regex(/^-?\d{1,2}(\.\d+)?,-?\d{1,3}(\.\d+)?$/)
      .optional()
      .catch(undefined),
    /** From the link that confirms an email, with the reason when it failed: gone once read (`useEmailConfirmed`). */
    notice: z.literal('verified').optional().catch(undefined),
    error: z
      .string()
      .regex(/^\w{1,60}$/)
      .optional()
      .catch(undefined),
  })
  .transform((search) => withoutStaleSpecialtyOnly(migrateSpecifications(search)));

export type SearchState = z.infer<typeof searchSchema>;

/** The side of the search in effect. */
export function scopeOf(search: Pick<SearchState, 'scope'>): SearchScope {
  return search.scope ?? 'public';
}

/** The multi-value filters, in display order. */
export const LIST_FILTERS = [
  'location_type',
  'location_name',
  'animal_group',
  'animal',
  'weapon',
  'specialty',
  'specification',
  'land_change',
] as const;
export type ListFilter = (typeof LIST_FILTERS)[number];

export interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

export function parseNear(near: string | undefined): LatLon | null {
  if (!near) return null;
  const [lat, lon] = near.split(',').map(Number);
  return lat === undefined || lon === undefined || Number.isNaN(lat) || Number.isNaN(lon) ? null : { lat, lon };
}

/**
 * A point to two decimals (about 0.6 miles), as searches send it and links share it: enough for "near here" without
 * giving away an exact spot. The API never gets anything finer.
 */
export function roundPoint({ lat, lon }: LatLon): LatLon {
  return { lat: Number(lat.toFixed(2)), lon: Number(lon.toFixed(2)) };
}

export function formatNear({ lat, lon }: LatLon): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}
