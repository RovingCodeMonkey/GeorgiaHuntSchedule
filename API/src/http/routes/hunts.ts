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
import {
  quickFilterEntryDto,
  toClusterDto,
  toDto,
  toLandMapDto,
  toSeasonOverviewDto,
  toSpanDto,
  type CalendarMonthResponse,
  type CalendarMonthsResponse,
  type CalendarRangesResponse,
  type CalendarResponse,
  type AreaSearchResponse,
  type FilterOptionsResponse,
  type HuntDto,
  type HuntSearchResponse,
  type QuickFiltersResponse,
  type SeasonOverviewResponse,
} from '../dto/hunts.js';
import { animalGroupOptions, type AnimalGroup } from '../../domain/animal-groups.js';
import type { FilterOptions, StoredFilterOptions, StoredHunt, Stores } from '../../domain/stores.js';
import { NOT_SPECIFIED, type SearchScope } from '../../domain/vocabulary.js';
import type { ExportColumnKey } from '../../domain/hunt-export.js';
import { exportFacts } from '../../services/export-facts.js';
import { buildHuntExport } from '../../services/hunt-export.js';
import { huntNearbyHarvest } from '../../services/area-harvest.js';
import { huntAcorns } from '../../services/mast.js';
import { huntCorps } from '../../services/corps.js';
import { huntHogRules } from '../../services/feral-hogs.js';
import { huntBooklet, huntsWithExcerpt } from '../../services/booklet.js';
import { huntLandChanges } from '../../services/land-changes.js';
import { IdParamSchema } from '../../domain/api.js';
import type { HuntBookletDto } from '../../domain/booklet.js';
import { NotFoundError } from '../../domain/errors.js';
import { huntNotices } from '../../services/notices.js';
import { siteOriginOf } from '../mcp/links.js';
import type { TrophyRule } from '../../domain/antlers.js';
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
  searchHuntAreas,
  searchHuntClusters,
  searchHunts,
  withProfileGroups,
  type HuntLocations,
  type QuickFilterCount,
} from '../../services/hunt-search.js';
import { HuntLists, whileUnchanged } from '../../services/hunt-lists.js';
import { latestSeasonOverview } from '../../services/season-overview.js';
import type { JsonResponse } from '../encoded-json.js';
import { byAddress } from '../middleware/rate-limit.js';
import { areaCards } from '../area-cards.js';
import { huntCards } from '../hunt-cards.js';
import { prepareSearch, withoutIdlePoint } from '../public-search.js';
import { stableJson } from '../../lib/stable-json.js';
import { cachedJson, type CacheEntry } from '../response-cache.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

export type {
  AreaCardDto,
  AreaLineDto,
  AreaSearchResponse,
  BuckHistoryDto,
  CalendarDayDto,
  CalendarMonthDto,
  CalendarMonthResponse,
  CalendarMonthsResponse,
  CalendarRangeDto,
  CalendarRangesResponse,
  CalendarResponse,
  CalendarSpanDto,
  FilterOptionsResponse,
  HuntAntlersDto,
  HuntClusterDto,
  HuntDto,
  HuntLandMapDto,
  HuntSearchResponse,
  QuickFilterDto,
  QuickFilterEntryDto,
  QuickFiltersResponse,
  SeasonOverviewDto,
  SeasonOverviewResponse,
  SeasonOverviewRowDto,
} from '../dto/hunts.js';
export { toDto, toLandMapDto } from '../dto/hunts.js';

/**
 * GET  /api/hunts                    search (repeat a query key for several values)
 * POST /api/hunts/search             the same search with a JSON body, for long selections
 * POST /api/hunts/areas/search       the same search summed up per area (public land), without its hunts: ask for one
 *                                    area's with `public_land`. Paging counts areas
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
 * GET  /api/hunts/season-overview    the latest hunt year at a glance: its first and last day on public land, and for
 *                                    each header button its dates, areas and first opening. The same on every day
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
  .post('/areas/search', zValidator('json', HuntSearchSchema, rejectInvalid), async (c) => {
    return areasAnswer(c, c.req.valid('json'));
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
        statsUrl: c.var.deps.config.statsUrl,
        assistantUrl: assistantUrlOf(c.var.deps.config),
        contactEmail: c.var.deps.config.contactEmail,
        latestDates: await stores.hunts.latestSeasonDates(),
        regulations: profile.regulations,
      };
    };
    return cachedJson(c, entry, build, { revalidate: true });
  })
  .get('/season-overview', async (c) => {
    const { profile, stores } = c.var.deps;
    const build = async (): Promise<SeasonOverviewResponse> => {
      const overview = await latestSeasonOverview(stores, profile);
      return { overview: overview && toSeasonOverviewDto(overview, profile) };
    };
    return cachedJson(c, { part: 'long', key: 'season-overview' }, build, { revalidate: true });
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

function assistantUrlOf(config: AppEnv['Variables']['deps']['config']): string | null {
  const origin = config.assistants ? siteOriginOf(config) : null;
  return origin === null ? null : `${origin}/mcp`;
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

/** One page of a public search's areas. */
async function areasAnswer(c: Context<AppEnv>, search: HuntSearchInput): Promise<JsonResponse<AreaSearchResponse>> {
  const { input, viewer, entry } = await prepareSearch(c, grouped(c, search));
  const { stores, profile } = c.var.deps;
  const { sort, limit, offset } = input;
  return cachedJson(c, entry('areas', { sort, limit, offset }), async (): Promise<AreaSearchResponse> => {
    const found =
      (await fromLists(c, input, viewer, (lists) => lists.areas(input))) ??
      (await searchHuntAreas(stores, input, viewer, profile.trophy));
    return {
      total: found.total,
      hunt_total: found.huntTotal,
      limit,
      offset,
      hidden_specialty: found.huntTotal === 0 ? await hiddenSpecialtyCount(stores, input, 0, viewer) : 0,
      areas: await areaCards(stores, profile, found.areas),
    };
  });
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
  const { config, stores, profile, huntExporter } = c.var.deps;
  // Before the search, which would be wasted when there is no room.
  const place = huntExporter?.reserve({ client: byAddress(c), signal: c.req.raw.signal });
  try {
    const { input, viewer } = await prepareSearch(c, search);
    const result = await searchHunts(stores, input, { limit: MAX_EXPORT_ROWS, offset: 0 }, viewer, profile.trophy);
    // New columns go last: spreadsheets people already have keep their layout.
    const columns: ExportColumnKey[] = [
      ...(input.near ? (['distance'] as const) : []),
      ...(['history', 'antlers', 'rut', 'notices', 'area-page'] as const),
    ];
    const facts = await exportFacts(stores, result.hunts, profile, config.siteUrl);
    const job = { format: input.format, hunts: result.hunts, columns, ...facts };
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
export async function huntDtos(stores: Stores, hunts: readonly StoredHunt[], trophy: TrophyRule): Promise<HuntDto[]> {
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
