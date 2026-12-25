/**
 * Words that a trip's notices share, to the people on it (`trip-notices.ts`) and to those who follow one of them from home
 * (`follower-notices.ts`).
 */
import {
  countyWords,
  firstName,
  NO_SIGNAL_MS,
  phoneWords,
  placeWords,
  tripClock,
  tripMoment,
  type TripLine,
  type VisiblePlace,
} from '../../domain/trip-events.js';
import type { TripContact, VisibleLate, VisibleStatus } from '../../domain/trips.js';
import type { TripDueState } from '../../domain/trip-due.js';
import { oneLine } from './templates.js';

export const HEADERS = { 'Auto-Submitted': 'auto-generated' };

/** "at Camp, site 14", "home", "back" when nobody said where. */
export const dueWhere = (what: 'back' | 'home', place: VisiblePlace | null): string =>
  what === 'home' ? 'home' : place ? `back at ${placeWords(place)}` : 'back';

/** "Tue, Dec 29" for an ISO day. */
export const dayWords = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

/** What someone needs who is asked to find them, 3 hours after their time. `status` is as that reader may see it. */
export function lateLines(
  first: string,
  status: Omit<VisibleStatus, 'userId'>,
  late: VisibleLate,
  now: Date,
): string[] {
  const asked = [late.askedAt, late.overdueAt].flatMap((at) => (at === null ? [] : [tripClock(at, now)]));
  const where = dueWhere(late.due.what, late.place);
  const search = late.search;
  const last = lastHeard(first, status, now);
  const vehicle = status.vehicle ? ` The vehicle is at ${placeWords(status.vehicle.place)}.` : '';
  const number = search?.contact.phone ? `: ${phoneWords(search.contact.phone)}` : '';
  const county = countyWords(search?.counties ?? []);
  const shown = [
    ...(search?.phone ? [`where ${first}’s phone was last`] : []),
    ...(search?.contact.tag ? ['the vehicle’s tag'] : []),
  ];
  return [
    `${first} expected to be ${where} by ${tripMoment(late.due.at, now)} and hasn’t checked in.` +
      (asked.length === 0 ? '' : ` We asked ${first} at ${asked.join(' and ')} and got no answer.`),
    ...(late.phoneHomeAt === null ? [] : [phoneHomeWords(first, late.phoneHomeAt, now)]),
    `${last}${vehicle} Phones often have no signal out there, so this may be nothing.`,
    `Call or text ${first} first${number}. If you can’t get through, call 911 and ` +
      (county ? `say it’s for ${county}, Georgia.` : `tell them where ${first} was last.`) +
      ' You don’t have to wait to call.' +
      (shown.length === 0 ? '' : ` The page below shows ${shown.join(', and ')}.`),
    `We’ll email you as soon as ${first} checks in.`,
  ];
}

/** A phone can come home without its owner, so this never says that they are home. */
export const phoneHomeWords = (first: string, at: string, now: Date): string =>
  `${first}’s phone got home at ${tripClock(at, now)}, but nobody has heard from ${first}.`;

/** To the one who was told that they are overdue, once their phone gets home by itself. */
export const phoneHomeLines = (first: string, at: string, contact: TripContact | null, now: Date): string[] => [
  phoneHomeWords(first, at, now),
  `${first} may be home and not have checked in, or the phone may have come home without ${first}. Call or text ${first}${contact?.phone ? `: ${phoneWords(contact.phone)}` : ''}. If you can’t get through or think something is wrong, call 911.`,
  `We’ll email you as soon as ${first} checks in.`,
];

/** To whoever heard "home safe" from a phone that was wrong. */
export const phoneWrongLines = (first: string): string[] => [
  `We told you that ${first} is home safe, because ${first}’s phone said so. ${first} says that’s wrong: they aren’t home yet.`,
  `We’ll email you when ${first} gets home, or is overdue.`,
];

/** Never "is at": nobody knows where they are now. */
export function lastHeard(first: string, status: Omit<VisibleStatus, 'userId'>, now: Date): string {
  if (status.state === null || status.since === null) return `${first} hasn’t checked in on this trip.`;
  const at = tripClock(status.since, now);
  const by = status.heard
    ? ` ${oneLine(status.heard.name)} heard from ${first} at ${tripClock(status.heard.at, now)}.`
    : '';
  if (status.state === 'out') return by.trim() || `Last heard from at ${at}.`;
  if (!status.place) return `Last heard from at ${at}.${by}`;
  const area = status.place.kind !== 'private' && status.place.area ? ` in ${status.place.area}` : '';
  const place = `${placeWords(status.place)}${area}`;
  return status.state === 'leaving'
    ? `Last heard from at ${at}, ${status.place.kind === 'home' ? 'heading home' : `heading to ${place}`}.${by}`
    : `Last heard from at ${place} at ${at}.${by}`;
}

/** Someone is late, and the site itself was down when it should have asked them. */
export function outageLines(first: string, due: TripDueState, contact: TripContact | null, now: Date): string[] {
  const phone = contact?.phone ? `: ${phoneWords(contact.phone)}` : '';
  const why =
    due.askedAt !== null && due.overdueAt !== null
      ? `We asked ${first} at ${tripClock(due.askedAt, now)} and got no answer, and asked again at ${tripClock(due.overdueAt, now)}. This site was down for part of that time, so you hear this later than you should.`
      : `This site was down and couldn’t check until now, so ${first} has only just been asked.`;
  return [
    `${first} expected to be ${due.what} by ${tripMoment(due.at, now)}. ${why}`,
    ...(due.phoneHomeAt === null ? [] : [phoneHomeWords(first, due.phoneHomeAt, now)]),
    `Call or text ${first}${phone}. If you can’t get through or think something is wrong, call 911.`,
    `We’ll email you again when ${first} checks in, or if we still get no answer.`,
  ];
}

/** "Sam Carter has arrived at Camp, site 14". `clear`: it ends an alarm. */
export function checkInSubject(full: string, line: Pick<TripLine, 'place'> & { kind: string }, clear: boolean): string {
  if (line.kind === 'home') return `${full} is home safe`;
  if (line.kind === 'not_going') return `${full} didn’t go`;
  if (clear || line.kind === 'out') return `${full} is OK`;
  if (line.kind === 'arrived') return `${full} has arrived${line.place ? ` at ${placeWords(line.place)}` : ''}`;
  return line.place?.kind === 'home' ? `${full} is heading home` : `${full} is on the way`;
}

/** When it was said, and whether the phone could only send it later. */
export function saidAtLines(line: TripLine & { readonly at: string }, receivedAt: string, now: Date): string[] {
  const first = firstName(oneLine(line.about.name));
  if (line.by?.id !== line.about.id) return [`That was at ${tripMoment(line.at, now)}.`];
  if (line.byPhone === true) {
    return [
      `${first}’s phone noticed it at ${tripMoment(line.at, now)}, by itself. If ${first} isn’t home, they can say so, and we’ll tell you.`,
    ];
  }
  const late = Date.parse(receivedAt) - Date.parse(line.at) > NO_SIGNAL_MS;
  return [
    `${first} checked in at ${tripMoment(line.at, now)}.`,
    ...(late ? [`${first}’s phone had no signal until now.`] : []),
  ];
}
