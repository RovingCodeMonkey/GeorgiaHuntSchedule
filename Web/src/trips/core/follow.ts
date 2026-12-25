/**
 * What someone following a trip from home reads (pure): how the person is, what to do when they can't be reached, and what to
 * tell 911. The API's answer (`FollowDto`) holds one member's own part and nobody's id, so the map and the stops, which
 * draw a trip, get a trip made of that part (`followAsTrip`). As on the trip itself, nothing says that someone late is
 * somewhere, only where they were last.
 */
import type { FollowDto, TripDto, TripFollowerDto, TripPersonDto, TripStatusDto } from '@ga-hunts/api/rpc';
import { countyWords, firstName, isBack, placeWords, tripClock, tripMoment } from '@ga-hunts/api/trip-events';
import { noSignalWords, overdueFor, personLine } from './checkIn';
import { coordinates, dueBack, lastClue, type Clue } from './late';
import { listNames, radiusLabel, stopsOf, type Stop } from './plan';

/** Stands for whoever is followed in the trip made of their part. */
const THEM = 'them';

/** The followed person's part as a trip of theirs alone. */
export function followAsTrip(follow: FollowDto): TripDto {
  const me: TripPersonDto = {
    user: { id: THEM, name: follow.person, image: null },
    role: 'member',
    status: 'going',
    from: null,
    to: null,
    stay: 'camp',
    note: '',
    invited_by: null,
    invited_at: null,
    joined_at: null,
  };
  return {
    id: 0,
    name: `${firstName(follow.person)}’s trip`,
    from: follow.from,
    to: follow.to,
    ended_at: follow.ended_at,
    rev: 0,
    me,
    people: [me],
    plans: follow.plans.map((p) => ({
      ...p,
      rev: 0,
      audience: 'everyone',
      seen_by: 'trip',
      added_by: THEM,
      note: '',
      people: [THEM],
      unanswered: [],
      hunt_days: [{ user_id: THEM, days: p.hunt_days }],
    })),
    private_spots: [],
    now: follow.status ? [{ ...follow.status, user_id: THEM }] : [],
    home_by: follow.home_by,
    contact: follow.contact ?? { phone: '', vehicle: '', tag: '' },
    question: null,
    phone_said_home: null,
    followers: [],
  };
}

/** The runs of days with the same plans. The trip's own page also parts the last day, which has no night to plan. */
export function followStops(trip: TripDto): readonly Stop[] {
  const plansIn = (s: Stop): string =>
    [...s.hunts.flatMap((h) => [h.plan, ...h.pins]), ...s.pins, ...s.stays].map((p) => p.id).join(',');
  return stopsOf(trip, THEM).reduce<Stop[]>((merged, stop) => {
    const before = merged.at(-1);
    if (!before || plansIn(before) !== plansIn(stop)) return [...merged, stop];
    return [...merged.slice(0, -1), { ...before, to: stop.to, days: [...before.days, ...stop.days] }];
  }, []);
}

/** The areas of a followed trip, each once: "Lake Seminole WMA and Silver Lake WMA". */
export const followAreas = (follow: Pick<FollowDto, 'plans'>): string =>
  listNames([...new Set(follow.plans.flatMap((p) => p.hunt?.location_name ?? p.public_land?.name ?? []))]);

/** "Sam also has plans that aren’t shown here, in Silver Lake WMA."; null when they hide none. */
export function privateWords(follow: Pick<FollowDto, 'person' | 'private_areas'>): string | null {
  if (follow.private_areas.length === 0) return null;
  const first = firstName(follow.person);
  const areas = [...new Set(follow.private_areas.filter((a) => a !== null))];
  return `${first} also has plans that aren’t shown here${areas.length === 0 ? '' : `, in ${listNames(areas)}`}.`;
}

/** How the person is, at the top of the page. */
export interface FollowNow {
  readonly tone: 'plain' | 'home' | 'overdue' | 'told';
  readonly title: string;
  readonly lines: readonly string[];
  /** Once they are late: the last word of them. */
  readonly last: Clue | null;
}

export function followNow(follow: FollowDto, now: Date): FollowNow {
  const { status, home_by: homeBy } = follow;
  const first = firstName(follow.person);
  const time = (iso: string): string => tripClock(iso, now);
  // An alarm may have ended with it: the page says why nothing was heard before.
  const waited = status?.received_at ? [noSignalWords(first, status.received_at, now)] : [];
  if (status && isBack(status.state)) {
    const said = status.heard
      ? `${status.heard.name} said so.`
      : status.by_phone
        ? `${first}’s phone noticed it by itself.`
        : null;
    return {
      tone: 'home',
      title: status.state === 'home' ? `${first} is home safe` : `${first} didn’t go`,
      lines: [
        ...(status.since === null ? [] : [`Since ${tripMoment(status.since, now)}.`]),
        ...(said ? [said] : []),
        ...waited,
      ],
      last: null,
    };
  }
  if (status?.late) return lateNow(follow, status, status.late, first, now);
  const line = personLine(status, now);
  const goingHome = status?.place?.kind === 'home';
  return {
    tone: 'plain',
    title: status?.state ? line.where : `${first} hasn’t checked in yet`,
    lines: [
      ...(line.when ? [line.when] : []),
      ...waited,
      ...(homeBy !== null && !goingHome && Date.parse(homeBy) > now.getTime() ? [`Home by ${time(homeBy)}`] : []),
      ...(line.vehicle ? [line.vehicle] : []),
    ],
    last: null,
  };
}

function lateNow(
  follow: FollowDto,
  status: NonNullable<FollowDto['status']>,
  late: NonNullable<TripStatusDto['late']>,
  first: string,
  now: Date,
): FollowNow {
  const time = (iso: string): string => tripClock(iso, now);
  const asked = [late.asked_at, late.overdue_at].flatMap((at) => (at === null ? [] : [time(at)]));
  const expected = `${first} expected to be ${dueBack(late)} by ${time(late.at)} and hasn’t checked in.`;
  const told = late.told_at !== null;
  const next =
    told || follow.tells_at === null
      ? ''
      : ` If there’s still no answer at ${time(follow.tells_at)}, ${follow.gets_notices ? 'we’ll tell you' : 'this page will say so'}.`;
  const askedWords =
    asked.length === 0
      ? ''
      : told
        ? ` We asked ${first} at ${asked.join(' and ')} and got no answer.`
        : ` We’ve asked ${first}${asked.length > 1 ? ' twice' : ''}.`;
  return {
    tone: told ? 'told' : 'overdue',
    title: told ? `${first} is ${overdueFor(late, now)} overdue` : `${first} is overdue`,
    lines: [
      `${expected}${askedWords}${next}`,
      late.phone_home_at
        ? `${first}’s phone got home at ${time(late.phone_home_at)}, but nobody has heard from ${first}. Try the steps below first.`
        : 'Phones often have no signal out there, so try the steps below first.',
    ],
    last: lastClue(first, status, now),
  };
}

/** A sentence with the part to read out in bold. */
export interface Said {
  readonly before: string;
  readonly strong: string;
  readonly after: string;
}

/** What to tell 911: where the person was last and what they drive. */
export interface TellWords {
  /** "Seminole County, Georgia"; null when it isn't known. */
  readonly county: string | null;
  /** Null when they never said where they were. */
  readonly last: Said | null;
  readonly vehicle: Said | null;
}

export function tellWords(follow: FollowDto, now: Date): TellWords {
  const county = countyWords(follow.counties);
  return {
    county: county ? `${county}, Georgia` : null,
    last: lastSaid(follow, now),
    vehicle: vehicleSaid(follow),
  };
}

function lastSaid({ person, status, plans }: FollowDto, now: Date): Said | null {
  const first = firstName(person);
  if (!status) return null;
  const phone = status.late?.search?.phone;
  const { place, state } = status;
  // Where they were heading says nothing of where the phone was.
  const inArea =
    state === 'arrived' && place?.area && place.kind !== 'private' && place.area !== place.name
      ? `, in ${place.area}`
      : '';
  if (phone) {
    return {
      before: `${first}’s phone was last at `,
      strong: coordinates(phone),
      after: ` at ${tripClock(phone.at, now)}${inArea}.`,
    };
  }
  if (place === null || (state !== 'arrived' && state !== 'leaving')) return null;
  const at = status.since === null ? '' : `, at ${tripClock(status.since, now)}`;
  if (place.kind === 'home') return { before: `${first} was last on the way `, strong: 'home', after: `${at}.` };
  const spot = plans.find((p) => p.id === place.item_id)?.spot ?? null;
  const where = !spot
    ? placeWords(place)
    : spot.radius_m === null
      ? `${placeWords(place)}, ${coordinates(spot)}`
      : `${placeWords(place)}, within ${radiusLabel(spot.radius_m)} of ${coordinates(spot)}`;
  return {
    before: state === 'arrived' ? `${first} was last at ` : `${first} was last on the way to `,
    strong: where,
    after: `${inArea}${at}.`,
  };
}

function vehicleSaid({ status, contact }: FollowDto): Said | null {
  const looks = [contact?.vehicle ?? '', contact?.tag ? `tag ${contact.tag}` : ''].filter(Boolean).join(', ');
  const vehicle = status?.vehicle ?? null;
  const where = vehicle
    ? `last at ${placeWords(vehicle.place)}${vehicle.spot ? `, ${coordinates(vehicle.spot)}` : ''}`
    : '';
  if (looks) return { before: 'The vehicle: ', strong: looks, after: where ? `, ${where}.` : '.' };
  return where ? { before: 'The vehicle was ', strong: where, after: '.' } : null;
}

// ---------------------------------------------------------------------------
// For the person who is followed
// ---------------------------------------------------------------------------

/** What a follower is called in a sentence: a friend by first name, anyone else as this user named them. */
export const followerName = (f: Pick<TripFollowerDto, 'friend' | 'name'>): string =>
  f.friend ? firstName(f.name) : f.name;

/** The names of those who read what this user says on the trip: every follower. */
export const followerNames = (trip: Pick<TripDto, 'followers'>): string[] => trip.followers.map(followerName);

/** Those of them who get an email when this user is overdue. */
export const followersTold = (trip: Pick<TripDto, 'followers'>): string[] =>
  trip.followers.filter((f) => (f.friend !== null || f.email !== null) && !f.emails_stopped).map(followerName);

/** Under a follower's name: "mom@example.org · not opened yet", "Friend on this site · opened Dec 27". */
export function followerAbout(f: TripFollowerDto, now: Date): string {
  const kind = f.friend ? 'Friend on this site' : (f.email ?? 'Private link');
  const opened = f.opened_at === null ? 'not opened yet' : `last opened ${tripClock(f.opened_at, now)}`;
  return [kind, opened, ...(f.emails_stopped ? ['stopped the emails'] : [])].join(' · ');
}
