import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import {
  CalendarMonthSearchSchema,
  CalendarMonthsSearchSchema,
  CalendarRangesSearchSchema,
  CalendarSearchSchema,
  FilterOptionsQuerySchema,
  HuntExportSchema,
  HuntSearchSchema,
  MAX_EXPORT_ROWS,
  type HuntExportInput,
  type HuntSearchInput,
} from '../../domain/hunt-search.js';
import type { BookletProfile } from '../../config/profile.js';
import { animalGroupOptions, type AnimalGroup } from '../../domain/animal-groups.js';
import type { LocationType } from '../../domain/hunt.js';
import { quickFilterIconName, type QuickFilter } from '../../domain/quick-filters.js';
import { animalIcon, type AnimalIconKey, type CalendarSpan } from '../../domain/calendar.js';
import type {
  FilterOptions,
  HuntCluster,
  LandMapTarget,
  StoredFilterOptions,
  StoredHunt,
  Stores,
} from '../../domain/stores.js';
import { NOT_SPECIFIED, type SearchScope } from '../../domain/vocabulary.js';
import type { NearbyHarvest } from '../../domain/county-harvest.js';
import type { PlaceNotice } from '../../domain/notices.js';
import type { LandRut } from '../../domain/rut.js';
import type { ExportColumnKey } from '../../domain/hunt-export.js';
import { buildHuntExport } from '../../services/hunt-export.js';
import { huntNearbyHarvest } from '../../services/area-harvest.js';
import { huntAcorns } from '../../services/mast.js';
import type { HuntAcornsDto } from '../../domain/mast.js';
import type { HogRuleDto } from '../../domain/feral-hogs.js';
import type { HuntCorpsDto } from '../../domain/corps.js';
import { huntCorps } from '../../services/corps.js';
import { huntHogRules } from '../../services/feral-hogs.js';
import { huntBooklet, huntsWithExcerpt } from '../../services/booklet.js';
import { huntLandChanges, type LandChangeDto } from '../../services/land-changes.js';
import type { LandChangeKind } from '../../domain/land-changes.js';
import { IdParamSchema } from '../../domain/api.js';
import type { HuntBookletDto } from '../../domain/booklet.js';
import { NotFoundError } from '../../domain/errors.js';
import { huntNotices } from '../../services/notices.js';
import type { HuntAntlers, TrophyRule } from '../../domain/antlers.js';
import { huntAntlers } from '../../services/antlers.js';
import { huntRuts } from '../../services/rut.js';
import {
  calendarDaysForSearch,
  calendarForSearch,
  calendarMonthsForSearch,
  calendarRangesForSearch,
  countsForSearch,
  hiddenSpecialtyCount,
  locationsForSearch,
  namesForSearch,
  quickFilterCounts,
  searchHuntClusters,
  searchHunts,
  withProfileGroups,
  type HuntLocations,
  type QuickFilterCount,
} from '../../services/hunt-search.js';
import { HuntLists, whileUnchanged } from '../../services/hunt-lists.js';
import type { JsonResponse } from '../encoded-json.js';
import { byAddress } from '../middleware/rate-limit.js';
import { huntCards } from '../hunt-cards.js';
import { prepareSearch, withoutIdlePoint } from '../public-search.js';
import { stableJson } from '../../lib/stable-json.js';
import { cachedJson, type CacheEntry } from '../response-cache.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

/** One hunt as returned by the API (snake_case like the import records). */
export interface HuntDto {
  readonly id: number;
  readonly season_start_year: number;
  readonly import_id: number;
  readonly public_land_id: number | null;
  readonly location_type: LocationType;
  readonly location_name: string;
  readonly counties: readonly string[];
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
  readonly end_date: string | null;
  /** Canonical tags ("Quota", "Youth"…). */
  readonly specifications: readonly string[];
  /** Full text including derived details ("Quota: 30", "Days: Wed, Sat"). */
  readonly specifications_text: string;
  readonly bag_limit_notes: string;
  readonly source_page: number;
  readonly source_text: string;
  /** Miles from the search point; null without a distance search. */
  readonly distance_miles: number | null;
  /**
   * Check-in results of earlier seasons (all null when none match): the latest matching season
   * (`last_season`, usually the one before the hunt's), its hunters, harvest and success
   * (harvest ÷ hunters, 0–1), and a success rate over every matching earlier season weighted
   * toward recent ones (`avg_success`, over `avg_seasons` seasons since `avg_first_season`).
   */
  readonly last_season: number | null;
  readonly last_hunters: number | null;
  readonly last_harvest: number | null;
  readonly last_success: number | null;
  readonly avg_success: number | null;
  readonly avg_seasons: number | null;
  readonly avg_first_season: number | null;
  /**
   * Deer rut at the hunt's public land: one part per peak week of its counties (see `RutPart`).
   * Null for other animals, hunts without a public land, and lands without rut data. Stage dates
   * come from `rutStages` (`@ga-hunts/api/rut`) with the hunt year.
   */
  readonly rut: LandRut | null;
  /**
   * County-wide rules over the hunt's place (today `cwd`: Georgia DNR's CWD Management Area, Deer
   * hunts only), with the counties concerned; empty when none. The place's counties are its
   * land's, else those the hunt lists, else its zone's; a Statewide hunt covers every county.
   */
  readonly notices: readonly PlaceNotice[];
  /**
   * Harvest around the hunt's public land (Bear and Turkey hunts only, told apart by `animal`; null
   * otherwise or without figures): its counties' levels, DNR's WMA rows for the land, bear's zone
   * total, turkey's brood survey. Never a chance of success.
   */
  readonly nearby_harvest: NearbyHarvest | null;
  /**
   * DNR's acorn survey on the hunt's public land in the hunt's own year: total oak per survey route
   * (the land's own, or a region route over its counties). Bear hunts only; null otherwise, without
   * a route, or in a year without a survey.
   */
  readonly acorns: HuntAcornsDto | null;
  /**
   * A generated feral hog hunt (`domain/feral-hogs.ts`): the land's seasons it follows, in date
   * order. Null on every other hunt.
   */
  readonly hog_rule: HogRuleDto | null;
  /**
   * The booklet's own entry for this hunt (its listing or table) is stored: `GET /api/hunts/:id/booklet`
   * returns it. False for staff-added and rule-made hunts and years without excerpts.
   */
  readonly has_excerpt: boolean;
  /**
   * The Corps of Engineers project whose lake the hunt is at (`domain/corps.ts`): permit, rules in
   * brief, contact; `rule_made` when the site made the hunt from the project's rules and Georgia's
   * seasons (`origin` `corps-rule`). Null at every other place.
   */
  readonly corps: HuntCorpsDto | null;
  /**
   * The hunt's land is flagged New or Expanded for this hunt year or the one before
   * (`domain/land-changes.ts`); null otherwise.
   */
  readonly land_change: LandChangeDto | null;
  /**
   * Where the card's Google Maps and onX links point (`PublicLandStore.mapTargets`): the land's
   * access point where trusted (the area page's Directions rule), else its map pin, rounded to 5
   * decimals; with the box around its outline (west, south, east, north) for onX to fit, null without
   * one. Null when the hunt has no public land or the land has no point.
   */
  readonly land_map: HuntLandMapDto | null;
  /**
   * The best buck on record at the hunt's land and the highest county record (`domain/antlers.ts`;
   * Deer hunts on public land with a score, else null). `kind` `parent` and `estimate` are guesses.
   */
  readonly antlers: HuntAntlersDto | null;
  /**
   * The history counting bucks only (seasons with a buck count; does never count): the latest matching
   * season and the weighted rate. Null without buck history, as for every animal but Deer.
   */
  readonly buck_history: BuckHistoryDto | null;
}

/** `HuntDto.antlers`. */
export type HuntAntlersDto = Pick<HuntAntlers, 'score_eighths' | 'kind' | 'non_typical' | 'method' | 'county'>;

/** `HuntDto.buck_history`. */
export interface BuckHistoryDto {
  readonly last_season: number;
  readonly last_hunters: number;
  readonly last_harvest: number;
  readonly avg_success: number | null;
  readonly avg_seasons: number;
}

function toBuckHistoryDto(h: StoredHunt['harvest']): BuckHistoryDto | null {
  if (h?.buckLastSeason == null || h.buckLastHunters === null || h.buckLastHarvest === null) return null;
  return {
    last_season: h.buckLastSeason,
    last_hunters: h.buckLastHunters,
    last_harvest: h.buckLastHarvest,
    avg_success: h.buckAvgSuccess,
    avg_seasons: h.buckAvgSeasons ?? 1,
  };
}

/** `HuntDto.land_map`: a land's target for outside map apps. */
export interface HuntLandMapDto {
  readonly lat: number;
  readonly lon: number;
  readonly bounds: readonly [number, number, number, number] | null;
}

/** 5 decimals: about 1 m, as the Web's `directionsUrl` rounds. */
const round5 = (n: number): number => Math.round(n * 1e5) / 1e5;

/** A land's map target as the hunt DTO carries it. */
export function toLandMapDto(target: LandMapTarget | undefined): HuntLandMapDto | null {
  if (!target) return null;
  return { lat: round5(target.to.lat), lon: round5(target.to.lon), bounds: target.bounds };
}

/**
 * Matching hunts of one animal and weapon covering the same days of the week shown: one bar of the
 * season calendar. Kept apart by whether they open on `from` and close on `to`.
 */
export interface CalendarSpanDto {
  /** The animal, or the group's label when the search picked a whole group (`animal_group`). */
  readonly animal: string;
  /** That group's key when `animal` is its label; else null. */
  readonly group: string | null;
  /** The animals of the span's hunts, sorted. */
  readonly animals: readonly string[];
  readonly weapon_type: string;
  /** The animal's (or group label's) icon (the profile's `animalIcons`, default `paw`). */
  readonly icon: AnimalIconKey;
  /** First and last day of the bar in the week (inclusive). */
  readonly from: string;
  readonly to: string;
  /** `from` is these hunts' opening day. */
  readonly opens: boolean;
  /** `to` is these hunts' closing day. */
  readonly closes: boolean;
  /** Earliest opening of these hunts (= `from` when `opens`). */
  readonly first_open: string;
  /** Latest closing of these hunts (= `to` when `closes`). */
  readonly last_close: string;
  /** Earliest closing (= `last_close` when they all close the same day): "until Oct 10 – Jan 15". */
  readonly first_close: string;
  /** Distinct location names. */
  readonly areas: number;
  readonly hunts: number;
  /** Every location name, sorted (the Web lists the first few and expands the rest). */
  readonly names: readonly string[];
}

/** One header quick filter (the profile's `quickFilters`): what its button searches and shows. */
export interface QuickFilterEntryDto {
  readonly key: string;
  readonly label: string;
  /** Exactly one of `animal` (the booklet's name) and `group` (an `animal_group` key) is set. */
  readonly animal: string | null;
  readonly group: string | null;
  readonly icon: AnimalIconKey;
}

/** A quick filter and how many hunts its search would find (0 included: the Web decides what to hide). */
export interface QuickFilterDto extends QuickFilterEntryDto {
  readonly hunt_count: number;
}

export interface QuickFiltersResponse {
  /** Every profile entry, in the profile's order. */
  readonly quick_filters: readonly QuickFilterDto[];
}

export interface CalendarResponse {
  /**
   * Animals by most hunts this week; within one, by first day, last day, weapon in the booklet's order
   * (`FilterOptions.weaponOrder`), then most areas.
   */
  readonly spans: readonly CalendarSpanDto[];
  /** Matching hunts without published dates. */
  readonly undated: number;
  /** The first day after the window on which a matching hunt opens, or null. */
  readonly next_open: string | null;
}

/** One day of the month grid: matching hunts open that day, and those opening and closing on it. */
export interface CalendarDayDto {
  readonly date: string;
  readonly open: number;
  readonly opens: number;
  readonly closes: number;
}

export interface CalendarMonthResponse {
  /** Every day of the window asked for, in order (0s included). */
  readonly days: readonly CalendarDayDto[];
  /** Matching hunts without published dates. */
  readonly undated: number;
  /** The first day after the window on which a matching hunt opens, or null. */
  readonly next_open: string | null;
}

/** One month of the month rail: matching hunts open on some day of it, and those opening in it. */
export interface CalendarMonthDto {
  /** `YYYY-MM`. */
  readonly month: string;
  readonly open: number;
  readonly opens: number;
}

/** One run of days asked for and how many matching hunts the List would show for it. */
export interface CalendarRangeDto {
  readonly from: string;
  readonly to: string;
  readonly hunts: number;
}

export interface CalendarRangesResponse {
  /** The runs asked for, in the order asked. */
  readonly ranges: readonly CalendarRangeDto[];
}

export interface CalendarMonthsResponse {
  /** August to May of the hunt year asked for, in order (0s included). */
  readonly months: readonly CalendarMonthDto[];
}

/** Hunts of one picked animal group at one place, on the same dates, with the same weapon and tags. */
export interface HuntClusterDto {
  /** The group's key and label; null for a hunt matched as a lone animal (a cluster of one). */
  readonly group: string | null;
  readonly label: string | null;
  /** Its hunts (all in `hunts`), in the search's order. */
  readonly hunt_ids: readonly number[];
}

/** GET /api/hunts/filters: the options present, plus the booklet's main weapons in the calendar's order. */
export interface FilterOptionsResponse extends FilterOptions {
  /** The weapons the calendar colours, in order (Archery, Primitive Weapons, Firearms); others share a colour. */
  readonly weaponOrder: readonly string[];
  /** The animals the `recommended` sort rates; the Web offers it only when every animal searched is one. */
  readonly recommendAnimals: readonly string[];
  /** The header's quick filters, in order, without counts (the Web shows them all when the counts fail). */
  readonly quickFilters: readonly QuickFilterEntryDto[];
  /** The animals with antler scores: the Web offers the trophy sorts when only they are searched. */
  readonly trophyAnimals: readonly string[];
  /**
   * The land flags a `land_change` search can find in the (first) hunt year asked for, on the public
   * side only: lands with hunts that year flagged then or the year before. Empty on the statewide side.
   */
  readonly landChanges: readonly LandChangeKind[];
}

export interface HuntSearchResponse {
  /** Matching results before paging: clusters when the search picked an animal group, else hunts. */
  readonly total: number;
  /** Matching hunts before paging (equals `total` without clusters). */
  readonly hunt_total: number;
  readonly limit: number;
  readonly offset: number;
  /** One page of clusters (`animal_group` given), each naming its hunts; null otherwise. */
  readonly clusters: readonly HuntClusterDto[] | null;
  /**
   * When nothing matched and the search hides specialty hunts: how many it would find with every
   * specialty tag picked (0 otherwise).
   */
  readonly hidden_specialty: number;
  /** The page's hunts (every hunt of the page's clusters when clustered). */
  readonly hunts: readonly HuntDto[];
}

/**
 * GET  /api/hunts                    search (repeat a query key for several values)
 * POST /api/hunts/search             the same search with a JSON body, for long selections
 * GET  /api/hunts/locations          map points: every public land with matching hunts (GeoJSON)
 * POST /api/hunts/locations/search   the same with a JSON body
 * POST /api/hunts/names/search       matching hunts per location name (the zone map)
 * POST /api/hunts/calendar/search    hunts open in a week (from, to; ≤ 7 days) as bars by animal, weapon and days
 * POST /api/hunts/calendar/month/search   hunts counted per day (from, to; ≤ 42 days: a month grid): open,
 *                                    opening and closing that day, plus undated and next_open
 * POST /api/hunts/calendar/months/search  hunts counted per month, August to May of one hunt year (one
 *                                    `season`): open in the month and opening in it (the month rail)
 * POST /api/hunts/calendar/ranges/search  hunts counted per run of days (`ranges`, 1 to 200): how many the
 *                                    List shows for each one's dates (the Availability tab)
 * POST /api/hunts/export             every match as format=csv|xlsx, built in a worker thread; 429 while too many
 *                                    are being built. No GET: a search point must stay out of the URL
 * GET  /api/hunts/filters            distinct values present, for building search forms
 * GET  /api/hunts/:id/booklet        the booklet's own entry for one hunt (its listing or table, and the hunt's
 *                                    lines there); 404 when it has none. ETag-revalidated: excerpts change only
 *                                    with a booklet
 * POST /api/hunts/quick-filters/search  how many hunts each header quick filter would find: the body is the
 *                                    search a button opens, minus its animal (animal, animal_group, sort and
 *                                    paging are ignored); every profile entry, 0 included
 *
 * `marks` (none | interested | going | ignored, any of) keeps only the signed-in user's hunts with those
 * marks ('none' = unmarked): 401 when signed out, and the response is never cached. A `recommended` or trophy sort boosts the signed-in user's marked
 * hunts (none signed out), so its response is never cached either.
 *
 * Routes are chained so their types flow into the RPC client (see http/rpc.ts).
 */
export const huntRoutes = new Hono<AppEnv>()
  .get('/', zValidator('query', HuntSearchSchema, rejectInvalid), async (c) => {
    return searchAnswer(c, c.req.valid('query'));
  })
  .post('/search', zValidator('json', HuntSearchSchema, rejectInvalid), async (c) => {
    return searchAnswer(c, c.req.valid('json'));
  })
  .get('/locations', zValidator('query', HuntSearchSchema, rejectInvalid), async (c) => {
    return locationsAnswer(c, c.req.valid('query'));
  })
  .post('/locations/search', zValidator('json', HuntSearchSchema, rejectInvalid), async (c) => {
    return locationsAnswer(c, c.req.valid('json'));
  })
  .post('/names/search', zValidator('json', HuntSearchSchema, rejectInvalid), async (c) => {
    const { input, viewer, entry } = await prepareSearch(c, withoutIdlePoint(grouped(c, c.req.valid('json'))));
    return cachedJson(c, entry('names'), async () => {
      const names = await namesForSearch(c.var.deps.stores, input, viewer);
      return { names: names.map((n) => ({ location_name: n.locationName, hunt_count: n.huntCount })) };
    });
  })
  .post('/calendar/search', zValidator('json', CalendarSearchSchema, rejectInvalid), async (c) => {
    const { input, viewer, entry } = await prepareSearch(c, withoutIdlePoint(grouped(c, c.req.valid('json'))));
    const { profile, stores } = c.var.deps;
    return cachedJson(c, entry('week', { window: input.window }), async (): Promise<CalendarResponse> => {
      const result = await calendarForSearch(stores, input, profile.weaponOrder, viewer);
      return {
        spans: result.spans.map((s) => toSpanDto(s, profile.animalIcons)),
        undated: result.undated,
        next_open: result.nextOpen,
      };
    });
  })
  .post('/calendar/month/search', zValidator('json', CalendarMonthSearchSchema, rejectInvalid), async (c) => {
    const { input, viewer, entry } = await prepareSearch(c, withoutIdlePoint(grouped(c, c.req.valid('json'))));
    return cachedJson(c, entry('month', { window: input.window }), async (): Promise<CalendarMonthResponse> => {
      const result = await calendarDaysForSearch(c.var.deps.stores, input, viewer);
      return {
        days: result.days.map((d) => ({ date: d.date, open: d.open, opens: d.opens, closes: d.closes })),
        undated: result.undated,
        next_open: result.nextOpen,
      };
    });
  })
  .post('/calendar/months/search', zValidator('json', CalendarMonthsSearchSchema, rejectInvalid), async (c) => {
    const { input, viewer, entry } = await prepareSearch(c, withoutIdlePoint(grouped(c, c.req.valid('json'))));
    return cachedJson(c, entry('months', { months: input.months }), async (): Promise<CalendarMonthsResponse> => {
      const months = await calendarMonthsForSearch(c.var.deps.stores, input, viewer);
      return { months: months.map((m) => ({ month: m.month, open: m.open, opens: m.opens })) };
    });
  })
  .post('/calendar/ranges/search', zValidator('json', CalendarRangesSearchSchema, rejectInvalid), async (c) => {
    const { input, viewer } = await prepareSearch(c, withoutIdlePoint(grouped(c, c.req.valid('json'))));
    // Never kept: the runs are one person's free days, so nobody else would ask for them.
    return cachedJson(c, null, async (): Promise<CalendarRangesResponse> => {
      const ranges = await calendarRangesForSearch(c.var.deps.stores, input, viewer);
      return { ranges: ranges.map((r) => ({ from: r.from, to: r.to, hunts: r.hunts })) };
    });
  })
  .post('/export', zValidator('json', HuntExportSchema, rejectInvalid), (c) =>
    exportResponse(c, grouped(c, c.req.valid('json'))),
  )
  .post('/quick-filters/search', zValidator('json', HuntSearchSchema, rejectInvalid), async (c) => {
    const { filter, ...rest } = c.req.valid('json');
    const { animals: _animals, ...shared } = filter;
    const { profile, stores } = c.var.deps;
    // The search's own animals, sort and page are ignored, so they make no other answer (and only `marks` a personal one).
    const { input, viewer, entry } = await prepareSearch(c, withoutIdlePoint({ ...rest, filter: shared, sort: [] }));
    return cachedJson(c, entry('quick-filters'), async (): Promise<QuickFiltersResponse> => {
      const countWith = (count: (filter: HuntSearchInput['filter']) => Promise<number>): Promise<QuickFilterCount[]> =>
        quickFilterCounts(input.filter, profile.quickFilters, profile.animalGroups, profile.feralHogs.animal, count);
      const counts =
        (await fromLists(c, input, viewer, (lists) => countWith((filter) => lists.count(filter)))) ??
        (await countWith(await countsForSearch(stores, input, viewer)));
      return {
        quick_filters: counts.map((count) => ({
          ...quickFilterEntryDto(count.entry, profile),
          hunt_count: count.huntCount,
        })),
      };
    });
  })
  .get('/filters', zValidator('query', FilterOptionsQuerySchema, rejectInvalid), async (c) => {
    const { seasons, scope } = c.req.valid('query');
    const { profile, stores } = c.var.deps;
    const entry: CacheEntry = {
      part: seasons.length > 1 ? 'searches' : 'long',
      key: stableJson({ kind: 'filters', seasons, scope }),
      known: async () => seasons[0] === undefined || (await stores.hunts.seasons()).includes(seasons[0]),
    };
    const build = async (): Promise<FilterOptionsResponse> => {
      const stored = await stores.hunts.filterOptions(seasons, scope);
      // The year asked for, else the latest held (the Web's default).
      const season = seasons[0] ?? (stored.seasons.length > 0 ? Math.max(...stored.seasons) : undefined);
      return {
        ...filterOptionsFor(stored, scope, profile.animalGroups),
        weaponOrder: profile.weaponOrder,
        recommendAnimals: profile.recommendAnimals,
        trophyAnimals: profile.trophy.animals,
        quickFilters: profile.quickFilters.map((q) => quickFilterEntryDto(q, profile)),
        landChanges:
          scope === 'statewide' || season === undefined ? [] : await stores.landChanges.kindsInSeason(season),
      };
    };
    return cachedJson(c, entry, build, { revalidate: true });
  })
  // After the named routes, so none of them is read as an id.
  .get('/:id/booklet', zValidator('param', IdParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid('param');
    const build = async (): Promise<HuntBookletDto> => {
      const body = await huntBooklet(c.var.deps.stores, id);
      if (!body) throw new NotFoundError(`No booklet excerpt for hunt ${String(id)}`);
      return body;
    };
    return cachedJson(c, { part: 'searches', key: `hunt-booklet:${String(id)}` }, build, { revalidate: true });
  });

function quickFilterEntryDto(entry: QuickFilter, profile: BookletProfile): QuickFilterEntryDto {
  return {
    key: entry.key,
    label: entry.label,
    animal: 'animal' in entry ? entry.animal : null,
    group: 'group' in entry ? entry.group : null,
    icon: animalIcon(quickFilterIconName(entry, profile.animalGroups), profile.animalIcons),
  };
}

/**
 * The filter options with the profile's animal groups (cut to the animals present). A side of the
 * public search (`scope` given) never offers "Not Specified" as an animal or weapon; staff pages do.
 */
function filterOptionsFor(
  stored: StoredFilterOptions,
  scope: SearchScope | undefined,
  groups: readonly AnimalGroup[],
): FilterOptions {
  const publicSide = scope !== undefined;
  const keep = (values: readonly string[]): readonly string[] =>
    publicSide ? values.filter((v) => v !== NOT_SPECIFIED) : values;
  const animalNames = keep(stored.animals);
  return {
    ...stored,
    animals: animalNames,
    weaponTypes: keep(stored.weaponTypes),
    animalGroups: animalGroupOptions(animalNames, groups),
  };
}

/** A public search with the profile's animal groups applied (400 on an unknown group). */
function grouped<T extends Pick<HuntSearchInput, 'filter' | 'animalGroups'>>(c: Context<AppEnv>, input: T): T {
  const { profile } = c.var.deps;
  return withProfileGroups(input, profile.animalGroups, profile.feralHogs.animal);
}

const CONTENT_TYPES = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

/**
 * An answer that depends on a location or on who asks, worked out from the shared lists (`HuntLists`). Null when the
 * search is the same for everyone, so its finished answer is kept instead, or when the data changed meanwhile: ask the
 * database then.
 */
async function fromLists<T>(
  c: Context<AppEnv>,
  input: Pick<HuntSearchInput, 'near' | 'marks'>,
  viewer: string | null,
  work: (lists: HuntLists) => Promise<T>,
): Promise<T | null> {
  if (input.near === null && !input.marks && viewer === null) return null;
  const { responseCache: memory, deps } = c.var;
  return whileUnchanged(memory, async () =>
    work(await HuntLists.open({ stores: deps.stores, memory, trophy: deps.profile.trophy }, input, viewer)),
  );
}

/** One page of a public search (GET and POST). */
async function searchAnswer(c: Context<AppEnv>, search: HuntSearchInput): Promise<JsonResponse<HuntSearchResponse>> {
  const { input, viewer, entry } = await prepareSearch(c, grouped(c, search));
  const { stores, profile } = c.var.deps;
  const { sort, limit, offset } = input;
  return cachedJson(
    c,
    entry('search', { sort, limit, offset }),
    async () =>
      (await fromLists(c, input, viewer, (lists) => listedResponse(c, lists, input, viewer))) ??
      (await searchResponse(stores, input, viewer, profile.trophy)),
  );
}

/** A public search's map points (GET and POST); sort and paging change nothing. */
async function locationsAnswer(c: Context<AppEnv>, search: HuntSearchInput): Promise<JsonResponse<HuntLocations>> {
  const { input, viewer, entry } = await prepareSearch(c, grouped(c, { ...search, sort: [] }));
  const { stores } = c.var.deps;
  return cachedJson(
    c,
    entry('locations'),
    async () =>
      (await fromLists(c, input, viewer, (lists) => lists.locations(input.filter))) ??
      (await locationsForSearch(stores, input, viewer)),
  );
}

/** Every match (up to a cap, not one page) as a CSV or Excel file. */
async function exportResponse(c: Context<AppEnv>, search: HuntExportInput): Promise<Response> {
  const { stores, profile, huntExporter } = c.var.deps;
  // Before the search, which would be wasted when there is no room.
  const place = huntExporter?.reserve({ client: byAddress(c), signal: c.req.raw.signal });
  try {
    const { input, viewer } = await prepareSearch(c, search);
    const result = await searchHunts(stores, input, { limit: MAX_EXPORT_ROWS, offset: 0 }, viewer, profile.trophy);
    const columns: ExportColumnKey[] = [...(input.near ? (['distance'] as const) : []), 'history', 'antlers'];
    const antlers = await huntAntlers(stores, result.hunts, profile.trophy);
    const job = { format: input.format, hunts: result.hunts, columns, antlers };
    const file = await (place ? place.build(job) : buildHuntExport(job));
    c.header('Content-Type', CONTENT_TYPES[input.format]);
    c.header('Content-Disposition', `attachment; filename="hunts.${input.format}"`);
    c.header('X-Total-Count', String(result.total));
    if (result.total > MAX_EXPORT_ROWS) c.header('X-Truncated', 'true');
    return c.body(file);
  } finally {
    place?.release();
  }
}

/** `searchResponse` from the shared lists and cards. */
async function listedResponse(
  c: Context<AppEnv>,
  lists: HuntLists,
  input: HuntSearchInput,
  viewer: string | null,
): Promise<HuntSearchResponse> {
  const { stores, profile } = c.var.deps;
  const page = await lists.page(input);
  return {
    total: page.total,
    hunt_total: page.huntTotal,
    limit: input.limit,
    offset: input.offset,
    clusters: page.clusters?.map(toClusterDto) ?? null,
    hidden_specialty: page.huntTotal === 0 ? await hiddenSpecialtyCount(stores, input, 0, viewer) : 0,
    hunts: await huntCards(c.var.responseCache, page.hunts, async (ids) =>
      huntDtos(stores, await stores.hunts.getHunts(ids), profile.trophy),
    ),
  };
}

const toClusterDto = (cluster: HuntCluster): HuntClusterDto => ({
  group: cluster.group,
  label: cluster.label,
  hunt_ids: cluster.huntIds,
});

async function searchResponse(
  stores: Stores,
  input: HuntSearchInput,
  viewer: string | null,
  trophy: TrophyRule,
): Promise<HuntSearchResponse> {
  const clustered = input.filter.clusterGroups?.length ? await searchHuntClusters(stores, input, viewer, trophy) : null;
  const result = clustered ?? (await searchHunts(stores, input, input, viewer, trophy));
  const huntTotal = clustered ? clustered.huntTotal : result.total;
  const hidden = huntTotal === 0 ? await hiddenSpecialtyCount(stores, input, 0, viewer) : 0;
  return {
    total: result.total,
    hunt_total: huntTotal,
    limit: input.limit,
    offset: input.offset,
    clusters: clustered ? clustered.clusters.map(toClusterDto) : null,
    hidden_specialty: hidden,
    hunts: await huntDtos(stores, result.hunts, trophy),
  };
}

/** Hunts with everything their cards show, in the order given. */
async function huntDtos(stores: Stores, hunts: readonly StoredHunt[], trophy: TrophyRule): Promise<HuntDto[]> {
  // Nothing found: none of the reads below has anything to add.
  if (hunts.length === 0) return [];
  const landIds = [...new Set(hunts.flatMap((h) => (h.publicLandId === null ? [] : [h.publicLandId])))];
  const [ruts, notices, nearby, acorns, hogRules, excerpts, corps, landChanges, mapTargets, antlers] =
    await Promise.all([
      huntRuts(stores, hunts),
      huntNotices(stores, hunts),
      huntNearbyHarvest(stores, hunts),
      huntAcorns(stores, hunts),
      huntHogRules(stores, hunts),
      huntsWithExcerpt(
        stores,
        hunts.map((h) => h.id),
      ),
      huntCorps(stores, hunts),
      huntLandChanges(stores, hunts),
      stores.publicLands.mapTargets(landIds),
      huntAntlers(stores, hunts, trophy),
    ]);
  return hunts.map((h) =>
    toDto(
      h,
      ruts.get(h.id) ?? null,
      notices.get(h.id) ?? [],
      nearby.get(h.id) ?? null,
      acorns.get(h.id) ?? null,
      hogRules.get(h.id) ?? null,
      excerpts.has(h.id),
      corps.get(h.id) ?? null,
      landChanges.get(h.id) ?? null,
      h.publicLandId === null ? null : toLandMapDto(mapTargets.get(h.publicLandId)),
      antlers.get(h.id) ?? null,
    ),
  );
}

function toSpanDto(s: CalendarSpan, icons: Readonly<Record<string, AnimalIconKey>>): CalendarSpanDto {
  return {
    animal: s.animal,
    group: s.group,
    animals: s.animals,
    weapon_type: s.weaponType,
    icon: animalIcon(s.animal, icons),
    from: s.from,
    to: s.to,
    opens: s.opens,
    closes: s.closes,
    first_open: s.firstOpen,
    last_close: s.lastClose,
    first_close: s.firstClose,
    areas: s.areas,
    hunts: s.hunts,
    names: s.names,
  };
}

export function toDto(
  h: StoredHunt,
  rut: LandRut | null = null,
  notices: readonly PlaceNotice[] = [],
  nearbyHarvest: NearbyHarvest | null = null,
  acorns: HuntAcornsDto | null = null,
  hogRule: HogRuleDto | null = null,
  hasExcerpt = false,
  corps: HuntCorpsDto | null = null,
  landChange: LandChangeDto | null = null,
  landMap: HuntLandMapDto | null = null,
  antlers: HuntAntlers | null = null,
): HuntDto {
  return {
    id: h.id,
    season_start_year: h.seasonStartYear,
    import_id: h.importId,
    public_land_id: h.publicLandId,
    location_type: h.location_type,
    location_name: h.location_name,
    counties: h.counties,
    animal: h.animal,
    weapon_type: h.weapon_type,
    start_date: h.start_date,
    end_date: h.end_date,
    specifications: h.specificationTags,
    specifications_text: h.specifications.join('; '),
    bag_limit_notes: h.bag_limit_notes,
    source_page: h.source_page,
    source_text: h.source_text,
    distance_miles: h.distanceMiles,
    last_season: h.harvest?.lastSeason ?? null,
    last_hunters: h.harvest?.lastHunters ?? null,
    last_harvest: h.harvest?.lastHarvest ?? null,
    last_success: h.harvest?.lastSuccess ?? null,
    avg_success: h.harvest?.avgSuccess ?? null,
    avg_seasons: h.harvest?.avgSeasons ?? null,
    avg_first_season: h.harvest?.avgFirstSeason ?? null,
    rut,
    notices,
    nearby_harvest: nearbyHarvest,
    acorns,
    hog_rule: hogRule,
    has_excerpt: hasExcerpt,
    corps,
    land_change: landChange,
    land_map: landMap,
    antlers: antlers && {
      score_eighths: antlers.score_eighths,
      kind: antlers.kind,
      non_typical: antlers.non_typical,
      method: antlers.method,
      county: antlers.county,
    },
    buck_history: toBuckHistoryDto(h.harvest),
  };
}
