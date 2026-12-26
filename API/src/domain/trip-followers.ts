/**
 * Following from home (trips, stage 2): someone who isn't going sees one member's own part of a trip, by a private link or
 * as a friend on the site. Pure. `followedTrip` is the only way any of it reaches them: no other member's name, no message,
 * no note, no name of the trip, and where a phone was only once its person is 3 hours overdue.
 * Plan: docs/history/2026-12-trips-2-check-ins.md, section 6.
 */
import type { DayRange } from './mark-days.js';
import { DUE_STEP, tellsAt } from './trip-due.js';
import {
  easternMoment,
  easternTime,
  FOLLOWERS_KEPT_DAYS,
  isBack,
  sayerName,
  visiblePlace,
  type PlaceState,
  type TripEventState,
  type TripLine,
  type VisiblePlace,
} from './trip-events.js';
import {
  addDays,
  daysOnHunt,
  dueIn,
  goingMember,
  logLines,
  memberDates,
  peopleOn,
  statusIn,
  stayOn,
  tripMarkKey,
  whereIs,
  type TripContact,
  type TripFollowerState,
  type TripHuntState,
  type TripItemKind,
  type TripItemState,
  type TripState,
  type VisibleStatus,
} from './trips.js';

const DAY_MS = 24 * 60 * 60_000;

// ---------------------------------------------------------------------------
// Whether a follower may still look
// ---------------------------------------------------------------------------

/**
 * When a trip's followers stop seeing it: a week after everyone is home safe. When nobody checked in and nobody gave a time
 * to be home, nobody will say so: then a week after the last day. Null while it is open.
 */
export function followersUntil(trip: TripState): string | null {
  if (trip.endedAt !== null) return new Date(Date.parse(trip.endedAt) + FOLLOWERS_KEPT_DAYS * DAY_MS).toISOString();
  const going = trip.members.filter((m) => m.status === 'going');
  if (going.some((m) => statusIn(trip, m.user.id) !== null || dueIn(trip, m.user.id) !== null)) return null;
  const last = going.map((m) => memberDates(trip, m).to).reduce((a, b) => (a > b ? a : b), trip.to);
  return easternMoment(addDays(last, FOLLOWERS_KEPT_DAYS + 1), 0).toISOString();
}

export function followersOver(trip: TripState, now: Date): boolean {
  const until = followersUntil(trip);
  return until !== null && until <= now.toISOString();
}

/** Whether a follower counts: not a friend who isn't one any more, nor one who came along after all (a member hears it all). */
export const stillFollows = (trip: TripState, follower: TripFollowerState): boolean =>
  follower.works &&
  goingMember(trip, follower.userId) !== null &&
  (follower.friend === null || goingMember(trip, follower.friend.id) === null);

export const maySeeNow = (trip: TripState, follower: TripFollowerState, now: Date): boolean =>
  stillFollows(trip, follower) && !followersOver(trip, now);

/** A page looks every minute: that it is open is written down this often at most. */
const OPENED_EVERY_MS = 60 * 60_000;

/** Whether to write down that a follower opened the page. */
export const opensAnew = (lastOpenedAt: string | null, now: Date): boolean =>
  lastOpenedAt === null || now.getTime() - Date.parse(lastOpenedAt) >= OPENED_EVERY_MS;

/** By email (a friend, or someone whose address the member gave, until they stop the emails) or on a friend's phone. */
const getsNotices = (f: TripFollowerState): boolean =>
  f.byPhone || ((f.email !== null || f.friend !== null) && !f.emailsStopped);

/** The followers of a member who are told what happens. */
export const followersTold = (trip: TripState, userId: string): TripFollowerState[] =>
  trip.followers.filter((f) => f.userId === userId && getsNotices(f) && stillFollows(trip, f));

/** Nobody hears about this person: they are the only one on the trip, and nobody follows them from home. */
export const isAlone = (trip: TripState, userId: string): boolean =>
  followersTold(trip, userId).length === 0 && !trip.members.some((m) => m.status === 'going' && m.user.id !== userId);

/** Whether a follower may say that they heard from the person: once the others were told, 3 hours after the time. */
export const mayHaveHeard = (trip: TripState, userId: string): boolean => dueIn(trip, userId)?.step === DUE_STEP.told;

// ---------------------------------------------------------------------------
// What they see
// ---------------------------------------------------------------------------

/** A plan this person is on, without who else is, who added it or its note. */
export interface FollowedPlan {
  readonly id: number;
  readonly kind: TripItemKind;
  readonly hunt: TripHuntState | null;
  readonly spot: { readonly lat: number; readonly lon: number; readonly radiusM: number | null } | null;
  readonly name: string;
  readonly publicLandId: number | null;
  readonly landName: string | null;
  readonly county: string | null;
  /** A pin's days; null = all of the person's. */
  readonly days: readonly DayRange[] | null;
  /** For a hunt: the person's days on it. */
  readonly huntDays: readonly DayRange[];
}

/** One line about the person. `by` is them or nobody: `follower` and `sayerName` say the rest without a name. */
export interface FollowedLine extends TripLine {
  readonly id: number;
  readonly at: string;
  /** When it got here, if their phone had no signal at the tap; else null. */
  readonly receivedAt: string | null;
}

export interface FollowedTrip {
  /** The person's whole name. */
  readonly person: string;
  /** What this follower is called on the trip. */
  readonly you: string;
  /** The person's own dates. */
  readonly from: string;
  readonly to: string;
  /** When everyone was home safe. */
  readonly endedAt: string | null;
  readonly status: Omit<VisibleStatus, 'userId'> | null;
  readonly homeBy: string | null;
  /** While they are late: when the others and this follower are told if nobody answers. */
  readonly tellsAt: string | null;
  /** How to reach them and what they drive; null once they are home. */
  readonly contact: TripContact | null;
  /** The Georgia counties to name to 911, from what this follower may see; empty when they aren't known. */
  readonly counties: readonly string[];
  readonly plans: readonly FollowedPlan[];
  /** The areas (null: none) of plans the person keeps to themself, and nothing else of them. */
  readonly privateAreas: readonly (string | null)[];
  readonly lines: readonly FollowedLine[];
  readonly canSayHeard: boolean;
  /** Whether this follower gets emails or notifications: the page says "we'll tell you" only then. */
  readonly getsNotices: boolean;
}

/** What the store loads beside the trip for its followers. */
export interface FollowedMore {
  /** Lines of the log: the whole of it for the page. */
  readonly events: readonly TripEventState[];
  /** The Georgia counties of each plan, by its id. */
  readonly counties: ReadonlyMap<number, readonly string[]>;
}

/** The person in the lines a follower gets: no id of anyone goes out. */
const THEM = 'them';
/** More counties than this help nobody on the phone with 911. */
const MAX_COUNTIES = 3;

/** One member's part of the trip as this follower may see it; null when they may not any more (`maySeeNow`). */
export function followedTrip(
  trip: TripState,
  follower: TripFollowerState,
  { events, counties }: FollowedMore,
  now: Date,
): FollowedTrip | null {
  const person = goingMember(trip, follower.userId);
  if (!person || !maySeeNow(trip, follower, now)) return null;
  const id = person.user.id;
  const mine = trip.items.filter((i) => peopleOn(trip, i).includes(id));
  const shown = mine.filter(followersSee);
  const hidden = new Set(trip.items.filter((i) => !followersSee(i)).map((i) => i.id));
  const show = (place: PlaceState): VisiblePlace =>
    visiblePlace(
      place,
      // As it was when it was said, and as its plan is now: hiding a pin hides it in what was said before.
      (place.people === null || place.seenBy !== 'me') && (place.itemId === null || !hidden.has(place.itemId)),
    );

  const seen = whereIs(trip, person, show, true);
  let status: FollowedTrip['status'] = null;
  if (seen) {
    const { userId: _, ...where } = seen;
    const heard = statusIn(trip, id)?.heard;
    status = {
      ...where,
      // Never which other member said it, nor a note beside the vehicle ("ask Dale for the key").
      heard: heard ? { by: null, name: sayerName(sayerFor(heard, follower)), at: heard.at } : null,
      vehicle: where.vehicle && { ...where.vehicle, note: '' },
    };
  }
  const home = isBack(status?.state ?? null);
  const due = dueIn(trip, id);
  const stay = stayOn(trip, id, easternTime(now).day);
  const dates = memberDates(trip, person);
  return {
    person: person.user.name,
    you: follower.name,
    from: dates.from,
    to: dates.to,
    endedAt: trip.endedAt,
    status,
    homeBy: person.homeBy,
    tellsAt: due && due.step >= DUE_STEP.overdue ? tellsAt(due) : null,
    contact: home ? null : person.contact,
    counties: home
      ? []
      : (status?.late?.search?.counties ??
        countiesNear(
          [status?.place?.itemId, status?.vehicle?.place.itemId, stay && followersSee(stay) ? stay.id : null],
          shown,
          counties,
        )),
    plans: shown.map((item) => followedPlan(trip, item, id, dates)),
    privateAreas: mine.filter((i) => !followersSee(i)).map((i) => i.landName),
    lines: linesFor(events, follower, person.joinedAt ?? '', show),
    canSayHeard: mayHaveHeard(trip, id),
    getsNotices: getsNotices(follower),
  };
}

/** A plan for everyone, or one its owner doesn't keep to themself. */
const followersSee = (item: TripItemState): boolean => item.audience === 'everyone' || item.seenBy !== 'me';

function followedPlan(trip: TripState, item: TripItemState, userId: string, dates: DayRange): FollowedPlan {
  const { hunt } = item;
  return {
    id: item.id,
    kind: item.kind,
    hunt,
    spot: item.lat !== null && item.lon !== null ? { lat: item.lat, lon: item.lon, radiusM: item.radiusM } : null,
    name: item.name,
    publicLandId: item.publicLandId,
    landName: item.landName,
    county: item.county,
    days: item.days,
    huntDays: hunt ? daysOnHunt(trip.marks.get(tripMarkKey(userId, hunt.id))?.days ?? null, hunt, dates) : [],
  };
}

/** The counties of where they are or sleep, else of all their plans when those are few. */
function countiesNear(
  itemIds: readonly (number | null | undefined)[],
  plans: readonly TripItemState[],
  counties: ReadonlyMap<number, readonly string[]>,
): readonly string[] {
  const near = itemIds
    .map((id) => (id === null || id === undefined ? [] : (counties.get(id) ?? [])))
    .find((c) => c.length > 0);
  if (near) return near;
  const all = [...new Set(plans.flatMap((p) => counties.get(p.id) ?? []))].sort();
  return all.length <= MAX_COUNTIES ? all : [];
}

/** Whoever else said something, as this follower may know them: themself by name, any other without one. */
const sayerFor = (e: TripEventState, follower: TripFollowerState): Pick<TripLine, 'by' | 'follower'> => ({
  by: null,
  follower: e.follower && { name: e.follower.id === follower.id ? follower.name : null },
});

/** The lines about the person since they joined, but not that the site asked them. */
function linesFor(
  events: readonly TripEventState[],
  follower: TripFollowerState,
  joinedAt: string,
  show: (place: PlaceState) => VisiblePlace,
): FollowedLine[] {
  const theirs = events.filter(
    (e) => e.about.id === follower.userId && e.kind !== 'asked' && e.kind !== 'message' && e.createdAt >= joinedAt,
  );
  const byId = new Map(theirs.map((e) => [e.id, e]));
  return logLines(theirs, show).flatMap((line) => {
    const e = byId.get(line.id);
    if (!e) return [];
    const about = { id: THEM, name: line.about.name };
    return [
      {
        id: line.id,
        kind: line.kind,
        about,
        ...(line.by?.id === line.about.id ? { by: about, follower: null } : sayerFor(e, follower)),
        byPhone: line.byPhone,
        place: line.place,
        from: line.from,
        backBy: line.backBy,
        at: line.at,
        receivedAt: line.receivedAt,
      },
    ];
  });
}
