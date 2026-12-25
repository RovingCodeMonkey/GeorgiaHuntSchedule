/** Season plans: reads the hunts and works out the days for the planner (`domain/season-plan.ts`). */
import { huntYearLabel } from '../domain/addresses.js';
import { ValidationError } from '../domain/errors.js';
import { fromToday } from '../domain/free-days.js';
import { huntDays, intersectDays, normalizeDays, subtractDays, type DayRange } from '../domain/mark-days.js';
import { quotaApplication, type QuotaApplication, type QuotaDeadlines } from '../domain/quota-deadlines.js';
import type { RutSource } from '../domain/rut.js';
import type { PlanDaySet, PlanItem, SeasonPlanInput } from '../domain/season-plan-request.js';
import {
  countDays,
  huntWeekdays,
  MAX_QUOTA_HUNTS,
  onWeekdays,
  openOnDays,
  peakRut,
  planSeason,
  quotaHunts,
  type PlacedPlanHunt,
  type PlanHunt,
  type PlannedDays,
  type SeasonPlan,
} from '../domain/season-plan.js';
import type { StoredHunt, Stores } from '../domain/stores.js';
import { NOT_SPECIFIED, SPECIALTY_TAGS } from '../domain/vocabulary.js';
import type { SharedMemory } from './hunt-lists.js';
import { huntRuts } from './rut.js';

export interface SeasonPlanDeps {
  readonly stores: Stores;
  readonly memory: SharedMemory;
  readonly quotaDeadlines: QuotaDeadlines;
  /** Today in Georgia (ISO): days before it aren't planned. */
  readonly today: string;
}

/** What only a signed-in hunter's own calendar can add. The public route never has any of it. */
export interface PersonalDays {
  /** The days marked free on the Availability tab. */
  readonly free: readonly DayRange[];
  /** Hunts they are Going to; `days` null: every day of the hunt. */
  readonly booked: readonly { readonly huntId: number; readonly days: readonly DayRange[] | null }[];
}

export interface BookedHunt {
  readonly huntId: number;
  readonly locationName: string;
  /** Of the days asked for, the ones it holds. */
  readonly days: readonly DayRange[];
}

/** Which days a plan is for, and why others are missing. */
export interface PlanDays {
  /** `named` in the request, else the hunter's `free` days, else `weekends`. */
  readonly basis: 'named' | 'free' | 'weekends';
  readonly used: readonly DayRange[];
  /** Asked for, but before today. */
  readonly past: readonly DayRange[];
  readonly avoided: readonly DayRange[];
  readonly booked: readonly BookedHunt[];
}

export interface QuotaList {
  /** The deadlines' page. */
  readonly url: string;
  /** One per kind of hunt with a quota on these days, the closed ones included. */
  readonly applications: readonly QuotaApplication[];
  /** Hunts that can still be applied for, before the list was cut to `MAX_QUOTA_HUNTS`. */
  readonly total: number;
  readonly hunts: readonly (PlannedDays & { readonly application: QuotaApplication })[];
}

export interface SeasonPlanResult extends SeasonPlan {
  readonly season: number;
  readonly animals: readonly string[];
  readonly weapons: readonly string[];
  readonly days: PlanDays;
  readonly quota: QuotaList;
  readonly rutSource: RutSource | null;
}

/** The hunt year a season's hunts fall in: July to June. */
const huntYear = (season: number): DayRange => ({ from: `${String(season)}-07-01`, to: `${String(season + 1)}-06-30` });

/**
 * A plan for the request's days. Without named days it uses the hunter's free ones, else Saturdays and Sundays;
 * booked days are left out in every case. Read inside `whileUnchanged`.
 */
export async function buildSeasonPlan(
  deps: SeasonPlanDeps,
  input: SeasonPlanInput,
  personal: PersonalDays = { free: [], booked: [] },
): Promise<SeasonPlanResult> {
  const { stores, memory } = deps;
  const seasons = await memory.keep('hunt-years', () => stores.hunts.seasons());
  const season = input.season ?? (seasons.length > 0 ? Math.max(...seasons) : null);
  if (season === null || !seasons.includes(season)) {
    throw new ValidationError(
      `season: no hunts for this year; we have ${[...seasons].sort((a, b) => a - b).join(', ') || 'none'}`,
    );
  }
  const options = await memory.keep(`plan-options:${String(season)}`, () =>
    stores.hunts.filterOptions([season], 'public'),
  );
  const animals = known(input.animals, options.animals, 'animals');
  const weapons = known(input.weapons, options.weaponTypes, 'weapons');
  const hunts = (await placedHunts(deps, season, animals, input)).filter(
    (h) => weapons.length === 0 || weapons.includes(h.weaponType),
  );
  const isQuota = (h: PlanHunt): boolean => h.tags.includes('Quota');
  const isSpecialty = (h: PlanHunt): boolean => SPECIALTY_TAGS.some((tag) => tag !== 'Quota' && h.tags.includes(tag));
  const allowed = input.includeSpecialty ? hunts : hunts.filter((h) => !isSpecialty(h));
  const days = await planDays(stores, season, input, personal, deps.today, seasonOf(allowed));

  const request = {
    runs: days.used,
    maxTripDays: input.maxTripDays,
    priorities: input.priorities,
    maxTrips: input.maxTrips,
    bookedHunts: new Set(personal.booked.map((b) => b.huntId)),
  };
  return {
    season,
    animals,
    weapons,
    days,
    ...planSeason(
      allowed.filter((h) => !isQuota(h)),
      request,
    ),
    quota: quotaList(quotaHunts(allowed.filter(isQuota), request), season, deps),
    rutSource: hunts.some((h) => h.rut !== null) ? ((await stores.rut.active())?.source ?? null) : null,
  };
}

/** The names as the booklet spells them; an unknown one is refused, or a typo would give an empty plan. */
function known(names: readonly string[], options: readonly string[], field: string): string[] {
  const choices = options.filter((o) => o !== NOT_SPECIFIED);
  const byLower = new Map(choices.map((o) => [o.toLowerCase(), o]));
  return [
    ...new Set(
      names.map((name) => {
        const match = byLower.get(name.toLowerCase());
        if (match === undefined) {
          throw new ValidationError(`${field}: unknown "${name}"; expected one of: ${choices.join(', ')}`);
        }
        return match;
      }),
    ),
  ];
}

async function planDays(
  stores: Stores,
  season: number,
  input: SeasonPlanInput,
  personal: PersonalDays,
  today: string,
  open: DayRange | null,
): Promise<PlanDays> {
  const year = huntYear(season);
  // Weekdays without dates mean while something is open, or a deer plan would list every weekend of the spring.
  const undated = (open && intersectDays([open], [year])[0]) ?? year;
  const outside = (input.days ?? []).find((d) => d.dates && (d.dates.from < year.from || d.dates.to > year.to));
  if (outside?.dates) {
    throw new ValidationError(
      `days: ${outside.dates.from} to ${outside.dates.to} is not inside the ${huntYearLabel(season)} hunt year (${year.from} to ${year.to})`,
    );
  }
  const free = intersectDays(fromToday(personal.free, today), [year]);
  const basis = input.days !== null ? 'named' : free.length > 0 ? 'free' : 'weekends';
  const weekends: PlanDaySet = { dates: null, weekdays: ['Sat', 'Sun'] };
  const asked =
    basis === 'free'
      ? free
      : normalizeDays(
          (input.days ?? [weekends]).flatMap(({ dates, weekdays }) =>
            weekdays === null ? [dates ?? undated] : onWeekdays([dates ?? undated], weekdays),
          ),
        );

  const upcoming = intersectDays(asked, [{ from: today, to: '9999-12-31' }]);
  // Kept inside the year: "until 9999-12-31" has no next day to go on from.
  const avoid = intersectDays(input.avoid, [year]);
  const wanted = subtractDays(upcoming, avoid);
  const booked = await bookedHunts(stores, personal, wanted);
  return {
    basis,
    used: subtractDays(
      wanted,
      booked.flatMap((b) => b.days),
    ),
    past: subtractDays(asked, upcoming),
    avoided: intersectDays(upcoming, avoid),
    booked,
  };
}

/** From the first day to the last that any of these hunts is open. */
function seasonOf(hunts: readonly PlanHunt[]): DayRange | null {
  const [first, ...others] = hunts;
  if (!first) return null;
  return others.reduce(
    (span, h) => ({
      from: h.startDate < span.from ? h.startDate : span.from,
      to: h.endDate > span.to ? h.endDate : span.to,
    }),
    { from: first.startDate, to: first.endDate },
  );
}

/** The booked hunts that hold some of the wanted days. */
async function bookedHunts(
  stores: Stores,
  { booked }: PersonalDays,
  wanted: readonly DayRange[],
): Promise<BookedHunt[]> {
  if (booked.length === 0) return [];
  const hunts = new Map((await stores.hunts.getHunts(booked.map((b) => b.huntId))).map((h) => [h.id, h]));
  return booked.flatMap(({ huntId, days }) => {
    const hunt = hunts.get(huntId);
    if (!hunt) return [];
    const held = intersectDays(days ?? huntDays(hunt.start_date, hunt.end_date) ?? [], wanted);
    return held.length > 0 ? [{ huntId, locationName: hunt.location_name, days: held }] : [];
  });
}

/** The season's dated public hunts for these animals, with miles, within the radius when there is one. */
async function placedHunts(
  { stores, memory }: SeasonPlanDeps,
  season: number,
  animals: readonly string[],
  { near, maxMiles }: SeasonPlanInput,
): Promise<PlacedPlanHunt[]> {
  // One list an animal (names the year holds, so never many), the same for everyone: nothing about the request.
  const lists = await Promise.all(
    animals.map((animal) =>
      memory.keep(`plan-hunts:${String(season)}:${animal}`, () => seasonHunts(stores, season, animal)),
    ),
  );
  const distances = near
    ? await stores.publicLands.landDistances({ ...near, radiusMiles: maxMiles ?? undefined })
    : new Map<number, number>();
  const placed = lists.flat().map((hunt): PlacedPlanHunt => ({
    ...hunt,
    miles: hunt.publicLandId === null ? null : (distances.get(hunt.publicLandId) ?? null),
  }));
  return maxMiles === null ? placed : placed.filter((h) => h.miles !== null);
}

async function seasonHunts(stores: Stores, season: number, animal: string): Promise<PlanHunt[]> {
  const { hunts } = await stores.hunts.searchHunts(
    { scope: 'public', seasonStartYears: [season], animals: [animal] },
    { limit: 100_000 },
  );
  const ruts = await huntRuts(stores, hunts);
  return hunts.flatMap((h) => {
    const dates = huntDays(h.start_date, h.end_date)?.[0];
    if (!dates) return [];
    const rut = ruts.get(h.id) ?? null;
    return [
      {
        id: h.id,
        place: h.publicLandId === null ? `name:${h.location_name.toLowerCase()}` : `land:${String(h.publicLandId)}`,
        publicLandId: h.publicLandId,
        locationName: h.location_name,
        animal: h.animal,
        weaponType: h.weapon_type,
        startDate: dates.from,
        endDate: dates.to,
        weekdays: huntWeekdays(h.specifications),
        tags: h.specificationTags,
        sourcePage: h.source_page,
        rut,
        peak: peakRut(rut, season),
        success: h.harvest?.avgSuccess ?? null,
      },
    ];
  });
}

function quotaList(
  found: readonly PlannedDays[],
  season: number,
  { quotaDeadlines, today }: SeasonPlanDeps,
): QuotaList {
  const all = found.map((h) => ({
    ...h,
    application: quotaApplication(quotaDeadlines.deadlines, h.hunt, season, today),
  }));
  const applications = new Map(all.map(({ application: a }) => [`${a.animal}:${a.tag ?? ''}`, a]));
  const open = all.filter((h) => h.application.status !== 'closed');
  return {
    url: quotaDeadlines.url,
    applications: [...applications.values()],
    total: open.length,
    hunts: open.slice(0, MAX_QUOTA_HUNTS),
  };
}

/** Totals of a plan's trips. */
export function planTotals(plan: SeasonPlan): {
  readonly trips: number;
  readonly days: number;
  readonly peakDays: number;
  readonly bonusHunts: number;
  readonly openDays: number;
} {
  const hunts = plan.trips.flatMap((t) => t.hunts);
  return {
    trips: plan.trips.length,
    days: hunts.reduce((sum, h) => sum + h.dayCount, 0),
    peakDays: hunts.reduce((sum, h) => sum + h.peakDays, 0),
    bonusHunts: new Set(hunts.filter((h) => h.hunt.tags.includes('Bonus')).map((h) => h.hunt.id)).size,
    openDays: countDays(plan.openDays),
  };
}

/**
 * The hunts a plan names as they are now, in its order. Null for one that is gone, or that no longer starts on the
 * plan's first date or holds its days: an id alone could mean another hunt.
 */
export async function resolvePlanItems(
  stores: Stores,
  season: number,
  items: readonly PlanItem[],
): Promise<(StoredHunt | null)[]> {
  const hunts = new Map((await stores.hunts.getHunts(items.map((i) => i.hunt_id))).map((h) => [h.id, h]));
  return items.map((item) => {
    const hunt = hunts.get(item.hunt_id);
    const dates = hunt && huntDays(hunt.start_date, hunt.end_date)?.[0];
    if (!hunt || !dates || hunt.seasonStartYear !== season || dates.from !== item.first_date) return null;
    if (item.days === null) return hunt;
    const open = { startDate: dates.from, endDate: dates.to, weekdays: huntWeekdays(hunt.specifications) };
    return openOnDays(open, item.days) ? hunt : null;
  });
}

/**
 * Up to `limit` swap alternatives for a resolved non-quota hunt: same season, animal, and weapon,
 * no Quota or other specialty tags, on a different place, overlapping `days` (or the hunt's own dates).
 */
export async function planItemAlternativeIds(
  stores: Stores,
  memory: SharedMemory,
  season: number,
  items: readonly { readonly hunt: StoredHunt | null; readonly days: readonly DayRange[] | null }[],
  limit = 3,
): Promise<number[][]> {
  const poolByAnimal = new Map<string, PlanHunt[]>();
  const loadPool = async (animal: string): Promise<PlanHunt[]> => {
    const existing = poolByAnimal.get(animal);
    if (existing) return existing;
    const loaded = await memory.keep(`plan-hunts:${String(season)}:${animal}`, () =>
      seasonHunts(stores, season, animal),
    );
    poolByAnimal.set(animal, loaded);
    return loaded;
  };
  const placeOf = (h: { readonly publicLandId: number | null; readonly locationName: string }): string =>
    h.publicLandId === null ? `name:${h.locationName.toLowerCase()}` : `land:${String(h.publicLandId)}`;
  const isSpecialty = (tags: readonly string[]): boolean => SPECIALTY_TAGS.some((tag) => tags.includes(tag));

  const results: number[][] = [];
  for (const { hunt, days } of items) {
    if (!hunt || hunt.specificationTags.includes('Quota')) {
      results.push([]);
      continue;
    }
    const targetDays = days ?? huntDays(hunt.start_date, hunt.end_date);
    if (!targetDays || targetDays.length === 0) {
      results.push([]);
      continue;
    }
    const pool = await loadPool(hunt.animal);
    const huntPlace = placeOf({ publicLandId: hunt.publicLandId, locationName: hunt.location_name });
    const seenPlaces = new Set<string>([huntPlace]);
    const candidates = pool.filter((cand) => {
      if (cand.id === hunt.id || cand.weaponType !== hunt.weapon_type) return false;
      if (isSpecialty(cand.tags)) return false;
      const overlap = intersectDays([{ from: cand.startDate, to: cand.endDate }], targetDays);
      if (overlap.length === 0) return false;
      return cand.weekdays === null || onWeekdays(overlap, cand.weekdays).length > 0;
    });
    candidates.sort((a, b) => {
      const bonus = Number(b.tags.includes('Bonus')) - Number(a.tags.includes('Bonus'));
      if (bonus !== 0) return bonus;
      const peak = Number(b.peak.length > 0) - Number(a.peak.length > 0);
      if (peak !== 0) return peak;
      const succ = (b.success ?? -1) - (a.success ?? -1);
      if (succ !== 0) return succ;
      return a.id - b.id;
    });
    const picked: number[] = [];
    for (const cand of candidates) {
      if (seenPlaces.has(cand.place)) continue;
      seenPlaces.add(cand.place);
      picked.push(cand.id);
      if (picked.length >= limit) break;
    }
    results.push(picked);
  }
  return results;
}
