/**
 * Trips: a trip's people, its plans (hunts and pins), where everyone is, who sees them and who may change them.
 * Pure: the store loads a `TripState` and these functions decide. Every route answers through
 * `visibleTrip` (and `visibleLog` for the log), or `followedTrip` for someone following from home (`trip-followers.ts`),
 * so a thing a viewer may not see is left out of the answer, never sent with a flag. What a check-in is and says:
 * `trip-events.ts`.
 * Personal data: never audited. Shared design: docs/plans/2026-12-trips/README.md.
 */
import { z } from 'zod';
import { DayRangesSchema, fitDays, huntDays, intersectDays, normalizeDays, type DayRange } from './mark-days.js';
import { normalizePhone } from './friends.js';
import type { TripPhotoState } from './photos.js';
import {
  DUE_STEP,
  HOME_PLACE,
  isAlarm,
  type DueStep,
  type DueTime,
  type TripDueState,
  type TripNearbyAskSummary,
  type TripSearchState,
  type TripSightingState,
} from './trip-due.js';
import {
  byTapped,
  canSeePlace,
  easternMoment,
  easternTime,
  heardLateAt,
  isBack,
  isOut,
  sayerName,
  statusOf,
  visiblePlace,
  type PlaceState,
  type TripEventState,
  type TripStateKind,
  type TripStatus,
  type TripVehicleState,
  type VisiblePlace,
} from './trip-events.js';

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
/** "White Ford F-150", and its tag. */
export const MAX_VEHICLE = 60;
export const MAX_TAG = 20;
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

/** A US number as E.164, one from another country as it was dialled with its `+`; '' takes it back. */
const ContactPhone = z
  .string()
  .trim()
  .max(30)
  .transform((v, ctx) => {
    if (v === '') return '';
    const phone = normalizePhone(v) ?? (/^\+[\d\s().-]{8,}$/.test(v) ? `+${v.replace(/\D/g, '')}` : null);
    if (phone === null) ctx.addIssue({ code: 'custom', message: 'That isn’t a phone number' });
    return phone ?? '';
  });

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
    /** When they expect to be home from the trip; null takes it back. */
    home_by: z.iso
      .datetime({ offset: true })
      .transform((v) => new Date(v).toISOString())
      .nullable()
      .optional(),
    /** For the others, once this person is 3 hours overdue; '' takes one back. */
    phone: ContactPhone.optional(),
    vehicle: z.string().trim().max(MAX_VEHICLE).optional(),
    tag: z.string().trim().max(MAX_TAG).optional(),
    /** Silences message notifications for this trip; never silences overdue notices. */
    muted: z.boolean().optional(),
    /** Whether other groups nearby may be asked if this person is overdue. Default false. */
    allow_nearby_asks: z.boolean().optional(),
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

/** PUT /api/trips/:id/me/vehicle: where one's vehicle is now, put on the map. A check-in can say it too. */
export const TripVehicleBodySchema = z.object({
  spot: z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }),
  seen_by: z.enum(TRIP_SEEN_BY).optional(),
  note: Note.optional(),
});

export const TripIdParamSchema = z.object({ tripId: z.coerce.number().int().positive() });
export const TripEventParamSchema = TripIdParamSchema.extend({ eventId: z.coerce.number().int().positive() });
export const TripItemParamSchema = TripIdParamSchema.extend({ itemId: z.coerce.number().int().positive() });
export const TripPersonParamSchema = TripIdParamSchema.extend({ userId: UserId });
export const TripFollowerParamSchema = TripIdParamSchema.extend({ followerId: z.coerce.number().int().positive() });
export const TripFollowerEventParamSchema = TripFollowerParamSchema.extend({
  eventId: z.coerce.number().int().positive(),
});
export const TripChangesQuerySchema = z.object({
  after: z.coerce.number().int().nonnegative(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  before: z.coerce.number().int().positive().optional(),
});

// ---------------------------------------------------------------------------
// State, as the store loads it
// ---------------------------------------------------------------------------

export interface TripPerson {
  readonly id: string;
  readonly name: string;
  readonly image: string | null;
}

/** How to reach someone and what they drive, '' where not given. The others get it once they are 3 hours overdue. */
export interface TripContact {
  readonly phone: string;
  readonly vehicle: string;
  readonly tag: string;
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
  /** When they expect to be home from the trip (ISO timestamp), when they said. */
  readonly homeBy: string | null;
  readonly contact: TripContact;
  /** Newest trip `rev` this member has seen on the Messages tab. */
  readonly seenRev: number;
  /** When their last live connection closed (ISO timestamp), or null. */
  readonly lastOnlineAt: string | null;
  /** Silences message push notifications for this trip; never overdue notices. */
  readonly muted: boolean;
  /** Whether other groups nearby may be asked if this member is overdue (stored on user_settings, default false). */
  readonly allowNearbyAsks?: boolean;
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

/** Someone at home who follows one member of the trip (`trip-followers.ts`). */
export interface TripFollowerState {
  readonly id: number;
  /** The member they follow. */
  readonly userId: string;
  /** A friend on the site; null for someone with a link. */
  readonly friend: TripPerson | null;
  /** What the member calls them, or the friend's name. */
  readonly name: string;
  readonly nonce: string;
  readonly email: string | null;
  readonly emailsStopped: boolean;
  /** A friend with a phone that gets notifications (`push.ts`): those come whether or not they stopped the emails. */
  readonly byPhone: boolean;
  /** ISO timestamp; null until they open the page. */
  readonly lastOpenedAt: string | null;
  /** False for a friend who isn't one any more, or whose account is off. */
  readonly works: boolean;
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
  /** The lines of the log that say where each person is (`statusOf`), not the whole log. */
  readonly latest: readonly TripEventState[];
  /** Where each person's vehicle is: one row each. */
  readonly vehicles: readonly TripVehicleState[];
  /** The times being watched, one row a person at most. */
  readonly dues: readonly TripDueState[];
  /** By user id: where those three hours overdue were last. The store loads it for nobody else. */
  readonly searches: ReadonlyMap<string, TripSearchState>;
  readonly followers: readonly TripFollowerState[];
  /** Non-removed chat messages (`id`, `rev`, `byId`) for unread counts. */
  readonly messages: readonly { readonly id: number; readonly rev: number; readonly byId: string | null }[];
  /** Number of uploaded photos still on the trip. */
  readonly photoCount?: number;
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

/** Words that many places share: they give none away by themselves. */
const COMMON_PLACE_WORDS = new Set(
  (
    'and area areas bay big branch camp center city corps county creek dam east farm fork forest game georgia great ' +
    'hill hills hunt hunting island lake land lands little management mountain national new north old opportunity park ' +
    'plantation point pond preserve public recreation refuge ridge river rock south spot spring springs stand state ' +
    'swamp the tract trip upper lower usace vpa west wildlife wma wrd zone'
  ).split(' '),
);
const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Whether a trip's name says where it is: it has a word of one of its places ("Seminole" of Lake Seminole WMA), or all
 * of a place made of common words ("Big Creek"). An invite email leaves such a name out, because emails get forwarded.
 */
export function nameTellsPlace(name: string, places: readonly string[]): boolean {
  const said = new Set(wordsOf(name));
  return places.some((place) => {
    const words = wordsOf(place).filter((w) => w !== 'wma' && w !== 'vpa');
    const telling = words.filter((w) => w.length > 2 && !COMMON_PLACE_WORDS.has(w));
    return telling.length > 0 ? telling.some((w) => said.has(w)) : words.length > 0 && words.every((w) => said.has(w));
  });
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
 * Whether someone has this hunt on the trip where not everyone sees it. When it is added for everyone too, being on it
 * would tell the others, so they count as not having answered.
 */
function keepsHunt(trip: TripState, huntId: number, userId: string): boolean {
  return trip.items.some(
    (i) =>
      i.hunt?.id === huntId &&
      i.audience !== 'everyone' &&
      i.seenBy !== 'trip' &&
      i.people.some((p) => p.on && p.userId === userId),
  );
}

/**
 * The members in for a plan:
 * - for everyone: every member going, except those who took themselves off; for a hunt, only those whose own
 *   mark on it is Going (and not someone who keeps that hunt to themselves on this trip, until they answer); for a
 *   place to stay, those staying elsewhere only when they said they are in for it;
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
    if (item.hunt !== null) {
      if (!answers.has(id) && keepsHunt(trip, item.hunt.id, id)) return false;
      return trip.marks.get(tripMarkKey(id, item.hunt.id))?.status === 'going';
    }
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
    .filter(
      (id) =>
        !answered.has(id) &&
        (trip.marks.get(tripMarkKey(id, hunt.id))?.status !== 'going' || keepsHunt(trip, hunt.id, id)),
    );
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
  readonly seenRev: number;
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

export interface VisibleVehicle {
  readonly place: VisiblePlace;
  readonly spot: { readonly lat: number; readonly lon: number } | null;
  readonly note: string;
  readonly since: string;
}

/** What the others need to find someone 3 hours overdue. */
export interface VisibleSearch extends TripSearchState {
  readonly contact: TripContact;
  readonly nearbyAsk: TripNearbyAskSummary | null;
  readonly sightings: readonly TripSightingState[];
  readonly canAskNearby: boolean;
}

/** Someone who missed their time by an hour or more. */
export interface VisibleLate {
  readonly due: DueTime;
  readonly place: VisiblePlace | null;
  /** When they were asked, and when the others were told (null until then). */
  readonly askedAt: string | null;
  readonly overdueAt: string | null;
  readonly toldAt: string | null;
  /** Once the others are told, and never for the person themself. */
  readonly search: VisibleSearch | null;
}

/** The question the viewer is being asked. */
export interface VisibleQuestion {
  readonly due: DueTime;
  readonly place: VisiblePlace | null;
  readonly step: Exclude<DueStep, 0>;
  readonly nextAt: string | null;
  /** They never checked in, so they may not have left at all. */
  readonly canSayNotGoing: boolean;
}

/** Where someone is, as this viewer may see it. */
export interface VisibleStatus {
  readonly userId: string;
  /** Null when they haven't checked in (only their vehicle is known, or they are overdue for home). */
  readonly state: TripStateKind | null;
  readonly place: VisiblePlace | null;
  readonly since: string | null;
  readonly backBy: string | null;
  /**
   * Whether the latest word came from someone else, who that was (null for a follower, and once their account is gone), the
   * name to say it with (`sayerName`), and when.
   */
  readonly heard: { readonly by: TripPerson | null; readonly name: string; readonly at: string } | null;
  /** When their latest word got here, if it waited for a signal (`heardLateAt`). */
  readonly receivedAt: string | null;
  /** Home safe, and their phone said so by itself. */
  readonly byPhone: boolean;
  /** Not shown once they are home. */
  readonly vehicle: VisibleVehicle | null;
  readonly late: VisibleLate | null;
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
  /** Where each member who has checked in is, in the order of `people`; empty for someone invited. */
  readonly now: readonly VisibleStatus[];
  /** When this viewer expects to be home from the trip; nobody else's is in the answer. */
  readonly homeBy: string | null;
  /** This viewer's own, for the others if they are 3 hours overdue. */
  readonly contact: TripContact;
  readonly question: VisibleQuestion | null;
  /** This viewer's own phone said that they are home (`home-shortcut.ts`), and nothing was said since. */
  readonly phoneSaidHome: { readonly eventId: number; readonly at: string } | null;
  /** Those who follow this viewer from home. Nobody else on the trip hears of them. */
  readonly followers: readonly TripFollowerState[];
  /** Whether this viewer has muted message notifications for this trip. */
  readonly muted: boolean;
  /** Count of unseen messages from other members (0 for invited viewers). */
  readonly unread: number;
  /** Number of uploaded photos on the trip (0 for invited viewers). */
  readonly photoCount: number;
  /** Whether this viewer allows asking other groups nearby if they are overdue (default false). */
  readonly allowNearbyAsks: boolean;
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
    seenRev: m.seenRev,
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

/** Whether a member going may see a plan: for everyone, theirs, one they are on, or one seen by the trip. */
export function canSeeItem(item: TripItemState, userId: string): boolean {
  return (
    item.audience === 'everyone' ||
    item.seenBy === 'trip' ||
    item.addedBy === userId ||
    item.people.some((p) => p.on && p.userId === userId)
  );
}

/** Shows a place someone named to a viewer: its name, or only that it is a private spot. */
export type ShowPlace = (place: PlaceState, ownerId: string) => VisiblePlace;

function placeFor(trip: TripState, viewer: TripViewer): ShowPlace {
  const hidden = new Set(trip.items.filter((i) => !canSeeItem(i, viewer.userId)).map((i) => i.id));
  return (place, ownerId) =>
    visiblePlace(
      place,
      canSeePlace(place, ownerId, viewer.userId, (id) => hidden.has(id)),
    );
}

/** Where someone is by the lines loaded with the trip; null before any check-in. */
export function statusIn(trip: Pick<TripState, 'latest'>, userId: string): TripStatus | null {
  return statusOf(trip.latest.filter((e) => e.about.id === userId));
}

/** Checked in, and not home safe yet. */
export const isOutIn = (trip: TripState, userId: string): boolean => isOut(statusIn(trip, userId));

/** A trip ends when everyone going (user ids) is home safe; one who never checked in keeps it open. */
export function everyoneHome(trip: Pick<TripState, 'latest'>, going: readonly string[]): boolean {
  return going.length > 0 && going.every((id) => isBack(statusIn(trip, id)?.state ?? null));
}

const kindNames: Readonly<Record<string, string>> = {
  tent: 'Tent',
  rv: 'RV',
  hotel: 'Hotel',
  cabin: 'Cabin',
  spot: 'Hunting spot',
  hike: 'Hike',
  parking: 'Parking',
  meet: 'Meet up',
};

/** A plan as a place someone names: a copy of its name, its area and who may see it. */
export function placeOfItem(item: TripItemState): PlaceState {
  return {
    kind: 'plan',
    itemId: item.id,
    name: item.name.trim() || (item.hunt?.locationName ?? kindNames[item.kind] ?? item.kind),
    area: item.landName,
    seenBy: item.audience === 'everyone' ? 'trip' : item.seenBy,
    people: item.audience === 'everyone' ? null : item.people.filter((p) => p.on).map((p) => p.userId),
  };
}

/** Where someone stays: their own place before the trip's camp, and one for that night before another. */
export function stayOn(trip: TripState, userId: string, day: string): TripItemState | null {
  const stays = trip.items.filter((i) => isStayKind(i.kind) && peopleOn(trip, i).includes(userId));
  const rank = (i: TripItemState): number =>
    (i.days === null || i.days.some((d) => d.from <= day && day <= d.to) ? 0 : 2) + (i.audience === 'everyone' ? 1 : 0);
  return [...stays].sort((a, b) => rank(a) - rank(b) || a.id - b.id)[0] ?? null;
}

/** Whether a place someone named is a plan of the trip to sleep at. */
export const isStayPlace = (trip: Pick<TripState, 'items'>, place: PlaceState): boolean =>
  trip.items.some((i) => i.id === place.itemId && isStayKind(i.kind));

/**
 * Someone's time to be home after the last day of a trip, or of their part of it, moved from `was`: the same hour, as many
 * days on. Only while the new days are still to come: on a trip under way nothing puts off a time but a tap about it.
 */
export function movedHomeBy(homeBy: string, was: string, dates: DayRange, now: Date): string {
  if (was === dates.to || dates.from <= easternTime(now).day) return homeBy;
  const { day, minutes } = easternTime(new Date(homeBy));
  const moved = addDays(day, was < dates.to ? dayCount(was, dates.to) - 1 : 1 - dayCount(dates.to, was));
  return easternMoment(moved < dates.from ? dates.from : moved, minutes).toISOString();
}

/**
 * Where someone was due: home, or where they stay. "Back by" on the way to a stand is back from it, so a place they were
 * heading to counts only when it is one to stay at. Null when nobody said.
 */
export function duePlace(trip: TripState, userId: string, due: DueTime): PlaceState | null {
  if (due.what === 'home') return HOME_PLACE;
  const status = statusIn(trip, userId);
  if (status?.state === 'leaving' && status.place && isStayPlace(trip, status.place)) return status.place;
  const stay = stayOn(trip, userId, easternTime(new Date(due.at)).day);
  return stay && placeOfItem(stay);
}

export const dueIn = (trip: Pick<TripState, 'dues'>, userId: string): TripDueState | null =>
  trip.dues.find((d) => d.userId === userId) ?? null;

/** The place in someone's latest word that they were at: nothing while they were on the way. */
export function lastPlace(trip: Pick<TripState, 'latest'>, userId: string): PlaceState | null {
  const status = statusIn(trip, userId);
  return status?.state === 'arrived' ? status.place : null;
}

function visibleQuestion(trip: TripState, viewer: TripViewer): VisibleQuestion | null {
  const due = dueIn(trip, viewer.userId);
  if (!isAlarm(due) || due.step === DUE_STEP.waiting) return null;
  const place = duePlace(trip, viewer.userId, due);
  return {
    due: { what: due.what, at: due.at },
    place: place && visiblePlace(place, true),
    step: due.step,
    nextAt: due.nextAt,
    canSayNotGoing: neverLeft(statusIn(trip, viewer.userId)),
  };
}

/** The line by which someone's phone marked them home, while it is the latest word about them. */
function phoneSaidHome(trip: TripState, userId: string): VisibleTrip['phoneSaidHome'] {
  const latest = statusIn(trip, userId)?.latest;
  return latest?.kind === 'home' && latest.byPhone ? { eventId: latest.id, at: latest.at } : null;
}

/** Whether someone may answer "I didn't go": they never checked in themselves. */
export const neverLeft = (status: TripStatus | null): boolean => status === null || status.state === 'out';

function visibleNow(trip: TripState, viewer: TripViewer): VisibleStatus[] {
  const show = placeFor(trip, viewer);
  return trip.members
    .filter((m) => m.status === 'going')
    .flatMap((m) => whereIs(trip, m, show, m.user.id !== viewer.userId) ?? []);
}

/**
 * Where a member is, with each place as `show` gives it; null when nothing is known. `other`: the viewer is someone else,
 * who gets what helps to find them once they are 3 hours overdue.
 */
export function whereIs(trip: TripState, m: TripMemberState, show: ShowPlace, other: boolean): VisibleStatus | null {
  const id = m.user.id;
  const status = statusIn(trip, id);
  const at = isBack(status?.state ?? null) ? undefined : trip.vehicles.find((v) => v.userId === id);
  const due = dueIn(trip, id);
  let late: VisibleLate | null = null;
  if (due && due.step >= DUE_STEP.overdue) {
    const place = duePlace(trip, id, due);
    const search = due.step === DUE_STEP.told && other ? trip.searches.get(id) : undefined;
    late = {
      due: { what: due.what, at: due.at },
      place: place && show(place, id),
      askedAt: due.askedAt,
      overdueAt: due.overdueAt,
      toldAt: due.toldAt,
      search: search
        ? {
            phone: search.phone,
            counties: search.counties,
            lastOnlineAt: search.lastOnlineAt,
            contact: m.contact,
            nearbyAsk: search.nearbyAsk ?? null,
            sightings: search.sightings ?? [],
            canAskNearby: search.canAskNearby ?? false,
          }
        : null,
    };
  }
  if (!status && !at && !late) return null;
  let vehicle: VisibleVehicle | null = null;
  if (at) {
    const place = show(at.place, id);
    const spot = place.kind !== 'private' && at.lat !== null && at.lon !== null ? { lat: at.lat, lon: at.lon } : null;
    vehicle = { place, spot, note: place.kind === 'private' ? '' : at.note, since: at.since };
  }
  return {
    userId: id,
    state: status?.state ?? null,
    place: status?.place ? show(status.place, id) : null,
    since: status?.since ?? null,
    backBy: status?.backBy ?? null,
    heard: status?.heard ? { by: status.heard.by, name: sayerName(status.heard), at: status.heard.at } : null,
    receivedAt: status ? heardLateAt(status.latest) : null,
    byPhone: status?.latest.byPhone ?? false,
    vehicle,
    late,
  };
}

/** One line of the trip's log, as this viewer may see it. */
export interface VisibleEvent {
  readonly id: number;
  readonly kind: string;
  readonly about: TripPerson;
  readonly by: TripPerson | null;
  /** Said by someone following from home; the name is null once their link is off. */
  readonly follower: { readonly name: string | null } | null;
  /** Their phone noticed it by itself. */
  readonly byPhone: boolean;
  readonly place: VisiblePlace | null;
  /** For leaving: where they had said they were. */
  readonly from: VisiblePlace | null;
  readonly note: string;
  readonly backBy: string | null;
  readonly at: string;
  /** When it got here, if it waited for a signal (`heardLateAt`). */
  readonly receivedAt: string | null;
  readonly rev: number;
  readonly removed: boolean;
  readonly photos: readonly TripPhotoState[];
}

/**
 * The lines of the log changed after `after`, oldest first by when they were tapped, and the ids of those taken back
 * since. `events` is the whole log: "leaving Food plot stand" comes from the line before it. Only members going see it, and
 * only the person asked sees that the site asked them.
 */
export function visibleLog(
  trip: TripState,
  events: readonly TripEventState[],
  viewer: TripViewer,
  after: number,
): { readonly events: VisibleEvent[]; readonly removed: number[] } {
  if (!goingMember(trip, viewer.userId)) return { events: [], removed: [] };
  const lines = logLines(
    events.filter((e) => e.kind !== 'asked' || e.about.id === viewer.userId),
    placeFor(trip, viewer),
  );
  const changed = new Set(events.filter((e) => e.rev > after).map((e) => e.id));
  return {
    events: lines.filter((l) => changed.has(l.id)),
    // Removed messages stay in `events` with `removed: true` so the UI displays "Message removed" in place.
    removed: events.filter((e) => e.removed && e.kind !== 'message' && e.rev > after).map((e) => e.id),
  };
}

/** Lines of the log as they read, oldest first by when they were tapped, with each place as `show` gives it. */
export function logLines(events: readonly TripEventState[], show: ShowPlace): VisibleEvent[] {
  /** The last place someone said they had arrived at, while they are still there. */
  const at = new Map<string, PlaceState | null>();
  const lines: VisibleEvent[] = [];
  for (const e of events.filter((x) => !x.removed || x.kind === 'message').sort(byTapped)) {
    const before = at.get(e.about.id) ?? null;
    if (e.kind === 'arrived') at.set(e.about.id, e.place);
    else if (e.kind === 'leaving' || isBack(e.kind)) at.set(e.about.id, null);
    lines.push({
      id: e.id,
      kind: e.kind,
      about: e.about,
      by: e.by,
      follower: e.follower && { name: e.follower.name },
      byPhone: e.byPhone,
      place: e.place && show(e.place, e.about.id),
      from: e.kind === 'leaving' && before ? show(before, e.about.id) : null,
      note: e.removed ? '' : e.note,
      backBy: e.backBy,
      at: e.at,
      receivedAt: heardLateAt(e),
      rev: e.rev,
      removed: e.removed,
      photos: e.removed || e.kind !== 'message' ? [] : (e.photos ?? []),
    });
  }
  return lines;
}

/**
 * The trip as this viewer may see it, or null when they aren't on it (not invited, declined or left): the
 * routes answer 404 then, the same as for a trip that doesn't exist.
 * - **Someone invited** sees the name, dates, people and the plans for everyone; members' own plans show once
 *   they join.
 * - **A member** sees plans for everyone, plans they are on or added, and others' plans seen by the trip.
 *   Others' plans seen only by followers or only by their people come as their area's name (`privateSpots`). They also
 *   see where everyone is and where their vehicles are (`now`), with such a place as "a private spot".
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
    if (canSeeItem(item, viewer.userId)) plans.push(visiblePlan(trip, item));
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
    now: own.status === 'going' ? visibleNow(trip, viewer) : [],
    homeBy: own.homeBy,
    contact: own.contact,
    question: own.status === 'going' ? visibleQuestion(trip, viewer) : null,
    phoneSaidHome: own.status === 'going' ? phoneSaidHome(trip, viewer.userId) : null,
    followers: trip.followers.filter(
      (f) => f.userId === viewer.userId && f.works && !(f.friend && goingMember(trip, f.friend.id)),
    ),
    muted: own.muted,
    unread:
      own.status === 'going' ? trip.messages.filter((m) => m.rev > own.seenRev && m.byId !== viewer.userId).length : 0,
    photoCount: own.status === 'going' ? (trip.photoCount ?? 0) : 0,
    allowNearbyAsks: own.allowNearbyAsks ?? false,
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
