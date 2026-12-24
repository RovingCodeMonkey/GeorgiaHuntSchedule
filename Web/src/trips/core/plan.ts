/**
 * A trip's plan (pure): its days, the plans on each day, the stops (runs of days with the same plans), the gaps
 * worth asking about, and the words the page uses. Everything here works on the API's answer (`TripDto`), which
 * already leaves out what this user may not see.
 */
import type { TripDto, TripPersonDto, TripPinKind, TripPlanDto, TripStay } from '@ga-hunts/api/rpc';
import {
  huntDays,
  intersectDays,
  nextDay,
  normalizeDays,
  previousDay,
  sameDays,
  type DayRange,
} from '@ga-hunts/api/days';
import { isStayKind, joiningDays } from '@ga-hunts/api/trips';
import dayjs from 'dayjs';
import { daysOf, daysSummary } from '../../marks/days';
import { countLabel } from '../../search/format';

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
  return isStayKind(plan.kind);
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

/** Every day of the trip (or of someone's own dates), in order. */
export function tripDays(trip: DayRange): string[] {
  return daysOf([{ from: trip.from, to: trip.to }]);
}

/** Someone's own dates: the trip's when they set none. */
export function ownDates(trip: DayRange, person: Pick<TripPersonDto, 'from' | 'to'>): DayRange {
  return { from: person.from ?? trip.from, to: person.to ?? trip.to };
}

/** What someone says about their own part of a trip: their dates and where they stay. */
export interface MyPart extends DayRange {
  readonly stay: TripStay;
}

/** This user's part as the trip has it. */
export const myPart = (trip: TripDto): MyPart => ({ ...ownDates(trip, trip.me), stay: trip.me.stay });

/**
 * The part as the API takes it: a one-day visit to a longer trip has no night to stay. On a one-day trip where they stay is
 * left as it is, for when the trip grows (their dates follow it).
 */
export const partBody = (trip: DayRange, part: MyPart): MyPart =>
  part.from === part.to && trip.from !== trip.to ? { ...part, stay: 'none' } : part;

/**
 * The days the page shows this user: the trip's, and their own outside them (they come early or stay longer).
 * Others' days outside the trip stand on the People tab.
 */
export function pageDays(trip: Pick<TripDto, 'from' | 'to' | 'me'>): string[] {
  return daysOf([{ from: trip.from, to: trip.to }, ownDates(trip, trip.me)]);
}

/** Whether a day is outside the trip's own dates. */
export const isExtraDay = (trip: DayRange, day: string): boolean => day < trip.from || day > trip.to;

/** The nights a trip has: every day but the last (the morning you leave). */
export function tripNights(trip: DayRange): DayRange | null {
  return trip.from === trip.to ? null : { from: trip.from, to: previousDay(trip.to) };
}

/** The parts of a trip that say which days a plan is on. */
export type TripSpan = Pick<TripDto, 'from' | 'to' | 'people'>;

/** The own dates of the people on a plan. */
function theirDates(trip: TripSpan, plan: TripPlanDto): DayRange[] {
  return trip.people.filter((p) => plan.people.includes(p.user.id)).map((p) => ownDates(trip, p));
}

/**
 * The days a plan is on. A hunt: anyone's days on it (else the hunt's own dates, inside the trip). A place to stay:
 * its nights (a night is the day it starts). Any other pin: its days. A pin with none given covers all of the trip,
 * or, for some or one, all of its people's own dates; only those can reach past the trip.
 */
export function planDays(trip: TripSpan, plan: TripPlanDto): Set<string> {
  const whole = { from: trip.from, to: trip.to };
  const theirs = theirDates(trip, plan);
  const inside = (ranges: readonly DayRange[], outer: readonly DayRange[]): Set<string> =>
    new Set(daysOf(intersectDays(ranges, outer)));
  if (plan.hunt) {
    const ranges = plan.hunt_days.flatMap((d) => d.days);
    if (ranges.length > 0) return inside(ranges, [whole, ...theirs]);
    const { start_date: start, end_date: end } = plan.hunt;
    return inside(huntDays(start, end ?? start) ?? [whole], [whole]);
  }
  const spans = forEveryone(plan) || theirs.length === 0 ? [whole] : theirs;
  if (plan.days !== null) return inside(plan.days, forEveryone(plan) ? [whole] : [whole, ...theirs]);
  return inside(isStay(plan) ? spans.flatMap((s) => tripNights(s) ?? []) : spans, spans);
}

/** When a pin without days is on: every day of the trip, or its people's own days when those differ ("Dec 27–28"). */
export function everyDayLabel(trip: TripSpan, plan: TripPlanDto): string {
  const days = [...planDays(trip, plan)].sort();
  if (days[0] === trip.from && days.at(-1) === trip.to && days.length === tripDays(trip).length) {
    return 'Every day of the trip';
  }
  return daysSummary(normalizeDays(days.map((d) => ({ from: d, to: d }))));
}

/** Whether a plan is on this day (`planDays`). */
export function planOn(trip: TripSpan, plan: TripPlanDto, day: string): boolean {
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
  /** The members there on any of its days (their own dates). */
  readonly there: readonly string[];
  /** Nights of the stop this user is there with nowhere to stay (none on their last day). */
  readonly nightsWithoutStay: number;
  /** Members whose own dates end in it, by day. */
  readonly leaving: readonly { readonly day: string; readonly people: readonly string[] }[];
  /** Nothing to do on it yet: no hunt and no pin but places to stay. */
  readonly open: boolean;
}

/**
 * The days the page shows (`pageDays`) grouped into stops: days next to each other with the same plans share one
 * (`Stop`). The trip's last day and this user's own stand alone: nobody sleeps there that night.
 */
export function stopsOf(trip: TripDto, me: string, only?: string): Stop[] {
  const days = only !== undefined ? [only] : pageDays(trip);
  const mine = ownDates(trip, trip.me);
  const going = trip.people
    .filter((p) => p.status === 'going')
    .map((p) => ({ id: p.user.id, dates: ownDates(trip, p) }));
  const onDay = new Map<number, Set<string>>();
  for (const plan of trip.plans) onDay.set(plan.id, planDays(trip, plan));
  const signature = (day: string): string =>
    `${day === trip.to || day === mine.to ? 'last' : 'night'}|` +
    trip.plans
      .filter((p) => onDay.get(p.id)?.has(day))
      .map((p) => String(p.id))
      .join(',');
  const runs: string[][] = [];
  let last: string | null = null;
  for (const day of days) {
    const sig = signature(day);
    const run = runs.at(-1);
    const before = run?.at(-1);
    if (run && sig === last && before !== undefined && nextDay(before) === day) run.push(day);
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
    const nightsWithoutStay =
      trip.me.stay === 'none' ? 0 : run.filter((d) => d >= mine.from && d < mine.to && !sleeps(d)).length;
    const leaving = run.flatMap((day) => {
      // A one-day visit has no "Driving home": it is the visit.
      const people = going.filter((p) => p.dates.to === day && p.dates.from < day).map((p) => p.id);
      return people.length > 0 ? [{ day, people }] : [];
    });
    const doing = huntPlans.length + sharedPins.length + own.filter((p) => !isStay(p)).length;
    return {
      from: first,
      to: run.at(-1) ?? first,
      days: run,
      hunts,
      pins: sharedPins.filter((p) => !attached.has(p.id)),
      stays,
      own,
      there: going.filter((p) => run.some((d) => d >= p.dates.from && d <= p.dates.to)).map((p) => p.id),
      nightsWithoutStay,
      leaving,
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
  return listNames([
    ...(ids.includes(me) ? ['You'] : []),
    ...ids
      .filter((id) => id !== me)
      .map((id) => people.find((p) => p.user.id === id)?.user.name)
      .filter((n): n is string => n !== undefined)
      .map(firstName),
  ]);
}

/** "Dale", "Dale and Marcus", "Sam, Dale and Marcus". */
export function listNames(names: readonly string[]): string {
  const last = names.at(-1);
  if (last === undefined) return '';
  return names.length === 1 ? last : `${names.slice(0, -1).join(', ')} and ${last}`;
}

/** "Kayla hasn’t answered", "Dale and Marcus haven’t answered", or null with nobody waiting. */
export function waitingLabel(people: readonly { readonly name: string }[]): string | null {
  if (people.length === 0) return null;
  return `${listNames(people.map((p) => firstName(p.name)))} ${people.length === 1 ? 'hasn’t' : 'haven’t'} answered`;
}

/** "Dec 26–30", and how own dates differ: "Dec 27–28, part of the trip", "Dec 27 – Jan 1, staying longer". */
export function personDatesLabel(trip: DayRange, person: Pick<TripPersonDto, 'from' | 'to'>): string {
  const own = ownDates(trip, person);
  const dates = daysSummary([own]);
  if (own.from === trip.from && own.to === trip.to) return dates;
  const early = own.from < trip.from;
  const longer = own.to > trip.to;
  if (early && longer) return `${dates}, longer than the trip`;
  if (early) return `${dates}, coming early`;
  return longer ? `${dates}, staying longer` : `${dates}, part of the trip`;
}

/** The days this user would get on a trip's hunt with these dates (as the API works them out on joining). */
export function myDaysOnHunt(plan: TripPlanDto, me: string, dates: DayRange): DayRange[] {
  const others = plan.hunt_days.filter((d) => d.user_id !== me).flatMap((d) => d.days);
  return joiningDays(others, plan.hunt?.start_date ?? null, plan.hunt?.end_date ?? null, dates);
}

/** Whether someone with these dates can be in for a trip's hunt (one with no published dates, always). */
export function huntInDates(plan: TripPlanDto, me: string, dates: DayRange): boolean {
  return !plan.hunt?.start_date || !plan.hunt.end_date || myDaysOnHunt(plan, me, dates).length > 0;
}

/**
 * Whether "I'm in" can be said for a hunt: it runs on some of this person's days, with or without the others there (one
 * with no published dates, always).
 */
export function canBeIn(plan: TripPlanDto, dates: DayRange): boolean {
  const days = huntDays(plan.hunt?.start_date ?? null, plan.hunt?.end_date ?? null);
  return days === null || intersectDays(days, [dates]).length > 0;
}

/** Who has the trip once its maker leaves: whoever joined first of the others (`handOver` in the API). */
export function nextMaker(trip: Pick<TripDto, 'people' | 'me'>): TripPersonDto | null {
  const [first] = trip.people
    .filter((p) => p.status === 'going' && p.user.id !== trip.me.user.id)
    .sort((a, b) => (a.joined_at ?? '').localeCompare(b.joined_at ?? '') || a.user.id.localeCompare(b.user.id));
  return first ?? null;
}

/**
 * A trip's hunt on the page where someone answers an invite: the days the others are on it, and what is left of them
 * with this person's dates ("Dec 26–28, for you from Dec 27").
 */
export function huntChoiceLabel(trip: DayRange, plan: TripPlanDto, me: string, dates: DayRange): string {
  if (!plan.hunt?.start_date || !plan.hunt.end_date) return 'Dates not published';
  const others = normalizeDays(plan.hunt_days.filter((d) => d.user_id !== me).flatMap((d) => d.days));
  const whole = huntDays(plan.hunt.start_date, plan.hunt.end_date) ?? [];
  const theirs = others.length > 0 ? others : intersectDays(whole, [trip]);
  const mine = myDaysOnHunt(plan, me, dates);
  const days = daysSummary(theirs);
  if (mine.length === 0) return days ? `${days}, outside your dates` : 'Outside your dates';
  if (sameDays(theirs, mine)) return days;
  if (theirs.length === 0) return daysSummary(mine);
  const from = mine[0]?.from !== theirs[0]?.from;
  const to = mine.at(-1)?.to !== theirs.at(-1)?.to;
  const first = mine[0]?.from ?? dates.from;
  const last = mine.at(-1)?.to ?? dates.to;
  if (from && !to) return `${days}, for you from ${dayjs(first).format('MMM D')}`;
  if (to && !from) return `${days}, for you until ${dayjs(last).format('MMM D')}`;
  return `${days}, for you ${daysSummary(mine)}`;
}

/**
 * A day button's text ("Sat 26", or "Today 26") and its spoken name, which starts with that text ("Sat 26, Saturday,
 * December 26").
 */
export function dayButton(day: string, today?: string): { readonly text: string; readonly name: string } {
  const d = dayjs(day);
  const text = day === today ? d.format('[Today] D') : d.format('ddd D');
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
export function stayNights(trip: TripSpan, plan: TripPlanDto, day?: string): string {
  const nights = [...planDays(trip, plan)].sort();
  if (day !== undefined) {
    const at = nights.indexOf(day);
    if (at >= 0) return `night ${String(at + 1)} of ${String(nights.length)}`;
  }
  return nightsLabel(nights.length);
}

/** A place to stay's nights as dates: arriving the first night, leaving the morning after the last. */
export function stayDates(trip: TripSpan, plan: TripPlanDto): string {
  const range = stayRange(trip, plan);
  return range ? stopLabel(range.from, range.to) : '';
}

/** The day a place to stay's first night starts, and the morning after its last. */
function stayRange(trip: TripSpan, plan: TripPlanDto): DayRange | null {
  const nights = [...planDays(trip, plan)].sort();
  const first = nights[0];
  const lastNight = nights.at(-1);
  return first === undefined || lastNight === undefined ? null : { from: first, to: nextDay(lastNight) };
}

/**
 * The trip's camp, as a choice of where to stay: its name and "The trip’s camp, Dec 26–29", every one of them when the
 * trip moves on, or "With the others" before anyone has pinned it.
 */
export function campChoice(trip: TripSpan & Pick<TripDto, 'plans'>): { readonly name: string; readonly about: string } {
  const camps = trip.plans.filter((p) => isStay(p) && forEveryone(p));
  const [first] = camps;
  if (first === undefined) return { name: 'With the others', about: 'The trip’s camp isn’t on the map yet' };
  if (camps.length > 1) return { name: listNames(camps.map(pinName)), about: 'The trip’s places to stay' };
  const range = stayRange(trip, first);
  return { name: pinName(first), about: range ? `The trip’s camp, ${daysSummary([range])}` : 'The trip’s camp' };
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
