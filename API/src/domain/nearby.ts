/**
 * Asking other groups in the area about someone overdue (trips, stage 4). Pure and shared with the Web (`@ga-hunts/api/nearby`).
 *
 * Includes the Dec 23 review safeguards:
 * - Explicit opt-in on both sides (`allow_nearby_asks` and `receive_nearby_asks`, both default false).
 * - Requires >= 2 confirmed going trip members (never solo trips).
 * - Uses a 10-mile radius cap when the last check-in is not on public land (no county-wide fallback).
 * - Never exposes last name, phone number, full tag, trip name, other members, or exact coordinates of the overdue person.
 */
import { z } from 'zod';

const DAY_MS = 24 * 60 * 60_000;
const EARTH_RADIUS_MILES = 3958.7613;

export const NEARBY_RADIUS_MILES = 10;
export const MIN_TRIP_MEMBERS_FOR_NEARBY = 2;
export const MIN_ACCOUNT_AGE_DAYS = 7;
export const MAX_NEARBY_RECIPIENTS = 100;
export const MAX_NEARBY_PER_DAY = 3;
export const ASK_COOLDOWN_MS = DAY_MS;
export const AUTO_ASK_AFTER_MS = DAY_MS;
/** `told` fires at T + 3h, so automatic ask fires 21h after `told_at` (T + 24h). */
export const AUTO_ASK_AFTER_TOLD_MS = 21 * 60 * 60_000;
export const MAX_SIGHTING_PLACE = 80;
export const MAX_SIGHTING_NOTE = 300;
export const MAX_ASK_REPORT_REASON = 500;

export const NEARBY_SAW_VALUES = ['person', 'vehicle', 'neither'] as const;
export type NearbySaw = (typeof NEARBY_SAW_VALUES)[number];

export const NEARBY_ASK_STATUSES = ['open', 'cleared', 'stopped'] as const;
export type NearbyAskStatus = (typeof NEARBY_ASK_STATUSES)[number];

export const NEARBY_REPORT_STATUSES = ['open', 'dismissed'] as const;
export type NearbyReportStatus = (typeof NEARBY_REPORT_STATUSES)[number];

export const NEARBY_REQUESTED_BY_KINDS = ['member', 'follower', 'auto'] as const;
export type NearbyRequestedByKind = (typeof NEARBY_REQUESTED_BY_KINDS)[number];

export const NearbyAskParamSchema = z.object({ askId: z.coerce.number().int().positive() });

export const NearbyAnswerBodySchema = z.object({
  saw: z.enum(NEARBY_SAW_VALUES),
  at: z.iso
    .datetime({ offset: true })
    .transform((v) => new Date(v).toISOString())
    .optional(),
  spot: z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }).optional(),
  place_words: z.string().trim().max(MAX_SIGHTING_PLACE).optional(),
  note: z.string().trim().max(MAX_SIGHTING_NOTE).optional(),
});
export type NearbyAnswerBody = z.infer<typeof NearbyAnswerBodySchema>;

export const NearbyReportBodySchema = z.object({
  reason: z.string().trim().min(1, { error: 'Say why you are reporting this request' }).max(MAX_ASK_REPORT_REASON),
});
export type NearbyReportBody = z.infer<typeof NearbyReportBodySchema>;

export const StopAskBodySchema = z.object({
  key: z.string().min(1).max(200),
});

/** Great-circle distance between two lat/lon points in statute miles. */
export function distanceMiles(
  a: { readonly lat: number; readonly lon: number },
  b: { readonly lat: number; readonly lon: number },
): number {
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Returns the last 3 alphanumeric characters of a license tag in uppercase ONLY when the tag has 4+ alphanumeric
 * characters, so a short tag is never disclosed in full.
 */
export function lastThreeOfTag(tag: string): string | null {
  const clean = tag.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length < 4) return null;
  return clean.slice(-3);
}

/** Sanitised vehicle description for nearby groups: color/make + last 3 of tag (never the full tag). */
export function formatNearbyVehicle(vehicle: string, tag: string): string {
  const desc = vehicle.trim();
  const tail = lastThreeOfTag(tag);
  if (desc && tail) return `${desc}, tag ending ${tail}`;
  if (desc) return desc;
  if (tail) return `Tag ending ${tail}`;
  return '';
}

/** "2 other groups and 3 hunters", "1 other group", "3 hunters", "No one else opted in nearby". */
export function audienceCountLabel(otherGroups: number, hunters: number): string {
  const parts: string[] = [];
  if (otherGroups > 0) parts.push(`${String(otherGroups)} ${otherGroups === 1 ? 'other group' : 'other groups'}`);
  if (hunters > 0) parts.push(`${String(hunters)} ${hunters === 1 ? 'hunter' : 'hunters'}`);
  return parts.length === 0 ? 'No one else opted in nearby' : parts.join(' and ');
}

/** Encodes `saw` and responder first name inside `trip_events.placeArea` so `tripSentence` stays pure. */
export const encodeSightingMeta = (saw: 'person' | 'vehicle', responderFirst: string): string =>
  `${saw}:${responderFirst}`;

export function decodeSightingMeta(area: string | null): { readonly saw: 'person' | 'vehicle'; readonly who: string } {
  const raw = area ?? '';
  const colon = raw.indexOf(':');
  const saw = colon >= 0 && raw.slice(0, colon) === 'person' ? 'person' : 'vehicle';
  const who = colon >= 0 ? raw.slice(colon + 1).trim() : '';
  return { saw, who };
}

/** "Another group (Will) saw the vehicle at Gate 4" / "Another group (Will) saw Sam". */
export function sightingSentence(
  saw: 'person' | 'vehicle',
  aboutFirst: string,
  responderFirst: string,
  place: string,
): string {
  const subject = responderFirst ? `Another group (${responderFirst})` : 'Another group';
  const what = saw === 'person' ? aboutFirst : 'the vehicle';
  const where = place.trim();
  return where ? `${subject} saw ${what} at ${where}` : `${subject} saw ${what}`;
}

export type NearbyIneligibilityCode =
  'DISABLED' | 'NOT_OVERDUE' | 'NOT_OPTED_IN' | 'SOLO_TRIP' | 'ACCOUNT_TOO_NEW' | 'NO_PHONE_PLACE' | 'ALREADY_ASKED';

export interface NearbyEligibilityFacts {
  readonly enabled: boolean;
  readonly isTold: boolean;
  readonly optedIn: boolean;
  readonly goingMembersCount: number;
  readonly accountAgeMs: number;
  readonly hasOwnPhonePlaceInArea: boolean;
  readonly askedWithin24h: boolean;
  /** Any ask, also one that was stopped, for the time they are overdue about now. */
  readonly askedForThisOverdue: boolean;
}

export type NearbyEligibilityResult =
  { readonly ok: true } | { readonly ok: false; readonly code: NearbyIneligibilityCode; readonly message: string };

/** Pure eligibility guard enforcing every anti-stalking rule for Stage 4. */
export function checkNearbyEligibility(facts: NearbyEligibilityFacts): NearbyEligibilityResult {
  if (!facts.enabled) {
    return { ok: false, code: 'DISABLED', message: 'Asking other groups in the area is turned off right now.' };
  }
  if (!facts.isTold) {
    return {
      ok: false,
      code: 'NOT_OVERDUE',
      message: 'Other groups can be asked once the person is 3 hours overdue.',
    };
  }
  if (!facts.optedIn) {
    return {
      ok: false,
      code: 'NOT_OPTED_IN',
      message: 'They haven’t opted in to asking other groups in the area.',
    };
  }
  if (facts.goingMembersCount < MIN_TRIP_MEMBERS_FOR_NEARBY) {
    return {
      ok: false,
      code: 'SOLO_TRIP',
      message: 'Asking other groups requires at least 2 confirmed members on the trip.',
    };
  }
  if (facts.accountAgeMs < MIN_ACCOUNT_AGE_DAYS * DAY_MS) {
    return {
      ok: false,
      code: 'ACCOUNT_TOO_NEW',
      message: 'Their account must be at least 7 days old before asking other groups.',
    };
  }
  if (!facts.hasOwnPhonePlaceInArea) {
    return {
      ok: false,
      code: 'NO_PHONE_PLACE',
      message: 'There is no saved check-in location from their own phone for this trip.',
    };
  }
  // Once for each time someone is overdue: nobody is asked again day after day, and a stopped request stays stopped.
  if (facts.askedForThisOverdue) {
    return { ok: false, code: 'ALREADY_ASKED', message: 'Other groups were already asked about them.' };
  }
  if (facts.askedWithin24h) {
    return {
      ok: false,
      code: 'ALREADY_ASKED',
      message: 'Other groups were already asked about them in the last 24 hours.',
    };
  }
  return { ok: true };
}
