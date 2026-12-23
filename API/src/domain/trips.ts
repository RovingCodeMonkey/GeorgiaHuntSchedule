/**
 * Trips (stage 1): a trip's people, its plans (hunts and pins), who sees them and who may change them.
 * Pure: the store loads a `TripState` and these functions decide. Every route answers through
 * `visibleTrip`, so a thing a viewer may not see is left out of the answer, never sent with a flag.
 * Personal data: never audited. Shared design: docs/plans/2026-12-trips/README.md.
 */
import { z } from 'zod';
import { DayRangesSchema, fitDays, huntDays, intersectDays, normalizeDays, type DayRange } from './mark-days.js';

export const TRIP_ROLES = ['maker', 'editor', 'member'] as const;
export type TripRole = (typeof TRIP_ROLES)[number];

/** `invited` waits for an answer; `declined` and `left` are kept only so a second invite can be told apart. */
export const TRIP_MEMBER_STATUSES = ['invited', 'going', 'declined', 'left'] as const;
export type TripMemberStatus = (typeof TRIP_MEMBER_STATUSES)[number];

/** Who a plan is for: everyone on the trip, some of them (named), or one person. */
export const TRIP_AUDIENCES = ['everyone', 'some', 'one'] as const;
export type TripAudience = (typeof TRIP_AUDIENCES)[number];

/** Who may see a plan for some or one: everyone on the trip (and followers), only followers, or only its people. */
export const TRIP_SEEN_BY = ['trip', 'followers', 'me'] as const;
export type TripSeenBy = (typeof TRIP_SEEN_BY)[number];

/** Where a member sleeps: the trip's camp, a place of their own (a pin), or not staying the night. */
export const TRIP_STAYS = ['camp', 'own', 'none'] as const;
export type TripStay = (typeof TRIP_STAYS)[number];

/** Places to stay (filled on the map). */
export const TRIP_STAY_KINDS = ['tent', 'rv', 'hotel', 'cabin'] as const;
/** Places to be (outlined on the map). */
export const TRIP_SPOT_KINDS = ['spot', 'hike', 'parking', 'meet'] as const;
export const TRIP_PIN_KINDS = [...TRIP_STAY_KINDS, ...TRIP_SPOT_KINDS] as const;
export type TripPinKind = (typeof TRIP_PIN_KINDS)[number];
/** Whether a plan of this kind is a place to stay. */
export const isStayKind = (kind: string): boolean => (TRIP_STAY_KINDS as readonly string[]).includes(kind);
/** A plan's kind: a hunt from the site, or a pin. */
export type TripItemKind = 'hunt' | TripPinKind;

/** A general area's sizes, from its middle to its edge: ¼, ½, 1 and 2 miles. */
export const TRIP_AREA_RADII_M = [402, 805, 1609, 3219] as const;

export const MAX_TRIP_PEOPLE = 20;
export const MAX_TRIP_ITEMS = 100;
export const MAX_TRIP_DAYS = 60;
/** A member's own dates may start this many days before the trip, or end this many after it. */
export const MAX_OWN_DATES_SPREAD = 30;
/** Trips one user made that haven't ended. */
export const MAX_OPEN_TRIPS = 50;
export const MAX_TRIP_NAME = 80;
export const MAX_PIN_NAME = 60;
export const MAX_TRIP_NOTE = 300;
/** Hunts one new trip may start with. */
export const MAX_NEW_TRIP_HUNTS = 50;
/** Past trips the list shows. */
export const MAX_LISTED_PAST_TRIPS = 50;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days from `from` to `to`, inclusive. */
export function dayCount(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
}

/** The ISO day `n` days after `day` (before, for a negative `n`). */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Bodies
// ---------------------------------------------------------------------------

const Name = z.string().trim().min(1, { error: 'Give the trip a name' }).max(MAX_TRIP_NAME);
const Note = z.string().trim().max(MAX_TRIP_NOTE);
const UserId = z.string().trim().min(1).max(100);
const Rev = z.number().int().nonnegative();

const TripDatesSchema = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((d) => d.from <= d.to, { error: '"from" must not be after "to"' })
  .refine((d) => dayCount(d.from, d.to) <= MAX_TRIP_DAYS, {
    error: `A trip can be at most ${String(MAX_TRIP_DAYS)} days`,
  });

/**
 * POST /api/trips. Hunts are marked Going for their maker; `days` narrows a hunt's days inside the trip. `note` goes
 * to the friends invited.
 */
export const TripCreateBodySchema = z
  .object({
    name: Name,
    from: z.iso.date(),
    to: z.iso.date(),
    hunts: z
      .array(z.object({ hunt_id: z.number().int().positive(), days: DayRangesSchema.optional() }))
      .max(MAX_NEW_TRIP_HUNTS)
      .default([]),
    invite: z
      .array(UserId)
      .max(MAX_TRIP_PEOPLE - 1)
      .optional(),
    note: Note.optional(),
  })
  .superRefine((b, ctx) => {
    const dates = TripDatesSchema.safeParse({ from: b.from, to: b.to });
    if (!dates.success)
      for (const issue of dates.error.issues) ctx.addIssue({ code: 'custom', message: issue.message });
  });
export type TripCreateBody = z.infer<typeof TripCreateBodySchema>;

/** PATCH /api/trips/:id (editors): `rev` is the trip's `rev` the change was made on. */
export const TripPatchBodySchema = z
  .object({ rev: Rev, name: Name.optional(), from: z.iso.date().optional(), to: z.iso.date().optional() })
  .refine((b) => b.name !== undefined || b.from !== undefined || b.to !== undefined, { error: 'Nothing to change' });
export type TripPatchBody = z.infer<typeof TripPatchBodySchema>;

const SpotSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  /** A general area's radius in metres (one of `TRIP_AREA_RADII_M`); absent for an exact spot. */
  radius_m: z
    .number()
    .int()
    .refine((r) => (TRIP_AREA_RADII_M as readonly number[]).includes(r), { error: 'Pick ¼, ½, 1 or 2 miles' })
    .optional(),
});

const AudienceFields = {
  audience: z.enum(TRIP_AUDIENCES),
  /** For `some`: who else is on it (the person adding it always is). */
  people: z.array(UserId).max(MAX_TRIP_PEOPLE).optional(),
  seen_by: z.enum(TRIP_SEEN_BY).optional(),
};

/** POST /api/trips/:id/items: a hunt, or a pin. A pin's place travels only in the body, never a URL. */
export const TripItemBodySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('hunt'), hunt_id: z.number().int().positive(), ...AudienceFields, note: Note.optional() }),
  z.object({
    kind: z.enum(TRIP_PIN_KINDS),
    spot: SpotSchema,
    name: z.string().trim().max(MAX_PIN_NAME).optional(),
    note: Note.optional(),
    /** Nights or days it is for (inside the trip, or a member's own dates); absent = all of them. */
    days: DayRangesSchema.optional(),
    ...AudienceFields,
  }),
]);
export type TripItemBody = z.infer<typeof TripItemBodySchema>;

/** PATCH /api/trips/:id/items/:itemId: `rev` is the plan's `rev` the change was made on. */
export const TripItemPatchBodySchema = z.object({
  rev: Rev,
  kind: z.enum(TRIP_PIN_KINDS).optional(),
  spot: SpotSchema.optional(),
  name: z.string().trim().max(MAX_PIN_NAME).optional(),
  note: Note.optional(),
  days: DayRangesSchema.nullable().optional(),
  audience: z.enum(TRIP_AUDIENCES).optional(),
  people: z.array(UserId).max(MAX_TRIP_PEOPLE).optional(),
  seen_by: z.enum(TRIP_SEEN_BY).optional(),
});
export type TripItemPatchBody = z.infer<typeof TripItemPatchBodySchema>;

export const TripItemDeleteBodySchema = z.object({ rev: Rev });

/** PUT /api/trips/:id/items/:itemId/me: this person is in for a plan, or takes themselves off it. */
export const TripItemMeBodySchema = z.object({ on: z.boolean() });

/**
 * PUT /api/trips/:id/me: join (with own dates, where they stay and the hunts they are in for),
 * decline an invite, or leave. Members already going change their dates, stay or hunts the same way.
 */
export const TripMeBodySchema = z
  .object({
    status: z.enum(['going', 'declined', 'left']),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    stay: z.enum(TRIP_STAYS).optional(),
    /** Hunt plans (item ids) they are in for; the trip's other hunt plans for everyone count as unticked. */
    hunts: z.array(z.number().int().positive()).max(MAX_TRIP_ITEMS).optional(),
    note: Note.optional(),
  })
  .refine((b) => b.from === undefined || b.to === undefined || b.from <= b.to, {
    error: '"from" must not be after "to"',
  });
export type TripMeBody = z.infer<typeof TripMeBodySchema>;

/** POST /api/trips/:id/invites: `note` goes to the friends invited, on the page where they answer. */
export const TripInviteBodySchema = z.object({
  user_ids: z.array(UserId).min(1).max(MAX_TRIP_PEOPLE),
  note: Note.optional(),
});

/** PATCH /api/trips/:id/people/:userId (the maker): let someone edit the trip, or not. */
export const TripPersonBodySchema = z.object({ can_edit: z.boolean() });

export const TripIdParamSchema = z.object({ tripId: z.coerce.number().int().positive() });
export const TripItemParamSchema = TripIdParamSchema.extend({ itemId: z.coerce.number().int().positive() });
export const TripPersonParamSchema = TripIdParamSchema.extend({ userId: UserId });
export const TripChangesQuerySchema = z.object({ after: z.coerce.number().int().nonnegative() });

// ---------------------------------------------------------------------------
// State, as the store loads it
// ---------------------------------------------------------------------------

export interface TripPerson {
  readonly id: string;
  readonly name: string;
  readonly image: string | null;
}

export interface TripMemberState {
  readonly user: TripPerson;
  readonly role: TripRole;
  readonly status: TripMemberStatus;
  readonly invitedBy: string | null;
  /** ISO timestamp. */
  readonly invitedAt: string;
  /** While invited: what the person who asked them wrote. Once going: their own. */
  readonly note: string;
  /** Own dates; null = the trip's. */
  readonly from: string | null;
  readonly to: string | null;
  readonly stay: TripStay;
  /** ISO timestamp; null while invited. */
  readonly joinedAt: string | null;
}

export interface TripHuntState {
  readonly id: number;
  readonly seasonStartYear: number;
  readonly publicLandId: number | null;
  /** Which side of the search the hunt is on (a public land, or statewide and zone seasons). */
  readonly locationType: string;
  readonly locationName: string;
  readonly animal: string;
  readonly weaponType: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
}

export interface TripItemState {
  readonly id: number;
  readonly addedBy: string;
  readonly audience: TripAudience;
  readonly kind: TripItemKind;
  readonly hunt: TripHuntState | null;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly radiusM: number | null;
  readonly name: string;
  readonly note: string;
  readonly publicLandId: number | null;
  /** The area's name, when the plan is in one (a hunt's land, or the land under a pin). */
  readonly landName: string | null;
  readonly county: string | null;
  readonly seenBy: TripSeenBy;
  readonly rev: number;
  /** For `some` and `one`: who is on it. For `everyone`: who answered (in, or took themselves off). */
  readonly people: readonly { readonly userId: string; readonly on: boolean }[];
  /** A pin's days; null = all of the trip (or its people's own dates). */
  readonly days: readonly DayRange[] | null;
}

export interface TripState {
  readonly id: number;
  readonly ownerId: string;
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly endedAt: string | null;
  readonly rev: number;
  readonly planRev: number;
  /** The `rev` of the last change to the name or dates (a stale PATCH is refused against it). */
  readonly infoRev: number;
  readonly members: readonly TripMemberState[];
  readonly items: readonly TripItemState[];
  /** Members' marks on the trip's hunts: `${userId}\u0000${huntId}` → status and days (null = the whole hunt). */
  readonly marks: ReadonlyMap<string, { readonly status: string; readonly days: readonly DayRange[] | null }>;
}

export const tripMarkKey = (userId: string, huntId: number): string => `${userId}\u0000${String(huntId)}`;

// ---------------------------------------------------------------------------
// Who changes what
// ---------------------------------------------------------------------------

/** The member row of a user who is going, or null. */
export function goingMember(trip: TripState, userId: string): TripMemberState | null {
  return trip.members.find((m) => m.user.id === userId && m.status === 'going') ?? null;
}

export function canEditTrip(member: TripMemberState | null): boolean {
  return member !== null && (member.role === 'maker' || member.role === 'editor');
}

/** Who may change or remove a plan: a plan for everyone, editors; any other, the one who added it. */
export function canChangeItem(member: TripMemberState | null, item: TripItemState): boolean {
  if (member === null) return false;
  return item.audience === 'everyone' ? canEditTrip(member) : item.addedBy === member.user.id;
}

/** Who may add a plan of this audience: everyone, editors; some or one, any member. */
export function canAddItem(member: TripMemberState | null, audience: TripAudience): boolean {
  if (member === null) return false;
  return audience === 'everyone' ? canEditTrip(member) : true;
}

export const canInvite = canEditTrip;

/** Who may let others edit, remove a person, or delete the trip. */
export function isMaker(member: TripMemberState | null): boolean {
  return member?.role === 'maker';
}

// ---------------------------------------------------------------------------
// Days
// ---------------------------------------------------------------------------

/** A member's own dates (the trip's when they set none). */
export function memberDates(trip: Pick<TripState, 'from' | 'to'>, member: TripMemberState): DayRange {
  return { from: member.from ?? trip.from, to: member.to ?? trip.to };
}

/**
 * The days a member is on a hunt: their mark's days (the whole hunt when it has none, as `fitDays` reads it)
 * inside their own dates. Empty for an undated hunt or one outside their dates.
 */
export function daysOnHunt(
  markDays: readonly DayRange[] | null,
  hunt: Pick<TripHuntState, 'startDate' | 'endDate'>,
  dates: DayRange,
): DayRange[] {
  const whole = huntDays(hunt.startDate, hunt.endDate);
  if (whole === null) return [];
  const own = fitDays(markDays ?? [], hunt.startDate, hunt.endDate) ?? whole;
  return intersectDays(own, [dates]);
}

/**
 * The days someone gets on a trip's hunt when they join or say they are in: the days the others are on it
 * (`others`), inside their own dates. With nobody on it yet, the whole hunt inside them. Empty for an undated hunt.
 */
export function joiningDays(
  others: readonly DayRange[],
  start: string | null,
  end: string | null,
  dates: DayRange,
): DayRange[] {
  const theirs = normalizeDays(others);
  return intersectDays(theirs.length > 0 ? theirs : (huntDays(start, end) ?? []), [dates]);
}

/** True when own dates stay within `MAX_OWN_DATES_SPREAD` days of the trip's. */
export function ownDatesFit(trip: Pick<TripState, 'from' | 'to'>, dates: DayRange): boolean {
  return (
    dates.from <= dates.to &&
    dates.from >= addDays(trip.from, -MAX_OWN_DATES_SPREAD) &&
    dates.to <= addDays(trip.to, MAX_OWN_DATES_SPREAD)
  );
}

/** "Seminole and Silver Lake", "Seminole, Silver Lake and 2 more": a new trip's name from its places. */
export function tripName(places: readonly string[]): string {
  const unique = [...new Set(places.map((p) => p.trim()).filter((p) => p.length > 0))];
  const [first, second, third] = unique;
  if (first === undefined) return 'New trip';
  if (second === undefined) return first.slice(0, MAX_TRIP_NAME);
  if (third === undefined || unique.length === 3) {
    const last = unique.at(-1) ?? second;
    const named = unique.length === 3 ? `${first}, ${second} and ${last}` : `${first} and ${second}`;
    if (named.length <= MAX_TRIP_NAME) return named;
  }
  return `${first} and ${String(unique.length - 1)} more`.slice(0, MAX_TRIP_NAME);
}

// ---------------------------------------------------------------------------
// Who is on a plan
// ---------------------------------------------------------------------------

/**
 * The members in for a plan:
 * - for everyone: every member going, except those who took themselves off; for a hunt, only those whose own
 *   mark on it is Going; for a place to stay, those staying elsewhere only when they said they are in for it;
 * - for some or one: the people named on it who are going.
 */
export function peopleOn(trip: TripState, item: TripItemState): string[] {
  const going = trip.members.filter((m) => m.status === 'going').map((m) => m.user.id);
  if (item.audience !== 'everyone') {
    const named = new Set(item.people.filter((p) => p.on).map((p) => p.userId));
    return going.filter((id) => named.has(id));
  }
  const answers = new Map(item.people.map((p) => [p.userId, p.on]));
  const elsewhere = new Set(trip.members.filter((m) => m.stay !== 'camp').map((m) => m.user.id));
  return going.filter((id) => {
    if (answers.get(id) === false) return false;
    if (item.hunt !== null) return trip.marks.get(tripMarkKey(id, item.hunt.id))?.status === 'going';
    return !isStayKind(item.kind) || !elsewhere.has(id) || answers.get(id) === true;
  });
}

/** The days the people on a hunt (other than `except`) are there, each inside their own dates. */
export function othersDaysOnHunt(trip: TripState, item: TripItemState, except: string): DayRange[] {
  const hunt = item.hunt;
  if (hunt === null) return [];
  return peopleOn(trip, item)
    .filter((id) => id !== except)
    .flatMap((id) => {
      const member = goingMember(trip, id);
      if (!member) return [];
      return daysOnHunt(trip.marks.get(tripMarkKey(id, hunt.id))?.days ?? null, hunt, memberDates(trip, member));
    });
}

/** Members who haven't answered a hunt plan for everyone ("Dale added a hunt: are you in?"). */
export function unanswered(trip: TripState, item: TripItemState): string[] {
  if (item.audience !== 'everyone' || item.hunt === null) return [];
  const hunt = item.hunt;
  const answered = new Set(item.people.map((p) => p.userId));
  return trip.members
    .filter((m) => m.status === 'going')
    .map((m) => m.user.id)
    .filter((id) => !answered.has(id) && trip.marks.get(tripMarkKey(id, hunt.id))?.status !== 'going');
}

// ---------------------------------------------------------------------------
// Who sees what
// ---------------------------------------------------------------------------

export interface TripViewer {
  readonly userId: string;
}

export interface VisiblePerson {
  readonly user: TripPerson;
  readonly role: TripRole;
  readonly status: 'invited' | 'going';
  readonly from: string | null;
  readonly to: string | null;
  readonly stay: TripStay;
  /** Someone invited: the note that came with the invite, for them and whoever wrote it (else empty). */
  readonly note: string;
  /** Who asked them, and when, while they haven't answered. */
  readonly invitedBy: TripPerson | null;
  readonly invitedAt: string | null;
  readonly joinedAt: string | null;
}

export interface VisiblePlan {
  readonly id: number;
  readonly rev: number;
  readonly kind: TripItemKind;
  readonly audience: TripAudience;
  readonly seenBy: TripSeenBy;
  readonly addedBy: string;
  readonly hunt: TripHuntState | null;
  readonly spot: { readonly lat: number; readonly lon: number; readonly radiusM: number | null } | null;
  readonly name: string;
  readonly note: string;
  readonly publicLandId: number | null;
  readonly landName: string | null;
  readonly county: string | null;
  readonly days: readonly DayRange[] | null;
  /** Who is in for it (going members only). */
  readonly people: readonly string[];
  /** For a hunt for everyone: members who haven't said whether they are in. */
  readonly unanswered: readonly string[];
  /** For a hunt: each person's days on it, inside their own dates. */
  readonly huntDays: readonly { readonly userId: string; readonly days: readonly DayRange[] }[];
}

export interface VisibleTrip {
  readonly id: number;
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly endedAt: string | null;
  readonly rev: number;
  readonly me: VisiblePerson;
  readonly people: readonly VisiblePerson[];
  readonly plans: readonly VisiblePlan[];
  /**
   * Plans of others this viewer may not see, as their area's name and nothing else: no id, kind or days, so
   * nothing in them repeats elsewhere. Null when the place is in no area.
   */
  readonly privateSpots: readonly { readonly area: string | null }[];
}

function visiblePerson(trip: TripState, m: TripMemberState, viewer: TripViewer): VisiblePerson {
  const waiting = m.status === 'invited';
  const theirs = m.user.id === viewer.userId || m.invitedBy === viewer.userId;
  return {
    user: m.user,
    role: m.role,
    status: m.status === 'invited' ? 'invited' : 'going',
    from: m.from,
    to: m.to,
    stay: m.stay,
    note: waiting && !theirs ? '' : m.note,
    invitedBy: waiting ? (trip.members.find((x) => x.user.id === m.invitedBy)?.user ?? null) : null,
    invitedAt: waiting ? m.invitedAt : null,
    joinedAt: m.joinedAt,
  };
}

function visiblePlan(trip: TripState, item: TripItemState): VisiblePlan {
  const people = peopleOn(trip, item);
  const hunt = item.hunt;
  return {
    id: item.id,
    rev: item.rev,
    kind: item.kind,
    audience: item.audience,
    seenBy: item.seenBy,
    addedBy: item.addedBy,
    hunt,
    spot: item.lat !== null && item.lon !== null ? { lat: item.lat, lon: item.lon, radiusM: item.radiusM } : null,
    name: item.name,
    note: item.note,
    publicLandId: item.publicLandId,
    landName: item.landName,
    county: item.county,
    days: item.days === null ? null : normalizeDays(item.days),
    people,
    unanswered: unanswered(trip, item),
    huntDays:
      hunt === null
        ? []
        : people.flatMap((userId) => {
            const member = goingMember(trip, userId);
            if (!member) return [];
            const mark = trip.marks.get(tripMarkKey(userId, hunt.id));
            return [{ userId, days: daysOnHunt(mark?.days ?? null, hunt, memberDates(trip, member)) }];
          }),
  };
}

/**
 * The trip as this viewer may see it, or null when they aren't on it (not invited, declined or left): the
 * routes answer 404 then, the same as for a trip that doesn't exist.
 * - **Someone invited** sees the name, dates, people and the plans for everyone; members' own plans show once
 *   they join.
 * - **A member** sees plans for everyone, plans they are on or added, and others' plans seen by the trip.
 *   Others' plans seen only by followers or only by their people come as their area's name (`privateSpots`).
 */
export function visibleTrip(trip: TripState, viewer: TripViewer): VisibleTrip | null {
  const own = trip.members.find((m) => m.user.id === viewer.userId);
  if (!own || (own.status !== 'going' && own.status !== 'invited')) return null;
  const shown = trip.members.filter((m) => m.status === 'going' || m.status === 'invited');
  const plans: VisiblePlan[] = [];
  const privateSpots: { area: string | null }[] = [];
  for (const item of trip.items) {
    if (item.audience === 'everyone') {
      plans.push(visiblePlan(trip, item));
      continue;
    }
    if (own.status === 'invited') continue;
    const mine = item.addedBy === viewer.userId || item.people.some((p) => p.on && p.userId === viewer.userId);
    if (mine || item.seenBy === 'trip') plans.push(visiblePlan(trip, item));
    else privateSpots.push({ area: item.landName });
  }
  return {
    id: trip.id,
    name: trip.name,
    from: trip.from,
    to: trip.to,
    endedAt: trip.endedAt,
    rev: trip.rev,
    me: visiblePerson(trip, own, viewer),
    people: shown.map((m) => visiblePerson(trip, m, viewer)),
    plans,
    privateSpots,
  };
}

// ---------------------------------------------------------------------------
// Leaving
// ---------------------------------------------------------------------------

/** What happens to a trip when one person leaves it (or their account is deleted). */
export interface HandOver {
  /** Nobody else is going: the trip is deleted. */
  readonly deleteTrip: boolean;
  /** The member who becomes the maker (the one who joined first), when the maker leaves. */
  readonly newMaker: string | null;
  /** Plans that go with the person: their own, and plans for some with nobody else on them. */
  readonly deleteItems: readonly number[];
  /** Plans that pass to someone else: for some, to the next person on it; for everyone, to the maker. */
  readonly reassign: readonly { readonly itemId: number; readonly to: string }[];
}

/**
 * "Who can change what": when anyone leaves, their own plans go; a plan for some of them passes to the next
 * person on it; a plan for everyone passes to the maker. When the maker leaves, the trip passes to the member
 * who joined first; a trip with nobody else going is deleted.
 */
export function handOver(trip: TripState, leaving: string): HandOver {
  const others = trip.members
    .filter((m) => m.status === 'going' && m.user.id !== leaving)
    .sort((a, b) => (a.joinedAt ?? '').localeCompare(b.joinedAt ?? '') || a.user.id.localeCompare(b.user.id));
  const [first] = others;
  if (first === undefined) return { deleteTrip: true, newMaker: null, deleteItems: [], reassign: [] };
  const maker = trip.members.find((m) => m.role === 'maker' && m.status === 'going');
  const newMaker = !maker || maker.user.id === leaving ? first.user.id : null;
  const makerId = newMaker ?? maker?.user.id ?? first.user.id;
  const going = new Set(others.map((m) => m.user.id));
  const deleteItems: number[] = [];
  const reassign: { itemId: number; to: string }[] = [];
  for (const item of trip.items) {
    if (item.addedBy !== leaving) continue;
    if (item.audience === 'everyone') reassign.push({ itemId: item.id, to: makerId });
    else if (item.audience === 'one') deleteItems.push(item.id);
    else {
      const next = item.people.find((p) => p.on && p.userId !== leaving && going.has(p.userId));
      if (next) reassign.push({ itemId: item.id, to: next.userId });
      else deleteItems.push(item.id);
    }
  }
  return { deleteTrip: false, newMaker, deleteItems, reassign };
}
