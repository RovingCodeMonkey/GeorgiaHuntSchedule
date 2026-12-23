/**
 * A trip's plan (pure): its days, the plans on each day, the stops (runs of days with the same plans), the gaps
 * worth asking about, and the words the page uses. Everything here works on the API's answer (`TripDto`), which
 * already leaves out what this user may not see.
 */
import type { TripDto, TripPersonDto, TripPinKind, TripPlanDto } from '@ga-hunts/api/rpc';
import { nextDay, normalizeDays, previousDay, type DayRange } from '@ga-hunts/api/days';
import dayjs from 'dayjs';
import { daysSummary } from '../marks/days';
import { countLabel } from '../search/format';

export type { TripDto, TripPersonDto, TripPlanDto };

/** Where someone sleeps. Every other pin kind is where they will be. */
export const STAY_KINDS = ['tent', 'rv', 'hotel', 'cabin'] as const satisfies readonly TripPinKind[];
/** Where someone will be. */
export const SPOT_KINDS = ['spot', 'hike', 'parking', 'meet'] as const satisfies readonly TripPinKind[];

const KIND_LABELS: Readonly<Record<TripPinKind, string>> = {
  tent: 'Tent',
  rv: 'RV',
  hotel: 'Hotel',
  cabin: 'Cabin',
  spot: 'Hunting spot',
  hike: 'Hike',
  parking: 'Parking',
  meet: 'Meet up',
};

/** "Tent", "Hunting spot". */
export function kindLabel(kind: TripPinKind): string {
  return KIND_LABELS[kind];
}

/** Whether a plan is a place to sleep. */
export function isStay(plan: Pick<TripPlanDto, 'kind'>): boolean {
  return (STAY_KINDS as readonly string[]).includes(plan.kind);
}

/** The general area's sizes, in metres, as the API takes them (¼, ½, 1 and 2 miles). */
export const AREA_RADII = [402, 805, 1609, 3219] as const;
export type AreaRadius = (typeof AREA_RADII)[number];

const RADIUS_LABELS: Readonly<Record<AreaRadius, string>> = {
  402: '¼ mile',
  805: '½ mile',
  1609: '1 mile',
  3219: '2 miles',
};

/** "½ mile", or the miles for a size the page doesn't offer. */
export function radiusLabel(metres: number): string {
  const known = RADIUS_LABELS[metres as AreaRadius] as string | undefined;
  if (known) return known;
  const miles = Math.round((metres / 1609.344) * 10) / 10;
  return `${String(miles)} ${miles === 1 ? 'mile' : 'miles'}`;
}

/** About how many acres a circle of this radius covers, rounded as people say it ("about 500 acres"). */
export function circleAcres(metres: number): number {
  const acres = (Math.PI * metres * metres) / 4046.8564224;
  const step = acres < 200 ? 5 : acres < 1000 ? 50 : acres < 5000 ? 100 : 500;
  return Math.round(acres / step) * step;
}

/** What a pin is: "Hunting spot", "Hunting within ½ mile", "Hike, within 1 mile". */
export function pinWhat(plan: Pick<TripPlanDto, 'kind' | 'spot'>): string {
  if (plan.kind === 'hunt') return 'Hunt';
  const radius = plan.spot?.radius_m ?? null;
  if (radius === null) return kindLabel(plan.kind);
  if (plan.kind === 'spot') return `Hunting within ${radiusLabel(radius)}`;
  return `${kindLabel(plan.kind)}, within ${radiusLabel(radius)}`;
}

/** A pin's name, or what it is when it has none. */
export function pinName(plan: Pick<TripPlanDto, 'kind' | 'name' | 'spot'>): string {
  return plan.name.trim() || pinWhat(plan);
}

// ---------------------------------------------------------------------------
// Days
// ---------------------------------------------------------------------------

/** Every day of the trip, in order. */
export function tripDays(trip: Pick<TripDto, 'from' | 'to'>): string[] {
  const days: string[] = [];
  for (let d = trip.from; d <= trip.to; d = nextDay(d)) days.push(d);
  return days;
}

/** The nights a trip has: every day but the last (the morning you leave). */
export function tripNights(trip: Pick<TripDto, 'from' | 'to'>): DayRange | null {
  return trip.from === trip.to ? null : { from: trip.from, to: previousDay(trip.to) };
}

function daysIn(ranges: readonly DayRange[], inside: Pick<TripDto, 'from' | 'to'>): Set<string> {
  const set = new Set<string>();
  for (const r of normalizeDays(ranges)) {
    const from = r.from < inside.from ? inside.from : r.from;
    const to = r.to > inside.to ? inside.to : r.to;
    for (let d = from; d <= to; d = nextDay(d)) set.add(d);
  }
  return set;
}

/**
 * The days a plan is on, inside the trip. A hunt: anyone's days on it (else the hunt's own dates). A place to stay:
 * its nights (a night is the day it starts), all of the trip's nights when none are given. Any other pin: its days,
 * all of the trip when none are given.
 */
export function planDays(trip: Pick<TripDto, 'from' | 'to'>, plan: TripPlanDto): Set<string> {
  if (plan.hunt) {
    const ranges = plan.hunt_days.flatMap((d) => d.days);
    if (ranges.length > 0) return daysIn(ranges, trip);
    const { start_date: start, end_date: end } = plan.hunt;
    return start ? daysIn([{ from: start, to: end ?? start }], trip) : new Set(tripDays(trip));
  }
  if (isStay(plan)) {
    const all = tripNights(trip);
    return daysIn(plan.days ?? (all ? [all] : []), trip);
  }
  return daysIn(plan.days ?? [{ from: trip.from, to: trip.to }], trip);
}

/** Whether a plan is on this day (`planDays`). */
export function planOn(trip: Pick<TripDto, 'from' | 'to'>, plan: TripPlanDto, day: string): boolean {
  return planDays(trip, plan).has(day);
}

/** Whether a plan is for everyone (the trip's plan) rather than some or one of them. */
export const forEveryone = (plan: Pick<TripPlanDto, 'audience'>): boolean => plan.audience === 'everyone';

/** Whether this user is on a plan (the API's `people`: for everyone, those going who are in; else those named). */
export function iAmOn(plan: Pick<TripPlanDto, 'people'>, me: string): boolean {
  return plan.people.includes(me);
}

// ---------------------------------------------------------------------------
// Stops
// ---------------------------------------------------------------------------

/** A hunt for everyone, with the pins for everyone in its area. */
export interface StopHunt {
  readonly plan: TripPlanDto;
  readonly pins: readonly TripPlanDto[];
}

/** A run of days with the same plans. */
export interface Stop {
  readonly from: string;
  readonly to: string;
  readonly days: readonly string[];
  /** Hunts for everyone, each with the pins for everyone in its area. */
  readonly hunts: readonly StopHunt[];
  /** Other pins for everyone that aren't places to stay. */
  readonly pins: readonly TripPlanDto[];
  /** Places to stay for everyone. */
  readonly stays: readonly TripPlanDto[];
  /** Plans for some or one of them. */
  readonly own: readonly TripPlanDto[];
  /** Nights of the stop with nowhere this user stays (none on the trip's last day). */
  readonly nightsWithoutStay: number;
  /** Nothing to do on it yet: no hunt and no pin but places to stay. */
  readonly open: boolean;
}

/** The trip's days grouped into stops: days next to each other with the same plans share one (`Stop`). */
export function stopsOf(trip: TripDto, me: string, only?: string): Stop[] {
  const days = only !== undefined ? [only] : tripDays(trip);
  const onDay = new Map<number, Set<string>>();
  for (const plan of trip.plans) onDay.set(plan.id, planDays(trip, plan));
  const signature = (day: string): string =>
    `${day === trip.to ? 'last' : 'night'}|` +
    trip.plans
      .filter((p) => onDay.get(p.id)?.has(day))
      .map((p) => String(p.id))
      .join(',');
  const runs: string[][] = [];
  let last: string | null = null;
  for (const day of days) {
    const sig = signature(day);
    const run = runs.at(-1);
    if (run && sig === last) run.push(day);
    else runs.push([day]);
    last = sig;
  }
  return runs.map((run) => {
    const first = run[0] ?? trip.from;
    const plans = trip.plans.filter((p) => onDay.get(p.id)?.has(first));
    const shared = plans.filter(forEveryone);
    const huntPlans = shared.filter((p) => p.hunt !== null);
    const sharedPins = shared.filter((p) => p.hunt === null && !isStay(p));
    const lands = new Map<number, TripPlanDto[]>();
    for (const p of sharedPins) {
      const land = p.public_land?.id;
      if (land !== undefined && huntPlans.some((h) => h.hunt?.public_land_id === land)) {
        lands.set(land, [...(lands.get(land) ?? []), p]);
      }
    }
    const attached = new Set([...lands.values()].flat().map((p) => p.id));
    const hunts = huntPlans.map((plan) => {
      const land = plan.hunt?.public_land_id ?? null;
      const pins = land === null ? [] : (lands.get(land) ?? []);
      // A land with two hunts lists its pins once, under the first.
      lands.delete(land ?? -1);
      return { plan, pins };
    });
    const stays = shared.filter(isStay);
    const own = plans.filter((p) => !forEveryone(p));
    const sleeps = (day: string): boolean =>
      plans.some((p) => isStay(p) && onDay.get(p.id)?.has(day) === true && iAmOn(p, me));
    const nightsWithoutStay = run.filter((d) => d !== trip.to && !sleeps(d)).length;
    const doing = huntPlans.length + sharedPins.length + own.filter((p) => !isStay(p)).length;
    return {
      from: first,
      to: run.at(-1) ?? first,
      days: run,
      hunts,
      pins: sharedPins.filter((p) => !attached.has(p.id)),
      stays,
      own,
      nightsWithoutStay,
      open: doing === 0,
    };
  });
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

/** "You", "You and Dale", "You, Dale and Marcus", "Dale and Marcus": the people with these ids, this user first. */
export function namesOf(ids: readonly string[], people: readonly TripPersonDto[], me: string): string {
  const names = [
    ...(ids.includes(me) ? ['You'] : []),
    ...ids
      .filter((id) => id !== me)
      .map((id) => people.find((p) => p.user.id === id)?.user.name)
      .filter((n): n is string => n !== undefined)
      .map(firstName),
  ];
  const lastName = names.at(-1);
  if (lastName === undefined) return '';
  return names.length === 1 ? lastName : `${names.slice(0, -1).join(', ')} and ${lastName}`;
}

/** A day button's text ("Sat 26") and its spoken name, which starts with that text ("Sat 26, Saturday, December 26"). */
export function dayButton(day: string): { readonly text: string; readonly name: string } {
  const d = dayjs(day);
  const text = d.format('ddd D');
  return { text, name: `${text}, ${d.format('dddd, MMMM D')}` };
}

/** "Sat, Dec 26 – Wed, Dec 30", "Tue, Dec 29". */
export function stopLabel(from: string, to: string): string {
  const f = dayjs(from).format('ddd, MMM D');
  return from === to ? f : `${f} – ${dayjs(to).format('ddd, MMM D')}`;
}

/** "Sat, Dec 26 – Wed, Dec 30 · 5 days", with the year on the trip's own page ("…, 2026 · 5 days"). */
export function tripDatesLabel(trip: Pick<TripDto, 'from' | 'to'>, withYear = false): string {
  const year = withYear ? `, ${dayjs(trip.to).format('YYYY')}` : '';
  return `${stopLabel(trip.from, trip.to)}${year} · ${countLabel(tripDays(trip).length, 'day')}`;
}

/** "Starts tomorrow", "Starts in 4 days", "On now · day 2 of 5", or null once it is over. */
export function whenLabel(trip: Pick<TripDto, 'from' | 'to'>, today: string): string | null {
  if (today > trip.to) return null;
  if (today >= trip.from) {
    const day = dayjs(today).diff(dayjs(trip.from), 'day') + 1;
    return `On now · day ${String(day)} of ${String(tripDays(trip).length)}`;
  }
  const away = dayjs(trip.from).diff(dayjs(today), 'day');
  return away === 1 ? 'Starts tomorrow' : `Starts in ${String(away)} days`;
}

/** "3 nights", "1 night". */
export function nightsLabel(n: number): string {
  return countLabel(n, 'night');
}

/** A place to stay's nights in words: "3 nights", or "night 2 of 3" on one day of it. */
export function stayNights(trip: Pick<TripDto, 'from' | 'to'>, plan: TripPlanDto, day?: string): string {
  const nights = [...planDays(trip, plan)].sort();
  if (day !== undefined) {
    const at = nights.indexOf(day);
    if (at >= 0) return `night ${String(at + 1)} of ${String(nights.length)}`;
  }
  return nightsLabel(nights.length);
}

/** A place to stay's nights as dates: arriving the first night, leaving the morning after the last. */
export function stayDates(trip: Pick<TripDto, 'from' | 'to'>, plan: TripPlanDto): string {
  const nights = [...planDays(trip, plan)].sort();
  const first = nights[0];
  const lastNight = nights.at(-1);
  if (first === undefined || lastNight === undefined) return '';
  return stopLabel(first, nextDay(lastNight));
}

/** The others whose days on a hunt differ from this user's: "Marcus Dec 27–28". */
export function othersOnHunt(plan: TripPlanDto, people: readonly TripPersonDto[], me: string): string | null {
  const mine = JSON.stringify(normalizeDays(plan.hunt_days.find((d) => d.user_id === me)?.days ?? []));
  const parts = plan.hunt_days
    .filter((d) => d.user_id !== me && JSON.stringify(normalizeDays(d.days)) !== mine && d.days.length > 0)
    .map((d) => {
      const name = people.find((p) => p.user.id === d.user_id)?.user.name;
      return name ? `${firstName(name)} ${daysSummary(d.days)}` : null;
    })
    .filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(', ') : null;
}

/** The areas a trip's plans are in: each public land once, hunts first. */
export function tripLandIds(trip: Pick<TripDto, 'plans'>): number[] {
  const ids = [
    ...trip.plans.map((p) => p.hunt?.public_land_id ?? null),
    ...trip.plans.map((p) => p.public_land?.id ?? null),
  ].filter((id): id is number => id !== null);
  return [...new Set(ids)];
}

/** Who may change a pin, in words: the trip's editors for everyone's, else the one who owns it. */
export function whoChanges(plan: TripPlanDto, trip: TripDto, me: string): string {
  if (forEveryone(plan)) {
    const editors = trip.people.filter((p) => p.status === 'going' && (p.role === 'maker' || p.role === 'editor'));
    const names = namesOf(
      editors.map((p) => p.user.id),
      trip.people,
      me,
    );
    return `${names} can change it.`;
  }
  return plan.added_by === me
    ? 'Only you can change it.'
    : `Only ${namesOf([plan.added_by], trip.people, me)} can change it.`;
}

/** Whether this user may change a pin (the API checks again). */
export function canChangePin(plan: TripPlanDto, trip: TripDto, me: string): boolean {
  if (forEveryone(plan)) return trip.me.role === 'maker' || trip.me.role === 'editor';
  return plan.added_by === me;
}
