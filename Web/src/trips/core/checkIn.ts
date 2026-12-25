/**
 * Checking in on a trip (pure): what the sheet opens on, the places and times it offers, the sentence the others will
 * read, and the words for where everyone is. The rules and the sentence itself are the API's (`trip-events`), so what
 * the sheet shows is what the others get. All times are Georgia's, wherever the phone thinks it is.
 */
import type { CheckInBody, TripLateDto, TripNowDto, TripPlaceDto, TripStatusDto } from '@ga-hunts/api/rpc';
import { previousDay } from '@ga-hunts/api/days';
import {
  easternMoment,
  easternTime,
  firstName,
  isBack,
  PHONE_HOME_UNDO_MS,
  placeWords,
  shouldBeHome,
  startsBy,
  tripClock,
  tripIsOn,
  tripSentence,
  type CheckInWhat,
  type TripStateKind,
} from '@ga-hunts/api/trip-events';
import { countLabel } from '../../search/format';
import {
  dayButton,
  forEveryone,
  iAmOn,
  isStay,
  kindLabel,
  listNames,
  namesOf,
  ownDates,
  planOn,
  tripDays,
  type TripDto,
  type TripPersonDto,
  type TripPlanDto,
} from './plan';
import { sunTimes } from './sun';

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const QUARTER_MS = 15 * 60_000;
const NOON = 12 * 60;
/** When someone is expected home on their last day, unless they gave a time. */
const HOME_BY = 20 * 60;
/** The middle of Georgia, for the sunset of a trip with nothing on the map. */
const GEORGIA = { lat: 32.7, lon: -83.4 } as const;
/** Parking this close to where someone is counts as nearby. */
const NEARBY_M = 5_000;
/** Plans offered before "Another pin, or somewhere else". */
const MAX_PLANS = 3;

// ---------------------------------------------------------------------------
// Who is where
// ---------------------------------------------------------------------------

/** Where someone is, as far as this user may know; null before any word of them. */
export function statusFor(trip: Pick<TripDto, 'now'>, userId: string): TripStatusDto | null {
  return trip.now.find((s) => s.user_id === userId) ?? null;
}

const stateOf = (trip: Pick<TripDto, 'now'>, userId: string): TripStateKind | null =>
  statusFor(trip, userId)?.state ?? null;

/** Checked in and not home safe yet, or overdue: they can't leave the trip or be taken off it. */
export function isOut(trip: Pick<TripDto, 'now'>, userId: string): boolean {
  const status = statusFor(trip, userId);
  return status !== null && (status.late !== null || (status.state !== null && !isBack(status.state)));
}

/** Whether the trip is on for someone going (`tripIsOn`). */
export function onFor(trip: TripDto, person: TripPersonDto, now: Date): boolean {
  return (
    person.status === 'going' &&
    tripIsOn(ownDates(trip, person), stateOf(trip, person.user.id), {
      today: easternTime(now).day,
      startsBy: startsBy(now),
    })
  );
}

/** Someone checked in or is overdue, and it isn't over: the trip can't be deleted. */
export const begun = (trip: Pick<TripDto, 'now' | 'ended_at'>): boolean =>
  trip.ended_at === null && trip.now.some((s) => s.state !== null || s.late !== null);

/** "Right now" shows while the trip is on for anyone, and for a day after the last one is home. */
export function showsRightNow(trip: TripDto, now: Date): boolean {
  if (trip.ended_at !== null) return now.getTime() - Date.parse(trip.ended_at) < DAY_MS;
  return begun(trip) || trip.people.some((p) => onFor(trip, p, now));
}

/** A time they gave has passed, and nobody has heard from them since. */
export const isPastTime = (
  status: (Pick<TripStatusDto, 'state' | 'back_by'> & { readonly late?: TripStatusDto['late'] }) | null,
  now: Date,
): boolean =>
  status !== null &&
  !isBack(status.state) &&
  (Boolean(status.late) || (status.back_by !== null && Date.parse(status.back_by) < now.getTime()));

/** The others to ask about from the evening of their last day: everyone going who isn't home safe. */
export function notHome(trip: TripDto, me: string, now: Date): TripPersonDto[] {
  return trip.people.filter(
    (p) =>
      p.status === 'going' &&
      p.user.id !== me &&
      !isBack(stateOf(trip, p.user.id)) &&
      shouldBeHome(ownDates(trip, p).to, now),
  );
}

/** Whether this user should be asked about being home: from the evening of their last day. */
export const askHome = (trip: TripDto, now: Date): boolean =>
  trip.me.status === 'going' &&
  !isBack(stateOf(trip, trip.me.user.id)) &&
  shouldBeHome(ownDates(trip, trip.me).to, now);

// ---------------------------------------------------------------------------
// Words for it
// ---------------------------------------------------------------------------

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * "at Food plot stand", "heading to Camp, site 14", "heading home", "home safe", "didn’t go", "OK"; null before any word
 * of them.
 */
export function whereWords(status: Pick<TripStatusDto, 'state' | 'place'> | null): string | null {
  const place = status?.place ?? null;
  switch (status?.state) {
    case 'arrived':
      return place ? `at ${placeWords(place)}` : 'there';
    case 'leaving':
      return place === null ? 'on the way' : place.kind === 'home' ? 'heading home' : `heading to ${placeWords(place)}`;
    case 'home':
      return 'home safe';
    case 'not_going':
      return 'didn’t go';
    case 'out':
      return 'OK';
    default:
      return null;
  }
}

/** One person's line in "Right now". */
export interface PersonLine {
  /** "At Food plot stand", "Last at Food plot stand", "Hasn’t checked in yet". */
  readonly where: string;
  /** "Since 2:48 PM · back by 6:30 PM", or null. */
  readonly when: string | null;
  /** "Vehicle at Gate 4", or null. */
  readonly vehicle: string | null;
}

/**
 * Someone's line. Once their time has passed it says only what is known: when they were last heard from and where,
 * never that they are there.
 */
export function personLine(status: Omit<TripStatusDto, 'user_id'> | null, now: Date): PersonLine {
  const time = (iso: string): string => tripClock(iso, now);
  const words = whereWords(status);
  const vehicle = status?.vehicle ? `Vehicle ${vehicleWords(status.vehicle.place)}` : null;
  if (!status || words === null) {
    return { where: 'Hasn’t checked in yet', when: status?.late ? lateWords(status.late, now) : null, vehicle };
  }
  const by = status.heard?.name ?? null;
  if (isBack(status.state)) {
    const at = status.since === null ? '' : time(status.since);
    const how = by ? ` · marked by ${by}` : status.by_phone ? ' · noticed by the phone' : '';
    return { where: capital(words), when: `${at}${how}`, vehicle };
  }
  if (status.late) {
    const last =
      status.state === 'out' ? 'Last heard from' : status.state === 'arrived' ? `Last ${words}` : `Was ${words}`;
    const heard =
      by && status.heard && status.state !== 'out' ? `${by} heard from them ${time(status.heard.at)}` : null;
    const phone = status.late.phone_home_at ? `the phone got home ${time(status.late.phone_home_at)}` : null;
    return {
      where: status.since === null ? last : `${last}${status.state === 'out' ? ' ' : ', '}${time(status.since)}`,
      when: [lateWords(status.late, now), heard, phone].filter((p) => p !== null).join(' · '),
      vehicle,
    };
  }
  const home = status.place?.kind === 'home';
  const back = status.back_by === null ? null : `${home ? 'home' : 'back'} by ${time(status.back_by)}`;
  const heardAt = status.heard?.at ?? status.since;
  const said = status.heard && by ? `${by} says they’re OK, ${time(status.heard.at)}` : null;
  if (isPastTime(status, now)) {
    return {
      where: status.state === 'arrived' ? `Last ${words}` : `Was ${words}`,
      when: [heardAt === null ? null : `Last heard from ${time(heardAt)}`, back && `was due ${back}`]
        .filter((p) => p !== null)
        .join(' · '),
      vehicle,
    };
  }
  const since = status.since === null || status.state === 'out' ? null : `Since ${time(status.since)}`;
  return { where: capital(words), when: [since, said, back].filter((p) => p !== null).join(' · ') || null, vehicle };
}

/** What this user's phone said, while they can still say that it was wrong. */
export function phoneSaidHome(trip: TripDto, now: Date): TripDto['phone_said_home'] {
  const said = trip.phone_said_home;
  return said && now.getTime() - Date.parse(said.at) < PHONE_HOME_UNDO_MS ? said : null;
}

/** "Sam’s phone had no signal until 8:40 PM.", for a word that waited on the phone; without a name, the reader's own. */
export const noSignalWords = (name: string | null, receivedAt: string, now: Date): string =>
  `${name === null ? 'Your' : `${firstName(name)}’s`} phone had no signal until ${tripClock(receivedAt, now)}.`;

/** "Overdue · due at Camp, site 14 by 6:30 PM"; once the others are told, "3 hours overdue · …". */
export const lateWords = (late: TripLateDto, now: Date): string =>
  `${late.told_at === null ? 'Overdue' : `${overdueFor(late, now)} overdue`} · due ${dueWhere(late)} by ${tripClock(late.at, now)}`;

/** "3 hours", at least: when the others are told, three have passed. */
export const overdueFor = (late: Pick<TripLateDto, 'at'>, now: Date): string =>
  countLabel(Math.max(3, Math.floor((now.getTime() - Date.parse(late.at)) / HOUR_MS)), 'hour');

/** Where someone was due: "home", "at Camp, site 14", or "back" when nobody said. */
export const dueWhere = (due: { readonly what: 'back' | 'home'; readonly place: TripPlaceDto | null }): string =>
  due.what === 'home' ? 'home' : due.place ? `at ${placeWords(due.place)}` : 'back';

/** "at Gate 4", "somewhere else". */
function vehicleWords(place: TripPlaceDto): string {
  const words = placeWords(place);
  return words === 'somewhere else' ? words : `at ${words}`;
}

/** The first line of the sheet: "You’re at Food plot stand since 2:48 PM.", or null before the first check-in. */
export function youAre(status: TripStatusDto | null, now: Date): string | null {
  const words = whereWords(status);
  if (!status || words === null || status.state === 'out' || status.state === 'not_going') return null;
  return `You’re ${words}${status.since === null ? '' : ` since ${tripClock(status.since, now)}`}.`;
}

/**
 * The strip's second line: what the site is asking ("Are you back? You said 6:30 PM"), else "Day 2 of 5 · at Food plot stand",
 * "Starts tomorrow", "Starts Sat 26", "Are you home safe?".
 */
export function stripLine(trip: TripNowDto, now: Date): string {
  const { question } = trip;
  if (question) {
    if (question.step > 1) return 'You’re overdue. Are you OK?';
    return `Are you ${question.what === 'home' ? 'home' : 'back'}? You said ${tripClock(question.at, now)}`;
  }
  const today = easternTime(now).day;
  if (shouldBeHome(trip.to, now) && today > trip.to) return 'Are you home safe?';
  const back = trip.back_by;
  if (isPastTime({ state: trip.state, back_by: back }, now) && back !== null) {
    return `You said back by ${tripClock(back, now)}`;
  }
  const days = tripDays(trip);
  const at = days.indexOf(today);
  // A first check-in puts a trip on, however long before its first day.
  const starts = previousDay(trip.from) === today ? 'tomorrow' : dayButton(trip.from).text;
  const day = at < 0 ? `Starts ${starts}` : `Day ${String(at + 1)} of ${String(days.length)}`;
  const place =
    trip.place === null
      ? null
      : trip.state === 'arrived'
        ? `at ${trip.place}`
        : trip.state === 'leaving'
          ? trip.place === 'home'
            ? 'heading home'
            : `heading to ${trip.place}`
          : null;
  return place ? `${day} · ${place}` : day;
}

/** Whether the phone shows another time than Georgia: near the Chattahoochee it can be an hour behind. */
export const phoneIsOff = (now: Date): boolean => now.getHours() * 60 + now.getMinutes() !== easternTime(now).minutes;

// ---------------------------------------------------------------------------
// What the sheet offers
// ---------------------------------------------------------------------------

/** A place to pick. `plan` is null for home and for words. */
export interface PlaceChoice {
  readonly key: string;
  readonly where: NonNullable<CheckInBody['where']>;
  readonly name: string;
  readonly about: string | null;
  readonly plan: TripPlanDto | null;
}

const HOME: PlaceChoice = { key: 'home', where: { home: true }, name: 'Home', about: null, plan: null };

/** A plan's name as the log writes it: a hunt's is its area. */
export const planName = (plan: TripPlanDto): string =>
  plan.name.trim() || (plan.kind === 'hunt' ? (plan.hunt?.location_name ?? 'Hunt') : kindLabel(plan.kind));

export const planChoice = (plan: TripPlanDto, about: string | null = null): PlaceChoice => ({
  key: `plan-${String(plan.id)}`,
  where: { item_id: plan.id },
  name: planName(plan),
  about,
  plan,
});

export const wordsChoice = (words: string): PlaceChoice => ({
  key: 'words',
  where: { words },
  name: words,
  about: null,
  plan: null,
});

/** The day whose plans count: today, or this user's first day when they set off before it. */
function planDay(trip: TripDto, now: Date): string {
  const { from } = ownDates(trip, trip.me);
  const { day } = easternTime(now);
  return day < from ? from : day;
}

/** Where this user sleeps tonight; in the small hours and the morning, where they slept. */
function stayOf(trip: TripDto, now: Date): PlaceChoice | null {
  const me = trip.me.user.id;
  const day = planDay(trip, now);
  const on = (night: string): TripPlanDto | undefined => {
    const stays = trip.plans.filter((p) => isStay(p) && iAmOn(p, me) && planOn(trip, p, night));
    // A place of their own comes before the trip's camp.
    return stays.find((p) => !forEveryone(p)) ?? stays[0];
  };
  const tonight = on(day);
  if (tonight) return planChoice(tonight, 'Where you’re staying tonight');
  const last = easternTime(now).minutes < NOON ? on(previousDay(day)) : undefined;
  return last ? planChoice(last, 'Where you stayed last night') : null;
}

/** What this user is doing today, their own pins first, then the trip's pins, then its hunts. */
function plansToday(trip: TripDto, now: Date): PlaceChoice[] {
  const me = trip.me.user.id;
  const day = planDay(trip, now);
  const rank = (p: TripPlanDto): number => (p.hunt ? 2 : forEveryone(p) ? 1 : 0);
  const today = trip.plans.filter((p) => !isStay(p) && p.kind !== 'parking' && iAmOn(p, me) && planOn(trip, p, day));
  // A pin inside a hunt's area says more than the hunt.
  const lands = new Set(today.flatMap((p) => (p.hunt || !p.public_land ? [] : [p.public_land.id])));
  return today
    .filter((p) => {
      const land = p.hunt?.public_land_id ?? null;
      return land === null || !lands.has(land);
    })
    .sort((a, b) => rank(a) - rank(b))
    .map((p) => planChoice(p, p.hunt ? 'Your hunt today' : 'Your plan today'));
}

/** The plan this user said they are at, while the trip has it. */
function planHere(trip: TripDto, status: TripStatusDto | null): TripPlanDto | null {
  if (status?.state !== 'arrived') return null;
  return trip.plans.find((p) => p.id === status.place?.item_id) ?? null;
}

const lastDay = (trip: TripDto, now: Date): boolean => planDay(trip, now) >= ownDates(trip, trip.me).to;

/** What the sheet opens on: the likely next step. */
export function firstStep(trip: TripDto, now: Date): CheckInWhat {
  const status = statusFor(trip, trip.me.user.id);
  if (easternTime(now).day > ownDates(trip, trip.me).to && !isBack(status?.state ?? null)) return 'home';
  if (status?.state !== 'leaving') return 'leaving';
  return status.place?.kind === 'home' ? 'home' : 'arrived';
}

/** The places offered for a step, the likely one first (`Another pin, or somewhere else` is the sheet's). */
export function placeChoices(trip: TripDto, what: CheckInWhat, now: Date): PlaceChoice[] {
  if (what === 'home') return [];
  const status = statusFor(trip, trip.me.user.id);
  const stay = stayOf(trip, now);
  const stays = stay ? [stay] : [];
  const plans = plansToday(trip, now);
  if (what === 'arrived') {
    const said = status?.state === 'leaving' ? headedTo(trip, status.place) : null;
    return unique([...(said ? [said] : []), ...plans.slice(0, MAX_PLANS), ...stays]);
  }
  const here = planHere(trip, status);
  const elsewhere = (list: PlaceChoice[]): PlaceChoice[] => list.filter((c) => c.plan?.id !== here?.id);
  // Away from camp, the way is back to it; from camp, to the day's plan, or home on the last day.
  if (status?.state === 'arrived' && !(here && isStay(here))) return elsewhere([...stays, HOME]);
  const next = elsewhere(plans).slice(0, MAX_PLANS);
  if (here && lastDay(trip, now)) return [HOME, ...next];
  return unique([...next, ...elsewhere(stays), HOME]);
}

/** Where they said they were heading, as a place to have arrived at. */
function headedTo(trip: TripDto, place: TripPlaceDto | null): PlaceChoice | null {
  if (place === null || place.kind === 'home' || !place.name) return null;
  const about = 'Where you said you were heading';
  const plan = trip.plans.find((p) => p.id === place.item_id);
  // A pin taken off the trip since is still a place, in words.
  return plan ? planChoice(plan, about) : { ...wordsChoice(place.name), key: 'said', about };
}

function unique(choices: readonly PlaceChoice[]): PlaceChoice[] {
  return choices.filter((c, i) => choices.findIndex((o) => o.key === c.key) === i);
}

/** The trip's pins and hunts not offered already, for "Another pin". */
export function otherPlans(trip: TripDto, offered: readonly PlaceChoice[]): PlaceChoice[] {
  return trip.plans.filter((p) => !offered.some((c) => c.plan?.id === p.id)).map((p) => planChoice(p));
}

// ---------------------------------------------------------------------------
// The time
// ---------------------------------------------------------------------------

export const upToQuarter = (ms: number): Date => new Date(Math.ceil(ms / QUARTER_MS) * QUARTER_MS);

/** Whether a step has a time to give: not at home, and not where they sleep. */
export const hasBackBy = (what: CheckInWhat, choice: PlaceChoice | null): boolean =>
  what !== 'home' && !(what === 'arrived' && choice?.plan && isStay(choice.plan));

/** 8 PM on this user's last day: the home-by time a trip suggests. */
export const usualHomeBy = (trip: TripDto): Date => easternMoment(ownDates(trip, trip.me).to, HOME_BY);

/**
 * The time it starts at. Going home: their home-by time, or 8 PM on their last day, when that is within a day; else in
 * three hours. Anything else: an hour after sunset, or an hour from now once that has passed.
 */
export function defaultBackBy(trip: TripDto, choice: PlaceChoice | null, now: Date): Date {
  const ahead = (at: Date): boolean => at.getTime() > now.getTime() && at.getTime() - now.getTime() < DAY_MS;
  if (choice?.key === 'home') {
    const by = trip.home_by ? new Date(trip.home_by) : usualHomeBy(trip);
    return ahead(by) ? by : upToQuarter(now.getTime() + 3 * HOUR_MS);
  }
  const at = choice?.plan?.spot ?? trip.plans.find((p) => p.spot)?.spot ?? GEORGIA;
  const sunset = sunTimes(easternTime(now).day, at.lat, at.lon)?.set ?? null;
  const back = sunset ? new Date(Math.round((sunset.getTime() + HOUR_MS) / QUARTER_MS) * QUARTER_MS) : null;
  return back && ahead(back) ? back : upToQuarter(now.getTime() + HOUR_MS);
}

/** "18:30", for a time field. */
export function toField(at: Date): string {
  const { minutes } = easternTime(at);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** The next time Georgia's clock shows this, or null for an empty field. */
export function fromField(value: string, now: Date): Date | null {
  const found = /^(\d{2}):(\d{2})/.exec(value);
  if (!found) return null;
  const minutes = Number(found[1]) * 60 + Number(found[2]);
  const { day } = easternTime(now);
  const today = easternMoment(day, minutes);
  if (today.getTime() > now.getTime()) return today;
  return easternMoment(new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10), minutes);
}

/** "Back at camp by", "Home by", "Back by". */
export function backByLabel(trip: TripDto, choice: PlaceChoice | null, now: Date): string {
  if (choice?.key === 'home') return 'Home by';
  const kind = stayOf(trip, now)?.plan?.kind;
  return kind === 'tent' || kind === 'rv' ? 'Back at camp by' : 'Back by';
}

// ---------------------------------------------------------------------------
// The vehicle
// ---------------------------------------------------------------------------

export interface VehicleChoice {
  readonly key: string;
  readonly name: string;
  /** Null for "Elsewhere", which takes words. */
  readonly vehicle: { readonly item_id: number } | { readonly here: true } | null;
}

const metresApart = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number =>
  Math.hypot((a.lat - b.lat) * 111_320, (a.lon - b.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180));

/** Where the vehicle can be on arriving: the parking pins nearby, right here, or elsewhere. */
export function vehicleChoices(trip: TripDto, at: PlaceChoice | null): VehicleChoice[] {
  const plan = at?.plan ?? null;
  const land = plan?.public_land?.id ?? plan?.hunt?.public_land_id ?? null;
  const parking = trip.plans.filter(
    (p) =>
      p.kind === 'parking' &&
      p.id !== plan?.id &&
      ((land !== null && p.public_land?.id === land) ||
        (plan?.spot && p.spot && metresApart(plan.spot, p.spot) < NEARBY_M)),
  );
  return [
    ...parking.map((p) => ({ key: `pin-${String(p.id)}`, name: planName(p), vehicle: { item_id: p.id } })),
    { key: 'here', name: 'Right here', vehicle: { here: true as const } },
    { key: 'elsewhere', name: 'Elsewhere', vehicle: null },
  ];
}

/**
 * The choice it starts on: the pin it is at already, else the only parking pin near, else right here where they sleep.
 * Null (nothing is said about it) rather than a guess.
 */
export function firstVehicle(trip: TripDto, at: PlaceChoice | null, choices: readonly VehicleChoice[]): string | null {
  const now = statusFor(trip, trip.me.user.id)?.vehicle?.place.item_id ?? null;
  const pins = choices.filter((c) => c.key.startsWith('pin-'));
  const there = pins.find((c) => c.key === `pin-${String(now)}`);
  if (there) return there.key;
  if (at?.plan && isStay(at.plan)) return 'here';
  const [only] = pins;
  return only && pins.length === 1 ? only.key : null;
}

/** Vehicles in one place on the map. */
export interface ParkedVehicles {
  readonly key: string;
  readonly lat: number;
  readonly lon: number;
  /** The pin they are at, if any, and whether that is a parking pin. */
  readonly planId: number | null;
  readonly parking: boolean;
  /** "Your vehicle", "Vehicles: You and Dale". */
  readonly label: string;
}

/** The vehicles with a spot this user may see, those in one place together. */
export function parkedVehicles(trip: Pick<TripDto, 'now' | 'people' | 'plans'>, me: string): ParkedVehicles[] {
  const places = new Map<string, { lat: number; lon: number; planId: number | null; ids: string[] }>();
  for (const { user_id, vehicle } of trip.now) {
    if (!vehicle?.spot) continue;
    const { lat, lon } = vehicle.spot;
    const planId = vehicle.place.item_id;
    const key = planId === null ? `${String(lat)},${String(lon)}` : `plan-${String(planId)}`;
    const place = places.get(key) ?? { lat, lon, planId, ids: [] };
    place.ids.push(user_id);
    places.set(key, place);
  }
  return [...places].map(([key, { lat, lon, planId, ids }]) => ({
    key,
    lat,
    lon,
    planId,
    parking: trip.plans.some((p) => p.id === planId && p.kind === 'parking'),
    label:
      ids.length === 1
        ? ids[0] === me
          ? 'Your vehicle'
          : `${namesOf(ids, trip.people, me)}’s vehicle`
        : `Vehicles: ${namesOf(ids, trip.people, me)}`,
  }));
}

// ---------------------------------------------------------------------------
// The sentence
// ---------------------------------------------------------------------------

/** What some of the others will read. */
export interface Reading {
  /** "Dale and Marcus", or "Only you" on a trip alone. */
  readonly who: string;
  readonly text: string;
}

/** Whether someone else may see a place this user names (the API decides; this only says so before). */
function othersSee(plan: TripPlanDto | null, viewer: string): boolean {
  return plan === null || forEveryone(plan) || plan.seen_by === 'trip' || plan.people.includes(viewer);
}

/** Whether those following this user from home see a place this user names: all but what this user keeps to themself. */
const followersSee = (plan: TripPlanDto | null): boolean => plan === null || forEveryone(plan) || plan.seen_by !== 'me';

/**
 * The sentence the others will read before it is sent, by who reads it: someone who may not see the place reads "a
 * private spot in Lake Seminole WMA".
 */
export function readings(
  trip: TripDto,
  what: CheckInWhat,
  choice: PlaceChoice | null,
  backBy: Date | null,
  now: Date,
): Reading[] {
  const me = trip.me.user;
  const status = statusFor(trip, me.id);
  const from = what === 'leaving' && status?.state === 'arrived' ? status.place : null;
  const fromPlan = trip.plans.find((p) => p.id === from?.item_id) ?? null;
  const area = choice?.plan?.public_land?.name ?? choice?.plan?.hunt?.location_name ?? null;
  const say = (seesPlace: boolean, seesFrom: boolean): string =>
    tripSentence(
      {
        kind: what,
        about: me,
        by: me,
        place:
          choice === null
            ? null
            : !seesPlace
              ? { kind: 'private', name: null, area }
              : { kind: choice.key === 'home' ? 'home' : 'plan', name: choice.name, area },
        from: from && !seesFrom ? { kind: 'private', name: null, area: from.area } : from,
        backBy: backBy?.toISOString() ?? null,
      },
      (iso) => tripClock(iso, now),
    ) ?? '';
  const others = trip.people.filter((p) => p.status === 'going' && p.user.id !== me.id);
  if (others.length + trip.followers.length === 0) return [{ who: 'Only you', text: say(true, true) }];
  const byText = new Map<string, string[]>();
  const read = (name: string, seesPlace: boolean, seesFrom: boolean): void => {
    const text = say(seesPlace, seesFrom);
    byText.set(text, [...(byText.get(text) ?? []), name]);
  };
  for (const { user } of others) {
    read(firstName(user.name), othersSee(choice?.plan ?? null, user.id), othersSee(fromPlan, user.id));
  }
  for (const f of trip.followers) {
    read(f.friend ? firstName(f.name) : f.name, followersSee(choice?.plan ?? null), followersSee(fromPlan));
  }
  return [...byText].map(([text, names]) => ({ who: listNames(names), text }));
}
