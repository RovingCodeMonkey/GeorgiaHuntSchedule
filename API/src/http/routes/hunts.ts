import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import {
  CalendarSearchSchema,
  FilterOptionsQuerySchema,
  HuntExportSchema,
  HuntSearchSchema,
  MAX_EXPORT_ROWS,
  type HuntExportInput,
  type HuntSearchInput,
} from '../../domain/hunt-search.js';
import type { LocationType } from '../../domain/hunt.js';
import { animalIcon, type AnimalIconKey, type CalendarSpan } from '../../domain/calendar.js';
import type { FilterOptions, StoredHunt, Stores } from '../../domain/stores.js';
import type { NearbyHarvest } from '../../domain/county-harvest.js';
import type { PlaceNotice } from '../../domain/notices.js';
import type { LandRut } from '../../domain/rut.js';
import { toCsv, toXlsx, type ExtraColumn } from '../../services/export.js';
import { huntNearbyHarvest } from '../../services/area-harvest.js';
import { huntAcorns } from '../../services/mast.js';
import type { HuntAcornsDto } from '../../domain/mast.js';
import { huntNotices } from '../../services/notices.js';
import { huntRuts } from '../../services/rut.js';
import { calendarForSearch, locationsForSearch, namesForSearch, searchHunts } from '../../services/hunt-search.js';
import { optionalSessionUser } from '../middleware/auth.js';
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
}

/**
 * Matching hunts of one animal and weapon covering the same days of the week shown: one bar of the
 * season calendar. Kept apart by whether they open on `from` and close on `to`.
 */
export interface CalendarSpanDto {
  readonly animal: string;
  readonly weapon_type: string;
  /** The animal's icon (the profile's `animalIcons`, default `paw`). */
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
  /** The location names, sorted, when there are 5 or fewer; otherwise null. */
  readonly names: readonly string[] | null;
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

/** GET /api/hunts/filters: the options present, plus the booklet's main weapons in the calendar's order. */
export interface FilterOptionsResponse extends FilterOptions {
  /** The weapons the calendar colours, in order (Archery, Primitive Weapons, Firearms); others share a colour. */
  readonly weaponOrder: readonly string[];
}

export interface HuntSearchResponse {
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
  readonly hunts: readonly HuntDto[];
}

/**
 * GET  /api/hunts                    search (repeat a query key for several values)
 * POST /api/hunts/search             the same search with a JSON body, for long selections
 * GET  /api/hunts/locations          map points: every public land with matching hunts (GeoJSON)
 * POST /api/hunts/locations/search   the same with a JSON body
 * POST /api/hunts/names/search       matching hunts per location name (the zone map)
 * POST /api/hunts/calendar/search    hunts open in a week (from, to; ≤ 7 days) as bars by animal, weapon and days
 * GET  /api/hunts/export             every match as format=csv|xlsx
 * POST /api/hunts/export             the same with a JSON body (the Web's: a search point stays out of the URL)
 * GET  /api/hunts/filters            distinct values present, for building search forms
 *
 * `marked` (interested | going | both) keeps only the signed-in user's marked hunts: 401 when signed
 * out, and the response is never cached.
 *
 * Routes are chained so their types flow into the RPC client (see http/rpc.ts).
 */
export const huntRoutes = new Hono<AppEnv>()
  .get('/', zValidator('query', HuntSearchSchema, rejectInvalid), async (c) => {
    const input = c.req.valid('query');
    return c.json(await searchResponse(c.var.deps.stores, input, await viewerFor(c, input)));
  })
  .post('/search', zValidator('json', HuntSearchSchema, rejectInvalid), async (c) => {
    const input = c.req.valid('json');
    return c.json(await searchResponse(c.var.deps.stores, input, await viewerFor(c, input)));
  })
  .get('/locations', zValidator('query', HuntSearchSchema, rejectInvalid), async (c) => {
    const input = c.req.valid('query');
    return c.json(await locationsForSearch(c.var.deps.stores, input, await viewerFor(c, input)));
  })
  .post('/locations/search', zValidator('json', HuntSearchSchema, rejectInvalid), async (c) => {
    const input = c.req.valid('json');
    return c.json(await locationsForSearch(c.var.deps.stores, input, await viewerFor(c, input)));
  })
  .post('/names/search', zValidator('json', HuntSearchSchema, rejectInvalid), async (c) => {
    const input = c.req.valid('json');
    const names = await namesForSearch(c.var.deps.stores, input, await viewerFor(c, input));
    return c.json({ names: names.map((n) => ({ location_name: n.locationName, hunt_count: n.huntCount })) });
  })
  .post('/calendar/search', zValidator('json', CalendarSearchSchema, rejectInvalid), async (c) => {
    const input = c.req.valid('json');
    const { profile, stores } = c.var.deps;
    const result = await calendarForSearch(stores, input, profile.weaponOrder, await viewerFor(c, input));
    const body: CalendarResponse = {
      spans: result.spans.map((s) => toSpanDto(s, profile.animalIcons)),
      undated: result.undated,
      next_open: result.nextOpen,
    };
    return c.json(body);
  })
  .get('/export', zValidator('query', HuntExportSchema, rejectInvalid), (c) => exportResponse(c, c.req.valid('query')))
  .post('/export', zValidator('json', HuntExportSchema, rejectInvalid), (c) => exportResponse(c, c.req.valid('json')))
  .get('/filters', zValidator('query', FilterOptionsQuerySchema, rejectInvalid), async (c) => {
    const { seasons, scope } = c.req.valid('query');
    const { profile, stores } = c.var.deps;
    const body: FilterOptionsResponse = {
      ...(await stores.hunts.filterOptions(seasons, scope)),
      weaponOrder: profile.weaponOrder,
    };
    return c.json(body);
  });

const CONTENT_TYPES = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

const DISTANCE_COLUMN: ExtraColumn<StoredHunt> = {
  header: 'Distance (mi)',
  value: (h) => h.distanceMiles,
  width: 12,
};

/** A rate (0–1) as a percentage with one decimal. */
const percent = (rate: number | null | undefined): number | null =>
  rate === null || rate === undefined ? null : Math.round(rate * 1000) / 10;

const HISTORY_COLUMNS: readonly ExtraColumn<StoredHunt>[] = [
  { header: 'Last season', value: (h) => h.harvest?.lastSeason ?? null, width: 11 },
  { header: 'Last hunters', value: (h) => h.harvest?.lastHunters ?? null, width: 11 },
  { header: 'Last harvest', value: (h) => h.harvest?.lastHarvest ?? null, width: 11 },
  { header: 'Last success %', value: (h) => percent(h.harvest?.lastSuccess), width: 13 },
  { header: 'Avg success %', value: (h) => percent(h.harvest?.avgSuccess), width: 13 },
  { header: 'Avg seasons', value: (h) => h.harvest?.avgSeasons ?? null, width: 11 },
];

/**
 * The signed-in user's id when the search asks for their marked hunts (`marked`), else null. Such a
 * response is personal, so it is never cached.
 */
async function viewerFor(c: Context<AppEnv>, input: Pick<HuntSearchInput, 'marked'>): Promise<string | null> {
  if (!input.marked) return null;
  c.header('Cache-Control', 'private, no-store');
  return optionalSessionUser(c);
}

/** Every match (up to a cap, not one page) as a CSV or Excel file. */
async function exportResponse(c: Context<AppEnv>, input: HuntExportInput): Promise<Response> {
  const viewer = await viewerFor(c, input);
  const result = await searchHunts(c.var.deps.stores, input, { limit: MAX_EXPORT_ROWS, offset: 0 }, viewer);
  const extras = [...(input.near ? [DISTANCE_COLUMN] : []), ...HISTORY_COLUMNS];
  const body =
    input.format === 'csv'
      ? await toCsv(result.hunts, extras)
      : await toXlsx(result.hunts, 'Hunting Seasons', [], extras);
  c.header('Content-Type', CONTENT_TYPES[input.format]);
  c.header('Content-Disposition', `attachment; filename="hunts.${input.format}"`);
  c.header('X-Total-Count', String(result.total));
  if (result.total > MAX_EXPORT_ROWS) c.header('X-Truncated', 'true');
  return c.body(new Uint8Array(body));
}

async function searchResponse(
  stores: Stores,
  input: HuntSearchInput,
  viewer: string | null,
): Promise<HuntSearchResponse> {
  const result = await searchHunts(stores, input, input, viewer);
  const [ruts, notices, nearby, acorns] = await Promise.all([
    huntRuts(stores, result.hunts),
    huntNotices(stores, result.hunts),
    huntNearbyHarvest(stores, result.hunts),
    huntAcorns(stores, result.hunts),
  ]);
  return {
    total: result.total,
    limit: input.limit,
    offset: input.offset,
    hunts: result.hunts.map((h) =>
      toDto(h, ruts.get(h.id) ?? null, notices.get(h.id) ?? [], nearby.get(h.id) ?? null, acorns.get(h.id) ?? null),
    ),
  };
}

function toSpanDto(s: CalendarSpan, icons: Readonly<Record<string, AnimalIconKey>>): CalendarSpanDto {
  return {
    animal: s.animal,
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
  };
}
