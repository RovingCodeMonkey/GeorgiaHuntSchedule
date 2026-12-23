/**
 * Request schemas for hunt search, shared by GET /api/hunts (query string, repeated
 * keys for multiple values), POST /api/hunts/search (JSON body with arrays), the map
 * locations endpoints and file export. All normalise to one `HuntSearchInput`.
 */
import { z } from 'zod';
import { MAX_CALENDAR_MONTH_DAYS, seasonMonths } from './calendar-month.js';
import { LocationTypeSchema, SpecificationTagSchema, type LocationType } from './hunt.js';
import { DayRangeSchema, type DayRange } from './mark-days.js';
import { MARK_VIEWS, sortShowMarks, type MarkView } from './marks.js';
import { LAND_CHANGE_KINDS, type LandChangeKind } from './land-changes.js';
import { RUT_STAGE_KEYS, type RutStageKey } from './rut.js';
import { HUNT_SORT_KEYS, type CalendarWindow, type HuntFilter, type HuntSort, type HuntSortKey } from './stores.js';
import { HUNT_SPECIFIC_TAGS, LATEST_SEASON, SEARCH_SCOPES, SPECIALTY_TAGS } from './vocabulary.js';

/** Rows returned per page by default, the page-size cap, and the cap for file exports. */
export const DEFAULT_PAGE_SIZE = 100;
export const MAX_PAGE_SIZE = 1000;
export const MAX_EXPORT_ROWS = 50_000;
export const MAX_RADIUS_MILES = 500;

export interface HuntSearchInput {
  readonly filter: Omit<HuntFilter, 'landDistances' | 'restrictToLands' | 'markedBy'>;
  /**
   * The newest hunt year held (`season: "latest"`, public searches only), for a page that doesn't know the years yet.
   * `prepareSearch` puts the year in `filter.seasonStartYears`, which is empty (every year) until then.
   */
  readonly latestSeason?: true;
  /**
   * Only the signed-in user's hunts whose mark is one of these (`marks`; 'none' = unmarked hunts);
   * the user comes from the session, never the request. Absent: every hunt. Public searches only.
   */
  readonly marks?: readonly MarkView[];
  /**
   * Animal groups picked whole (`animal_group`, public searches): `withAnimalGroups` checks them
   * against the profile, adds their animals to the filter and sets its `clusterGroups`.
   */
  readonly animalGroups?: readonly string[];
  /**
   * Distance search, when lat/lon are given: distances are added and sortable. With a radius
   * only hunts at lands within it are returned; without one nothing is dropped ("any distance").
   */
  readonly near: { readonly lat: number; readonly lon: number; readonly radiusMiles: number | undefined } | null;
  readonly sort: readonly HuntSort[];
  readonly limit: number;
  readonly offset: number;
}

/**
 * Caps on one multi-value filter. Generous for real use (a season has a few hundred location
 * names), but they keep a public request from building SQL with tens of thousands of bound
 * values, which SQLite refuses ("too many SQL variables").
 */
export const MAX_FILTER_VALUES = 500;
export const MAX_FILTER_VALUE_LENGTH = 300;

/**
 * One value or several (repeated query keys arrive as an array). Values are trimmed;
 * an empty list or the word "all" means no filter. Location names may contain commas,
 * so values are never split on commas.
 */
const filterValue = z.union([z.string().max(MAX_FILTER_VALUE_LENGTH), z.number()]);
const multi = z
  .union([filterValue, z.array(filterValue).max(MAX_FILTER_VALUES)])
  .optional()
  .transform((v): string[] => {
    const list = (v === undefined ? [] : Array.isArray(v) ? v : [v]).map((x) => String(x).trim()).filter(Boolean);
    return list.some((x) => x.toLowerCase() === 'all') ? [] : list;
  });

const flag = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .optional()
  .transform((v) => v === true || v === 'true');

/** A number from JSON or a query-string value; blank means absent. Non-numbers fail the next schema. */
const optionalNumber = z
  .union([z.number(), z.string()])
  .optional()
  .transform((v) => (v === undefined || (typeof v === 'string' && v.trim() === '') ? undefined : Number(v)));

/** Every search parameter (shared by search, map locations, file export and the staff hunt list). */
export const SearchFields = z.object({
  /** One side of the public search (public land, or statewide rules); absent = every hunt. */
  scope: z.enum(SEARCH_SCOPES).optional(),
  location_type: multi,
  location_name: multi,
  /** County names: hunts that list one of them (the Statewide map's county-list hunts). */
  county: multi,
  /** Public land ids (a land's hunts, whatever booklet name they use). */
  public_land: multi,
  animal: multi,
  weapon: multi,
  specification: multi,
  season: multi,
  start_date: z.iso.date().optional(),
  end_date: z.iso.date().optional(),
  include_undated: flag,
  lat: optionalNumber.pipe(z.number().min(-90).max(90).optional()),
  lon: optionalNumber.pipe(z.number().min(-180).max(180).optional()),
  radius_miles: optionalNumber.pipe(z.number().positive().max(MAX_RADIUS_MILES).optional()),
  sort: multi,
  limit: optionalNumber.pipe(z.number().int().min(1).max(MAX_PAGE_SIZE).optional()),
  offset: optionalNumber.pipe(z.number().int().min(0).optional()),
});

/**
 * The public search's fields: the shared ones plus
 * - `season` may be `LATEST_SEASON`;
 * - `marks` (none | interested | going | ignored, any of): only the signed-in user's hunts with those
 *   marks ('none' = unmarked);
 * - `rut_stage`: Deer hunts at areas in those rut stages;
 * - `animal_group`: whole animal groups (the profile's keys), matched with `animal` (any of) and
 *   clustering the results; checked against the profile by `withAnimalGroups`;
 * - `hide_specialty`: leave out hunts with a `SPECIALTY_TAGS` tag, except those with one in `specialty`;
 * - `only_specialty`: with `hide_specialty` and at least one `specialty`, leave out regular hunts too
 *   (just the picked kinds; any of them);
 * - `land_change` (new | expanded, any of): hunts on land flagged New or Expanded this hunt year or the
 *   one before (`domain/land-changes.ts`).
 * On these routes `specification` takes only `HUNT_SPECIFIC_TAGS`. Staff searches take none of them.
 */
export const PublicSearchFields = SearchFields.extend({
  marks: z.union([z.enum(MARK_VIEWS), z.array(z.enum(MARK_VIEWS)).min(1).max(MARK_VIEWS.length)]).optional(),
  rut_stage: multi,
  animal_group: multi,
  hide_specialty: flag,
  only_specialty: flag,
  specialty: multi,
  land_change: multi,
});

/** Search (JSON results) and map locations. */
export const HuntSearchSchema = PublicSearchFields.transform((input, ctx) => toPublicSearchInput(input, ctx));

/** File export: the same filters plus the file format. */
export const HuntExportSchema = PublicSearchFields.extend({ format: z.enum(['csv', 'xlsx']).default('csv') }).transform(
  (input, ctx): HuntExportInput => ({ ...toPublicSearchInput(input, ctx), format: input.format }),
);

export interface HuntExportInput extends HuntSearchInput {
  readonly format: 'csv' | 'xlsx';
}

/** The longest calendar window, in days: the calendar shows a week. */
export const MAX_CALENDAR_DAYS = 7;

export interface CalendarSearchInput {
  /** The search's filters without its own date window (the calendar's window replaces it). */
  readonly filter: HuntSearchInput['filter'];
  readonly latestSeason?: HuntSearchInput['latestSeason'];
  readonly near: HuntSearchInput['near'];
  readonly marks?: HuntSearchInput['marks'];
  readonly animalGroups?: HuntSearchInput['animalGroups'];
  readonly window: CalendarWindow;
}

/**
 * The season calendar: the search's filters plus the days shown (`from`, `to`, inclusive). The
 * search's `start_date`, `end_date` and `include_undated` are ignored; sort and paging don't apply.
 */
export const CalendarSearchSchema = PublicSearchFields.extend({ from: z.iso.date(), to: z.iso.date() }).transform(
  (input, ctx): CalendarSearchInput => calendarWindowInput(input, ctx, MAX_CALENDAR_DAYS),
);

/**
 * The month grid: the calendar's filters plus up to `MAX_CALENDAR_MONTH_DAYS` days (a month shown as
 * six weeks), answered as counts per day instead of bars.
 */
export const CalendarMonthSearchSchema = PublicSearchFields.extend({ from: z.iso.date(), to: z.iso.date() }).transform(
  (input, ctx): CalendarSearchInput => calendarWindowInput(input, ctx, MAX_CALENDAR_MONTH_DAYS),
);

export interface CalendarMonthsSearchInput extends Omit<CalendarSearchInput, 'window'> {
  /** The rail's months (`YYYY-MM`), August to May of the hunt year asked for. */
  readonly months: readonly string[];
}

/**
 * The month rail: the calendar's filters for one hunt year (`season`, exactly one), answered as counts
 * per month from August to May. Dates, sort and paging are ignored, as on the calendar.
 */
export const CalendarMonthsSearchSchema = PublicSearchFields.transform((input, ctx): CalendarMonthsSearchInput => {
  const seasons = [...new Set(input.season.map(Number))];
  const season = seasons[0];
  if (seasons.length !== 1 || season === undefined || !Number.isInteger(season)) {
    ctx.addIssue({ code: 'custom', path: ['season'], message: 'The month rail shows one hunt year: give one season' });
  }
  const { window: _window, ...rest } = calendarWindowInput(input, ctx, Infinity);
  return { ...rest, months: season === undefined ? [] : seasonMonths(season) };
});

/** The most runs of days one count may ask for: as many as a user may keep free (`MAX_FREE_RANGES`). */
export const MAX_CALENDAR_RANGES = 200;

export interface CalendarRangesSearchInput extends Omit<CalendarSearchInput, 'window'> {
  /** The runs of days to count, in the order asked. */
  readonly ranges: readonly DayRange[];
}

/**
 * The Availability tab's counts: the calendar's filters plus `ranges` (1 to `MAX_CALENDAR_RANGES`
 * runs of days), answered as how many hunts the List would show for each. Dates, sort and paging are
 * ignored, as on the calendar.
 */
export const CalendarRangesSearchSchema = PublicSearchFields.extend({
  ranges: z
    .array(DayRangeSchema)
    .min(1, { error: 'Give at least one run of days' })
    .max(MAX_CALENDAR_RANGES, { error: `Give at most ${String(MAX_CALENDAR_RANGES)} runs of days` }),
}).transform((input, ctx): CalendarRangesSearchInput => {
  const { window: _window, ...rest } = calendarWindowInput(input, ctx, Infinity);
  return { ...rest, ranges: input.ranges };
});

/**
 * The calendar's filters without the search's own date window, plus the window asked for (`from`,
 * `to`, at most `maxDays` days; absent for the month rail).
 */
function calendarWindowInput(
  input: z.output<typeof PublicSearchFields> & { readonly from?: string; readonly to?: string },
  ctx: z.RefinementCtx,
  maxDays: number,
): CalendarSearchInput {
  const { filter, latestSeason, near, marks, animalGroups } = toPublicSearchInput(input, ctx);
  const from = input.from ?? '';
  const to = input.to ?? '';
  if (input.from !== undefined && input.to !== undefined) {
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    if (days < 1) ctx.addIssue({ code: 'custom', path: ['to'], message: 'to must be on or after from' });
    if (days > maxDays) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: `A calendar shows at most ${String(maxDays)} days` });
    }
  }
  const { dateFrom: _from, dateTo: _to, includeUndated: _undated, ...rest } = filter;
  return {
    filter: rest,
    ...(latestSeason ? { latestSeason } : {}),
    near,
    ...(marks ? { marks } : {}),
    ...(animalGroups ? { animalGroups } : {}),
    window: { from, to },
  };
}

/** `toSearchInput` plus the public-only filters (`marks`,`rut_stage`, `animal_group`, specialty, `land_change`). */
function toPublicSearchInput(input: z.output<typeof PublicSearchFields>, ctx: z.RefinementCtx): HuntSearchInput {
  const latestSeason = input.season.some((season) => season.toLowerCase() === LATEST_SEASON);
  if (latestSeason && input.season.length > 1) {
    ctx.addIssue({ code: 'custom', path: ['season'], message: `"${LATEST_SEASON}" goes alone, without other seasons` });
  }
  const search = toSearchInput(latestSeason ? { ...input, season: [] } : input, ctx);
  canonical(input.specification, HUNT_SPECIFIC_TAGS, 'specification', ctx);
  const rutStages = canonical(input.rut_stage, RUT_STAGE_KEYS, 'rut_stage', ctx) as RutStageKey[];
  if (rutStages.length > 0 && input.scope === 'statewide') {
    ctx.addIssue({
      code: 'custom',
      path: ['rut_stage'],
      message: 'rut_stage needs public land: statewide hunts have no area to place in the rut',
    });
  }
  const specialty = canonical(input.specialty, SPECIALTY_TAGS, 'specialty', ctx);
  // "Only these" without a kind would quietly return every hunt: refuse it.
  if (input.only_specialty && (!input.hide_specialty || specialty.length === 0)) {
    ctx.addIssue({
      code: 'custom',
      path: ['only_specialty'],
      message: 'only_specialty needs hide_specialty and at least one specialty',
    });
  }
  const landChange = canonical(input.land_change, LAND_CHANGE_KINDS, 'land_change', ctx) as LandChangeKind[];
  const filter = {
    ...search.filter,
    ...(rutStages.length > 0 ? { rutStages } : {}),
    ...(landChange.length > 0 ? { landChange } : {}),
    ...(input.hide_specialty
      ? { specialty: { except: specialty, ...(input.only_specialty ? { only: true } : {}) } }
      : {}),
  };
  return {
    ...search,
    filter,
    ...(latestSeason ? { latestSeason } : {}),
    ...(input.animal_group.length > 0 ? { animalGroups: input.animal_group } : {}),
    ...markViews(input.marks),
  };
}

/** The `marks` choice, in `MARK_VIEWS` order; nothing when it isn't given. */
function markViews(marks: MarkView | MarkView[] | undefined): { marks?: MarkView[] } {
  if (marks === undefined) return {};
  return { marks: sortShowMarks(Array.isArray(marks) ? marks : [marks]) };
}

/** Validates cross-field rules and maps request parameters to the store's filter, sort and paging. */
export function toSearchInput(input: z.output<typeof SearchFields>, ctx: z.RefinementCtx): HuntSearchInput {
  const locationTypes = canonical(input.location_type, LocationTypeSchema.options, 'location_type', ctx);
  const specifications = canonical(input.specification, SpecificationTagSchema.options, 'specification', ctx);
  const seasons = input.season.map(Number);
  if (seasons.some((s) => !Number.isInteger(s) || s < 1900 || s > 2200)) {
    ctx.addIssue({ code: 'custom', path: ['season'], message: 'Seasons are start years, e.g. 2026' });
  }
  if (input.start_date && input.end_date && input.end_date < input.start_date) {
    ctx.addIssue({ code: 'custom', path: ['end_date'], message: 'end_date must be on or after start_date' });
  }

  const publicLandIds = input.public_land.map(Number);
  if (publicLandIds.some((id) => !Number.isInteger(id) || id < 1)) {
    ctx.addIssue({ code: 'custom', path: ['public_land'], message: 'public_land values are land ids, e.g. 12' });
  }

  const near =
    input.lat !== undefined && input.lon !== undefined
      ? { lat: input.lat, lon: input.lon, radiusMiles: input.radius_miles }
      : null;
  if (!near && (input.lat !== undefined || input.lon !== undefined || input.radius_miles !== undefined)) {
    ctx.addIssue({
      code: 'custom',
      path: ['lat'],
      message: 'lat and lon must be given together (radius_miles needs both)',
    });
  }

  const sort = parseSort(input.sort, ctx);
  if (!near && sort.some((s) => s.key === 'distance')) {
    ctx.addIssue({ code: 'custom', path: ['sort'], message: 'sort=distance needs lat and lon' });
  }

  return {
    filter: {
      ...(input.scope === undefined ? {} : { scope: input.scope }),
      locationTypes: locationTypes as LocationType[],
      locationNames: input.location_name,
      counties: input.county,
      publicLandIds,
      animals: input.animal,
      weaponTypes: input.weapon,
      specifications,
      seasonStartYears: seasons,
      ...(input.start_date === undefined ? {} : { dateFrom: input.start_date }),
      ...(input.end_date === undefined ? {} : { dateTo: input.end_date }),
      includeUndated: input.include_undated,
    },
    near,
    sort,
    limit: input.limit ?? DEFAULT_PAGE_SIZE,
    offset: input.offset ?? 0,
  };
}

/** Case-insensitive match to a fixed vocabulary; unknown values are reported with the allowed list. */
function canonical(
  values: readonly string[],
  allowed: readonly string[],
  path: string,
  ctx: z.RefinementCtx,
): string[] {
  const byLower = new Map(allowed.map((a) => [a.toLowerCase(), a]));
  const out: string[] = [];
  for (const value of values) {
    const match = byLower.get(value.toLowerCase());
    if (match) out.push(match);
    else
      ctx.addIssue({
        code: 'custom',
        path: [path],
        message: `Unknown ${path} "${value}"; expected one of: ${allowed.join(', ')}`,
      });
  }
  return [...new Set(out)];
}

/** "distance", "-start_date" → ordered sort keys; a key may appear once. */
function parseSort(values: readonly string[], ctx: z.RefinementCtx): HuntSort[] {
  const keys: readonly string[] = HUNT_SORT_KEYS;
  const out: HuntSort[] = [];
  for (const raw of values) {
    const descending = raw.startsWith('-');
    const key = (descending ? raw.slice(1) : raw).toLowerCase();
    if (!keys.includes(key)) {
      ctx.addIssue({
        code: 'custom',
        path: ['sort'],
        message: `Unknown sort "${raw}"; expected one of: ${HUNT_SORT_KEYS.join(', ')} (prefix "-" for descending)`,
      });
      continue;
    }
    if (!out.some((s) => s.key === key)) out.push({ key: key as HuntSortKey, descending });
  }
  return out;
}

/** Query string for GET /api/hunts/filters. */
export const FilterOptionsQuerySchema = z
  .object({ season: multi, scope: z.enum(SEARCH_SCOPES).optional() })
  .transform((q, ctx) => {
    const seasons = q.season.map(Number);
    if (seasons.some((s) => !Number.isInteger(s))) {
      ctx.addIssue({ code: 'custom', path: ['season'], message: 'Seasons are start years, e.g. 2026' });
    }
    return { seasons, scope: q.scope };
  });
