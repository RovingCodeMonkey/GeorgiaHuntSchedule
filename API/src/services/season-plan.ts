/**
 * Service layer for the season planner (`domain/season-plan.ts`) and plan review resolution.
 * Calls `Stores` only (never SQL directly), so both HTTP routes and `/mcp` tools share the exact logic.
 */
import { quotaDeadlineFor, type BookletProfile } from '../config/profile.js';
import { NotFoundError, ValidationError } from '../domain/errors.js';
import { daysWithin, huntDays, type DayRange } from '../domain/mark-days.js';
import type { LandRut } from '../domain/rut.js';
import {
  planSeason,
  type ParsedSeasonPlanInput,
  type PlanBookedHuntDto,
  type PlanDaysSource,
  type PlanQuotaDeadlineDto,
  type PlanRutSourceDto,
  type SeasonPlanResult,
} from '../domain/season-plan.js';
import type { HuntFilter, StoredHunt, Stores } from '../domain/stores.js';
import { georgiaToday } from '../lib/georgia-today.js';
import { huntRuts } from './rut.js';

export const MAX_PLAN_SEARCH_ROWS = 5_000;
export const PLAN_CHANGED_MESSAGE = 'This hunt has changed since the plan was made';

export interface BuildSeasonPlanOptions {
  readonly booked?: readonly PlanBookedHuntDto[] | undefined;
  readonly daysSource?: PlanDaysSource | undefined;
}

export interface PlanResolveItemInput {
  readonly hunt_id: number;
  readonly start_date: string | null;
  readonly days: readonly DayRange[] | null;
  readonly mark: 'going' | 'interested';
}

export interface ResolvedPlanItem {
  readonly hunt_id: number;
  readonly mark: 'going' | 'interested';
  readonly days: readonly DayRange[] | null;
  readonly changed: boolean;
  readonly message: string | null;
  readonly hunt: StoredHunt | null;
  readonly alternatives: readonly StoredHunt[];
}

export interface ResolvedPlan {
  readonly items: readonly ResolvedPlanItem[];
  readonly quota_deadlines: readonly PlanQuotaDeadlineDto[];
  readonly rut_source: PlanRutSourceDto | null;
}

function toQuotaDeadlineDto(
  profile: Pick<BookletProfile, 'quotaDeadlines'>,
  animal: string,
  season: number,
  today: string,
): PlanQuotaDeadlineDto | null {
  const d = quotaDeadlineFor(profile, animal, season, today);
  if (!d) return null;
  return {
    animal: d.animal,
    open: d.open,
    close: d.close,
    source_url: d.sourceUrl,
    closed: d.closed,
    closed_message: d.closedMessage,
  };
}

async function activeRutSource(stores: Stores): Promise<PlanRutSourceDto | null> {
  const seed = await stores.rut.active();
  if (!seed) return null;
  return { key: seed.source.key, name: seed.source.name, url: seed.source.url };
}

/**
 * Loads matching public-land hunts, rut data, quota deadlines, and runs the pure planner.
 * Coordinates (`input.near`) stay in memory for the single distance query and are never stored or logged.
 */
export async function buildSeasonPlan(
  stores: Stores,
  profile: Pick<BookletProfile, 'webName' | 'quotaDeadlines'>,
  input: ParsedSeasonPlanInput,
  options: BuildSeasonPlanOptions = {},
): Promise<SeasonPlanResult> {
  const season = input.season ?? (await stores.hunts.latestSeason());
  if (season === null) throw new NotFoundError('No hunt seasons are loaded');

  const animals = input.animals && input.animals.length > 0 ? input.animals : ['Deer'];
  const today = input.today ?? georgiaToday();

  let landDistances: Map<number, number> | undefined;
  let restrictToLands = false;
  if (input.near) {
    const radiusMiles = input.near.max_miles ?? 250;
    const nearby = await stores.publicLands.findNear({
      lat: input.near.lat,
      lon: input.near.lon,
      radiusMiles,
    });
    landDistances = new Map(nearby.map((l) => [l.id, l.distanceMiles]));
    restrictToLands = input.near.max_miles !== undefined;
  }

  const filter: HuntFilter = {
    scope: 'public',
    seasonStartYears: [season],
    animals,
    ...(input.weapons && input.weapons.length > 0 ? { weaponTypes: input.weapons } : {}),
    hideHogRule: true,
    ...(landDistances ? { landDistances } : {}),
    ...(restrictToLands ? { restrictToLands: true } : {}),
  };

  const [search, rutSource] = await Promise.all([
    stores.hunts.searchHunts(filter, { limit: MAX_PLAN_SEARCH_ROWS, offset: 0 }),
    activeRutSource(stores),
  ]);
  const ruts = await huntRuts(stores, search.hunts);
  const entries = search.hunts.map((hunt) => ({ hunt, rut: ruts.get(hunt.id) ?? null }));

  const quotaDeadlines = animals
    .map((animal) => toQuotaDeadlineDto(profile, animal, season, today))
    .filter((d): d is PlanQuotaDeadlineDto => d !== null);

  return planSeason({
    season,
    state: profile.webName,
    animals,
    weapons: input.weapons,
    days: input.days,
    daysSource: options.daysSource ?? input.days_source,
    maxTripDays: input.max_trip_days,
    priorities: input.priorities,
    maxMiles: input.near?.max_miles,
    maxTrips: input.max_trips,
    includeSpecialty: input.include_specialty,
    entries,
    booked: options.booked,
    quotaDeadlines,
    rutSource,
  });
}

/**
 * Resolves a list of plan link items against the current database, rejecting silent drift by
 * checking `start_date` and `days` containment, and computing up to 3 swap alternatives per valid hunt.
 */
export async function resolvePlanHunts(
  stores: Stores,
  profile: Pick<BookletProfile, 'webName' | 'quotaDeadlines'>,
  items: readonly PlanResolveItemInput[],
  today: string = georgiaToday(),
): Promise<ResolvedPlan> {
  if (items.length === 0) throw new ValidationError('Provide at least one hunt to resolve');

  const ids = [...new Set(items.map((i) => i.hunt_id))];
  const [loaded, rutSource] = await Promise.all([stores.hunts.getHunts(ids), activeRutSource(stores)]);
  const byId = new Map(loaded.map((h) => [h.id, h]));

  // Cache candidate pools by `${season}:${animal}` so resolving 10 deer hunts reads once.
  const poolCache = new Map<string, { hunts: StoredHunt[]; ruts: Map<number, LandRut | null> }>();
  const loadPool = async (
    season: number,
    animal: string,
  ): Promise<{ hunts: StoredHunt[]; ruts: Map<number, LandRut | null> }> => {
    const key = `${String(season)}:${animal.toLowerCase()}`;
    const existing = poolCache.get(key);
    if (existing) return existing;
    const res = await stores.hunts.searchHunts(
      { scope: 'public', seasonStartYears: [season], animals: [animal], hideHogRule: true },
      { limit: MAX_PLAN_SEARCH_ROWS, offset: 0 },
    );
    const ruts = await huntRuts(stores, res.hunts);
    const pool = { hunts: res.hunts, ruts };
    poolCache.set(key, pool);
    return pool;
  };

  const resolved: ResolvedPlanItem[] = [];
  const deadlineKeys = new Set<string>();
  const quotaDeadlines: PlanQuotaDeadlineDto[] = [];

  for (const item of items) {
    const hunt = byId.get(item.hunt_id);
    const range = hunt ? huntDays(hunt.start_date, hunt.end_date) : null;
    const dateMismatch = hunt !== undefined && item.start_date !== null && hunt.start_date !== item.start_date;
    const daysOut = item.days !== null && !daysWithin(item.days, range);

    if (!hunt || dateMismatch || daysOut) {
      resolved.push({
        hunt_id: item.hunt_id,
        mark: item.mark,
        days: item.days,
        changed: true,
        message: PLAN_CHANGED_MESSAGE,
        hunt: null,
        alternatives: [],
      });
      continue;
    }

    const dk = `${String(hunt.seasonStartYear)}:${hunt.animal.toLowerCase()}`;
    if (!deadlineKeys.has(dk)) {
      deadlineKeys.add(dk);
      const d = toQuotaDeadlineDto(profile, hunt.animal, hunt.seasonStartYear, today);
      if (d) quotaDeadlines.push(d);
    }

    // Alternatives: non-quota public hunts of the same season/animal open on the item's days.
    let alternatives: StoredHunt[] = [];
    const targetRanges = item.days ?? range;
    if (targetRanges && targetRanges.length > 0 && !hunt.specificationTags.includes('Quota')) {
      const pool = await loadPool(hunt.seasonStartYear, hunt.animal);
      const altPlan = planSeason({
        season: hunt.seasonStartYear,
        state: profile.webName,
        animals: [hunt.animal],
        days: { ranges: [...targetRanges] },
        daysSource: 'named',
        maxTripDays: 30,
        entries: pool.hunts.map((h) => ({ hunt: h, rut: pool.ruts.get(h.id) ?? null })),
      });
      const altIds = new Set<number>();
      for (const trip of altPlan.trips) {
        for (const cand of [trip, ...trip.alternatives]) {
          if (cand.hunt_id === hunt.id || altIds.has(cand.hunt_id)) continue;
          altIds.add(cand.hunt_id);
          if (altIds.size >= 3) break;
        }
        if (altIds.size >= 3) break;
      }
      const poolById = new Map(pool.hunts.map((h) => [h.id, h]));
      alternatives = [...altIds].flatMap((id) => {
        const h = poolById.get(id);
        return h ? [h] : [];
      });
    }

    resolved.push({
      hunt_id: item.hunt_id,
      mark: item.mark,
      days: item.days,
      changed: false,
      message: null,
      hunt,
      alternatives,
    });
  }

  return { items: resolved, quota_deadlines: quotaDeadlines, rut_source: rutSource };
}
