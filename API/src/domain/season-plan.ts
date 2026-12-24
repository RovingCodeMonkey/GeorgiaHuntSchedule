/**
 * The season planner: which hunt to be at on each of a hunter's days. Pure and deterministic, so an assistant never
 * counts dates itself and the same request always gives the same plan. `services/season-plan.ts` reads the hunts and
 * works out the days; how trips are chosen is in docs/architecture/api-domain-features.md ("Season planner").
 */
import { WeekdaySchema, type Weekday } from './hunt.js';
import { intersectDays, normalizeDays, type DayRange } from './mark-days.js';
import { rutStageLabel, rutStages, type LandRut, type RutStageKey } from './rut.js';

export const PLAN_PRIORITIES = ['peak_rut', 'bonus', 'success', 'distance'] as const;
export type PlanPriority = (typeof PLAN_PRIORITIES)[number];

/** A run of up to this many days is one trip at one place. */
const SHORT_RUN_DAYS = 3;
/** Other hunts named for each hunt of the plan. */
export const MAX_ALTERNATIVES = 3;
/** Hunts in the "Worth applying for" list, best first (`quotaTotal` counts them all). */
export const MAX_QUOTA_HUNTS = 25;

/** What planning needs to know of a dated hunt. */
export interface PlanHunt {
  readonly id: number;
  /** Two hunts with the same one are at the same place: its public land, else its name. */
  readonly place: string;
  readonly publicLandId: number | null;
  readonly locationName: string;
  readonly animal: string;
  readonly weaponType: string;
  readonly startDate: string;
  readonly endDate: string;
  /** The only weekdays it is open ("Days: Wed, Sat"); null: every day. */
  readonly weekdays: readonly Weekday[] | null;
  /** Canonical tags. */
  readonly tags: readonly string[];
  readonly sourcePage: number;
  /** Deer hunts at an area with rut data only. */
  readonly rut: LandRut | null;
  /** Peak rut there in any of its counties, merged; empty without rut data. */
  readonly peak: readonly DayRange[];
  /** Animals taken per hunter who checked in, averaged over earlier seasons. Never the odds of success. */
  readonly success: number | null;
}

/** A hunt with its distance from the hunter's point (null without one). */
export type PlacedPlanHunt = PlanHunt & { readonly miles: number | null };

export interface PlanRequest {
  /** The days to plan, as runs of neighbouring days. */
  readonly runs: readonly DayRange[];
  /** The longest stay at one place. */
  readonly maxTripDays: number;
  /** Most important first; priorities left out follow in `PLAN_PRIORITIES` order. */
  readonly priorities: readonly PlanPriority[];
  readonly maxTrips: number | null;
  /** Hunts the hunter is already Going to: level hunts that aren't among them go first. */
  readonly bookedHunts: ReadonlySet<number>;
}

/** A hunt on some of the days, with what those days are like. */
export interface PlannedDays {
  readonly hunt: PlacedPlanHunt;
  readonly days: readonly DayRange[];
  readonly dayCount: number;
  readonly peakDays: number;
}

export interface PlannedHunt extends PlannedDays {
  /** The next best hunts for the same days. */
  readonly alternatives: readonly PlannedDays[];
}

/** One stay at one place. More than one hunt only when a hunt there follows another without a gap. */
export interface PlannedTrip {
  readonly from: string;
  readonly to: string;
  readonly hunts: readonly PlannedHunt[];
}

/**
 * Why a day has no hunt. `no_hunt`: none is open. `one_place`: the trip's hunt is closed that day, and a trip of up to
 * three days stays at one place. `single_day`: one day left over isn't worth moving for. `stay_limit`: only the place
 * next to it is open, for longer than one stay may be. `max_trips`: a better trip took its place.
 */
export type OpenDaysReason = 'no_hunt' | 'one_place' | 'single_day' | 'stay_limit' | 'max_trips';

export interface OpenDays extends DayRange {
  readonly reason: OpenDaysReason;
}

export interface SeasonPlan {
  /** In date order. */
  readonly trips: readonly PlannedTrip[];
  /** The days with nothing, in date order. */
  readonly openDays: readonly OpenDays[];
}

/** One rut stage at a hunt on its days, with the counties it applies to. */
export interface RutOnDays {
  readonly stage: RutStageKey;
  readonly label: string;
  readonly counties: readonly string[];
  /** DNR's map marks these counties as less certain. */
  readonly lowSample: boolean;
  readonly days: readonly DayRange[];
}

const DAY_MS = 86_400_000;
const EVERY_WEEKDAY = 0b1111111;

const dayNumber = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;
const isoDay = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);
/** Day 0 (1 January 1970) was a Thursday. */
const weekdayBit = (day: number): number => 1 << ((day + 4) % 7);
const weekdayMask = (weekdays: readonly Weekday[]): number =>
  weekdays.reduce((mask, day) => mask | (1 << WeekdaySchema.options.indexOf(day)), 0);

/** The weekdays a hunt's specifications limit it to ("Days: Wed, Sat"); null when it is open every day. */
export function huntWeekdays(specifications: readonly string[]): Weekday[] | null {
  const text = specifications.find((s) => s.startsWith('Days: '))?.slice('Days: '.length);
  if (text === undefined) return null;
  const named = text.split(',').map((day) => day.trim());
  const days = WeekdaySchema.options.filter((day) => named.includes(day));
  return days.length > 0 ? days : null;
}

/** When any of an area's counties is in peak rut in a hunt year, merged. */
export function peakRut(rut: LandRut | null, seasonStartYear: number): DayRange[] {
  const peaks = (rut?.parts ?? []).flatMap((part) =>
    rutStages(part.peak_start, seasonStartYear).filter((stage) => stage.key === 'peak'),
  );
  return normalizeDays(peaks);
}

/** The rut stages at an area on these days, in date order, each with its own counties. */
export function rutOnDays(rut: LandRut | null, seasonStartYear: number, days: readonly DayRange[]): RutOnDays[] {
  const stages = (rut?.parts ?? []).flatMap((part) =>
    rutStages(part.peak_start, seasonStartYear).map((stage) => ({
      stage: stage.key,
      label: rutStageLabel(stage.key),
      counties: part.counties,
      lowSample: part.low_sample,
      days: intersectDays([stage], days),
    })),
  );
  return stages
    .filter((stage) => stage.days.length > 0)
    .sort((a, b) => (a.days[0]?.from ?? '').localeCompare(b.days[0]?.from ?? ''));
}

/** The days of `ranges` on one of these weekdays, as runs. */
export function onWeekdays(ranges: readonly DayRange[], weekdays: readonly Weekday[]): DayRange[] {
  const mask = weekdayMask(weekdays);
  const days = normalizeDays(ranges).flatMap((r) => {
    const from = dayNumber(r.from);
    return Array.from({ length: dayNumber(r.to) - from + 1 }, (_, i) => from + i);
  });
  return toRanges(days.filter((day) => mask & weekdayBit(day)));
}

/** How many days the runs hold. */
export function countDays(ranges: readonly DayRange[]): number {
  return normalizeDays(ranges).reduce((sum, r) => sum + dayNumber(r.to) - dayNumber(r.from) + 1, 0);
}

/** Sorted day numbers as runs of ISO days. */
function toRanges(days: readonly number[]): DayRange[] {
  const runs: [number, number][] = [];
  for (const day of days) {
    const last = runs.at(-1);
    if (last && day === last[1] + 1) last[1] = day;
    else runs.push([day, day]);
  }
  return runs.map(([from, to]) => ({ from: isoDay(from), to: isoDay(to) }));
}

/** A hunt with its dates as day numbers: the planner looks at every hunt for every run. */
interface Candidate {
  readonly hunt: PlacedPlanHunt;
  readonly from: number;
  readonly to: number;
  readonly mask: number;
  readonly bonus: boolean;
  readonly peak: readonly (readonly [number, number])[];
}

const toCandidate = (hunt: PlacedPlanHunt): Candidate => ({
  hunt,
  from: dayNumber(hunt.startDate),
  to: dayNumber(hunt.endDate),
  mask: hunt.weekdays === null ? EVERY_WEEKDAY : weekdayMask(hunt.weekdays),
  bonus: hunt.tags.includes('Bonus'),
  peak: hunt.peak.map((r) => [dayNumber(r.from), dayNumber(r.to)] as const),
});

const isOpen = (c: Candidate, day: number): boolean => c.from <= day && day <= c.to && (c.mask & weekdayBit(day)) !== 0;

const overlaps = (c: Candidate, from: number, to: number): boolean => c.from <= to && c.to >= from;

const isPeak = (c: Candidate, day: number): boolean => c.peak.some(([from, to]) => from <= day && day <= to);

function openDaysOf(c: Candidate, from: number, to: number): number[] {
  const days: number[] = [];
  for (let day = Math.max(from, c.from); day <= Math.min(to, c.to); day += 1) if (isOpen(c, day)) days.push(day);
  return days;
}

/** The hunt's open days as runs of neighbouring days. */
function openBlocks(c: Candidate, from: number, to: number): [number, number][] {
  const first = Math.max(from, c.from);
  const last = Math.min(to, c.to);
  if (first > last) return [];
  if (c.mask === EVERY_WEEKDAY) return [[first, last]];
  const blocks: [number, number][] = [];
  for (const day of openDaysOf(c, first, last)) {
    const block = blocks.at(-1);
    if (block && day === block[1] + 1) block[1] = day;
    else blocks.push([day, day]);
  }
  return blocks;
}

/** Days in a row at a hunt. */
interface Stretch {
  readonly from: number;
  readonly to: number;
  readonly peakDays: number;
}

/** The best days in a row at a hunt, `limit` at most: the most peak rut, then the longest, then the earliest. */
function bestStretch(c: Candidate, from: number, to: number, limit: number): Stretch | null {
  let best: Stretch | null = null;
  for (const [first, last] of openBlocks(c, from, to)) {
    const latest = Math.max(first, last - limit + 1);
    // The most peak days are always found by starting or ending with a peak, or at the block's start.
    const starts =
      latest === first
        ? [first]
        : [first, ...c.peak.flatMap(([a, b]) => [a, b - limit + 1])]
            .map((start) => Math.min(Math.max(start, first), latest))
            .sort((a, b) => a - b);
    for (const start of starts) {
      const end = Math.min(last, start + limit - 1);
      let peakDays = 0;
      for (const [a, b] of c.peak) peakDays += Math.max(0, Math.min(b, end) - Math.max(a, start) + 1);
      if (!best || peakDays > best.peakDays || (peakDays === best.peakDays && end - start > best.to - best.from)) {
        best = { from: start, to: end, peakDays };
      }
    }
  }
  return best;
}

/** What two choices for the same days are compared by. */
interface Rated {
  readonly peakDays: number;
  readonly bonus: boolean;
  /** Already in the plan, or booked. */
  readonly seen: boolean;
  readonly success: number | null;
  readonly miles: number | null;
  readonly dayCount: number;
  readonly id: number;
}

/** Negative when `a` comes first. Missing figures go last. */
const highFirst = (a: number | null, b: number | null): number => (b ?? -Infinity) - (a ?? -Infinity) || 0;
const lowFirst = (a: number | null, b: number | null): number => (a ?? Infinity) - (b ?? Infinity) || 0;

const COMPARE: Readonly<Record<PlanPriority, (a: Rated, b: Rated) => number>> = {
  // Yes or no: a hunt open both days of a weekend must not beat a Bonus hunt open on one of them.
  peak_rut: (a, b) => Number(b.peakDays > 0) - Number(a.peakDays > 0),
  bonus: (a, b) => Number(b.bonus) - Number(a.bonus),
  success: (a, b) => highFirst(a.success, b.success),
  distance: (a, b) => lowFirst(a.miles, b.miles),
};

/**
 * The order the hunter's priorities put hunts in: the priorities down to the last of rut and Bonus, then a hunt that
 * is new to them, more days in peak rut, the priorities left, more days, and the id.
 */
function comparator(priorities: readonly PlanPriority[]): (a: Rated, b: Rated) => number {
  const order = [...new Set([...priorities, ...PLAN_PRIORITIES])];
  const split = Math.max(order.indexOf('peak_rut'), order.indexOf('bonus')) + 1;
  const steps: ((a: Rated, b: Rated) => number)[] = [
    ...order.slice(0, split).map((key) => COMPARE[key]),
    (a, b) => Number(a.seen) - Number(b.seen),
    (a, b) => b.peakDays - a.peakDays,
    ...order.slice(split).map((key) => COMPARE[key]),
    (a, b) => b.dayCount - a.dayCount,
    (a, b) => a.id - b.id,
  ];
  return (a, b) => {
    for (const step of steps) {
      const result = step(a, b);
      if (result !== 0) return result;
    }
    return 0;
  };
}

const rating = (c: Candidate, dayCount: number, peakDays: number, seen: boolean): Rated => ({
  peakDays,
  bonus: c.bonus,
  seen,
  success: c.hunt.success,
  miles: c.hunt.miles,
  dayCount,
  id: c.hunt.id,
});

const rate = (c: Candidate, days: readonly number[], seen: boolean): Rated =>
  rating(c, days.length, days.filter((day) => isPeak(c, day)).length, seen);

/** A hunt rated by all of its open days in a run; null when it has none. */
function rateOpenDays(c: Candidate, from: number, to: number, seen: boolean): Rated | null {
  let dayCount = 0;
  let peakDays = 0;
  for (let day = Math.max(from, c.from); day <= Math.min(to, c.to); day += 1) {
    if (!isOpen(c, day)) continue;
    dayCount += 1;
    if (isPeak(c, day)) peakDays += 1;
  }
  return dayCount === 0 ? null : rating(c, dayCount, peakDays, seen);
}

const plannedDays = (c: Candidate, days: readonly number[]): PlannedDays => ({
  hunt: c.hunt,
  days: toRanges(days),
  dayCount: days.length,
  peakDays: days.filter((day) => isPeak(c, day)).length,
});

/** A hunt on some days while the plan is made. `from` and `to` are the days it was chosen for: its own, or a short run's. */
interface Choice {
  readonly candidate: Candidate;
  readonly days: readonly number[];
  readonly from: number;
  readonly to: number;
}

class Planner {
  private readonly compare: (a: Rated, b: Rated) => number;
  private readonly choices: Choice[] = [];
  private readonly chosen = new Set<number>();
  private readonly placeOn = new Map<number, string>();
  private readonly openReasons = new Map<number, OpenDaysReason>();

  constructor(
    private readonly candidates: readonly Candidate[],
    private readonly request: PlanRequest,
  ) {
    this.compare = comparator(request.priorities);
  }

  plan(): SeasonPlan {
    const runs = normalizeDays(this.request.runs).map((r) => [dayNumber(r.from), dayNumber(r.to)] as const);
    for (const [from, to] of runs) this.planRun(from, to, this.candidates);
    const trips = this.bestTrips(this.joined());
    const hunted = new Set(trips.flatMap((trip) => trip.flatMap((choice) => choice.days)));
    const kept = new Set(trips.flatMap((trip) => trip.map((choice) => choice.candidate.hunt.id)));
    return {
      trips: trips.map((trip) => ({
        from: isoDay(trip[0]?.days[0] ?? 0),
        to: isoDay(trip.at(-1)?.days.at(-1) ?? 0),
        hunts: trip.map((choice) => ({
          ...plannedDays(choice.candidate, choice.days),
          alternatives: this.alternatives(choice, kept),
        })),
      })),
      openDays: this.openDays(runs, hunted),
    };
  }

  private seen(id: number, plan: ReadonlySet<number> = this.chosen): boolean {
    return plan.has(id) || this.request.bookedHunts.has(id);
  }

  /** Fills a run of days: its best hunt first, then what is left before and after it. */
  private planRun(from: number, to: number, candidates: readonly Candidate[]): void {
    const open = candidates.filter((c) => overlaps(c, from, to));
    const { maxTripDays } = this.request;
    // Every hunt is looked at for every run, so only the best one's days are listed.
    let best: { readonly candidate: Candidate; readonly stretch: Stretch | null; readonly rated: Rated } | null = null;
    for (const candidate of open) {
      const room = maxTripDays - this.stayBeside(candidate.hunt.place, from, to);
      if (room <= 0) continue;
      const seen = this.seen(candidate.hunt.id);
      const whole = to - from + 1 <= Math.min(SHORT_RUN_DAYS, room);
      const stretch = whole ? null : bestStretch(candidate, from, to, room);
      const rated = whole
        ? rateOpenDays(candidate, from, to, seen)
        : stretch && rating(candidate, stretch.to - stretch.from + 1, stretch.peakDays, seen);
      if (!rated) continue;
      if (!best || this.compare(rated, best.rated) < 0) best = { candidate, stretch, rated };
    }
    const days = best ? openDaysOf(best.candidate, best.stretch?.from ?? from, best.stretch?.to ?? to) : [];
    const first = days[0];
    const last = days.at(-1);
    if (!best || first === undefined || last === undefined) {
      this.leave(from, to, 'stay_limit');
      return;
    }

    const { candidate, stretch } = best;
    this.chosen.add(candidate.hunt.id);
    for (const day of days) this.placeOn.set(day, candidate.hunt.place);
    if (stretch === null) {
      this.choices.push({ candidate, days, from, to });
      this.leave(from, to, 'one_place');
      return;
    }
    this.choices.push({ candidate, days, from: first, to: last });
    this.planRest(from, first - 1, open);
    this.planRest(last + 1, to, open);
  }

  private planRest(from: number, to: number, candidates: readonly Candidate[]): void {
    if (from > to) return;
    const { maxTripDays } = this.request;
    // Someone who moves every day doesn't mind moving for one.
    if (from < to || maxTripDays === 1) {
      this.planRun(from, to, candidates);
      return;
    }
    // One day isn't worth moving for, but a hunt where the hunter already is needs no move.
    const beside = candidates.filter((c) => {
      const stay = isOpen(c, from) ? this.stayBeside(c.hunt.place, from, to) : 0;
      return stay > 0 && stay < maxTripDays;
    });
    if (beside.length > 0) this.planRun(from, to, beside);
    else this.leave(from, to, 'single_day');
  }

  private leave(from: number, to: number, reason: OpenDaysReason): void {
    for (let day = from; day <= to; day += 1) this.openReasons.set(day, reason);
  }

  /** Days already planned at this place right before and after these days. */
  private stayBeside(place: string, from: number, to: number): number {
    let days = 0;
    for (let day = from - 1; this.placeOn.get(day) === place; day -= 1) days += 1;
    for (let day = to + 1; this.placeOn.get(day) === place; day += 1) days += 1;
    return days;
  }

  /** The choices as trips in date order: two in a row at the same place are one. */
  private joined(): Choice[][] {
    const trips: Choice[][] = [];
    for (const choice of [...this.choices].sort((a, b) => a.from - b.from)) {
      const trip = trips.at(-1);
      const before = trip?.at(-1);
      const follows =
        before?.candidate.hunt.place === choice.candidate.hunt.place &&
        before.days.at(-1) === (choice.days[0] ?? 0) - 1;
      if (!trip || !before || !follows) trips.push([choice]);
      else if (before.candidate !== choice.candidate) trip.push(choice);
      else {
        trip[trip.length - 1] = {
          candidate: choice.candidate,
          days: [...before.days, ...choice.days],
          from: before.from,
          to: choice.to,
        };
      }
    }
    return trips;
  }

  /** With `maxTrips`, the best trips by the same comparison, still in date order. */
  private bestTrips(trips: Choice[][]): Choice[][] {
    const { maxTrips } = this.request;
    if (maxTrips === null || trips.length <= maxTrips) return trips;
    const kept = new Set<Choice[]>();
    const plan = new Set<number>();
    while (kept.size < maxTrips) {
      let best: { readonly trip: Choice[]; readonly rated: Rated } | null = null;
      for (const trip of trips) {
        if (kept.has(trip)) continue;
        const rated = this.rateTrip(trip, plan);
        if (!best || this.compare(rated, best.rated) < 0) best = { trip, rated };
      }
      if (!best) break;
      kept.add(best.trip);
      for (const choice of best.trip) plan.add(choice.candidate.hunt.id);
    }
    for (const trip of trips) {
      if (!kept.has(trip)) for (const choice of trip) this.leave(choice.from, choice.to, 'max_trips');
    }
    return trips.filter((trip) => kept.has(trip));
  }

  private rateTrip(trip: readonly Choice[], plan: ReadonlySet<number>): Rated {
    const [first, ...others] = trip.map((c) => rate(c.candidate, c.days, this.seen(c.candidate.hunt.id, plan)));
    if (!first) throw new Error('A trip has at least one hunt');
    return others.reduce(
      (a, b) => ({
        ...a,
        peakDays: a.peakDays + b.peakDays,
        bonus: a.bonus || b.bonus,
        seen: a.seen && b.seen,
        success: a.success === null || b.success === null ? (a.success ?? b.success) : Math.max(a.success, b.success),
        dayCount: a.dayCount + b.dayCount,
      }),
      first,
    );
  }

  private alternatives(choice: Choice, plan: ReadonlySet<number>): PlannedDays[] {
    const best: { readonly candidate: Candidate; readonly rated: Rated }[] = [];
    for (const candidate of this.candidates) {
      if (candidate === choice.candidate || !overlaps(candidate, choice.from, choice.to)) continue;
      const rated = rateOpenDays(candidate, choice.from, choice.to, this.seen(candidate.hunt.id, plan));
      if (!rated) continue;
      const last = best.at(-1);
      if (last && best.length === MAX_ALTERNATIVES && this.compare(rated, last.rated) > 0) continue;
      best.push({ candidate, rated });
      best.sort((a, b) => this.compare(a.rated, b.rated)).splice(MAX_ALTERNATIVES);
    }
    return best.map(({ candidate }) => plannedDays(candidate, openDaysOf(candidate, choice.from, choice.to)));
  }

  private openDays(runs: readonly (readonly [number, number])[], hunted: ReadonlySet<number>): OpenDays[] {
    const out: { from: number; to: number; reason: OpenDaysReason }[] = [];
    for (const [from, to] of runs) {
      for (let day = from; day <= to; day += 1) {
        if (hunted.has(day)) continue;
        const someOpen = this.candidates.some((c) => isOpen(c, day));
        const reason = someOpen ? (this.openReasons.get(day) ?? 'no_hunt') : 'no_hunt';
        const last = out.at(-1);
        if (last?.to === day - 1 && last.reason === reason) last.to = day;
        else out.push({ from: day, to: day, reason });
      }
    }
    return out.map((r) => ({ from: isoDay(r.from), to: isoDay(r.to), reason: r.reason }));
  }
}

/** Plans the request's days with these hunts (the ones anyone can walk into: quota hunts go to `quotaHunts`). */
export function planSeason(hunts: readonly PlacedPlanHunt[], request: PlanRequest): SeasonPlan {
  return new Planner(hunts.map(toCandidate), request).plan();
}

/** The quota hunts open on some of the days, best first by the same comparison, with the days they cover. */
export function quotaHunts(
  hunts: readonly PlacedPlanHunt[],
  request: Pick<PlanRequest, 'runs' | 'priorities' | 'bookedHunts'>,
): PlannedDays[] {
  const compare = comparator(request.priorities);
  const runs = normalizeDays(request.runs).map((r) => [dayNumber(r.from), dayNumber(r.to)] as const);
  return hunts
    .map(toCandidate)
    .map((candidate) => ({ candidate, days: runs.flatMap(([from, to]) => openDaysOf(candidate, from, to)) }))
    .filter(({ days }) => days.length > 0)
    .map((o) => ({ ...o, rated: rate(o.candidate, o.days, request.bookedHunts.has(o.candidate.hunt.id)) }))
    .sort((a, b) => compare(a.rated, b.rated))
    .map(({ candidate, days }) => plannedDays(candidate, days));
}

/** Whether a hunt is open on every one of these days. */
export function openOnDays(
  hunt: { readonly startDate: string; readonly endDate: string; readonly weekdays: readonly Weekday[] | null },
  days: readonly DayRange[],
): boolean {
  const inside = days.every((r) => hunt.startDate <= r.from && r.to <= hunt.endDate);
  if (!inside || hunt.weekdays === null) return inside;
  return countDays(onWeekdays(days, hunt.weekdays)) === countDays(days);
}
